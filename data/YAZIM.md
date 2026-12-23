# Card açıklamaları yazım kılavuzu

`data/cards/*.yaml` ve `data/set/*.yaml` içindeki metinler için. Ölçü card'ı:
`mat.yaml`.

## Amaç

Hover'a iki saniye bakılır. Okuyan "buraya ne yazacağım?" diye sorar; cevap
ilk cümlede olur. "Neden" gerekiyorsa ikinci cümlede gelir.

## Ton

- Sade teknik dil: tecrübeli bir arkadaşın kısa notu gibi. Ne resmi ne sohbet.
- Kısa cümle, önce cevap. Çoğu zaman tanım yeter ("Malzemenin yoğunluğu.");
  gerekince doğrudan hitap ("Eksi yazarsan g/cm³.").
- Technical terimler İngilizce kalır: burnup, universe, cross section, control rod,
  nuclide, cell, surface.
- Şapkalı harf (â, î, û) kullanılmaz: "hal". Ekler okunuşa göre hep aynı:
  detector'ın, detector'a.
- Bilgi taşımayan kelimeyi at: silince anlam değişmiyorsa fazladır.
  Örnek: "belirtir", "tanımlamaktadır", "kolayca", vurgu için "sadece".
  Sınır anlatan "yalnız 2D'de" gibi kullanım kalır.
- Uyarı net ve somut: ne olur, neden olur.

| Kaçın | Yaz |
|---|---|
| Bu parametre, binary restart dosyasından okunacak burnup adımının indeksini belirtir. | Okunacak burnup adımının sıra numarası. |
| Burada hangi adımı istediğini söylüyorsun, çok kolay! | Okunacak burnup adımının sıra numarası. |

## Alanlar

| Alan | Ne yazılır | Örnek |
|---|---|---|
| `summary` (card) | Ne işe yarar, tek cümle | Malzeme tanımlar. Önce adı ve yoğunluğu, sonra nuclide'lar yazılır. |
| `summary` (form) | Bu yazım ne zaman seçilir | Adımı burnup ile seç. |
| `example` | Değer yerine parametre adlarıyla yazılmış kalıp (bkz. aşağı) | `tmp TEMP   % K` |
| `brief` (param) | Buraya ne yazılır, birkaç kelime | malzemeye verdiğin ad |
| `brief` (option) | Ne işe yarar, birkaç kelime | plot'taki renk |
| `when` (option, param) | Hangi durumda zorunlu; hover'da iki noktadan önce gelir | moderatör malzemelerinde (su, graphite...) |
| `hint` | Şablondaki `<...>` içi, çok kısa | therm adı |
| `description` | Değerin anlamı, gerekirse bir "neden" | Kütüphanenin sıcaklığından düşük yazılamaz. |
| `unit` | Birim | K |
| `means` | İşarete göre anlam (`{}` = işaretsiz sayı) | `-10.4` → 10.4 g/cm³ |
| `values` | Özel kelime ve sabit değerler | `sum`, `continue`, `0`/`1` bayrakları |
| `rules` | Değeri seçme ya da hesaplama ipucu, türetme yok | Kelvin: °C + 273. |
| `notes` | Sık yapılan hata, en fazla 3 madde | Oranların toplamı 1 olmak zorunda değil. |
| `wiki` | Hover'a sığmayan konunun linki (bkz. aşağı) | |

## Zorunlu olanlar

- Her card: `summary`, `source`, en az bir `example`.
- Birden çok form varsa her form: `summary`.
- Her param: `brief` ve `description`; birimi varsa `unit`.
- İşareti anlam değiştiren param: `means`.
- Özel kelime alan param: her kelime `values` içinde, açıklamalı.
- Her option: `brief`. Az kullanılanlara ayrıca `rare: true` (tek satırda toplanır).
- `description` brief'ten az şey söylemez: değerin üstüne gelen yalnız onu görür.
- Üçten çok kural ya da kod parçası varsa `description` madde madde yazılır
  (`tr: |-`), tek paragrafa sıkıştırılmaz.

`tools/check-texts.ts` bu listeye göre eksikleri sayar.

## Hover'daki üç grup

