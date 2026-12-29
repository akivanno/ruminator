import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { SPRITE, parseSprite } from './bull'

const BAND = {
  plugin: 'ruminator',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 8, bodyColumns: 120, scroll: { offset: 0, bodyRows: 8 }, view: {} },
} as const

// The engine beneath: a project root, the user's level flag, and every file read answered from `files`.
function engine(on: Parameters<TestBody>[1], files: Record<string, string>, runs: string[]) {
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/u' : undefined }))
  on('session.root', () => ({ value: '/repo' }))
  // The engine hands the path over absolute, drive letter and backslashes included on Windows.
  const key = (p: string) => p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, '')
  on('fs.read', (_, e) => {
    const text = files[key(e.path)]
    return text === undefined ? { deny: 'ENOENT' } : { value: text }
  })
  on('command.run', (_, e) => {
    runs.push(`${e.command} ${e.args}`.trim())
    return { text: '' }
  })
}

test('the band shows the level and runs the modes and commands (R57)', async ($, on) => {
  const runs: string[] = []
  engine(on, { '/home/u/.claude/.ruminator-active': 'full\n' }, runs)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })

  expect((await ui.find({ type: 'Text', text: /● full/ }))?.text).toBe('● full')
  for (const key of ['mode-off', 'mode-lite', 'mode-ultra', 'cmd-review', 'cmd-audit', 'cmd-requirements', 'cmd-capture', 'cmd-debt', 'cmd-tour', 'cmd-help', 'menu']) {
    expect(await ui.find({ type: 'Button', key })).toBeDefined()
  }
  await ui.press({ key: 'cmd-audit' })
  await ui.press({ key: 'mode-lite' })
  expect(runs).toEqual(['ruminator:audit', 'ruminator:ruminator lite'])
  await ui.unmount()
})

test('the menu says whether the repo has Ruminator for the team (R57)', async ($, on) => {
  const runs: string[] = []
  const files: Record<string, string> = {}
  engine(on, files, runs)
  let ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'team' })
  expect(runs).toEqual(['ruminator:team'])
  await ui.unmount()

  files['/repo/.claude/settings.json'] = '{"enabledPlugins":{"ruminator@acme":true}}'
  ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Installed for team/ }))?.text).toBe('✓ Installed for team')
  expect(await ui.find({ type: 'Button', key: 'team' })).toBeUndefined()
  await ui.unmount()
})

test('the graph shows only while busy or after a failure (R57)', async ($, on) => {
  const status = '/repo/.abomasus/.ruminator-status.json'
  const files: Record<string, string> = { [status]: '{"state":"done","messages":[]}' }
  engine(on, files, [])
  let ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /graph|docs/ })).toBeUndefined()
  await ui.unmount()

  files[status] = '{"state":"running","phase":"docs","messages":[]}'
  ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /reading docs/ })).toBeDefined()
  await ui.unmount()

  const long = 'Reading docs failed: ' + 'a very long reason '.repeat(12) + 'END'
  files[status] = JSON.stringify({ state: 'done', messages: [long] })
  ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  // One cut line until pressed, then the whole text on a row of its own, wrapped (R62).
  const failed = await ui.find({ type: 'Text', text: /^▸ Reading docs failed/ })
  expect(failed?.props.wrap).toBe('truncate-end')
  expect(failed?.props.maxLines).toBe(1)
  expect(await ui.find({ type: 'Text', text: /^Reading docs failed.*END$/ })).toBeUndefined()
  await ui.press({ key: 'note' })
  const full = await ui.find({ type: 'Text', text: /^Reading docs failed.*END$/ })
  expect(full?.text).toBe(long)
  expect(full?.props.wrap).toBe('wrap')
  expect((await ui.find({ type: 'Text', text: /hide/ }))?.text).toBe('▾ hide')
  await ui.press({ key: 'note' })
  expect(await ui.find({ type: 'Text', text: /^Reading docs failed.*END$/ })).toBeUndefined()
  await ui.unmount()
})

test('a repo that is not a Ruminator repo yet shows only Convert (R62)', async ($, on) => {
  const runs: string[] = []
  const files: Record<string, string> = { '/home/u/.claude/.ruminator-active': 'full', '/repo/.abomasus/.ruminator-repo': 'ask\n' }
  engine(on, files, runs)
  let ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Button', key: 'convert' })).toBeDefined()
  for (const key of ['mode-full', 'cmd-review', 'cmd-help', 'menu']) expect(await ui.find({ type: 'Button', key })).toBeUndefined()
  expect(await ui.find({ type: 'Raster' })).toBeDefined()
  await ui.press({ key: 'convert' })
  expect(runs).toEqual(['ruminator:convert'])
  await ui.unmount()

  ui = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, isCollapsed: true } })
  expect(await ui.find({ type: 'Button', key: 'convert' })).toBeDefined()
  await ui.unmount()

  files['/repo/.abomasus/.ruminator-repo'] = 'ruminator\n'
  ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Button', key: 'convert' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'cmd-review' })).toBeDefined()
  await ui.unmount()
})

