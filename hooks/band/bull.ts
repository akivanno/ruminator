// An 8-bit bull, 16 x 8 pixels, chewing its cud while Claude works (R58).
// One letter per pixel, '.' is empty. Frames differ only in the jaw and the grass.

const PALETTE: Record<string, string> = {
  H: '#efe3c2', // horn
  B: '#8a4b2a', // body
  T: '#5a2e18', // tail
  E: '#111111', // eye
  M: '#d29a72', // muzzle
  R: '#3a1f12', // open mouth
  Y: '#d9b13b', // nose ring
  G: '#58b947', // cud
  D: '#2b1a10', // hoof
}

const TOP = [
  '.H...H..........',
  '..HBH...BBBB....',
  '..BEBBBBBBBBBB..',
  '..BBBBBBBBBBBBBT',
]
const LEGS = ['.....B.B..B.B...', '.....D.D..D.D...']

type Grid = readonly string[]

/** Mouth shut, no cud: the bull at rest. */
export const STILL: Grid = [...TOP, '.MMBBBBBBBBBBB.T', '.YMB.BBBBBBBB...', ...LEGS]
/** Chewing: jaw shut on the cud, then down. */
export const CHEW: readonly [Grid, Grid] = [
  [...TOP, '.MMBBBBBBBBBBB.T', 'GYMB.BBBBBBBB...', ...LEGS],
  [...TOP, '.MRBBBBBBBBBBB.T', 'GYM..BBBBBBBB...', ...LEGS],
]

const color = (grid: Grid, row: number, col: number) => PALETTE[grid[row]?.[col] ?? '.']

export type Cell = { ch: string; fg?: string; bg?: string }

// Two pixel rows per text row with half blocks: 16 columns by 4 rows in the terminal.
export function cells(grid: Grid): Cell[][] {
  const rows: Cell[][] = []
  for (let r = 0; r < grid.length; r += 2) {
    const row: Cell[] = []
    for (let c = 0; c < (grid[r] ?? '').length; c++) {
      const top = color(grid, r, c)
      const bottom = color(grid, r + 1, c)
      row.push(
        top && bottom ? { ch: '▀', fg: top, bg: bottom }
          : top ? { ch: '▀', fg: top }
            : bottom ? { ch: '▄', fg: bottom }
              : { ch: ' ' },
      )
    }
    rows.push(row)
  }
  return rows
}

// The same pixels as an SVG for the desktop app, VS Code and the mobile apps.
export function svg(grid: Grid, scale = 3): string {
  const rects: string[] = []
  grid.forEach((line, y) => [...line].forEach((ch, x) => {
    if (PALETTE[ch]) rects.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${PALETTE[ch]}"/>`)
  }))
  const w = (grid[0] ?? '').length
  const h = grid.length
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${rects.join('')}</svg>`
}
