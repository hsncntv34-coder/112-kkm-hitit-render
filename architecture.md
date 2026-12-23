# Mimari ve Tasarım

## Tasarım yönü
Hitit Üniversitesi akademik kimliğini taşıyan, taupe renkli acil koordinasyon konsolu. Arayüz Türkçe, responsive ve erişilebilir; açık bej-gri yüzeyler ile lacivert/turuncu marka vurguları kullanılır. Üç operasyon paneli geniş ekranda yan yana, küçük ekranda sıralı sunulur. Kurumsal görünüm, net bilgi hiyerarşisi ve sakin durum renkleri önceliklidir.

- Renk felsefesi: #f3f1ed ve #f4f2ee arka planlarda yumuşaklık, #8c7b6b ve #766657 operasyonel taupe vurguları, #3b3734 metin kontrastı, Hitit laciverti/turuncusu kimlik.
- İmza öğeleri: açık renkli üst kontrol bandı, aktif vaka şeridi, telsiz dalga göstergesi.
- Etkileşim: anonslar, vaka değişimleri ve KKM yanıtları ortak kanala iletilir; tehlike içerikleri simülasyon uyarısı taşır.
- Logo kuralı: 56px yüksekliğinde, genişliği doğal, object-fit:contain; yüklenen görsel localStorage içinde korunur, okunamazsa SVG yedeğe dönülür.

## Teknik yapı
React/Vite/Tailwind istemcisi Express sunucusuna bağlanır. Anonslar ve görünür uygulama durumu Supabase Realtime Broadcast kanalı `112-open-radio` üzerinden eşitlenir. LiveKit Cloud/WebRTC aynı açık `112-public` odasında canlı ses aktarır; istemci tokenı yalnız sunucudan alır, API secret istemciye verilmez. Express sunucusu 1 saatlik oda tokenı üretir, istekleri sınırlı tutar ve bellekte 15 saniyelik yenilenebilir konuşma sırası lease'i uygular. Bu lease tek sunucu örneği varsayar; çoklu yatay ölçekleme için ortak store gerekir.

Mikrofon/çalma izinleri tarayıcı ve cihaz ayarlarına bağlıdır; iOS Safari ses başlatmak için kullanıcı etkileşimi isteyebilir. Canlı ses kalıcı kaydedilmez. Transkripsiyon açıksa kullanıcı anonsu durdurduktan sonra kısa kayıt metne çevrilmek üzere backend üzerinden gönderilir; dosya kalıcı tutulmaz. React state/localStorage aynı cihazda yerel dayanıklılık sağlar; ortak görünüm Supabase üzerinden gelir. Klinik karar desteği değildir; eğitim simülasyonudur.
