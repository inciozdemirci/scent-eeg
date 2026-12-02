# Koku deneyi · EEG tüneli
### Koku deneyi EEG kaydından bir tünel · WebXR · Meta Quest 3 · el takibiyle gezinme · 1:70 ölçek

Koku deneyinde 7 kokuyu art arda, 4 dakika 44 saniyede kokladım. Hangisinin ne zaman geldiğini hatırlamıyorum; EEG kaydı o anlardaki dikkatimi ve rahatlığımı saniye saniye sakladı. Bu proje o kaydı içinden yürünebilen, nokta bulutundan bir tünele dönüştürüyor. Aynı link masaüstünde ve Quest 3'te çalışıyor; kurulum, sunucu ya da build gerekmiyor.

- **Canlı link (tünel):** https://inciozdemirci.github.io/scent-eeg/
- **Zen Garden · Obruk · VR:** https://inciozdemirci.github.io/scent-eeg/zen-garden-obruk-vr.html
- **Veri raporu:** https://inciozdemirci.github.io/scent-eeg/report.html

---

## Eşleme kuralları (veri → mekân)

Tek mekânsal kural: **rahatladıkça açılır, gerildikçe kapanır.**

| Girdi (ölçülmüş) | İşlem (tasarım kararı) | Mekândaki karşılığı |
|---|---|---|
| Meditasyon | ~6 sn yumuşatma, 0–1 normalizasyon, kontrast | Tünelin açıklığı: 0,9 m genişlik / 2 m tavanlı kapalı tünel ↔ ~17 m genişlik, tavanı açık alan |
| Meditasyon ≥ 60 | eşik (11 an) | Yerden göğe yükselen beyaz ışık; yürüme en fazla %60 yavaşlar |
| Dikkat | ~3,6 sn yumuşatma, 0–1 normalizasyon | Yüzeylerin kızıllığı (biçim değil, enerji) |
| Dikkat ≥ 60 | eşik (9 an) | Dönen kırmızı tel kafes kristal; boyut = değer |
| Zaman | 3 sn = 1 m | 95 m tünel; ileri yürümek = kayıtta ilerlemek |

### Koku katmanı ve beden (hoca geri bildirimiyle eklendi)

