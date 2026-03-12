import express from 'express';
import cors from 'cors';
import Parser from 'rss-parser';
import dotenv from 'dotenv';
import webpush from 'web-push';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const publicDir = path.join(__dirname, '..', 'public');

const app = express();
const parser = new Parser({ timeout: 12000 });

app.use(cors());
app.use(express.json());
app.use(express.static(publicDir));

const PORT = Number(process.env.PORT || 3000);
const POLL_INTERVAL_MS = Number(process.env.POLL_INTERVAL_MS || 60000);
const MIN_SCORE_TO_NOTIFY = Number(process.env.MIN_SCORE_TO_NOTIFY || 70);

const FEEDS = [
  { name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { name: 'Cointelegraph', url: 'https://cointelegraph.com/rss' },
  { name: 'Decrypt', url: 'https://decrypt.co/feed' },
  { name: 'The Block', url: 'https://www.theblock.co/rss.xml' },
  { name: 'Bitcoin Magazine', url: 'https://bitcoinmagazine.com/.rss/full/' }
];

const KEYWORDS = {
  high: [
    'sec', 'etf', 'binance', 'coinbase', 'blackrock', 'hack', 'exploit', 'liquidation',
    'listing', 'delisting', 'fed', 'cpi', 'rate cut', 'rate hike', 'lawsuit', 'settlement',
    'approval', 'rejection', 'airdrop', 'unlock', 'mainnet', 'testnet', 'partnership',
    'treasury', 'reserve', 'whale', 'bankruptcy', 'insolvency', 'stablecoin', 'bridge',
    'solana', 'bitcoin', 'ethereum', 'xrp', 'sui', 'bnb', 'trump', 'tariff', 'sanction'
  ],
  medium: [
    'upgrade', 'governance', 'token', 'defi', 'nft', 'staking', 'futures', 'options',
    'layer 2', 'l2', 'validator', 'roadmap', 'adoption', 'wallet', 'airdrop checker'
  ]
};

const state = {
  news: [],
  seen: new Set(),
  subscriptions: new Map(),
  lastPollAt: null,
  lastError: null
};

if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT,
    process.env.VAPID_PUBLIC_KEY,
    process.env.VAPID_PRIVATE_KEY
  );
}

function normalizeText(value = '') {
  return String(value).toLowerCase().replace(/\s+/g, ' ').trim();
}

function uniqBy(items, keyFn) {
  const map = new Map();
  for (const item of items) {
    const key = keyFn(item);
    if (!map.has(key)) map.set(key, item);
  }
  return [...map.values()];
}

function scoreNews(item) {
  const text = normalizeText(`${item.title} ${item.summary || ''}`);
  let score = 30;
  for (const word of KEYWORDS.high) if (text.includes(word)) score += 18;
  for (const word of KEYWORDS.medium) if (text.includes(word)) score += 8;
  if (/\b(btc|eth|sol|xrp|bnb|sui|doge|ada)\b/i.test(text)) score += 10;
  if (/\d+%/.test(text)) score += 8;
  if (/breaking|urgent|just in|alert/i.test(text)) score += 12;
  return Math.min(score, 100);
}

function inferTickers(item) {
  const source = `${item.title} ${item.summary || ''}`;
  const matches = source.match(/\b(BTC|ETH|SOL|XRP|BNB|SUI|DOGE|ADA|AVAX|LINK|TRX|TON|DOT|ARB|OP|SEI|WLD)\b/gi) || [];
  return [...new Set(matches.map((m) => m.toUpperCase()))];
}

async function fetchFeed(feed) {
  const parsed = await parser.parseURL(feed.url);
  return (parsed.items || []).slice(0, 20).map((item) => ({
    id: item.guid || item.id || item.link,
    title: item.title || 'Untitled',
    link: item.link,
    publishedAt: item.isoDate || item.pubDate || new Date().toISOString(),
    source: feed.name,
    summary: item.contentSnippet || item.content || item.summary || '',
    score: 0,
    tickers: []
  }));
}

async function fetchGdelt() {
  const url = 'https://api.gdeltproject.org/api/v2/doc/doc?query=(crypto%20OR%20bitcoin%20OR%20ethereum%20OR%20binance)%20sourcelang:english&mode=artlist&maxrecords=25&format=json&sort=datedesc';
  const res = await fetch(url, { headers: { 'User-Agent': 'crypto-terminal-pwa/0.1' } });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.articles || []).map((item) => ({
    id: item.url,
    title: item.title || 'Untitled',
    link: item.url,
    publishedAt: item.seendate || item.socialimage || new Date().toISOString(),
    source: item.domain || 'GDELT',
    summary: item.snippet || '',
    score: 0,
    tickers: []
  }));
}

async function fetchCoinDeskApi() {
  if (!process.env.COINDESK_API_KEY) return [];
  const res = await fetch('https://data-api.coindesk.com/news/v1/article/list?lang=EN&limit=30', {
    headers: { Authorization: `Apikey ${process.env.COINDESK_API_KEY}` }
  });
  if (!res.ok) return [];
  const data = await res.json();
  const list = data.Data || data.data || [];
  return list.map((item) => ({
    id: item.ID || item.URL,
    title: item.TITLE,
    link: item.URL,
    publishedAt: item.PUBLISHED_ON ? new Date(item.PUBLISHED_ON * 1000).toISOString() : new Date().toISOString(),
    source: item.SOURCE_DATA?.NAME || 'CoinDesk API',
    summary: item.BODY || item.SUBTITLE || '',
    score: 0,
    tickers: item.CATEGORIES ? item.CATEGORIES.split('|').slice(0, 5) : []
  }));
}

