const newsList = document.getElementById('newsList');
const tpl = document.getElementById('newsItemTemplate');
const searchInput = document.getElementById('searchInput');
const onlyInput = document.getElementById('onlyInput');
const refreshBtn = document.getElementById('refreshBtn');
const notifyBtn = document.getElementById('notifyBtn');
const testBtn = document.getElementById('testBtn');
const statusBox = document.getElementById('statusBox');
const metaText = document.getElementById('metaText');
const countBadge = document.getElementById('countBadge');
const installBtn = document.getElementById('installBtn');

let deferredPrompt = null;
let config = null;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
  installBtn.classList.remove('hidden');
});

installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.classList.add('hidden');
});

function relativeTime(dateStr) {
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'şimdi';
  if (mins < 60) return `${mins} dk önce`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} sa önce`;
  return `${Math.floor(hours / 24)} gün önce`;
}

function scoreClass(score) {
  if (score >= 80) return 'score-high';
  if (score >= 60) return 'score-mid';
  return 'score-low';
}

function render(items) {
  newsList.innerHTML = '';
  countBadge.textContent = `${items.length} haber`;
  for (const item of items) {
    const node = tpl.content.cloneNode(true);
    node.querySelector('.source').textContent = item.source;
    node.querySelector('.time').textContent = relativeTime(item.publishedAt);
    const scoreEl = node.querySelector('.score');
    scoreEl.textContent = `skor ${item.score}`;
    scoreEl.classList.add(scoreClass(item.score));
    const title = node.querySelector('.title');
    title.href = item.link;
    title.textContent = item.title;
    node.querySelector('.summary').textContent = (item.summary || '').replace(/<[^>]+>/g, '').slice(0, 240);
    const chips = node.querySelector('.chips');
    for (const ticker of item.tickers || []) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = ticker;
      chips.appendChild(chip);
    }
    newsList.appendChild(node);
  }
}

async function loadConfig() {
  const res = await fetch('/api/config');
  config = await res.json();
}

async function loadNews(force = false) {
  const q = encodeURIComponent(searchInput.value.trim());
  const only = encodeURIComponent(onlyInput.value.trim());
  const res = await fetch(`/api/news?force=${force ? '1' : '0'}&q=${q}&only=${only}`);
  const data = await res.json();
  metaText.textContent = `Son tarama: ${data.lastPollAt ? new Date(data.lastPollAt).toLocaleString('tr-TR') : 'yok'}`;
  render(data.items || []);
}

async function loadHealth() {
  const res = await fetch('/api/health');
  const data = await res.json();
  statusBox.innerHTML = `
    <strong>${data.ok ? 'Çalışıyor' : 'Sorun var'}</strong><br>
    Abonelik: ${data.subscriptions}<br>
    Son tarama: ${data.lastPollAt ? new Date(data.lastPollAt).toLocaleString('tr-TR') : 'henüz yok'}<br>
    Hata: ${data.lastError || 'yok'}
  `;
}

async function registerSW() {
  if (!('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register('/sw.js');
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  return Uint8Array.from([...rawData].map((char) => char.charCodeAt(0)));
}

async function subscribeToPush() {
  if (!config?.vapidPublicKey) {
    alert('Sunucuda VAPID anahtarları tanımlı değil. Önce README içindeki adımları uygula.');
    return;
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    alert('Bildirim izni verilmedi.');
    return;
  }
  const reg = await registerSW();
  const subscription = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToUint8Array(config.vapidPublicKey)
  });
  await fetch('/api/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(subscription)
  });
  await loadHealth();
  alert('Bildirim aboneliği açıldı.');
}

searchInput.addEventListener('input', () => loadNews(false));
onlyInput.addEventListener('input', () => loadNews(false));
refreshBtn.addEventListener('click', async () => { await loadNews(true); await loadHealth(); });
notifyBtn.addEventListener('click', subscribeToPush);
testBtn.addEventListener('click', async () => {
  const res = await fetch('/api/test-notification', { method: 'POST' });
  const data = await res.json();
  alert(data.error || `Gönderilen test sayısı: ${data.sent}`);
});

(async () => {
  await registerSW();
  await loadConfig();
  await loadNews(true);
  await loadHealth();
})();