| Başlık | Neler girer | Veride |
|---|---|---|
| **Zorunlu girdiler** | Her zaman yazılan değerler | `params`, `repeat` |
| **Duruma bağlı zorunlu girdiler** | Bazı hesaplarda şart olan param ya da option | `when` |
| **Opsiyonel girdiler** | Atlanabilen param'lar (varsa varsayılanıyla) ve kalan option'lar; az kullanılanlar tek satırda yan yana | `required: false`, `template: false`, `options`; az kullanılan `rare: true` |

- `when`, "unutulursa hesap durur ya da sessizce yanlış sonuç verir" denebilen
  şeyler içindir (suda `moder`). Yalnız işe yarayan ayara yazılmaz; yoksa grup
  anlamını yitirir. Koşul kılavuzdan teyit edilir.
- `when` önce genel durumu söyler, örnek parantezde gelir: "moderatör
  malzemelerinde (su, graphite...)".
- `when` koşulu söyler, `brief` ne yazılacağını; aynı şey ikisinde tekrarlanmaz.
- "genelde yazılmaz", "isteğe bağlı" gibi sözler brief'e girmez, bunu grup söyler.
- Boş grup hover'da görünmez.

## Örnek yazımı

Örnekte sayı ya da gerçek ad yazılmaz; okuyan kalıbı görür, değeri kendisi koyar.
Böylece hiçbir örnek birinin input'una benzemez.

- Değer yerine parametrenin hover listesindeki adı yazılır: `NAME`, `DENS`.
  Tekrar edenler numaralanır: `MAT1 R1`, `MAT2 R2`.
- Card'ın aynen yazılan kelimeleri olduğu gibi kalır: `fill`, `outside`, `tmp`,
  `daystep`, `sum`. Formu seçen sabit sayılar da kalır: `lat UNI 4`, `ene NAME 2`.
- Tekrar eden kısım `...` ile gösterilir.
- Çok satırlı card'lar input'taki gibi alt alta yazılır (pin, mat, lat).
- `%` notu satırın ne yaptığını söyler. Özel değer ya da işaret anlamı varsa
  orada geçer: `mat NAME DENS   % DENS: − g/cm³, + 1/(b·cm), sum`.
  Hazır kelime örneği gerekiyorsa notta "ör." ile verilir: `% ör. nj18`.
- Surface tiplerinde de aynı: `surf NAME cyl x0 y0 r   % merkezi (x0, y0), yarıçapı r`.

`npm test` her örnekteki adın hover listesinde olduğunu denetler.

## İngilizce metinler

- Her `tr` metnin yanında `en` durur; yorumu Türkçe olan `example` için
  `exampleEn` yazılır. Eksikse `npm run validate` durur.
- Aynı bilgiyi aynı sırayla, kısa ve sade cümlelerle söyler; kelime kelime çeviri
  değildir. Sayı, işaret, card ve parametre adları iki dilde aynıdır.
- Wiki ya da kılavuzun İngilizce cümlesi kopyalanmaz.
- Birim düz yazılır (`cm`, `derece`); kelime olan birimlerin İngilizcesi
  `src/lang.ts` içindeki `UNITS` listesindedir.

## Wiki'ye gönderme

- Card'ın `source` linki hem card hem param hover'ının sonunda görünür.
- Bilgi bir hover'a sığmıyorsa (uzun numara tabloları, çok sayıda tip,
  karmaşık yapı) kısa bir özet yazılır, ayrıntı için `wiki` linki verilir.
  Örnek: `det` response numaraları, `mesh` tipleri, `dep` history yapısı.

## Kaynak ve telif

- Kaynak: 2019 manual kopyası (2.1.30). 2.2 ile gelenler `since: "2.2"`.
- Wiki metni kopyalanmaz; kendi cümlelerimizle yazılır. Teyit edilemeyen bilgi
  yazılmaz.
- Kimsenin gerçek input'undan örnek alınmaz.

## Bitti sayılması

1. `check-texts` o card için eksik göstermez.
2. `npm test` geçer (örnekler parse edilir).
3. Hover'a editörde bakılıp onaylanır.
