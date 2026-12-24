# Serpent Charmer

**Serpent 2 input'unu yaz, kontrol et, çalıştır, sonucuna bak; hepsi VS Code içinde.**

Reaktör fiziği için kullanılan Monte Carlo kodu [Serpent 2](https://serpent.vtt.fi) ile çalışan herkes için; ister ilk input'un olsun, ister yüzüncü.

[Read in English](README.md)

## Hızlı başlangıç

İlk iki adım için Serpent gerekmez.

1. `Ctrl+Shift+P`'ye bas, **Örnek Input Aç** yaz, `Enter`'a bas. Kendi input'unu da açabilirsin.
2. Anlamını görmek için fareyi bir kelimenin üstünde beklet. Bir malzeme adını boz, altının çizildiğini gör.
3. Serpent kuruluysa dosyayı kaydet, çalıştırmak için `F5`'e bas.

VS Code'un İngilizceyse komutların adı da İngilizcedir: **Open Example Input**, **Switch Language**, **User Guide**. Mac'te bu sayfadaki `Ctrl` yerine `Cmd`'ye bas, yalnız `Ctrl+F5` aynı kalır.

## Ne yapar

<table>
<tr>
<td width="50%" valign="top"><b>Her değeri açıklar</b><br>Fareyi bir card'ın ya da sayının üstünde beklet; ne işe yaradığı, birimi ve yazdığın değerin anlamı çıkar.<br><br><img src="images/hover.png" width="100%" alt="-10.4 üstünde bekleyince 10.4 g/cm³ demek olduğu yazıyor"></td>
<td width="50%" valign="top"><b>Hatayı yakalar</b><br>Yanlış yazılan adın, eksik değerin ve hatalı option'ın altını sen yazarken çizer. <code>Ctrl+.</code> düzeltme önerir.<br><br><img src="images/errors.png" width="100%" alt="Yanlış yazılan fule malzemesinin altı çizili, önerisi fuel"></td>
</tr>
<tr>
<td width="50%" valign="top"><b>Seninle yazar</b><br>Card seç, boşlukları doldur. Renk kutusuna tıkla, malzemenin rengini paletten seç.<br><br><img src="images/colours.png" width="100%" alt="Suyun rengi olan rgb 30 110 220'nin altında açılmış renk paleti"></td>
<td width="50%" valign="top"><b>Lattice'ini çizer</b><br>Adının üstünde bekle, renkli haritası çıksın. <b>Büyüt</b>, büyük haritayı input'un yanında açar.<br><br><img src="images/lattice.png" width="100%" alt="Input'taki satırlarının üstünde renkli harita olarak çizilmiş 7×7 lattice"></td>
</tr>
<tr>
<td width="50%" valign="top"><b>Sonucu gösterir</b><br><code>F5</code> ile Serpent'i çalıştır; keff, burnup ve detector'ları rapora hazır grafik olarak gör.<br><br><img src="images/results.png" width="100%" alt="İki örnek yakıtın burnup'a göre keff grafiği, 1'in altına düştükleri burnup işaretli"></td>
<td width="50%" valign="top"><b>Güç haritası çıkarır</b><br>Bir detector, core ya da assembly haritası olur; peaking factor ve yeri üstünde yazar.<br><br><img src="images/map.png" width="100%" alt="Uydurma bir core'un güç haritası, üstünde peaking factor"></td>
</tr>
</table>

Resimlerdeki sonuçlar uydurmadır.

## Sonuçlara bakmak

- **Hazır görünümler:** elindeki sonuçlara göre reaktivite, yakıt bileşimi, spektrum ve yakınsama gibi grafikler.
- **Her büyüklük iki eksene de konur:** detector'lar da. İkisi eşleşmiyorsa nedeni grafiğin üstünde yazar.
- **Rapor için:** başlığa ya da eksen adına tıkla, kendi yazını yaz, sonra grafiği PNG ya da SVG olarak al.
- **Nokta bulmak:** **En yüksek** ve **En düşük** her eğrinin o noktasını işaretler. Yatay çizgi eğrinin bir değeri nerede kestiğini gösterir, ör. keff'in 1'in altına düştüğü burnup.
- **Axial profil:** her yükseklik için ayrı yazılmış detector'lar (`ax01`, `ax02`...) z boyunca kendiliğinden birleşir.
- **Harita sekmesi:** x–y ve hex mesh'ler ile lattice detector'ları; PNG, SVG ya da CSV olarak alınır. Her assembly için ayrı yazılmış pin detector'ları bütün core'un pin haritası olur.

## Bunlar da var

- **Çok dosyalı input:** `include` ile eklenen dosyalar birlikte kontrol edilir.
- **Boşluklar:** `Alt+→` doldurulacak sıradaki değere geçer (Mac'te `Ctrl+Option+→`).
- **Adlar:** `F12` adın tanımlandığı yere gider, `F2` adı her yerde değiştirir.

## Serpent'i çalıştırmak

Serpent eklentiyle gelmez, bilgisayarında kurulu olmalı. Eklenti bulamazsa bilgisayarda arar ve hangisini kullanacağını sana sorar.

| Tuş | Ne yapar |
|---|---|
| `F5` | Input'u çalıştırır |
| `Ctrl+F5` | Input'u Serpent'e okutup kontrol eder, hesaba başlamaz |
| `Alt+F5` | Geometriyi çizer (`plot` card'ı gerekir) |
| `Shift+F5` | Hesabı durdurur |
| `F9` | Sonuçları açar |

**Windows'ta:** Cygwin için derlenmiş Serpent (`.exe`) çalışır. Eklenti onu Cygwin'de, PATH'te ve bütün sürücülerde arar, sonra Cygwin'in içinden başlatır. Input'taki yolları Cygwin'deki gibi bırakabilirsin, ör. `/home/ad/xsdata/endfb7.xsdata`. WSL'in içindeki Serpent'i Windows'tan başlatamaz.

## Ayarlar

Değiştirmek için `Ctrl+,`'e bas, **serpent** yaz.

| Ayar | Ne işe yarar | Başta |
|---|---|---|
| `serpent.run.command` | Serpent komutu ya da programın tam yolu | `serpent` |
| `serpent.run.omp` | Thread sayısı | `8` |
| `serpent.run.args` | Serpent'e verilecek diğer seçenekler, ör. `-noplot` | yok |
| `serpent.version` | Input'u yazdığın Serpent sürümü | `2.1.30` |
| `serpent.language` | Açıklamaların dili: `auto`, `en` ya da `tr` | `auto` |
| `serpent.inlayHints` | Değerlerin önünde parametre adı, ör. `DENS:` | açık |

## Bilmen yeterli olanlar

- **Dosyalar:** `.sss`, `.sss2`, `.serp` ve `.serpent` kendiliğinden açılır. Diğerlerinde (ör. `.txt`) `Shift+Alt+S`'ye bas.
- **Dil:** VS Code Türkçeyse Türkçe, değilse İngilizce. Değiştirmek için `Ctrl+Shift+P`'ye bas, **Dili Değiştir** yaz.
- **Serpent sürümü:** 2.1.30 için yazıldı. 2.2 kullanıyorsan `serpent.version` ayarına `2.2` yaz; 2.2 ile gelenlerin çoğunun açıklaması henüz yok.
- **Card'lar:** en çok kullanılan card'lar ve `set` option'ları açıklamalı. Diğerlerini tanır, ama açıklamaları henüz yok.
- **Fizik:** eklenti input'un yazımını kontrol eder, modelin doğru olup olmadığını değil. O kısım sende.

## Yardım

- Geri kalan her şey için `Ctrl+Shift+P`'ye bas, **Kullanım Kılavuzu** yaz.
- Yanlış ya da eksik bir şey mi var? [Issue aç](https://github.com/hacitural/serpent-charmer/issues).
- Neler değişti: [CHANGELOG](CHANGELOG.md) (İngilizce)

---

<sub>Resmi değildir: Serpent, VTT Technical Research Centre of Finland'ın ürünüdür ve VTT'nin bu eklentiyle bağı yoktur. MIT lisansı; dosya ikonları Seti temasına dayanır.</sub>
