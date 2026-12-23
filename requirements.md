# Ürün Gereksinimleri

- Türkçe, responsive "112 Telsiz & KKM Uygulaması - Hitit Üniversitesi" eğitim simülasyonu; açık bej-gri/taupe paleti (#f3f1ed, #f4f2ee, #8c7b6b, #766657, #3b3734) ve Hitit lacivert/turuncu vurguları.
- Logo hiçbir zaman kırpılmayacak veya oranı bozulmayacak: object-fit:contain, doğal genişlik, 56px yükseklik. Yerel logo başarısızsa SVG yedek; logo seçimi localStorage'da kalıcı.
- 5 kişilik ekip/rol düzenleme: adlar modal içinde taslakta düzenlenir; yalnız Kaydet ile yerel ve ortak Realtime durumuna uygulanır, iptal/kapatma kaydedilmemiş değişiklikleri atar. Başlat/Duraklat/Devam Et/Sıfırla ve MM:SS kronometre, hazır/yeni vakalar, bağlantıyı panoya kopyalama.
- Saha paneli Web Audio telsiz bip/sessiz kontrolü, animasyon dalgaları, tek dokunuşla başlat/durdur PTT, manuel anons ve hızlı GKS/EKG/nitrat eklemesi.
- NLP paneli son anons/gönderen/zamanı, yaş-cinsiyet, vital, GKS, EKG kontrol listesi; nitrat-hipotansiyon gibi klinik tuzaklar için kırmızı eğitim uyarısı.
- KKM paneli GKS/EKG isteme, hastane atama, ilaç/kontrendikasyon uyarısı, kayda düşen yanıt ve otomatik saha yanıt simülasyonu.
- Alt bölüm kaydırılabilir iletişim günlüğü, 0-100 puan, süre yorumu ve eksik/hatalı anons geribildirimi.
- Uygulamaya giren herkes giriş/oda kodu olmaksızın aynı açık kanala katılır. Anonslar ve uygulama durumu Supabase Realtime Broadcast ile eşitlenir; timer tick’leri içerik/log snapshot’larından ayrı yayınlanır ve eski snapshot yeni anonsları silemez. Canlı ses LiveKit/WebRTC üzerinden iletilir. Sunucu 1 saatlik oda erişim tokenı üretir; bas-konuş için 15 saniyelik yenilenebilir konuşma sırası kilidi uygular.
- PTT canlı sesi LiveKit üzerinden iletir. Destekleyen tarayıcılarda konuşmayı yazıya çevirmek için Web Speech API'nin `tr-TR` tanıması, API anahtarı kurmadan tercih edilir; bu özellik cihaz/tarayıcı ve sağlayıcıya göre değişebilir ve bazı tarayıcılarda ses web tabanlı bir hizmete gönderilebilir. Destek yoksa kısa süreli kayıt mevcut sunucu transkripsiyon uç noktasına gönderilmeyi dener; kalıcı ses depolaması yapılmaz. Uygulama durumu cihazların yerel depolamasında da tutulabilir.
- Klinik içerik yalnız eğitim içindir; gerçek vakalarda kullanılmamalı ve gerçek hasta bilgisi girilmemelidir.
