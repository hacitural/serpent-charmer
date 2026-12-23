// Every shortcut worth knowing in a Serpent file, for the "Kısayollar" list and the
// guide. Keys the extension brings itself must match package.json (test/guide.ts).

import { L } from "../../../../src/lang.ts";

export interface Shortcut {
  key: string;
  mac?: string; // when it is not simply Ctrl → Cmd, Alt → Option
  title: string;
  about: string;
  command?: string; // what choosing it in the list runs
  anywhere?: boolean; // works without a Serpent file in front
}

export const shortcutList = (): { group: string; items: Shortcut[] }[] => [
  { group: L("Serpent'i çalıştırma", "Running Serpent"), items: [
    { key: "F5", title: L("Çalıştır", "Run"), about: L("Açık input'u Serpent ile çalıştırır. Include edilen bir parça açıksa onu kullanan ana input çalışır.", "Runs the open input with Serpent. If an included part is open, the main input that uses it runs."), command: "serpent.run" },
    { key: "Ctrl+F5", mac: "Ctrl+F5", title: L("Input'u kontrol et", "Check the input"), about: L("Serpent input'u yalnız okur (-norun). Uzun hesaptan önce hata var mı diye bakmak için.", "Serpent only reads the input (-norun). To look for errors before a long calculation."), command: "serpent.check" },
    { key: "Alt+F5", title: L("Geometriyi çiz", "Plot the geometry"), about: L("Input'taki plot card'larını çizdirir (-plot), resmi yanda açar.", "Draws the plot cards of the input (-plot) and opens the picture beside it."), command: "serpent.plot" },
    { key: "Shift+F5", title: L("Durdur", "Stop"), about: L("Çalışan Serpent hesabını durdurur.", "Stops the running Serpent calculation."), command: "serpent.stop", anywhere: true },
    { key: "F9", title: L("Sonuçları incele", "Inspect results"), about: L("Açık input'un sonuç sayfasını açar: grafik, özet, tablo.", "Opens the results page of the open input: chart, summary, table."), command: "serpent.results" },
  ] },
  { group: L("Yazarken", "While writing"), items: [
    { key: "Shift+Alt+S", title: L("Dosyayı Serpent olarak aç", "Open the file as Serpent"), about: L("Uzantısı .txt, .inp gibi başka olan ya da hiç olmayan input için. Yeniden basınca eski haline döner.", "For an input with another extension such as .txt or .inp, or none at all. Press again to undo."), command: "serpent.setLanguage", anywhere: true },
    { key: "Alt+→", mac: "Ctrl+Option+→", title: L("Sonraki <...> yerine geç", "Go to the next <...>"), about: L("Şablondaki sıradaki boşluğu seçer; yazınca yerini alır.", "Selects the next blank of the template; what you type replaces it."), command: "serpent.nextPlaceholder" },
    { key: "Alt+←", mac: "Ctrl+Option+←", title: L("Önceki <...> yerine geç", "Go to the previous <...>"), about: L("Şablondaki bir önceki boşluğa döner.", "Goes back to the blank before."), command: "serpent.previousPlaceholder" },
    { key: "Ctrl+Space", mac: "Ctrl+Space", title: L("Öneri listesini aç", "Open the suggestion list"), about: L("Buraya ne yazılabilir: card'lar, set option'ları, surface tipleri, tanımladığın adlar.", "What can be written here: cards, set options, surface types, names you defined."), command: "editor.action.triggerSuggest" },
    { key: "Ctrl+Shift+Space", title: L("Parametre sırasını göster", "Show the order of parameters"), about: L("Card'ın hangi parametresinde olduğunu ve sıradakini gösterir.", "Shows which parameter of the card you are at, and the next one."), command: "editor.action.triggerParameterHints" },
    { key: "Ctrl+K Ctrl+I", title: L("Açıklamayı göster", "Show the description"), about: L("İmlecin üstündeki card ya da değerin açıklaması; fareyle beklemenin klavyesi.", "Describes the card or value at the cursor; the same as resting the mouse on it."), command: "editor.action.showHover" },
    { key: "Ctrl+K Ctrl+C", title: L("Satırı yorum yap", "Comment out the line"), about: L("Seçili satırların başına % koyar.", "Puts % in front of the selected lines."), command: "editor.action.addCommentLine" },
    { key: "Ctrl+K Ctrl+U", title: L("Yorumu kaldır", "Remove the comment"), about: L("Seçili satırların başındaki %'yi siler.", "Deletes the % in front of the selected lines."), command: "editor.action.removeCommentLine" },
    { key: "Ctrl+K Ctrl+L", title: L("Card'ı katla ya da aç", "Fold or unfold the card"), about: L("Çok satırlı mat, pin, lat gibi card'ları tek satıra indirir.", "Shrinks long cards such as mat, pin and lat to one line."), command: "editor.toggleFold" },
  ] },
  { group: L("Hatalar", "Errors"), items: [
    { key: "F8", title: L("Sonraki hataya git", "Go to the next error"), about: L("Altı çizili bir sonraki yere gider ve nedenini gösterir.", "Goes to the next underlined place and shows the reason."), command: "editor.action.marker.nextInFiles" },
    { key: "Shift+F8", title: L("Önceki hataya git", "Go to the previous error"), about: L("Bir önceki hataya döner.", "Goes back to the error before."), command: "editor.action.marker.prevInFiles" },
    { key: "Ctrl+.", title: L("Hatayı düzelt", "Fix the error"), about: L("İmlecin olduğu hata için hazır düzeltmeleri listeler.", "Lists ready fixes for the error at the cursor."), command: "editor.action.quickFix" },
    { key: "Ctrl+Shift+M", title: L("Bütün hataları listele", "List all errors"), about: L("Problems panelini açar ya da kapatır.", "Opens or closes the Problems panel."), command: "workbench.actions.view.problems", anywhere: true },
  ] },
  { group: L("Adlar (malzeme, surface, cell, universe)", "Names (material, surface, cell, universe)"), items: [
    { key: "F12", title: L("Tanıma git", "Go to the definition"), about: L("Adın tanımlandığı satırı açar; başka dosyada olsa da. Ctrl+tık da aynısı.", "Opens the line that defines the name, in another file too. Ctrl+click does the same."), command: "editor.action.revealDefinition" },
    { key: "Shift+F12", title: L("Kullanıldığı yerleri bul", "Find where it is used"), about: L("Adın geçtiği bütün satırları gösterir.", "Shows every line with the name."), command: "editor.action.goToReferences" },
    { key: "F2", title: L("Yeniden adlandır", "Rename"), about: L("Adı geçtiği her yerde, include edilen dosyalarda da değiştirir.", "Changes the name everywhere, in included files too."), command: "editor.action.rename" },
    { key: "Ctrl+Shift+O", title: L("Dosyada ada atla", "Jump to a name in the file"), about: L("Bu dosyadaki malzeme, surface, cell ve detector'leri listeler.", "Lists the materials, surfaces, cells and detectors of this file."), command: "workbench.action.gotoSymbol" },
  ] },
  { group: L("Sonuç sayfasında", "On the results page"), items: [
    { key: L("Sürükle", "Drag"), mac: L("Sürükle", "Drag"), title: L("Yakınlaştır", "Zoom"), about: L("Grafikte bir alan seçince oraya yaklaşır.", "Zooms in on the area you select on the chart.") },
    { key: L("Çift tık", "Double-click"), mac: L("Çift tık", "Double-click"), title: L("Sığdır", "Fit view"), about: L("Yakınlaştırmayı geri alır, bütün noktalar görünür.", "Undoes the zoom; all points are visible.") },
    { key: "Enter", mac: "Enter", title: L("Çizgiyi ekle", "Add line"), about: L("Yatay ya da dikey çizgi listesinde yazdığın değere çizgi koyar.", "In the list of horizontal or vertical lines, puts a line at the value you typed.") },
    { key: "Esc", mac: "Esc", title: L("Listeyi kapat", "Close the list"), about: L("Açık çizgi listesini ya da büyüklük seçimini kapatır; çizgiler kalır.", "Closes the list of lines or the choice of quantities; the lines stay.") },
  ] },
];

export const macKey = (s: Shortcut) => s.mac ?? s.key.replaceAll("Ctrl", "Cmd").replaceAll("Alt", "Option");