| Girdi | Kanıt durumu | Mekândaki karşılığı |
|---|---|---|
| Uçuculuk (baş / orta / baz nota) | Belgelenmiş kavram, süreler yaklaşık | Her koku bölümünde molekül bulutu: açık mavi küçük baş notalar hızla yükselir ve söner, sarı orta notalar asılı kalır, koyu kırmızı ağır baz notalar geç gelir ve zemine çöker |
| Burnun alışması (adaptasyon) | Literatürden | Bölüm ilerledikçe bulutun parlaklığı önce hızlı, sonra yavaş düşer (%35'e kadar) |
| Eğilmek (baş yüksekliği) | Ölçülmüş (VR takibi) | Baz nota molekülleri öne çıkar, baş notalar söner |
| Sol elle yüze doğru yelpazelemek | Ölçülmüş (VR el takibi / webcam) | Yakındaki moleküller yüze akar; kart o koku verilirken **kaydedilmiş** meditasyon ve dikkat değişimini (bölüm başı → sonu), şu an hangi notaların ulaştığını ve burnun alışma düzeyini gösterir |

**Geri çağırma (recall):** Yeterince yelpazelenince bulunduğun kokunun EEG kaydı etrafında 5 kat hızlı yeniden oynar. Etrafında bir nokta bulutu belirir: dikkat arttıkça noktalar çoğalır ve kızarır, meditasyon arttıkça bulut yayılır, sakin anlarda noktalar beyazlaşıp yukarı süzülür. VR kokuyu taşıyamaz; bu hareket kokuyu değil, kokuya verilen kaydedilmiş tepkiyi geri getirir.

Yelpazeleme gerçek bir koklama pratiğidir: laboratuvarda ve parfümcülükte koku doğrudan koklanmaz, elle buruna yelpazelenir. Kart canlı bir ölçüm göstermez; deneyde o kokuda ne kaydedildiğini gösterir (EEG zihin okumaz).

Uçuculuk ve alışma eğrileri bir modeldir (`body.js` → `volatilityAt`), ölçülmüş değildir; kokuların kimliği bilinmediği için her bölüme aynı genel davranış uygulanır.

Bütün sayılar `eeg-data.js` → `MAPPING` içinde tek yerde. Beyaz kesit çizgisi kaydı gerçek zamanlı olarak baştan oynatır. Bir yerde 1,2 sn durunca o anın kartı belirir (saniye, koku, meditasyon, dikkat).

**Veri ve gizlilik:** Sitede ham saniyelik kayıt **yok**. `eeg_processed.csv` yalnızca 3 saniyelik pencere ortalamalarını (geçerli örnekler) ve takma adı (Student_A) içerir. Kokuların kimliği henüz belgelenmedi; liste gelince `eeg-data.js` → `SCENT_NAMES` doldurulur.

EEG zihin okumaz: dikkat ve meditasyon, tüketici EEG cihazının kendi algoritmasıyla ürettiği tahminlerdir. Proje bir duyguyu göstermiyor, ölçülmüş bir sinyalin mekâna çevrilmesini gösteriyor.

---

## Kontroller

| El / beden | İşlev |
|---|---|
| Sağ el: başparmak + işaret pinch | İleri yürü (başın baktığı yatay yönde) |
| Sağ el: başparmak + serçe / yüzük pinch | Sağa / sola dön |
| Sağ el: başparmak + orta parmak pinch | VR'da kaydı oynat / durdur; oynarken yürümeden taşınırsın |
| Sol el: yüze doğru birkaç kez yelpazele | Kokuyu yelpazele: moleküller sana akar, kayıtlı tepki kartı açılır |
| Eğil | Baz notalar öne çıkar |

- Masaüstünde: **W/↑** ileri, **A/D** ya da **←/→** dönüş, **fare ile sürükle** etrafa bak, **Boşluk** oynat/durdur, **C** (basılı tut) eğil, **S** yelpazele, **R** konumu sıfırla. Webcam'de görüntünün sağ yarısındaki el yürür, sol yarısındaki el yelpazeler.

### Masaüstü paneli

| Bölüm | Ne yapar |
|---|---|
| Zaman · kayıt | Oynat/durdur, zaman çubuğu, hız (1× 2× 5× 10×). Oynatınca kamera tünelde kayıtla birlikte ilerler; rahat anlarda oynatma da yavaşlar. Kendin yürüyünce çubuk bulunduğun ana gelir. |
| Veri grafiği | Meditasyon ve dikkat (3 sn), 60 eşiği, 7 koku bandı, zirve noktaları. Grafiğe tıklayınca o ana gidilir. |
| Şimdi | Koku, saniye, meditasyon, dikkat, tünel genişliği, tavan, durum (sıkışma ↔ rahatlama). |
| Tepki testi | En sıkışık an, en rahat an, dikkat zirvesi ve Koku 1–7 düğmeleri: o ana ışınlar (VR'da da). |
| Görünümler | GÖZ (yürüme), PERSPEKTİF, PLAN, KESİT: oynatılan anı farklı açılardan gösterir; sürükleyerek döndürülür. |
| Durum bandı | Masaüstünde ve VR'da iki dilli: `KOKU EEG · HUMAN 1:1` / `READY / HAZIR`, `PINCH WALK / İLERİ`, `TURN RIGHT / SAĞA DÖN`, `SHOW HANDS / ELLERİ GÖSTER`, `CALM · SLOWING / RAHAT AN · YAVAŞLIYOR`. |

---

## GitHub Pages'te yayınlama

1. GitHub'da yeni bir **public** repo oluştur (örneğin `koku-odalari`).
2. Bu klasörün **içindeki** her şeyi (`index.html`, `css/`, `js/`, `assets/`, `report.html`, `.nojekyll` …) repo'nun kök dizinine yükle. Web arayüzünden yükleyeceksen: **Add file → Upload files**, ardından dosyaları sürükleyip bırak ve **Commit changes**'e bas.
   - `.nojekyll` gizli bir dosya olduğu için sürükle-bırakta görünmeyebilir. Sorun değil, site onsuz da çalışır.
3. Repo'da **Settings → Pages** sayfasını aç. **Source** olarak "Deploy from a branch" seç, **Branch** olarak `main` ve `/ (root)` seç, sonra **Save**'e bas.
4. 1–2 dakika sonra sayfanın üstünde link görünecek: `https://inciozdemirci.github.io/scent-eeg/`

Tüm yollar göreli (`./js/…`, `./assets/…`) olduğu için site, GitHub Pages alt dizininde sorunsuz çalışıyor.

**Yerelde test:** ES modülleri `file://` üzerinden çalışmaz. Klasörde `python3 -m http.server 8000` komutunu çalıştırıp `http://localhost:8000` adresini aç. Webcam localhost'ta çalışır. VR için HTTPS gerektiğinden Quest testi GitHub Pages linkiyle yapılmalı.

## Quest 3'te test

1. Quest'te el takibinin açık olduğundan emin ol. Ayarlarda "Hareket takibi / Movement tracking" altında bulunur; menü adı sistem sürümüne göre değişebilir. Kontrolcüleri bir kenara bırak; Quest otomatik olarak ellere geçer.
2. **Meta Quest Browser**'da GitHub Pages linkini aç.
3. **Enter VR**'a bas. Tarayıcı el takibi izni isterse izin ver.
4. Ellerini önüne kaldır. Eklemler küçük küreler olarak görünür, aktif pinch yapan parmak uçları sarıya döner.
5. Görüşünün altındaki küçük panel aktif hareketi (İLERİ / SAĞA DÖN / SOLA DÖN / DUR), bulunduğun odayı ve oynatılan saniyeyi gösterir. Eller 4 saniyeden uzun süre görünmezse uyarı verir.
6. Çıkmak için Quest'in sistem menüsünü kullan. Sayfa masaüstü moduna döner.

## Masaüstünde test

1. Linki Chrome ya da Edge'de aç.
2. **Start Camera**'ya bas ve açılan pencerede **Kamerayı aç**'ı onayla. Tarayıcı ayrıca kamera izni ister.
3. Sağ alttaki önizlemede el iskeleti çizilir. Pinch yapınca ilgili parmak uçları sarıya döner.
4. Sağ üstteki **Debug** panelinde XR durumu, el takibi, aktif el, aktif pinch, pinch oranları, hızlar, ölçek, göz yüksekliği ve FPS görünür.

**Pinch eşiğini ayarlama:** Debug panelindeki "pinch oranları" satırı her parmak için `|başparmak ucu − parmak ucu| / el boyu` değerini gösterir. Algılama zor oluyorsa linke parametre ekle: `?pinch=0.35&release=0.5` (varsayılan 0.30 / 0.45).

---

## 1:70 ölçek nasıl çalışıyor?

Burada üç ayrı uzay var ve **hiçbiri diğerinin yerine kullanılmıyor**:

| Uzay | Birim | Nerede |
|---|---|---|
| **Maket uzayı** | 1 birim = fiziksel maketin 1 metresi (1:70) | `modelRoot`: sahne geometrisi ve .glb modeller |
| **Dünya uzayı** | 1 birim = 1 gerçek metre | three.js sahnesi; `worldRoot.scale` maketi dünyaya taşır |
| **Takip uzayı** | gerçek metre | Quest 3 baş ve el pozları; `rig` içinde, **ölçeklenmeden** |

Sahne maket birimiyle kuruluyor: tünelin gerçek ölçüdeki 0,9 m'lik en dar kesiti, maket uzayında `0,9 / 70 ≈ 0,013` birim. Kullanıcının içinde gezinebilmesi için:

- **İnsan gözü görünümünde** `worldRoot.scale = 70`. Maket gerçek boyutuna büyüyor. Quest'ten gelen gerçek göz yüksekliği (örneğin 1,60 m) maketin içinde `1,60 / 70 ≈ 0,02286` birime denk geliyor. Bu, 1:70 maketin içinde duran 1,70 m boyunda bir insanın göz hizası.
- **Maket görünümünde** `worldRoot.scale = 1`. Maket masa üstünde gerçek boyutuyla (yaklaşık 1,6 m uzunluğunda) duruyor ve etrafında yürünebiliyor.

Neden kamera ya da baş pozu 1/70 ile çarpılmıyor? Quest'in takip verisi gerçek metre cinsinden. Bu veriyi küçültmek, kafanı 10 cm oynattığında görüntünün yalnızca 1,4 mm oynaması anlamına gelir. Sonuç bozuk bir stereo görüntü (göz arası mesafe de küçülür) ve mide bulantısı olur. Bu yüzden ölçek, takip verisine değil yalnızca maket → dünya dönüşümüne (`worldRoot`) uygulanıyor. Göz yüksekliği sabit bir değere zorlanmıyor: oturursan ya da eğilirsen maket içindeki bakış noktan da değişiyor. Debug panelindeki "Göz yüksekliği" satırı anlık değeri hem gerçek metre hem maket birimi olarak gösteriyor.

Hareket hızları da gerçek metre cinsinden: insan görünümünde 1,4 m/sn (normal yürüyüş), maket görünümünde 0,5 m/sn. Dönüş hızı 60°/sn. Dönüş, kullanıcının başı etrafında yapılıyor; böylece odanın kenarında durursan da yerinde dönüyorsun.

`local-floor` referans uzayı yoksa `local` uzayına geçiliyor ve aradaki fark, rig 1,60 m yukarı alınarak telafi ediliyor.

İlgili kod: `scale.js`, `scene.js` (`setMode`), `main.js`.

---

## Kendi .glb / .gltf modelini yüklemek

Modeli `assets/models/` klasörüne koyup linke parametre ekle:

```
?model=assets/models/bina.glb&units=real
```

- `units=real`: model gerçek metre ölçüsünde çizilmiş (Rhino/Blender'da 1 birim = 1 m). Model otomatik olarak 1/70 küçültülüp maket uzayına yerleştirilir.
- `units=model`: model zaten 1:70 maket ölçüsünde.
- `demo=0`: EEG odalarını gizleyip yalnızca kendi modelini gösterir.
- `view=maket`: masa üstü maket görünümüyle başlatır.

Kullanıcı tünelin girişinde (0, 0, +4 m) başlayıp -Z yönüne bakıyor; tünel -Z boyunca uzanıyor.

## Kendi verine uyarlamak

- `eeg_processed.csv`: işlenmiş veri (sütunlar: `t_start, attention, meditation, valid_fraction`; `#` ile başlayan satırlar açıklama).
- `eeg-data.js`: `LAPS` kronometre tur süreleri, `SCENT_NAMES` koku isimleri (zemindeki yazılarda görünür), `MAPPING` eşleme sayıları.

---

## Dosya yapısı

Bütün dosyalar tek klasörde (GitHub web arayüzünden kolay yükleme için):

```
index.html · style.css · main.js · scene.js · eeg-data.js · hud.js · scale.js
locomotion.js · gestures.js · body.js · hand-tracking.js · desktop-hands.js · xr-manager.js
eeg_processed.csv · report.html · *.test.mjs · package.json · README.md · .nojekyll
```

Kütüphaneler: three.js `0.170.0`, @mediapipe/tasks-vision `0.10.14` (jsDelivr CDN üzerinden, sabit sürüm).

## Jest algılama

Her iki takip sistemi (WebXR joint'leri ve MediaPipe `worldLandmarks`) eli aynı formata çeviriyor: bilek, beş parmak ucu ve orta parmak kökü, metre cinsinden 3B noktalar olarak. Ardından `gestures.js` her iki kaynakta da aynı şekilde çalışıyor:

1. **Normalizasyon:** `oran = |başparmak ucu − parmak ucu| / |bilek − orta parmak kökü|`. Böylece küçük ve büyük ellerde aynı eşikler çalışıyor.
2. **Hysteresis:** Pinch, oran 0,30'un altına inince başlıyor ve 0,45'in üstüne çıkınca bitiyor. Bu, eşik çevresindeki titremeyi engelliyor.
3. **Öncelik:** Birden fazla parmak eşiğin altındaysa en küçük orana sahip parmak kazanıyor. İlk ikisi arasındaki fark 0,08'den azsa durum belirsiz sayılıyor ve hareket üretilmiyor. Orta parmak hiçbir harekete bağlı değil ama aday listesinde tutuluyor; böylece orta parmak pinch'i yanlışlıkla işaret ya da yüzük parmağı gibi okunmuyor.
4. **Kısa bekleme:** Yeni bir pinch'in etkinleşmesi için 50 ms sürmesi gerekiyor. Bırakınca ise hareket **aynı karede** duruyor.
5. **El kaybı:** El kameradan ya da takipten çıkarsa o elin durumu sıfırlanıyor ve hareket duruyor.

## Testler

```
node --test *.test.mjs     # veya: npm test
```

27 test: jest sınıflandırma, hysteresis, belirsizlik, el kaybı, iki el, MediaPipe adaptörü, yürüme yönü, frame-rate bağımsızlığı, baş etrafında dönme, 1:70 hesapları, işlenmiş verinin okunması, eşik kuralları, tünel kesiti ve rahat anlarda yavaşlama.

## Doğrulama durumu (dürüst not)

- ✅ Otomatik testler (jest motoru, hareket matematiği, ölçek, veri) geçiyor.
- ✅ Uygulamanın kurulum ve döngü mantığı, three.js taklit edilerek tarayıcıda çalıştırıldı; JavaScript hatası çıkmadı.
- ✅ Tünelin görünümü aynı eşleme koduyla three.js üzerinde önizlenip kontrol edildi.
- ⚠️ **Gerçek Quest 3 cihazında henüz test edilmedi.** Proje paketlenirken internet erişimi olmadığı için bu son sürüm tarayıcıda gerçek three.js ile açılmadı. İlk yayından sonra masaüstünde sahnenin açıldığını, ardından Quest'te Enter VR ve el hareketlerini kontrol et. Pinch eşikleri gerekirse `?pinch=` parametresiyle ayarlanabilir.
