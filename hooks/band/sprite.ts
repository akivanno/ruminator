// Ruminator's bull's face, drawn by hand (R60). Draw it in tools/bull-editor.html and paste its "Copy sprite.ts" over this whole file.
//
// Colors: one per line, a letter, its color, and a name if you like.
// Frames: "still" (Claude is idle), then one "chew" per frame of chewing (Claude is working).
// One letter per pixel, '.' is empty. Every frame the same size, at most 32 x 16 pixels;
// two pixel rows make one row of the band in the terminal.
export default `
H #efe3c2 horn
T #a8936a horn tip
B #8a4b2a head
K #5a2e18 ear
E #111111 eye
M #d29a72 muzzle
N #3a1f12 nostril
Y #d9b13b nose ring
G #58b947 cud
A #ffffff eyeb

still
.H......H.
.BBBBBBBB.
KBAABBAABK
KBAEBBEABK
.BBBBBBBB.
..MMMMMM..
..MNMMNM..
...MMMM...

chew
.H......H.
.BBBBBBBB.
KBAABBAABK
KBAEBBEABK
.BBBBBBBB.
..MMMMMM..
..MNMMNMG.
..GMMMMM..

chew
.H......H.
.BBBBBBBB.
KBAABBAABK
KBAEBBEABK
.BBBBBBBB.
..MMMMMM..
.GMNMMNM..
..MMMMMG..
`
