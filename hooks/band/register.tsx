// Ruminator's band above the prompt (R57, R58, R62): the bull, the four modes, the commands, and a
// menu with the team setup and Minimize; only Convert in a repo that is not a Ruminator repo yet. The graph's state
// shows only while it is busy or after a failure, and a failure expands to its full text.
import type { EngineInterface, Register } from 'claude-code'

import { SPRITE, raster, rows, svg } from './bull'

const LEVELS = ['off', 'lite', 'full', 'ultra']
const COMMANDS: readonly [string, string][] = [
  ['Review', 'review'], ['Audit', 'audit'], ['Requirements', 'requirements'], ['Capture', 'capture'],
  ['Debt', 'debt'], ['Tour', 'tour'], ['Help', 'help'],
]
const CHEW_MS = 350
const STATUS_MS = 3000

// Windows sets USERPROFILE, not HOME.
async function claudeDir($: EngineInterface) {
  return (await $.env.get('CLAUDE_CONFIG_DIR')) ?? `${(await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE'))}/.claude`
}

// The level Ruminator's own hooks write. Absent flag = off.
async function readLevel($: EngineInterface): Promise<string> {
  const level = (await $.fs.read(`${await claudeDir($)}/.ruminator-active`).catch(() => '')).trim()
  return LEVELS.includes(level) ? level : 'off'
}

// One short line while the graph is busy or after a failure; nothing otherwise.
async function graphNote($: EngineInterface): Promise<{ text: string; warn: boolean } | null> {
  const raw = await $.fs.read(`${await $.session.root()}/.abomasus/.ruminator-status.json`).catch(() => '')
  if (!raw) return null
  try {
    const st = JSON.parse(raw) as { state?: string; phase?: string; messages?: string[] }
    if (st.state === 'running') return { text: st.phase === 'docs' ? 'reading docs…' : 'refreshing the graph…', warn: false }
    const failed = (st.messages ?? []).filter(m => /fail|stopped|not read/i.test(m)).pop()
    return failed ? { text: failed, warn: true } : null
  } catch {
    return null
  }
}

// 'ask' or 'asked': not a Ruminator repo yet, as Ruminator's hooks last found it (R61, R62).
async function notConverted($: EngineInterface): Promise<boolean> {
  const state = (await $.fs.read(`${await $.session.root()}/.abomasus/.ruminator-repo`).catch(() => '')).trim()
  return state === 'ask' || state === 'asked'
}

// Installed for the team: the repo's .claude/settings.json enables Ruminator (R30).
async function teamInstalled($: EngineInterface): Promise<boolean> {
  try {
    const raw = await $.fs.read(`${await $.session.root()}/.claude/settings.json`)
    const plugins = (JSON.parse(raw) as { enabledPlugins?: Record<string, unknown> }).enabledPlugins ?? {}
    return Object.entries(plugins).some(([id, on]) => Boolean(on) && id.startsWith('ruminator@'))
  } catch {
    return false
  }
}