test('the bull is half blocks in the terminal and an SVG elsewhere, chewing while Claude works (R58)', async ($, on) => {
  engine(on, {}, [])
  const term = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const cells = (await term.find({ type: 'Raster' }))?.props.cells as string
  const words = new Uint32Array(Uint8Array.from(atob(cells), ch => ch.charCodeAt(0)).buffer)
  // Whatever face sprite.ts holds: a cell with two different colored pixels keeps both colors.
  const sprite = SPRITE!
  expect(words.length).toBe(sprite.width * Math.ceil(sprite.height / 2) * 3)
  const hex = (ch: string | undefined) => parseInt((sprite.palette[ch ?? '.'] ?? '#000000').slice(1), 16)
  let checked = 0
  for (let r = 0; r + 1 < sprite.height; r += 2) {
    for (let c = 0; c < sprite.width; c++) {
      const top = sprite.still[r]?.[c], bottom = sprite.still[r + 1]?.[c]
      if (!top || !bottom || top === '.' || bottom === '.' || top === bottom) continue
      const at = 3 * ((r / 2) * sprite.width + c)
      expect([words[at], words[at + 1], words[at + 2]]).toEqual([0x2580, hex(top), hex(bottom)])
      checked++
    }
  }
  expect(checked).toBeGreaterThan(0)
  await term.unmount()

  const desk = await $.ui.mount({ ...BAND, surface: 'desktop', props: { ...BAND.props, isWorking: true } })
  const bull = await desk.find({ type: 'Svg' })
  expect(bull?.props.alt).toBe('Ruminator bull chewing')
  await desk.unmount()
})

test('Minimize in the menu makes the band one line, kept across sessions, until Expand (R57)', async ($, on) => {
  engine(on, { '/home/u/.claude/.ruminator-active': 'full' }, [])
  const store: Record<string, unknown> = {}
  on('store.get', (_, e) => ({ value: store[e.key] }))
  on('store.set', (_, e) => {
    store[e.key] = e.value
    return { value: undefined }
  })
  let ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Button', key: 'minimize' })).toBeUndefined() // only in the menu
  await ui.press({ key: 'menu' })
  await ui.press({ key: 'minimize' })
  expect(await ui.find({ type: 'Text', text: /● ruminator full/ })).toBeDefined()
  expect(await ui.find({ type: 'Raster' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'cmd-review' })).toBeUndefined()
  expect(store.minimized).toBe(true)
  await ui.unmount()

  // Collapsed by Claude Code itself, Expand could do nothing: not shown.
  ui = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, isCollapsed: true } })
  expect(await ui.find({ type: 'Button', key: 'expand' })).toBeUndefined()
  await ui.unmount()

  ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  await ui.press({ key: 'expand' })
  expect(await ui.find({ type: 'Button', key: 'cmd-review' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'minimize' })).toBeUndefined() // the menu comes back closed
  expect(store.minimized).toBe(false)
  await ui.unmount()
})

test('a band minimized in an earlier session starts minimized (R57)', async ($, on) => {
  engine(on, { '/home/u/.claude/.ruminator-active': 'full' }, [])
  on('store.get', () => ({ value: true }))
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: 'expand' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'cmd-review' })).toBeUndefined()
  await ui.unmount()
})

test('collapsed, the band is one line', async ($, on) => {
  engine(on, { '/home/u/.claude/.ruminator-active': 'ultra' }, [])
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, isCollapsed: true } })
  expect((await ui.find({ type: 'Text', text: /ruminator ultra/ }))?.text).toBe('● ruminator ultra')
  expect(await ui.find({ type: 'Button', key: 'cmd-audit' })).toBeUndefined()
  await ui.unmount()
})

test('a hand-drawn sprite of any size and frame count is read; a broken one draws no bull (R60)', () => {
  const ok = parseSprite('A #ff0000\nb #00FF00 leaf\n\nstill\nAb.\n...\n\nchew\n.bA\n...\nchew\nA..\n.b.\nchew\n...\nbbb\n')
  expect(ok?.width).toBe(3)
  expect(ok?.height).toBe(2)
  expect(ok?.chew.length).toBe(3)
  expect(ok?.palette.b).toBe('#00ff00')
  expect(parseSprite('A #ff0000\nstill\nA\n')?.chew.length).toBe(1) // no chew: the still frame chews
  expect(parseSprite('A #ff0000\nstill\nAZ\n')).toBeNull() // Z has no color
  expect(parseSprite('A #ff0000\nstill\nAA\nchew\nA\n')).toBeNull() // frames differ in size
  expect(parseSprite('A #ff0000\nchew\nA\n')).toBeNull() // no still frame
  expect(parseSprite('A #ff0000\nstill\n' + 'A'.repeat(33) + '\n')).toBeNull() // wider than 32
})

