"""Dibuja la fuente «Clawst Bloques»: letra de píxeles propia, con acentos del español y otros idiomas latinos.
Uso: python scripts/fuente-bloques.py   (necesita fonttools y brotli). Escribe los .woff2 en src/renderer/assets/fonts."""
import unicodedata
from pathlib import Path
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen

P = 100  # un píxel; la letra mide 10 por eme. Las filas van de arriba (7) a la línea base (1); la 8 y la 9 bajan.
DIBUJOS = """
A .###. #...# #...# ##### #...# #...# #...#
B ####. #...# #...# ####. #...# #...# ####.
C .#### #.... #.... #.... #.... #.... .####
D ####. #...# #...# #...# #...# #...# ####.
E ##### #.... #.... ####. #.... #.... #####
F ##### #.... #.... ####. #.... #.... #....
G .#### #.... #.... #..## #...# #...# .####
H #...# #...# #...# ##### #...# #...# #...#
I ### .#. .#. .#. .#. .#. ###
J ..### ...#. ...#. ...#. ...#. #..#. .##..
K #...# #..#. #.#.. ##... #.#.. #..#. #...#
L #.... #.... #.... #.... #.... #.... #####
M #...# ##.## #.#.# #.#.# #...# #...# #...#
N #...# ##..# ##..# #.#.# #..## #..## #...#
O .###. #...# #...# #...# #...# #...# .###.
P ####. #...# #...# ####. #.... #.... #....
Q .###. #...# #...# #...# #.#.# #..#. .##.#
R ####. #...# #...# ####. #.#.. #..#. #...#
S .#### #.... #.... .###. ....# ....# ####.
T ##### ..#.. ..#.. ..#.. ..#.. ..#.. ..#..
U #...# #...# #...# #...# #...# #...# .###.
V #...# #...# #...# #...# .#.#. .#.#. ..#..
W #...# #...# #...# #.#.# #.#.# ##.## #...#
X #...# #...# .#.#. ..#.. .#.#. #...# #...#
Y #...# #...# .#.#. ..#.. ..#.. ..#.. ..#..
Z ##### ....# ...#. ..#.. .#... #.... #####
a ..... ..... .###. ....# .#### #...# .####
b #.... #.... ####. #...# #...# #...# ####.
c ..... ..... .#### #.... #.... #.... .####
d ....# ....# .#### #...# #...# #...# .####
e ..... ..... .###. #...# ##### #.... .####
f ..## .#.. #### .#.. .#.. .#.. .#..
g ..... ..... .#### #...# #...# #...# .#### ....# .###.
h #.... #.... ####. #...# #...# #...# #...#
i # . # # # # #
j ..# ... ..# ..# ..# ..# ..# #.# .#.
k #... #... #..# #.#. ##.. #.#. #..#
l #. #. #. #. #. #. .#
m ..... ..... ##.#. #.#.# #.#.# #.#.# #.#.#
n ..... ..... ####. #...# #...# #...# #...#
o ..... ..... .###. #...# #...# #...# .###.
p ..... ..... ####. #...# #...# #...# ####. #.... #....
q ..... ..... .#### #...# #...# #...# .#### ....# ....#
r .... .... #.## ##.. #... #... #...
s ..... ..... .#### #.... .###. ....# ####.
t .#. .#. ### .#. .#. .#. .##
u ..... ..... #...# #...# #...# #...# .####
v ..... ..... #...# #...# #...# .#.#. ..#..
w ..... ..... #...# #.#.# #.#.# #.#.# .#.#.
x ..... ..... #...# .#.#. ..#.. .#.#. #...#
y ..... ..... #...# #...# #...# #...# .#### ....# .###.
z ..... ..... ##### ...#. ..#.. .#... #####
0 .###. #...# #..## #.#.# ##..# #...# .###.
1 .#. ##. .#. .#. .#. .#. ###
2 .###. #...# ....# ..##. .#... #.... #####
3 .###. #...# ....# ..##. ....# #...# .###.
4 ...## ..#.# .#..# #...# ##### ....# ....#
5 ##### #.... ####. ....# ....# #...# .###.
6 ..##. .#... #.... ####. #...# #...# .###.
7 ##### ....# ....# ...#. ..#.. ..#.. ..#..
8 .###. #...# #...# .###. #...# #...# .###.
9 .###. #...# #...# .#### ....# ...#. .##..
! # # # # # . #
" #.# #.# ... ... ... ... ...
# .#.#. .#.#. ##### .#.#. ##### .#.#. .#.#.
$ ..#.. .#### #.#.. .###. ..#.# ####. ..#..
% #...# #..#. ...#. ..#.. .#... .#..# #...#
& .##.. #..#. .##.. .##.# #..#. #..#. .##.#
' # # . . . . .
( ..# .#. #.. #.. #.. .#. ..#
) #.. .#. ..# ..# ..# .#. #..
* ... #.# .#. #.# ... ... ...
+ ..... ..#.. ..#.. ##### ..#.. ..#.. .....
, . . . . . # # #
- .... .... .... #### .... .... ....
. . . . . . . #
/ ....# ...#. ...#. ..#.. .#... .#... #....
: . . # . . . #
; . . # . . # # #
< ...# ..#. .#.. #... .#.. ..#. ...#
= ..... ..... ##### ..... ##### ..... .....
> #... .#.. ..#. ...# ..#. .#.. #...
? .###. #...# ....# ...#. ..#.. ..... ..#..
@ .###. #...# #.### #.#.# #.### #.... .####
[ ### #.. #.. #.. #.. #.. ###
\\ #.... .#... .#... ..#.. ...#. ...#. ....#
] ### ..# ..# ..# ..# ..# ###
^ ..#.. .#.#. #...# ..... ..... ..... .....
_ ..... ..... ..... ..... ..... ..... ..... #####
` #. .# .. .. .. .. ..
{ ..# .#. .#. #.. .#. .#. ..#
| # # # # # # #
} #.. .#. .#. ..# .#. .#. #..
~ ...... ...... .##..# #..##. ...... ...... ......
¡ # . # # # # #
¿ ..#.. ..... ..#.. .#... #.... #...# .###.
ı . . # # # # #
ß .##.. #..#. #.#.. #..#. #...# #...# #.##.
æ ..... ..... ##.#. ..#.# ##### #.#.. .#.##
Æ .#### #.#.. #.#.. ##### #.#.. #.#.. #.###
ø ..... ..... .###. #..## #.#.# ##..# .###.
Ø .###. #..## #..## #.#.# ##..# ##..# .###.
œ ..... ..... .#.#. #.#.# #.### #.#.. .#.##
Œ .#### #.#.. #.#.. #.##. #.#.. #.#.. .####
° ##. ##. ... ... ... ... ...
ª .## #.# .## ... ### ... ...
º .#. #.# .#. ... ### ... ...
« ..... ..... .#..# #..#. .#..# ..... .....
» ..... ..... #..#. .#..# #..#. ..... .....
– ..... ..... ..... ##### ..... ..... .....
— ........ ........ ........ ######## ........ ........ ........
− ..... ..... ..... ##### ..... ..... .....
· . . . # . . .
• ... ... ### ### ### ... ...
… ..... ..... ..... ..... ..... ..... #.#.#
“ #.#. .#.# .... .... .... .... ....
” .#.# #.#. .... .... .... .... ....
‘ #. .# .. .. .. .. ..
’ .# #. .. .. .. .. ..
× ..... #...# .#.#. ..#.. .#.#. #...# .....
÷ ..... ..#.. ..... ##### ..... ..#.. .....
± ..#.. ..#.. ##### ..#.. ..#.. ..... #####
€ ..### .#... ####. .#... ####. .#... ..###
£ ..##. .#..# .#... ###.. .#... .#... #####
→ ..... ..#.. ...#. ##### ...#. ..#.. .....
← ..... ..#.. .#... ##### .#... ..#.. .....
↑ ..#.. .###. #.#.# ..#.. ..#.. ..#.. ..#..
↓ ..#.. ..#.. ..#.. ..#.. #.#.# .###. ..#..
✓ ..... ....# ....# #..#. #.#.. .#... .....
© .####. #....# #.##.# #.#..# #.##.# #....# .####.
"""
# Marcas que se apoyan sobre la letra: filas de arriba hacia abajo, centradas.
MARCAS = {'\u0301': ['.#', '#.'], '\u0300': ['#.', '.#'], '\u0302': ['.#.', '#.#'], '\u0303': ['.#.#', '#.#.'],
          '\u0308': ['#.#'], '\u030a': ['##', '##'], '\u030c': ['#.#', '.#.']}
ACENTOS = 'ÁÀÂÃÄÅÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÝÑÇáàâãäåéèêëíìîïóòôõöúùûüýÿñçŠšŽž'


def leer():
    letras = {' ': (3, set())}
    for linea in DIBUJOS.strip('\n').split('\n'):
        car, *filas = linea.replace('\\\\', '\\').split(' ')
        ancho = max(map(len, filas))
        assert len(filas) in (7, 8, 9) and all(len(f) == ancho for f in filas), linea
        letras[car] = (ancho, {(x, 6 - y) for y, f in enumerate(filas) for x, c in enumerate(f) if c == '#'})
    letras['\u00a0'] = letras[' ']
    for car in ACENTOS:
        base, marca = unicodedata.normalize('NFD', car)
        ancho, puntos = letras['ı' if base == 'i' else base]
        puntos = set(puntos)
        if marca == '\u0327':
            puntos |= {(ancho // 2, -1), (ancho // 2 - 1, -2)}
        else:
            filas = MARCAS[marca]
            mayor = max(map(len, filas))
            if mayor > ancho:
                corre = (mayor - ancho) // 2
                puntos, ancho = {(x + corre, y) for x, y in puntos}, mayor
            x0 = (ancho - mayor + (1 if marca == '\u0301' else 0)) // 2
            y0 = max(y for _, y in puntos) + 1 + len(filas)
            puntos |= {(x0 + x, y0 - y) for y, f in enumerate(filas) for x, c in enumerate(f) if c == '#'}
        letras[car] = (ancho, puntos)
    return letras


def contornos(puntos):
    """Sigue el borde de la figura: un solo contorno por forma, sin costuras entre píxeles."""
    lados = set()
    for x, y in puntos:
        for a, b in (((x, y), (x, y + 1)), ((x, y + 1), (x + 1, y + 1)), ((x + 1, y + 1), (x + 1, y)), ((x + 1, y), (x, y))):
            if (b, a) in lados:
                lados.remove((b, a))
            else:
                lados.add((a, b))
    salen = {}
    for a, b in lados:
        salen.setdefault(a, []).append(b)
    while salen:
        inicio = min(salen)
        camino, actual, rumbo = [], inicio, None
        while True:
            opciones = salen[actual]
            # Donde dos píxeles se tocan en punta, doblar a la derecha los deja como dos formas sueltas.
            def giro(b):
                d = (b[0] - actual[0], b[1] - actual[1])
                return 0 if rumbo is None else -(rumbo[1] * d[0] - rumbo[0] * d[1])
            sigue = min(opciones, key=giro)
            opciones.remove(sigue)
            if not opciones:
                del salen[actual]
            nuevo = (sigue[0] - actual[0], sigue[1] - actual[1])
            if nuevo != rumbo:
                camino.append(actual)
            rumbo, actual = nuevo, sigue
            if actual == inicio:
                break
        yield camino


def armar(negrita):
    letras = leer()
    # La negrita engorda medio píxel a la derecha: se dibuja al doble de detalle.
    paso = P // 2
    formas, anchos, mapa = {'.notdef': TTGlyphPen(None).glyph()}, {'.notdef': (600, 0)}, {}
    for car, (ancho, puntos) in letras.items():
        fino = {(2 * x + i, 2 * y + j) for x, y in puntos for i in range(3 if negrita else 2) for j in range(2)}
        pluma = TTGlyphPen(None)
        for camino in contornos(fino):
            pluma.moveTo((camino[0][0] * paso, camino[0][1] * paso))
            for x, y in camino[1:]:
                pluma.lineTo((x * paso, y * paso))
            pluma.closePath()
        nombre = f'uni{ord(car):04X}'
        mapa[ord(car)] = nombre
        formas[nombre] = pluma.glyph()
        anchos[nombre] = ((ancho + 1) * P + (paso if negrita else 0), 0)
    fuente = FontBuilder(1000, isTTF=True)
    fuente.setupGlyphOrder(list(formas))
    fuente.setupCharacterMap(mapa)
    fuente.setupGlyf(formas)
    fuente.setupHorizontalMetrics({n: (a, getattr(formas[n], 'xMin', 0) or 0) for n, (a, _) in anchos.items()})
    fuente.setupHorizontalHeader(ascent=1000, descent=-250)
    fuente.setupNameTable({'familyName': 'Clawst Bloques', 'styleName': 'Bold' if negrita else 'Regular'})
    fuente.setupOS2(sTypoAscender=1000, sTypoDescender=-250, usWinAscent=1000, usWinDescent=250, sxHeight=500, sCapHeight=700, usWeightClass=700 if negrita else 400)
    fuente.setupPost()
    fuente.font.flavor = 'woff2'
    destino = Path(__file__).parent.parent / 'src/renderer/assets/fonts' / f"rusty-bloques-{700 if negrita else 400}.woff2"
    fuente.save(destino)
    print(destino.name, len(mapa), 'letras', destino.stat().st_size, 'bytes')


if __name__ == '__main__':
    armar(False)
    armar(True)