async function fetchNewsData() {
  if (!process.env.NEWSDATA_API_KEY) return [];
  const u = new URL('https://newsdata.io/api/1/latest');
  u.searchParams.set('apikey', process.env.NEWSDATA_API_KEY);
  u.searchParams.set('q', 'crypto OR bitcoin OR ethereum OR binance OR solana');
  u.searchParams.set('language', 'en');
  u.searchParams.set('category', 'business');
  const res = await fetch(u, { headers: { 'User-Agent': 'crypto-terminal-pwa/0.1' } });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || []).map((item) => ({
    id: item.link,
    title: item.title,
    link: item.link,
    publishedAt: item.pubDate || new Date().toISOString(),
    source: item.source_name || 'NewsData',
    summary: item.description || '',
    score: 0,
    tickers: []
  }));
}

async function refreshNews() {
  const jobs = [
    ...FEEDS.map((feed) => fetchFeed(feed).catch(() => [])),
    fetchGdelt().catch(() => []),
    fetchCoinDeskApi().catch(() => []),
    fetchNewsData().catch(() => [])
  ];

  const results = (await Promise.all(jobs)).flat();
  const deduped = uniqBy(results, (item) => normalizeText(item.link || item.title));
  const enriched = deduped
    .map((item) => {
      const score = scoreNews(item);
      return { ...item, score, tickers: item.tickers?.length ? item.tickers : inferTickers(item) };
    })
    .sort((a, b) => {
      const scoreDiff = b.score - a.score;
      if (scoreDiff !== 0) return scoreDiff;
      return new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime();
    })
    .slice(0, 200);

  const freshToNotify = enriched.filter((item) => !state.seen.has(item.id) && item.score >= MIN_SCORE_TO_NOTIFY).slice(0, 8);

  state.news = enriched;
  state.lastPollAt = new Date().toISOString();
  state.lastError = null;

  for (const item of enriched.slice(0, 200)) state.seen.add(item.id);
  while (state.seen.size > 3000) {
    const first = state.seen.values().next().value;
    state.seen.delete(first);
  }

  if (freshToNotify.length && process.env.VAPID_PUBLIC_KEY) {
    await Promise.allSettled(
      [...state.subscriptions.values()].map(async (subscription) => {
        for (const item of freshToNotify) {
          await webpush.sendNotification(
            subscription,
            JSON.stringify({
              title: `${item.tickers[0] ? `[${item.tickers[0]}] ` : ''}${item.title}`.slice(0, 120),
              body: `${item.source} • skor ${item.score}`,
              url: item.link,
              tag: item.id
            })
          );
        }
      })
    );
  }

  return enriched;
}

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    lastPollAt: state.lastPollAt,
    lastError: state.lastError,
    subscriptions: state.subscriptions.size,
    newsCount: state.news.length,
    pollIntervalMs: POLL_INTERVAL_MS
  });
});

app.get('/api/config', (req, res) => {
  res.json({
    vapidPublicKey: process.env.VAPID_PUBLIC_KEY || null,
    pollIntervalMs: POLL_INTERVAL_MS,
    minScoreToNotify: MIN_SCORE_TO_NOTIFY,
    feeds: FEEDS.map((f) => f.name)
  });
});

app.get('/api/news', async (req, res) => {
  try {
    const force = req.query.force === '1';
    const q = normalizeText(req.query.q || '');
    const only = normalizeText(req.query.only || '');
    if (force || !state.news.length) await refreshNews();
    let items = [...state.news];
    if (q) {
      items = items.filter((item) => normalizeText(`${item.title} ${item.summary}`).includes(q));
    }
    if (only) {
      items = items.filter((item) => item.tickers.some((t) => t.toLowerCase() === only) || normalizeText(item.source).includes(only));
    }
    res.json({ items, lastPollAt: state.lastPollAt });
  } catch (error) {
    state.lastError = error.message;
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/subscribe', (req, res) => {
  const subscription = req.body;
  if (!subscription?.endpoint) return res.status(400).json({ error: 'Invalid subscription' });
  state.subscriptions.set(subscription.endpoint, subscription);
  res.status(201).json({ ok: true, subscriptions: state.subscriptions.size });
});

app.post('/api/unsubscribe', (req, res) => {
  const { endpoint } = req.body || {};
  if (!endpoint) return res.status(400).json({ error: 'Endpoint required' });
  state.subscriptions.delete(endpoint);
  res.json({ ok: true, subscriptions: state.subscriptions.size });
});

app.post('/api/test-notification', async (req, res) => {
  try {
    if (!process.env.VAPID_PUBLIC_KEY) return res.status(400).json({ error: 'VAPID keys are not configured' });
    const subs = [...state.subscriptions.values()];
    await Promise.allSettled(
      subs.map((subscription) =>
        webpush.sendNotification(
          subscription,
          JSON.stringify({
            title: 'Test bildirimi',
            body: 'Crypto terminal push sistemi çalışıyor.',
            url: '/',
            tag: `test-${Date.now()}`
          })
        )
      )
    );
    res.json({ ok: true, sent: subs.length });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

setInterval(async () => {
  try {
    await refreshNews();
  } catch (error) {
    state.lastError = error.message;
    console.error('refresh error', error);
  }
}, POLL_INTERVAL_MS);

refreshNews().catch((error) => {
  state.lastError = error.message;
  console.error('initial refresh error', error);
});

app.listen(PORT, () => {
  console.log(`Crypto terminal app listening on http://localhost:${PORT}`);
});
