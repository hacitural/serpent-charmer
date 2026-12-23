// The input "Örnek Input Aç" opens: a made-up pin cell, only to try the extension on.

import { L } from "../../../../src/lang.ts";

const TR = `% Örnek: sonsuz kafeste tek yakıt çubuğu (pin cell)
% Sayılar denemek içindir, gerçek bir tasarımdan alınmadı.
%
% Şunları dene:
%  - Fareyi bir card'ın ya da sayının üstünde beklet
%  - Aşağıdaki "clad" adlarından birini boz, altının çizildiğini gör
%  - Boş satıra "surf" yaz, listeden bir şablon seç, Alt+→ ile doldur
%  - Dosyayı kaydet, F5 ile çalıştır

set title "Örnek pin cell"
set acelib "sss_endfb7u.xsdata"   % kendi kütüphanenin yolunu yaz

% Malzemeler
mat fuel -10.4 tmp 900
  92235.09c  0.03
  92238.09c  0.97
   8016.09c  2.0

mat clad -6.5
  40000.06c  1.0

mat water -0.7 moder lwtr 1001
   1001.06c  2.0
   8016.06c  1.0
therm lwtr lwj3.11t

% Geometri: ölçüler cm
pin 1
fuel  0.40
clad  0.46
water

surf box sqc 0.0 0.0 0.63
cell c1 0 fill 1   -box
cell c2 0 outside   box
set bc 2

% Hesap: 5000 nötron, 100 aktif + 20 inaktif generation
set pop 5000 100 20

plot 3 500 500
`;

const EN = `% Example: a single fuel pin in an infinite lattice (pin cell)
% The numbers are only for trying things out, they come from no real design.
%
% Things to try:
%  - Rest the mouse on a card or a number
%  - Misspell one of the "clad" names below and see it underlined
%  - Type "surf" on an empty line, choose a template, fill it in with Alt+→
%  - Save the file and run it with F5

set title "Example pin cell"
set acelib "sss_endfb7u.xsdata"   % write the path of your own library

% Materials
mat fuel -10.4 tmp 900
  92235.09c  0.03
  92238.09c  0.97
   8016.09c  2.0

mat clad -6.5
  40000.06c  1.0

mat water -0.7 moder lwtr 1001
   1001.06c  2.0
   8016.06c  1.0
therm lwtr lwj3.11t

% Geometry: sizes in cm
pin 1
fuel  0.40
clad  0.46
water

surf box sqc 0.0 0.0 0.63
cell c1 0 fill 1   -box
cell c2 0 outside   box
set bc 2

% Calculation: 5000 neutrons, 100 active + 20 inactive generations
set pop 5000 100 20

plot 3 500 500
`;

export const example = () => L(TR, EN);