export const register: Register = on => {
  let busy = false
  let frame = 0
  let menu = false
  let expanded = false // the failure line, shown in full until it changes
  let minimized: boolean | null = null // the user's choice, kept in the store across sessions; null until read
  let level: string | null = null // set on a press, until the flag file catches up
  let lastNote = ''
  let chew: { cancel: () => void } | undefined
  let watch: { cancel: () => void } | undefined

  on('session.start', async ($, e, next) => {
    watch?.cancel()
    // Redraw only when the graph's line changes, so an idle band costs one small read every 3 s.
    watch = $.clock.every(STATUS_MS, async () => {
      const note = JSON.stringify([await graphNote($), await notConverted($)])
      if (note !== lastNote) {
        lastNote = note
        $.ui.invalidate('ui.render')
      }
    })
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined && !busy) {
      busy = true
      chew?.cancel()
      chew = $.clock.every(CHEW_MS, () => {
        frame += 1
        $.ui.invalidate('ui.render')
      })
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('turn.complete', ($, e, next) => {
    if (e.agentId === undefined) {
      busy = false
      chew?.cancel()
      chew = undefined
      $.ui.invalidate('ui.render')
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    // Other mods share this slot: draw theirs below ours.
    const below = await next(e).catch(() => undefined)
    const { Box, Text, Button } = $.ui.resolve(e)

    const flag = await readLevel($)
    if (level === flag) level = null
    const current = level ?? flag
    const note = await graphNote($)
    const convert = await notConverted($)
    const seen = JSON.stringify([note, convert])
    if (seen !== lastNote) expanded = false
    lastNote = seen
    const working = busy || e.props.isWorking
    const grid = SPRITE && (working ? SPRITE.chew[frame % SPRITE.chew.length] ?? SPRITE.still : SPRITE.still)

    const run = (command: string, args = '') =>
      $.command.run({ command: `ruminator:${command}`, args }).catch(() => $.ui.toast(`/ruminator:${command} is not available`))
    const setLevel = async (to: string) => {
      level = to
      $.ui.invalidate('ui.render')
      await run('ruminator', to)
    }
    const toggleMenu = () => {
      menu = !menu
      $.ui.invalidate('ui.render')
    }
    minimized ??= (await $.store.get('minimized').catch(() => false)) === true
    const setMinimized = async (to: boolean) => {
      minimized = to
      menu = false
      $.ui.invalidate('ui.render')
      await $.store.set('minimized', to).catch(() => undefined) // not saved: holds for this session
    }
    const toggleNote = () => {
      expanded = !expanded
      $.ui.invalidate('ui.render')
    }
    const team = menu ? await teamInstalled($) : false
    const convertButton = <Button key="convert" plain label="Convert to a Ruminator repo" onPress={() => run('convert')} />
    // A failure is a button: pressed, its full text opens on a row of its own.
    const noteLine = !note ? null
      : note.warn
        ? (
          <Button key="note" plain onPress={toggleNote}>
            <Text color="warning" wrap="truncate-end" maxLines={1}>{expanded ? '▾ hide' : `▸ ${note.text}`}</Text>
          </Button>
        )
        : <Text dimColor wrap="truncate-end" maxLines={1}>{note.text}</Text>
    const noteFull = note?.warn && expanded ? <Text key="note-full" color="warning" wrap="wrap">{note.text}</Text> : null

    // Minimized, collapsed or short of room: the mode and the graph's line only.
    const noRoom = e.props.isCollapsed || e.props.maxRows < Math.max(3, SPRITE ? rows(SPRITE) : 0)
    if (minimized || noRoom) {
      const line = (
        <Box flexDirection="row" gap={1} width={e.surface === 'terminal' ? e.props.bodyColumns : undefined}>
          {convert ? convertButton : <Text color={current === 'off' ? undefined : 'suggestion'} dimColor={current === 'off'}>● ruminator {current}</Text>}
          {!noRoom && <Button key="expand" plain label="Expand" onPress={() => setMinimized(false)} />}
          {note && <Text color={note.warn ? 'warning' : undefined} dimColor={!note.warn} wrap="truncate-end" maxLines={1}>{note.text}</Text>}
        </Box>
      )
      return below ? <Box flexDirection="column">{line}{below}</Box> : line
    }

    const alt = working ? 'Ruminator bull chewing' : 'Ruminator bull'
    // The terminal has no Svg: a Raster of half blocks there, the same pixels as an SVG everywhere else.
    // No bull when sprite.ts holds no drawing the band can show.
    const bull = !SPRITE || !grid
      ? null
      : e.surface === 'terminal'
        ? (() => {
          const { Raster } = $.ui.resolve(e)
          return <Raster key="bull" columns={SPRITE.width} rows={rows(SPRITE)} cells={raster(SPRITE, grid)} />
        })()
        : (() => {
          const { Svg } = $.ui.resolve(e)
          return <Svg key="bull" source={svg(SPRITE, grid)} alt={alt} width={SPRITE.width * 3} height={SPRITE.height * 3} />
        })()

    // The terminal counts cells: bound the row so a long graph line is cut, never wrapped.
    const width = e.surface === 'terminal' ? e.props.bodyColumns : undefined
    // Not a Ruminator repo yet: the bull and Convert, nothing else to choose from.
    const controls = convert
      ? (
        <Box flexDirection="column" flexShrink={1}>
          {convertButton}
          {noteLine}
          {noteFull}
        </Box>
      )
      : (
        <Box flexDirection="column" flexShrink={1}>
          <Box flexDirection="row" gap={1}>
            {LEVELS.map(l => (
              <Button key={`mode-${l}`} plain onPress={() => setLevel(l)}>
                {l === current ? <Text color="suggestion" bold>● {l}</Text> : <Text dimColor>{l}</Text>}
              </Button>
            ))}
            {noteLine}
          </Box>
          <Box flexDirection="row" gap={1}>
            {COMMANDS.map(([label, command]) => (
              <Button key={`cmd-${command}`} plain label={label} onPress={() => run(command)} />
            ))}
            <Button key="menu" plain label="⋯" onPress={toggleMenu} />
          </Box>
          {menu && (
            <Box flexDirection="row" gap={1}>
              {team
                ? <Text color="success">✓ Installed for team</Text>
                : <Button key="team" plain label="Install for team" onPress={() => run('team')} />}
              <Button key="minimize" plain label="Minimize" onPress={() => setMinimized(true)} />
            </Box>
          )}
          {noteFull}
        </Box>
      )
    const mine = (
      <Box flexDirection="row" alignItems="center" gap={2} width={width}>
        {bull}
        {controls}
      </Box>
    )
    return below ? <Box flexDirection="column">{mine}{below}</Box> : mine
  })
}
