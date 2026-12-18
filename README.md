# 51 İskambil — Kahvehane Raconu (4 Oyunculu Multiplayer)

Bu paket, **4 arkadaşın kendi telefonlarından tek bir linke girip 4 haneli oda koduyla aynı masada** oynayabilmesi için hazırlandı.

## Seçenek 1: İş Yerinde Aynı Wi-Fi'de Hızlıca Oynamak (Bilgisayar Üzerinden)
1. Bilgisayarda **Node.js (v18+)** kurulu olduğundan emin ol.
2. Bu klasörde terminali aç ve şu iki komutu çalıştır:
   ```bash
   npm install
   npm start
   ```
3. Terminalde göreceğin yerel IP adresini (ör. `http://192.168.1.25:3000`) 3 arkadaşına WhatsApp'tan at.
4. Dördünüz de aynı Wi-Fi'de linki açıp **Masa Kur** / **Odaya Katıl** diyerek hemen başlayın!

## Seçenek 2: İnternetten Ücretsiz Yayınlamak (Render.com — 5 Dakika)
1. Bu klasörün içindeki tüm dosyaları yeni bir **GitHub** deposuna yükle.
2. [Render.com](https://render.com) hesabına gir → **New +** → **Web Service** seç.
3. GitHub deponu bağla.
4. Ayarlar:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** Free
5. **Deploy** butonuna bas. 1-2 dakika içinde sana `https://....onrender.com` şeklinde kalıcı bir link verir.
6. Linki arkadaşlarına gönder. Telefondan **"Ana Ekrana Ekle"** diyerek uygulama gibi kullanabilirler!

## Özellikler
- **106 kâğıt** (2 deste + 2 Joker = Sahte Okey sadece o elin okeyi yerine geçer).
- **10 raund + %100 Kupa (×5) Final**, en düşük toplam puanlı şampiyon olur.
- **Siler −100**, **Okey Bitiş −100×**, **Tur (2 Okey) −200×** siler / **+200×** yakalanma cezası.
- **Gösterge (−10×):** Sadece kendi kâğıdını çekmeden önce yapılabilir (sıra sende olmasa bile!).
- **Çift Okey (−20×)** ve **Çift Gitme (minimum 5 çift)**.
- **Gizli Okey Dön (100× yakalanma cezası)** — el bitene kadar kimse göremez!
- **Deste bittiğinde** yerdeki kâğıtlar otomatik tekrar karılır.
- **2 katlı ahşap ıstaka**, sürükle-bırak çekme/atma/dizme, **30 sn süre** ve son 10 sn saat tık-tık sesi.
- **Canlı Tokat/Terlik/Tepsi cezası**, **Eşit Lakap Oylaması** ve **Masanın Ağası (Veto, Tema, Zil)**!
- **Eksik kişi varsa:** Lobi ekranındaki **Bot ile Doldur** butonuyla 2-3 kişiyle de oynayabilirsiniz.
