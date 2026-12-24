<div align="center">

<img src="editors/vscode/images/logo.png" width="120" alt="">

# Serpent Charmer

**Serpent 2 input'unu VS Code'da yaz, kontrol et, çalıştır, sonucuna bak.**

[![VS Code Marketplace'ten yükle](https://img.shields.io/badge/VS_Code_Marketplace-y%C3%BCkle-0065A9)](https://marketplace.visualstudio.com/items?itemName=hacitural.serpent-charmer) [![Lisans: MIT](https://img.shields.io/badge/lisans-MIT-3DA639)](LICENSE)

[Kurulum](#kurulum) · [Kullanım sayfası](editors/vscode/README.tr.md) · [Sorun bildir](https://github.com/hacitural/serpent-charmer/issues) · [English](README.md)

<img src="editors/vscode/images/hover.png" width="600" alt="-10.4 üstünde bekleyince 10.4 g/cm³ demek olduğu yazıyor">

</div>

[Serpent 2](https://serpent.vtt.fi), reaktör fiziği için bir Monte Carlo kodudur. Input'u düz metin olduğu için eksik bir değer ya da yanlış bir işaret çoğu zaman ancak çalıştırınca ortaya çıkar. Serpent Charmer bunu yazarken gösterir: fareyi bir card'ın ya da sayının üstünde beklet; ne işe yaradığı, birimi ve yazdığın değerin anlamı çıkar.

## Ne yapar

<table>
<tr>
<td width="50%" valign="top">

**Hatayı yakalar**<br>
Yanlış yazılan adın, eksik değerin ve hatalı option'ın altını sen yazarken çizer; bildiği yerde düzeltmesini önerir.

<img src="editors/vscode/images/errors.png" width="100%" alt="Yanlış yazılan fule malzemesinin altı çizili, önerisi fuel">

</td>
<td width="50%" valign="top">

**Seninle yazar**<br>
Card seç, boşlukları doldur. Renk kutusuna tıkla, malzemenin rengini paletten seç.

<img src="editors/vscode/images/colours.png" width="100%" alt="Suyun rengi olan rgb 30 110 220'nin altında açılmış renk paleti">

</td>
</tr>
<tr>
<td width="50%" valign="top">

**Lattice'ini çizer**<br>
Adının üstünde bekle, renkli haritası çıksın; istersen büyüğünü input'un yanında aç.

<img src="editors/vscode/images/lattice.png" width="100%" alt="Renkli harita olarak çizilmiş 7×7 lattice">

</td>
<td width="50%" valign="top">

**Sonucu gösterir**<br>
<kbd>F5</kbd> ile Serpent'i çalıştır; keff, burnup ve detector'ları rapora hazır grafik olarak gör.

<img src="editors/vscode/images/results.png" width="100%" alt="İki örnek yakıtın burnup'a göre keff grafiği, 1'in altına düştükleri burnup işaretli">

</td>
</tr>
</table>

**Güç haritası:** bir detector, core ya da assembly haritası olur; peaking factor ve yeri üstünde yazar.

<div align="center">

<img src="editors/vscode/images/map.png" width="600" alt="Uydurma bir core'un güç haritası, üstünde peaking factor">

</div>

Hepsi Türkçe ve İngilizce. Resimlerdeki sonuçlar uydurmadır.

## Kurulum

1. VS Code'da Eklentiler'i aç (`Ctrl+Shift+X`), **Serpent Charmer** ara, **Yükle**'ye bas. İstersen [Marketplace sayfasından](https://marketplace.visualstudio.com/items?itemName=hacitural.serpent-charmer) da yükleyebilirsin.
2. `Ctrl+Shift+P` ile **Örnek Input Aç** yaz ya da kendi input'unu aç.
3. Fareyi herhangi bir kelimenin üstünde beklet.

Input yazmak ve kontrol etmek için Serpent gerekmez, yalnız çalıştırmak için gerekir. Tuşlar, ayarlar ve gerisi [kullanım sayfasında](editors/vscode/README.tr.md).

## Bilmekte fayda var

- **Serpent sürümü:** 2.1.30 için yazıldı; 2.2 ile gelenlerin çoğunun açıklaması henüz yok.
- **Fizik:** input'un yazımını kontrol eder, modelin doğru olup olmadığını değil.
- **Sistemler:** Linux'ta ve Windows'ta denendi. Windows'ta Cygwin için derlenmiş Serpent'i çalıştırır, ayrıntılar [kullanım sayfasında](editors/vscode/README.tr.md#serpenti-çalıştırmak). macOS'ta henüz denenmedi. Sorun görürsen [Issues'a yaz](https://github.com/hacitural/serpent-charmer/issues).

## Katkı

Yanlış bir açıklama, eksik bir card ya da bir fikir mi var? [Issue aç](https://github.com/hacitural/serpent-charmer/issues). Kodu ya da açıklamaları kendin değiştirmek istersen: [CONTRIBUTING](CONTRIBUTING.md) (İngilizce).

## Lisans

[MIT](LICENSE). Resmi değildir: Serpent, VTT Technical Research Centre of Finland'ın ürünüdür ve VTT'nin bu projeyle bağı yoktur.
