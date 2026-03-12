# Crypto News Terminal PWA

Bu proje, ücretli kripto haber terminallerine benzer bir **kişisel web uygulaması** başlangıcıdır.

## Neler yapar?
- Birden fazla kripto haber kaynağını toplar
- Basit skorlamayla önemli haberleri üste taşır
- PWA olarak çalışır
- Web Push ile bildirim gönderebilir
- iPhone'da Safari üzerinden açılıp ana ekrana eklenebilir

## Önemli dürüst uyarı
Bu sürüm **ücretsiz / düşük maliyetli bir başlangıç altyapısıdır**. Ücretli terminallerde bulunan şu avantajları birebir garanti etmez:
- milisaniye seviyesinde kaynak gecikmesi
- özel haber lisansları
- sosyal akış / Telegram / Discord / on-chain alarm birleşimi
- kurumsal seviye deduplication ve önceliklendirme

Yani bu proje "tamamen ücretsiz ve en hızlı profesyonel terminal" değil; ama **kendine ait, geliştirilebilir, push bildirimli bir temel** sağlar.

## Kurulum
```bash
npm install
cp .env.example .env
npm run generate-vapid
# çıkan public/private key'leri .env içine yaz
npm run dev
```

## Bildirim kurulumu
`.env` içine şunları doldur:
```env
VAPID_PUBLIC_KEY=...
VAPID_PRIVATE_KEY=...
VAPID_SUBJECT=mailto:mailin@example.com
```

## Opsiyonel API'ler
İstersen ücretsiz / deneme katmanlarıyla şu kaynakları ekleyebilirsin:
- NewsData
- CoinDesk Data API

`.env` içine:
```env
NEWSDATA_API_KEY=
COINDESK_API_KEY=
```

## iPhone kullanım notu
En stabil senaryo:
1. Siteyi Safari'de aç
2. Paylaş > Ana Ekrana Ekle
3. Uygulamayı ana ekrandan aç
4. Bildirim izni ver

## Daha hızlı hale getirmek için sonraki adımlar
- X/Twitter listeleri ve proje resmi hesapları eklemek
- Binance / Coinbase / Upbit listing duyurularını ayrı kaynak yapmak
- SEC / CFTC / ETF / makro ekonomi takibini ayrı alarm katmanına bölmek
- WebSocket / queue altyapısı kurmak
- NLP ile daha iyi haber önem puanı üretmek
- aynı haberi farklı kaynaklardan erken yakalayıp tek olaya birleştirmek
- kullanıcı bazlı BTC/ETH/SOL/XRP odaklı alarm profilleri eklemek

## Yayınlama
Vercel/Netlify sadece frontend için uygun olabilir; push ve sunucu polling için Render, Railway ya da VPS daha uygundur.
