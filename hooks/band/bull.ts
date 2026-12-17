// The band's bull (R58, R60): reads the hand-drawn sprite in sprite.ts and draws it as half blocks
// for the terminal or as an SVG elsewhere.
import drawing from './sprite'

type Grid = readonly string[]
export type Sprite = {
  palette: Readonly<Record<string, string>>
  still: Grid
  chew: readonly Grid[]
  width: number
  height: number
}

export const MAX_WIDTH = 32
export const MAX_HEIGHT = 16

// The sprite file's text to frames, or null when it is not a drawing this band can show.
export function parseSprite(text: string): Sprite | null {
  const palette: Record<string, string> = {}
  const frames: { kind: string; rows: string[] }[] = []
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const color = /^([A-Za-z0-9])\s+(#[0-9a-fA-F]{6})\b/.exec(line)
    if (color?.[1] && color[2]) palette[color[1]] = color[2].toLowerCase()
    // Frame names are lowercase only, so a row of capitals never reads as one.
    else if (/^(still|chew)$/.test(line)) frames.push({ kind: line, rows: [] })
    else if (/^[.A-Za-z0-9]+$/.test(line) && frames.length) frames[frames.length - 1]?.rows.push(line)
    else return null
  }
  const still = frames.find(f => f.kind === 'still')?.rows
  const chew = frames.filter(f => f.kind === 'chew').map(f => f.rows)
  const width = still?.[0]?.length ?? 0
  const height = still?.length ?? 0
  const fits = (g: Grid) => g.length === height && g.every(r => r.length === width && [...r].every(ch => ch === '.' || ch in palette))
  if (!still || !width || width > MAX_WIDTH || height > MAX_HEIGHT || ![still, ...chew].every(fits)) return null
  return { palette, still, chew: chew.length ? chew : [still], width, height }
}

/** The drawing in sprite.ts; null draws no bull rather than a broken one. */
export const SPRITE = parseSprite(drawing)

const DEFAULT = 0x01000000 // the terminal's own color
const rgb = (hex: string | undefined) => (hex ? parseInt(hex.slice(1), 16) : DEFAULT)

/** Terminal rows the bull takes: two pixel rows per row. */
export const rows = (s: Sprite) => Math.ceil(s.height / 2)

// A Raster's cells: two pixel rows per terminal row as half blocks, each cell with its own
// foreground and background (nested Text loses the background in the terminal).
export function raster(s: Sprite, grid: Grid): string {
  const at = (r: number, c: number) => s.palette[grid[r]?.[c] ?? '.']
  const words: number[] = []
  for (let r = 0; r < s.height; r += 2) {
    for (let c = 0; c < s.width; c++) {
      const top = at(r, c)
      const bottom = at(r + 1, c)
      if (top) words.push(0x2580, rgb(top), rgb(bottom)) // ▀
      else if (bottom) words.push(0x2584, rgb(bottom), DEFAULT) // ▄
      else words.push(0x20, DEFAULT, DEFAULT)
    }
  }
  const bytes = new Uint8Array(Uint32Array.from(words).buffer)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

// The same pixels as an SVG for the desktop app, VS Code and the mobile apps.
export function svg(s: Sprite, grid: Grid, scale = 3): string {
  const rects: string[] = []
  grid.forEach((line, y) => [...line].forEach((ch, x) => {
    const fill = s.palette[ch]
    if (fill) rects.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/>`)
  }))
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s.width * scale}" height="${s.height * scale}" viewBox="0 0 ${s.width} ${s.height}" shape-rendering="crispEdges">${rects.join('')}</svg>`
}
