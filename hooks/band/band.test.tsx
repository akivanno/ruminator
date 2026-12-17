import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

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

  files[status] = '{"state":"done","messages":["Refreshing the code graph failed: boom"]}'
  ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /failed: boom/ })).toBeDefined()
  await ui.unmount()
})

test('the bull is half blocks in the terminal and an SVG elsewhere, chewing while Claude works (R58)', async ($, on) => {
  engine(on, {}, [])
  const term = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await term.find({ type: 'Text', text: /▀/ })).toBeDefined()
  await term.unmount()

  const desk = await $.ui.mount({ ...BAND, surface: 'desktop', props: { ...BAND.props, isWorking: true } })
  const bull = await desk.find({ type: 'Svg' })
  expect(bull?.props.alt).toBe('Ruminator bull chewing')
  await desk.unmount()
})

test('collapsed, the band is one line', async ($, on) => {
  engine(on, { '/home/u/.claude/.ruminator-active': 'ultra' }, [])
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal', props: { ...BAND.props, isCollapsed: true } })
  expect((await ui.find({ type: 'Text', text: /ruminator ultra/ }))?.text).toBe('● ruminator ultra')
  expect(await ui.find({ type: 'Button', key: 'cmd-audit' })).toBeUndefined()
  await ui.unmount()
})
