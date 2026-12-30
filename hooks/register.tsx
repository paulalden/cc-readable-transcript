import type {
  Elements,
  EngineInterface,
  PluginOptions,
  Register,
  RenderElement,
  RenderSurface,
} from 'claude-code'

import { clockOf, repliesOf, spokenOf, voiceArgs, type Reply } from './replies'

// The colours, each set in the plugin's options; these are the defaults,
// from Nord. A colour is a hex code, a name such as "magenta", or
// ansi256(N). Under tmux, Claude Code draws with 256 colours unless
// CLAUDE_CODE_TMUX_TRUECOLOR is set, so a hex code becomes the nearest of
// them.
const DEFAULTS = {
  prose: '#c895bf',
  prompt: '#88c0d0',
  tool: '#616d85',
  // Tool calls and their output also get a line down the left, and a tint
  // behind them: 3% of Nord yellow over Nord's background, as faint a lift
  // as the theme's tint behind your messages.
  toolLine: '#ebcb8b',
  toolBackground: '#343942',
  spinner: '#ebcb8b',
  // Behind the spinner: the tool rows' tint, as it runs while they do.
  spinnerBackground: '#343942',
  // The line left when a turn ends: green, as the turn is done, and apart
  // from the yellow of tool rows.
  turnEnd: '#464f62',
  // Behind it: 3% of Nord green over Nord's background, as the tool rows'
  // tint is of Nord yellow.
  turnEndBackground: '#323842',
  done: '#a3be8c',
  error: '#bf616a',
  // The rule between a reply's sections, past its ├: Nord grey11, so it
  // parts them without competing with the frame.
  separator: '#464f62',
  // Behind a code block in a reply: Nord grey13, as behind your messages,
  // a step up from the background.
  codeBackground: '#333a47',
  // Behind the part of a reply /replies is reading aloud: Nord grey12, a
  // step above the row tints, so it shows where the voice is.
  spokenBackground: '#434c5e',
}

type Colours = typeof DEFAULTS

// Where Claude Code draws with 256 colours under tmux, the nearest of them to
// the default tints is a light grey. There, a tint left at its default is
// the grey Claude Code puts behind your messages instead.
const TINT_UNDER_TMUX = 'ansi256(237)'

// `seen` keeps the answer, so the spinner, drawn again and again, asks once.
async function tintFor(
  $: { env: { get: (name: string) => Promise<string | undefined> } },
  configured: string,
  standard: string,
  seen: { isRounded?: Promise<boolean> },
): Promise<string> {
  if (configured !== standard) {
    return configured
  }

  seen.isRounded ??= Promise.all([$.env.get('TMUX'), $.env.get('CLAUDE_CODE_TMUX_TRUECOLOR')]).then(
    ([tmux, exact]) => Boolean(tmux) && !exact,
    () => false,
  )

  return (await seen.isRounded) ? TINT_UNDER_TMUX : configured
}

const COLOUR = /^(#[0-9a-fA-F]{6}|#[0-9a-fA-F]{3}|[a-zA-Z]+|ansi256\(\d{1,3}\))$/

// A value that is not a colour falls back to the default, so a typo never
// leaves the transcript undrawn.
const colours = (options: PluginOptions): Colours => {
  const pick = (key: keyof Colours): string => {
    const value = options[key]

    return typeof value === 'string' && COLOUR.test(value.trim())
      ? value.trim()
      : DEFAULTS[key]
  }
  const keys = Object.keys(DEFAULTS) as (keyof Colours)[]

  return Object.fromEntries(keys.map(key => [key, pick(key)])) as Colours
}

// The tool rows' default tint off the terminal: Nord yellow, mostly clear, so
// it lifts the app's own background, light or dark, which no solid colour can.
const APP_TOOL_BACKGROUND = '#ebcb8b14'

// Off the terminal, ansi256(N) names nothing: which colour a slot holds is
// the terminal's own business. A colour set that way is its default there,
// and the tool rows' grey the app's own, so it reads on light and dark.
const appColours = (options: PluginOptions): Colours => {
  const chosen = colours(options)
  const keys = Object.keys(DEFAULTS) as (keyof Colours)[]
  const known = Object.fromEntries(
    keys.map(key => [key, chosen[key].startsWith('ansi256') ? DEFAULTS[key] : chosen[key]]),
  ) as Colours

  return {
    ...known,
    tool: known.tool === DEFAULTS.tool ? 'inactive' : known.tool,
    toolBackground:
      known.toolBackground === DEFAULTS.toolBackground ? APP_TOOL_BACKGROUND : known.toolBackground,
  }
}

// More rows than any one block draws, and more columns than any pane is
// wide; the extra is clipped. Thin lines throughout: a thick ▌ beside thin
// ones clashed.
const MAX_ROWS = 400
const MAX_COLUMNS = 400
// How long git may take to answer for the welcome.
const GIT_MS = 3_000
const BAR = Array(MAX_ROWS).fill('│').join('\n')
const FLOOR = '─'.repeat(MAX_COLUMNS)

// The blank row Claude Code's drawing of a message or the spinner opens
// with. The line down the left starts below it.
const OPENING_ROWS = 1

// Your own messages: typed here, or sent from the phone or web app.
const MINE = new Set(['composer', 'bridge'])
const MAX_COMMAND = 100
const MAX_RESULT_LINES = 3
const MAX_RESULT_WIDTH = 120

// The widest a reply is drawn, in columns, so its lines stay short in a wide
// pane; 0, unset or not a whole number, the pane's width.
const replyWidth = (options: PluginOptions): number => {
  const value = Number(options.replyWidth)

  return Number.isInteger(value) && value > 0 ? value : 0
}

// The band behind every other paragraph or bullet of a reply, so the eye
// finds the right line start; unset or not a colour, no bands.
const rowTint = (options: PluginOptions): string | undefined => {
  const value = options.rowTint

  return typeof value === 'string' && COLOUR.test(value.trim()) ? value.trim() : undefined
}

// What /replies reads aloud, part by part, in the order sectionsDrawn draws
// them: each heading, paragraph and bullet; code is skipped.
const spokenPartsOf = (text: string): string[] =>
  (sectionsOf(text) ?? [text.trim()]).flatMap(section =>
    blocksOf(section).flatMap(block =>
      block.kind === 'heading'
        ? [block.text]
        : block.kind === 'text'
          ? chunksOf(block.text).map(chunk => spokenOf(chunk.text))
          : [],
    ),
  )

// The /replies pane: its id, which is also the command's name, the rows it
// asks for above the prompt, and which reply it shows, counted back from
// the newest.
const REPLIES = 'replies'
const REPLIES_ROWS = 30
// The transcript is read from its end, as much as one read gives.
const MAX_READ = 4 * 1024 * 1024
const reading: { items: Reply[]; at: number } = { items: [], at: 0 }

// The session's replies, from its transcript: the last 4 MiB of it, as a
// long session's file is larger; the line cut at the start is skipped.
// A forked session has no transcript until its first turn ends, and a mod
// can't read the session it came from.
const NO_REPLIES = 'No replies yet: they show here once a turn ends.'

async function sessionReplies($: EngineInterface): Promise<Reply[]> {
  try {
    const { transcriptPath } = await $.session.info()
    const { size } = await $.fs.stat(transcriptPath)
    const offset = Math.max(size - MAX_READ, 0)
    const text = await $.fs.read(transcriptPath, { offset, length: MAX_READ })

    return repliesOf(typeof text === 'string' ? text : '')
  } catch {
    return []
  }
}

// The reply being read aloud, by its place in the pane, the part of it the
// voice is on, and how to stop it.
let speaking: { at: number; part: number; stop: () => void } | undefined
// The key of the part being read, which the pane scrolls to.
const SPOKEN_PART = 'spoken part'
let voice: Promise<string[]> | undefined

function speechStopped($: EngineInterface): void {
  speaking?.stop()
  speaking = undefined
  $.ui.invalidate('ui.render')
}

// s: reads the reply aloud with macOS `say`, in your Spoken Content voice,
// a heading, paragraph or bullet at a time, the pane tinting the one being
// read; s again, on the same reply, stops it.
function spoken($: EngineInterface, text: string, at: number): void {
  const wasThis = speaking?.at === at

  speechStopped($)

  if (wasThis) return

  let isStopped = false
  let saying: { return?: (value: never) => unknown } | undefined
  const mine = {
    at,
    part: 0,
    stop: () => {
      isStopped = true
      void saying?.return?.(undefined as never)
    },
  }

  speaking = mine

  void (async () => {
    voice ??= $.process
      .run(['defaults', 'export', 'com.apple.speech.voice.prefs', '-'])
      .then(found => (found.exitCode === 0 ? voiceArgs(found.stdout) : []), () => [])

    const args = await voice
    const parts = spokenPartsOf(text)

    try {
      for (let part = 0; part < parts.length && !isStopped; part += 1) {
        const words = parts[part] ?? ''

        if (words === '') continue

        mine.part = part
        $.ui.invalidate('ui.render')
        // The pane follows the voice: the part being read moves to its top,
        // once it is redrawn; scrolled straight away it finds the last part.
        void $.clock
          .sleep(100)
          .then(() =>
            speaking === mine && mine.part === part
              ? $.ui.scroll({ to: { key: SPOKEN_PART }, in: REPLIES, block: 'start' })
              : undefined,
          )
          .catch(() => undefined)

        const stream = $.process.spawn({ argv: ['say', ...args, '-f', '-'], input: words })

        saying = stream

        for await (const _ of stream) {
          if (isStopped) break
        }
      }
    } catch {
      // say missing or refused: nothing to read with.
    } finally {
      if (speaking === mine) speaking = undefined
      $.ui.invalidate('ui.render')
    }
  })()
}

// A timestamps plugin, where one is installed, prefixes a reply with a dim
// "[HH:MM:SS] " written as ANSI codes. Take it off the text and draw the time
// in the reply's bottom line instead.
// eslint-disable-next-line no-control-regex
const STAMP = /^\u001b\[2m(\[\d{2}:\d{2}:\d{2}\])\u001b\[0m ?/

// The module's own variables last until Claude Code exits, or until the
// mod's files change and it reloads. A turn's start sorts them out.
//
// Replies held back while they are written, by the id their chunks carry,
// each chunk in its place by index. A chunk is a promise: a fast reply's
// chunks are handled at once, each waiting on the hooks beneath, so they
// settle out of order. A reply leaves with its last chunk.
const held = new Map<string, Promise<string>[]>()

// Text found for a drawing of a reply with none, by the drawing's id, with
// the id of the reply it came from.
const recovered = new Map<string, { message: string; text: Promise<string> }>()

// Replies stopped with Esc, by the drawing's id: kept for good, so a reply
// drawn again keeps its text. One for each Esc.
const stopped = new Map<string, Promise<string>>()

const joined = (chunks: Promise<string>[]): Promise<string> =>
  Promise.all(Array.from(chunks, chunk => chunk ?? '')).then(parts =>
    parts.join(''),
  )

// The drawing refuses control characters other than tab and newline, so
// colour codes are removed whole, then any stray control byte.
const stripControl = (text: string): string =>
  text
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;:]*[A-Za-z]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')

// A reply's heavy separators: a line of = after a blank line, and the line
// of - under it if there is one. Not = under text, which is a heading's
// underline, nor anything in a code block.
const SEPARATOR = /^={3,}[ \t]*$/
const UNDERLINE = /^-{3,}[ \t]*$/
const FENCE = /^[ \t]*(```|~~~)/

// The reply's text cut at its separators, each part trimmed and none empty;
// undefined for a reply with none.
const sectionsOf = (text: string): string[] | undefined => {
  const lines = text.split('\n')
  const sections: string[][] = [[]]
  let isFenced = false
  let isCut = false

  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at] ?? ''

    if (FENCE.test(line)) isFenced = !isFenced

    if (!isFenced && SEPARATOR.test(line) && (lines[at - 1] ?? '').trim() === '') {
      if (UNDERLINE.test(lines[at + 1] ?? '')) at += 1

      sections.push([])
      isCut = true
      continue
    }

    sections[sections.length - 1]?.push(line)
  }

  return isCut
    ? sections.map(part => part.join('\n').trim()).filter(part => part !== '')
    : undefined
}

// A section's top-level code fences and headings apart from its other
// text, so the mod can draw them its own way: fences on the code tint, as
// Claude Code's own code block hook isn't asked for a section the mod
// draws; headings bold in the frame's colour. A fence closes on a line of
// its own marker, at least as long; one indented, as in a list, stays text.
// A heading is a line of # and a space, after a blank line, outside fences.
type Block =
  | { kind: 'text'; text: string }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'heading'; level: number; text: string }

const OPENING = /^(`{3,}|~{3,})(.*)$/
const HEADING = /^(#{1,6})[ \t]+(.+?)[ \t#]*$/

// A heading's words, its marks of emphasis and code taken out: it is drawn
// bold already.
const plainOf = (text: string): string => text.replace(/\*\*|__|`/g, '')

// Whether a reply has a heading the mod draws.
const hasHeading = (text: string): boolean =>
  blocksOf(text).some(block => block.kind === 'heading')

const blocksOf = (section: string): Block[] => {
  const blocks: Block[] = []
  const lines = section.split('\n')
  let text: string[] = []
  const flush = () => {
    const joined = text.join('\n').trim()

    if (joined !== '') blocks.push({ kind: 'text', text: joined })

    text = []
  }

  for (let at = 0; at < lines.length; at += 1) {
    const opening = OPENING.exec(lines[at] ?? '')
    const heading = HEADING.exec(lines[at] ?? '')

    if (!opening && heading && (text[text.length - 1] ?? '').trim() === '') {
      flush()
      blocks.push({ kind: 'heading', level: heading[1]?.length ?? 1, text: plainOf(heading[2] ?? '') })
      continue
    }

    if (!opening) {
      text.push(lines[at] ?? '')
      continue
    }

    const marker = opening[1] ?? '```'
    const closing = new RegExp(`^${marker[0] === '`' ? '`' : '~'}{${marker.length},}[ \\t]*$`)
    let end = at + 1

    while (end < lines.length && !closing.test(lines[end] ?? '')) end += 1

    flush()
    blocks.push({
      kind: 'code',
      language: (opening[2] ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '',
      text: lines.slice(at, end + 1).join('\n'),
    })
    at = end
  }

  flush()

  return blocks
}

// A text block cut into its paragraphs and top-level list items, each with
// whether a blank line came before it. An indented line stays with the
// chunk above it, so a nested item or a list item's own code stays with
// its parent; a line that is neither starts nothing new.
type Chunk = { text: string; gap: boolean }

const ITEM = /^([-*+]|\d{1,9}[.)])[ \t]+/

const chunksOf = (text: string): Chunk[] => {
  const chunks: { lines: string[]; gap: boolean }[] = []
  let isBlank = false

  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      isBlank = true
      continue
    }

    const last = chunks[chunks.length - 1]

    if (last && /^[ \t]/.test(line)) {
      if (isBlank) last.lines.push('')
      last.lines.push(line)
    } else if (last && !isBlank && !ITEM.test(line)) {
      last.lines.push(line)
    } else {
      chunks.push({ lines: [line], gap: isBlank })
    }

    isBlank = false
  }

  return chunks.map(chunk => ({ text: chunk.lines.join('\n'), gap: chunk.gap }))
}

// A glyph before each tool row, by the kind of tool, so a column of rows
// reads at a glance: one cell each, none an emoji.
const ICONS: Readonly<Record<string, string>> = {
  Bash: '$',
  BashOutput: '$',
  KillShell: '$',
  Read: '◆',
  Glob: '◆',
  Grep: '◆',
  LS: '◆',
  Edit: '✎',
  Write: '✎',
  MultiEdit: '✎',
  NotebookEdit: '✎',
  WebFetch: '⇣',
  WebSearch: '⇣',
  Agent: '◇',
  Task: '◇',
  Skill: '✦',
}

const iconOf = (tool: string): string => ICONS[tool] ?? '›'

// The welcome's repository line: its branch, whether it has changes not
// yet committed, and its last commit. Asked once a folder.
type Repository = { branch: string; isDirty: boolean; last: string }

async function repositoryOf(
  $: EngineInterface,
  folder: string,
  asked: Map<string, Promise<Repository | undefined>>,
): Promise<Repository | undefined> {
  const known = asked.get(folder)

  if (known !== undefined) return known

  const git = (argv: string[]) =>
    $.process
      .run(['git', '-C', folder, ...argv], { timeoutMs: GIT_MS })
      .then(ran => (ran.exitCode === 0 ? ran.stdout.trim() : undefined), () => undefined)
  const found = (async () => {
    const branch = await git(['rev-parse', '--abbrev-ref', 'HEAD'])

    if (branch === undefined) return undefined

    const changes = await git(['status', '--porcelain', '--untracked-files=no'])
    const last = (await git(['log', '-1', '--format=%h %s'])) ?? ''

    return { branch, isDirty: (changes ?? '') !== '', last }
  })()

  asked.set(folder, found)

  return found
}

// A plan's heavy separators as thin rules. Claude Code shows a plan for
// approval from its file, in a dialog no mod draws, so the file gets them
// as lines of ─, as long as the line of = was; the same rules as a reply's
// separators. Run on an edit's old text too, so it matches the file.
const PLAN_FILE = /\/\.claude\/plans\/[^/]+\.md$/

const ruled = (text: string): string => {
  const lines = text.split('\n')
  const out: string[] = []
  let isFenced = false

  for (let at = 0; at < lines.length; at += 1) {
    const line = lines[at] ?? ''

    if (FENCE.test(line)) isFenced = !isFenced

    if (!isFenced && SEPARATOR.test(line) && (out[out.length - 1] ?? '').trim() === '') {
      if (UNDERLINE.test(lines[at + 1] ?? '')) at += 1

      out.push('─'.repeat(line.trim().length))
      continue
    }

    out.push(line)
  }

  return out.join('\n')
}

// A reply stopped with Esc gets no last chunk, so Claude Code draws it with
// empty text: use what was held back. One reply is written at a time, so it
// is the one held last. Kept as a promise at once, so a second drawing of
// the same reply finds it. Read, not taken: Claude Code also draws a reply
// with empty text just before its last chunk, which must still find them.
const recover = (requestId: string): Promise<string> => {
  const kept = stopped.get(requestId) ?? recovered.get(requestId)?.text

  if (kept !== undefined) {
    return kept
  }

  const message = [...held.keys()].pop()

  if (message === undefined) {
    return Promise.resolve('')
  }

  const text = joined(held.get(message) ?? [])
  recovered.set(requestId, { message, text })

  return text
}

const oneLine = (value: unknown, max: number): string => {
  const raw = typeof value === 'string' ? value : (JSON.stringify(value) ?? '')
  const flat = stripControl(raw).replace(/\s+/g, ' ').trim()

  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat
}

const summary = (input: unknown): string => {
  const fields = (input ?? {}) as Record<string, unknown>
  const main =
    fields.command ??
    fields.file_path ??
    fields.pattern ??
    fields.path ??
    fields.url ??
    fields.description ??
    input

  return oneLine(main, MAX_COMMAND)
}

const bashLines = (output: unknown): string[] | null => {
  const result = output as { stdout?: unknown; stderr?: unknown } | null

  if (!result || typeof result.stdout !== 'string') {
    return null
  }

  const stderr = typeof result.stderr === 'string' ? result.stderr : ''

  return `${result.stdout}\n${stderr}`
    .split('\n')
    .map(line => line.trimEnd())
    .filter(Boolean)
}

// All of a Bash call's output, for ctrl+o: blank lines kept between lines,
// none at the ends; tabs as spaces, which the terminal's layout can measure.
const bashAll = (output: unknown): string | null => {
  const result = output as { stdout?: unknown; stderr?: unknown } | null

  if (!result || typeof result.stdout !== 'string') {
    return null
  }

  const stderr = typeof result.stderr === 'string' ? result.stderr : ''
  const text = [result.stdout, stderr]
    .map(part =>
      part
        .split('\n')
        .map(line => line.trimEnd().replace(/\t/g, '    '))
        .join('\n')
        .replace(/^\n+|\n+$/g, ''),
    )
    .filter(part => part !== '')
    .join('\n')

  return text === '' ? null : text
}

type Ui = Elements[RenderSurface]

// The line down the left: a column of glyphs pinned to the top and bottom
// of the Box it is placed in, so every line gets one; the rows past its
// height are clipped. Placed after what Claude Code drew, so it paints over
// the ⏺, ❯ or ✽ in the first column. It starts below the blank row a
// drawing opens with, or at the top of one that has none.
const edge = (
  { Box, Text }: Ui,
  color: string,
  top = OPENING_ROWS,
  background?: string,
) => (
  <Box
    position="absolute"
    top={top}
    bottom={0}
    left={0}
    width={1}
    overflow="hidden"
  >
    <Text color={color} backgroundColor={background}>
      {BAR}
    </Text>
  </Box>
)

// The line along the bottom, clipped at the pane's edge.
const floor = ({ Box, Text }: Ui, color: string) => (
  <Box height={1} overflow="hidden">
    <Text color={color}>╰{FLOOR}</Text>
  </Box>
)

// Claude Code's own drawing takes the tint of the Box it is in, the blank
// row it opens with too. A row of spaces drawn over that row, from outside
// the tint, clears it. Placed last in the Box the tinted one is in.
const untintOpening = ({ Box, Text }: Ui) => (
  <Box
    position="absolute"
    top={0}
    left={0}
    right={0}
    height={OPENING_ROWS}
    overflow="hidden"
  >
    <Text>{' '.repeat(MAX_COLUMNS)}</Text>
  </Box>
)

// Claude Code's own drawing of a tool row or its output, with the tool's
// line down the left from `top`, the rows it opens with, and on the tint
// when one is given. Then a drawing that opens with a blank row keeps it
// clear, and the tint is full width: Claude Code sizes some drawings to
// their text, and a Box holding its drawing may not set a width, so a row
// of spaces with no height widens it to the pane.
const toolRows = (
  ui: Ui,
  drawn: RenderElement,
  line: string,
  top: number,
  tint?: string,
) => {
  const { Box, Text } = ui

  return (
    <Box flexDirection="column">
      <Box flexDirection="column">
        <Box flexDirection="column" backgroundColor={tint}>
          {drawn}
        </Box>
        {edge(ui, line, top)}
      </Box>
      {tint ? (
        <Box height={0} overflow="hidden">
          <Text>{' '.repeat(MAX_COLUMNS)}</Text>
        </Box>
      ) : null}
      {tint && top > 0 ? untintOpening(ui) : null}
    </Box>
  )
}

// The columns a reply's time takes at the right of its bottom line there:
// the end of the line and a space either side, 3, and the time, 6.65 in
// figures of one width, so the space on its left is always that on its right.
const APP_TIME = 9.65

// Off the terminal, in the desktop app say: text is proportional and its
// lines have no fixed height, so a line drawn in characters breaks up and a
// drawing pulled up over the row above loses its first line. The line down
// the left is a thin filled Box beside the text instead, on a tint when one is
// given.
const appFramed = ({ Box }: Ui, drawn: RenderElement, color: string, tint?: string): RenderElement => (
  <Box flexDirection="column" paddingLeft={1} backgroundColor={tint}>
    {drawn}
    <Box position="absolute" top={0} bottom={0} left={0} width={0.15} backgroundColor={color} />
  </Box>
)

// A reply there: the terminal's frame, one thin line down the left, round the
// corner and along the bottom, level with the time at its right end. A Box
// has a border on all four sides or none, so this one is larger than the Box
// it is clipped by, which hides its top and right.
const appReply = ({ Box, Text }: Ui, drawn: RenderElement, color: string, time?: string): RenderElement => (
  <Box flexDirection="column">
    <Box flexDirection="column" paddingLeft={1}>
      {drawn}
    </Box>
    <Box flexDirection="row" justifyContent="flex-end" minHeight={1} paddingRight={2}>
      {time ? <Text dimColor tabular>{time}</Text> : null}
    </Box>
    <Box position="absolute" top={0} bottom={0} left={0} right={time ? APP_TIME : 0} overflow="hidden">
      <Box position="absolute" top={-1} bottom={0.5} left={0} right={-2} borderStyle="round" borderColor={color} />
    </Box>
    {time ? (
      <Box position="absolute" bottom={0.5} right={0} width={1} height={0.05} backgroundColor={color} />
    ) : null}
  </Box>
)

export const register: Register = (on, options) => {
  const {
    prose: PROSE,
    prompt: PROMPT,
    tool: TOOL,
    toolLine: TOOL_LINE,
    toolBackground: TOOL_BACKGROUND,
    spinner: SPINNER,
    spinnerBackground: SPINNER_BACKGROUND,
    turnEnd: TURN_END,
    turnEndBackground: TURN_END_BACKGROUND,
    done: DONE,
    error: ERROR,
    separator: SEPARATOR_LINE,
    codeBackground: CODE_BACKGROUND,
    spokenBackground: SPOKEN_BACKGROUND,
  } = colours(options)
  const APP = appColours(options)
  const REPLY_WIDTH = replyWidth(options)
  const ROW_TINT = rowTint(options)

  // Whether Claude Code is drawing under tmux, once asked.
  const seen: { isRounded?: Promise<boolean> } = {}
  // Each folder's repository, for the welcome, once asked.
  const repositories = new Map<string, Promise<Repository | undefined>>()

  // While a reply is written, Claude Code draws it its own way, with a ⏺ and
  // no lines, and hands it to the hook below only once it is complete, so it
  // jumped. Hold every chunk back and show the whole reply with the last
  // one, so it is drawn once. Beneath this, a timestamps plugin may put the
  // time on the first chunk.
  on('classic.MessageDisplay', async ($, e, next) => {
    const chunks = held.get(e.message_id) ?? []
    held.set(e.message_id, chunks)
    // Placed before the first await, so the last chunk finds every one.
    const pending = next(e)
    chunks[e.index] = pending.then(
      result => result.displayContent ?? e.delta,
      () => e.delta,
    )
    // The reply leaves with its last chunk, even when a hook beneath fails.
    const result = await pending.finally(() => {
      if (e.final) {
        held.delete(e.message_id)
      }
    })

    if (!e.final) {
      return { ...result, displayContent: '' }
    }

    return { ...result, displayContent: await joined(chunks) }
  })

  // Between turns, no reply is being written. A reply still held got no
  // last chunk, as it was stopped with Esc: keep the text found for its
  // drawing. Drop the rest, so a reply stopped before any text is never
  // drawn with an old one's.
  on('turn.start', ($, e, next) => {
    if (e.agentId === undefined) {
      for (const [requestId, { message, text }] of recovered) {
        if (held.has(message)) {
          stopped.set(requestId, text)
        }
      }

      recovered.clear()
      held.clear()
    }

    return next(e)
  })

  // Claude's own words: the engine's own drawing, so the theme's colours
  // apply, with a line down the left and one along the bottom carrying the
  // time at its right end. No top line: whatever is above, such as your
  // message's bottom line, closes it off.
  // A plan file as Claude writes or edits it: its separators as rules,
  // which the approval dialog shows as written.
  on('tool.call', { tool: ['Write', 'Edit'] }, async ($, e, next) => {
    if (!PLAN_FILE.test(e.file_path)) return next(e)

    if (e.tool === 'Write') return next({ ...e, content: ruled(e.content) })

    return next({ ...e, old_string: ruled(e.old_string), new_string: ruled(e.new_string) })
  })

  // A reply's sections as the mod draws them: a line down the left, a faint
  // rule between sections, headings bold, code on its tint, and with row
  // tints, every other paragraph or bullet on the band. The transcript and
  // the /replies pane both draw replies this way.
  //
  // While /replies reads a reply aloud, `spoken` names the part being read,
  // counted as spokenPartsOf counts them, and its tint.
  const sectionsDrawn = (
    ui: Ui,
    sections: string[],
    codeTint: string,
    spoken?: { part: number; tint: string },
  ): RenderElement => {
    const { Box, Text, Markdown } = ui
    // The parts, counted in drawing order: each heading, paragraph and bullet.
    let part = -1
    const isSpoken = () => {
      part += 1

      return spoken?.part === part
    }

    return (
      <Box flexDirection="column">
        {edge(ui, PROSE, 0)}
        {sections.map((section, at) => (
          <Box key={`section ${at}`} flexDirection="column">
            {/* The ├ in the frame's colour; the line past it quieter, in a
                Box of its own, so it is clipped at the pane's edge. */}
            {at === 0 ? null : (
              <Box flexDirection="row" height={1} marginY={1}>
                <Box flexShrink={0}>
                  <Text color={PROSE}>├</Text>
                </Box>
                <Box width={0} flexGrow={1} height={1} overflow="hidden">
                  <Text color={SEPARATOR_LINE}>{FLOOR}</Text>
                </Box>
              </Box>
            )}
            <Box flexDirection="column" paddingLeft={2}>
              {blocksOf(section).map((block, index) =>
                block.kind === 'heading' ? (
                  // Top two levels in the frame's colour; the rest bold in
                  // the text's own.
                  (() => {
                    const tint = isSpoken() ? spoken?.tint : undefined

                    return (
                      <Box key={tint === undefined ? `block ${index}` : SPOKEN_PART} marginTop={index === 0 ? 0 : 1} backgroundColor={tint}>
                        <Text bold color={block.level <= 2 ? PROSE : undefined} backgroundColor={tint} wrap="wrap">
                          {block.text}
                        </Text>
                      </Box>
                    )
                  })()
                ) : block.kind === 'text' && (ROW_TINT !== undefined || spoken !== undefined) ? (
                  // Every other paragraph or bullet on the band, the gap
                  // between paragraphs left bare.
                  <Box key={`block ${index}`} flexDirection="column" marginTop={index === 0 ? 0 : 1}>
                    {chunksOf(block.text).map((chunk, at) => {
                      const isRead = isSpoken()

                      return (
                        <Box
                          key={isRead ? SPOKEN_PART : `chunk ${at}`}
                          marginTop={at > 0 && chunk.gap ? 1 : 0}
                          backgroundColor={isRead ? spoken?.tint : at % 2 === 1 ? ROW_TINT : undefined}
                        >
                          <Markdown text={chunk.text} />
                        </Box>
                      )
                    })}
                  </Box>
                ) : block.kind === 'text' ? (
                  <Box key={`block ${index}`} marginTop={index === 0 ? 0 : 1}>
                    <Markdown text={block.text} />
                  </Box>
                ) : (
                  <Box
                    key={`block ${index}`}
                    flexDirection="column"
                    marginTop={index === 0 ? 0 : 1}
                    backgroundColor={codeTint}
                  >
                    {block.language === '' ? null : (
                      <Box flexDirection="row" justifyContent="flex-end" height={1}>
                        <Text color={TOOL} backgroundColor={codeTint}>
                          {block.language}{' '}
                        </Text>
                      </Box>
                    )}
                    <Markdown text={block.text} />
                  </Box>
                ),
              )}
            </Box>
          </Box>
        ))}
      </Box>
    )
  }

  // The /replies pane's text off the terminal, the part being read aloud, if
  // any, on a tint: counted as spokenPartsOf counts them.
  const appSections = (ui: Ui, sections: string[], spokenPart?: number): RenderElement => {
    const { Box, Text, Markdown } = ui
    let part = -1
    const tint = () => {
      part += 1

      return part === spokenPart ? 'promptBorder' : undefined
    }

    return appFramed(
      ui,
      <Box flexDirection="column" gap={1}>
        {sections.flatMap((section, at) =>
          blocksOf(section).map((block, index) => (
            <Box key={`${at} ${index}`} flexDirection="column">
              {block.kind === 'heading' ? (
                <Box backgroundColor={tint()}>
                  <Text bold color={block.level <= 2 ? APP.prose : undefined}>
                    {block.text}
                  </Text>
                </Box>
              ) : block.kind === 'text' && spokenPart !== undefined ? (
                chunksOf(block.text).map((chunk, i) => (
                  <Box key={String(i)} marginTop={i > 0 && chunk.gap ? 1 : 0} backgroundColor={tint()}>
                    <Markdown text={chunk.text} />
                  </Box>
                ))
              ) : (
                <Markdown text={block.text} />
              )}
            </Box>
          )),
        )}
      </Box>,
      APP.prose,
    )
  }

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Markdown } = ui

    if (e.props.isSummary && e.surface !== 'terminal') {
      return appFramed(ui, await next(e), APP.prose)
    }

    // The text Claude wrote between tool calls, collapsed to one row: the
    // line alone, over its ⏺, with no bottom line.
    if (e.props.isSummary) {
      const drawn = await next(e)

      return (
        <Box flexDirection="column" marginTop={-OPENING_ROWS}>
          {drawn}
          {edge(ui, PROSE)}
        </Box>
      )
    }

    const text = e.props.text || (await recover(e.requestId))
    const stamp = STAMP.exec(text)
    // A rewritten text may hold no control characters.
    const body = stripControl(stamp ? text.slice(stamp[0].length) : text)
    const time = stamp?.[1]?.slice(1, -1)

    if (e.surface !== 'terminal') {
      return appReply(ui, await next({ ...e, props: { ...e.props, text: body } }), APP.prose, time)
    }

    // The whole reply, frame and bottom line too, no wider than the option
    // says; in a narrower pane, the pane's width.
    const columns = e.viewport?.columns
    const width =
      REPLY_WIDTH > 0 && columns !== undefined && columns > REPLY_WIDTH ? REPLY_WIDTH : undefined
    // Replies with separators or headings are drawn by the mod; with row
    // tints on, or a width to keep to, as Claude Code refuses its own
    // drawing under a Box given a width, every reply with text; any other
    // as Claude Code draws it.
    const isMine = ROW_TINT !== undefined || width !== undefined
    const sections =
      sectionsOf(body) ?? (hasHeading(body) || (isMine && body.trim() !== '') ? [body.trim()] : undefined)
    const codeTint = await tintFor($, CODE_BACKGROUND, DEFAULTS.codeBackground, seen)

    // With separators: each section drawn as Claude Code draws a reply's
    // text, and a faint rule across the frame between them, joined to the
    // line down the left. The line goes first, so the rule paints its ├
    // over it.
    const framed =
      sections === undefined ? (
        // Pulled up over the blank row the engine's drawing opens with, so
        // the text starts on the row after whatever is above it.
        <Box flexDirection="column" marginTop={-OPENING_ROWS}>
          {await next({ ...e, props: { ...e.props, text: body } })}
          {edge(ui, PROSE)}
        </Box>
      ) : (
        sectionsDrawn(ui, sections, codeTint)
      )

    return (
      <Box flexDirection="column" width={sections === undefined ? undefined : width}>
        {framed}
        {/* The line fills what the time leaves: in a Box of its own, so it
            breaks at that Box's end rather than moving below, and is
            clipped. The time's Box keeps its width. */}
        <Box flexDirection="row" height={1}>
          <Box width={0} flexGrow={1} height={1} overflow="hidden">
            <Text color={PROSE}>╰{FLOOR}</Text>
          </Box>
          {time ? (
            <Box flexShrink={0} marginX={1}>
              <Text dimColor>{time}</Text>
            </Box>
          ) : null}
          {time ? (
            <Box flexShrink={0}>
              <Text color={PROSE}>─</Text>
            </Box>
          ) : null}
        </Box>
      </Box>
    )
  })

  // Your own messages: a line down the left and along the bottom, so they
  // stand out from Claude's replies.
  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    // An app sets your messages apart itself.
    if (e.surface !== 'terminal') return next(e)

    const ui = $.ui.resolve(e)
    const { Box, Text, Markdown } = ui
    const from = e.props.from

    // A message from another agent, a teammate or another session, in full
    // under ctrl+o: its markdown drawn as Claude's replies are, under the
    // line naming who sent it, with the tool rows' grey line down the left
    // in place of the ›. A teammate block of several senders has no one
    // name, and stays as Claude Code draws it.
    if (
      from !== undefined &&
      e.props.isExpanded &&
      !MINE.has(e.props.origin.kind)
    ) {
      return (
        <Box flexDirection="column" marginTop={OPENING_ROWS} marginBottom={1}>
          <Text dimColor>› Message from {from.name}</Text>
          <Box flexDirection="column" paddingLeft={2}>
            <Markdown text={stripControl(e.props.text)} />
          </Box>
          {edge(ui, TOOL, 0)}
        </Box>
      )
    }

    const drawn = await next(e)

    // Anything else: as the engine draws it, with a blank row after, as a
    // reply starts on the row after whatever is above it.
    if (!MINE.has(e.props.origin.kind)) {
      // A background task's notification: a line in place of its dot, green
      // when the task finished, red when it failed or was stopped.
      const status = e.props.task?.status
      const mark = status === 'completed' ? DONE : status ? ERROR : null

      return (
        <Box flexDirection="column" marginBottom={1}>
          {drawn}
          {mark ? edge(ui, mark) : null}
        </Box>
      )
    }

    // The line down the left replaces the engine's ❯.
    return (
      <Box flexDirection="column">
        <Box flexDirection="column">
          {drawn}
          {edge(ui, PROMPT)}
        </Box>
        {floor(ui, PROMPT)}
      </Box>
    )
  })

  // The line that animates while a turn runs ("Mustering… (12s)"), in
  // yellow, and the one left in its place when the turn ends ("Worked for
  // 12s"), in green: framed like your messages, the line painting over
  // their ✽.
  //
  // Each sits on a tint, its line down the left too: the spinner on the tool
  // rows' yellow one, the line left when a turn ends on a green one. The
  // bottom line sits below the tint, as under your messages.
  on(
    'ui.render',
    { component: ['Spinner', 'TurnDuration'] },
    async ($, e, next) => {
      if (e.surface !== 'terminal') {
        return next(e)
      }

      const ui = $.ui.resolve(e)
      const { Box } = ui
      const drawn = await next(e)
      const ended = e.component === 'TurnDuration'
      const color = ended ? TURN_END : SPINNER
      const background = await tintFor(
        $,
        ended ? TURN_END_BACKGROUND : SPINNER_BACKGROUND,
        ended ? DEFAULTS.turnEndBackground : DEFAULTS.spinnerBackground,
        seen,
      )

      return (
        <Box flexDirection="column">
          <Box flexDirection="column" backgroundColor={background}>
            {drawn}
            {edge(ui, color, OPENING_ROWS, background)}
          </Box>
          {floor(ui, color)}
          {untintOpening(ui)}
        </Box>
      )
    },
  )

  // Tool calls: one quiet grey line, 2 columns in where the engine's ⏺ was,
  // in line with grouped rows ("Read 2 files") and reply text, on the tint,
  // with the line down the left. ctrl+o shows Claude Code's full row, its
  // output too for a call from a group, on the tint, the line painting over
  // the ⏺ below the blank row it opens with.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const ui = $.ui.resolve(e)
    const { tool, isRunning, isErrored, isInterrupted } = e.props
    const color = isErrored || isInterrupted ? ERROR : TOOL
    const suffix = isRunning ? ' …' : isInterrupted ? ' (interrupted)' : ''
    const command = (e.props.input as { command?: unknown } | undefined)?.command

    if (e.surface !== 'terminal') {
      if (e.props.isExpanded) return next(e)

      const { Text } = ui

      return appFramed(
        ui,
        <Text color={isErrored || isInterrupted ? APP.error : APP.tool} wrap="truncate-end">
          {iconOf(tool)} {tool}({summary(e.props.input)}){suffix}
        </Text>,
        APP.toolLine,
        APP.toolBackground,
      )
    }

    // ctrl+o on a Bash call: the whole command, in the same grey as its
    // output, below the blank row Claude Code's own row opens with.
    if (e.props.isExpanded && tool === 'Bash' && typeof command === 'string') {
      const tint = await tintFor($, TOOL_BACKGROUND, DEFAULTS.toolBackground, seen)
      const { Box, Text } = ui

      return (
        <Box flexDirection="column">
          <Box height={OPENING_ROWS} />
          <Box flexDirection="column">
            <Box paddingLeft={2} backgroundColor={tint}>
              <Text color={color} backgroundColor={tint}>
                {iconOf(tool)} {tool}({command.replace(/\t/g, '    ')}){suffix}
              </Text>
            </Box>
            {edge(ui, TOOL_LINE, 0)}
          </Box>
        </Box>
      )
    }

    if (e.props.isExpanded) {
      const drawn = await next(e)
      const tint = await tintFor($, TOOL_BACKGROUND, DEFAULTS.toolBackground, seen)

      return toolRows(ui, drawn, TOOL_LINE, OPENING_ROWS, tint)
    }

    const tint = await tintFor($, TOOL_BACKGROUND, DEFAULTS.toolBackground, seen)
    const { Box, Text } = ui

    // The Text carries the tint too: a Box's tint fills only the cells nothing
    // is drawn in.
    return (
      <Box flexDirection="column">
        <Box paddingLeft={2} backgroundColor={tint}>
          <Text color={color} backgroundColor={tint}>
            {iconOf(tool)} {tool}({summary(e.props.input)}){suffix}
          </Text>
        </Box>
        {edge(ui, TOOL_LINE, 0)}
      </Box>
    )
  })

  // A code block in a reply, once closed: on its own tint, its language at
  // the right of a row above it. Open, as it streams, as Claude Code draws
  // it.
  on('ui.render', { component: 'CodeBlock' }, async ($, e, next) => {
    const drawn = await next(e)

    if (!e.props.isClosed || e.surface !== 'terminal') return drawn

    const { Box, Text } = $.ui.resolve(e)
    const tint = await tintFor($, CODE_BACKGROUND, DEFAULTS.codeBackground, seen)

    return (
      <Box flexDirection="column" backgroundColor={tint}>
        {e.props.language === '' ? null : (
          <Box flexDirection="row" justifyContent="flex-end" height={1}>
            <Text color={TOOL} backgroundColor={tint}>
              {e.props.language}{' '}
            </Text>
          </Box>
        )}
        {drawn}
      </Box>
    )
  })

  // A question Claude asks: a line above the dialog in the frame's colour,
  // as a reply's, naming it. Claude Code draws the dialog; a mod draws only
  // above it.
  on('ui.render', { component: 'AskUserQuestion' }, async ($, e, next) => {
    const drawn = await next(e)

    if (e.surface !== 'terminal') return drawn

    const { Box, Text } = $.ui.resolve(e)
    const count = e.props.questions.length

    return (
      <Box flexDirection="column">
        <Box flexDirection="row">
          <Text color={PROSE}>│ </Text>
          <Text bold color={PROSE}>
            {count > 1 ? `${count} questions` : 'Question'}
          </Text>
        </Box>
        {drawn}
      </Box>
    )
  })

  // The dim lines under the welcome: quiet grey, after a ›.
  on('ui.render', { component: 'InfoNotice' }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)

    const { Text } = $.ui.resolve(e)
    const command = e.props.command === null ? '' : ` ${e.props.command}`

    return (
      <Text color={TOOL} wrap="wrap">
        › {e.props.text}
        {command}
      </Text>
    )
  })

  // The welcome, framed as a reply is: what runs, where, and the
  // repository's branch, its state and last commit. None of the folder's
  // where the logo hides it, and no git for a copy of the header.
  on('ui.render', { component: 'Welcome' }, async ($, e, next) => {
    if (e.surface !== 'terminal') return next(e)

    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const { version, model, plan, cwd, agent, isLive } = e.props
    const home = (await $.env.get('HOME').catch(() => undefined)) ?? ''
    const folder = cwd.startsWith('~') && home !== '' ? `${home}${cwd.slice(1)}` : cwd
    const repository = isLive && folder !== '' ? await repositoryOf($, folder, repositories) : undefined

    return (
      <Box flexDirection="column" marginY={1}>
        <Box flexDirection="column" paddingLeft={2}>
          <Box flexDirection="row">
            <Text bold color={PROSE}>
              Claude Code
            </Text>
            <Text color={TOOL}> v{version}</Text>
          </Box>
          <Text color={TOOL}>
            {model} · {plan}
            {agent === null ? '' : ` · ${agent}`}
          </Text>
          {cwd === '' ? null : <Text>{cwd}</Text>}
          {repository === undefined ? null : (
            <Box flexDirection="row">
              <Text color={repository.isDirty ? SPINNER : DONE}>
                {repository.isDirty ? '●' : '✔'} {repository.branch}
              </Text>
              <Text color={TOOL} wrap="truncate-end">
                {repository.last === '' ? '' : ` · ${repository.last}`}
              </Text>
            </Box>
          )}
        </Box>
        {edge(ui, PROSE, 0)}
        {floor(ui, PROSE)}
      </Box>
    )
  })

  // Tool output, with a blank row after it, as a reply starts on the row
  // after whatever is above it, and the tool's line down the left, on the
  // tint. Bash output: the first few lines in grey; ctrl+o shows it all,
  // in the same grey, so a long output stays quiet. Other tools: Claude
  // Code's own drawing, on the tint in the terminal.
  on('ui.render', { component: 'ToolResult' }, async ($, e, next) => {
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const isBash = e.props.tool === 'Bash'

    if (e.surface !== 'terminal') {
      const output = isBash && !e.props.isExpanded ? bashLines(e.props.output) : null

      if (output === null) return appFramed(ui, await next(e), APP.toolLine, APP.toolBackground)

      const more = output.length - MAX_RESULT_LINES

      return appFramed(
        ui,
        <Box mono flexDirection="column">
          {output.slice(0, MAX_RESULT_LINES).map((line, i) => (
            <Text key={String(i)} color={APP.tool} wrap="truncate-end">
              {oneLine(line, MAX_RESULT_WIDTH)}
            </Text>
          ))}
          {more > 0 ? <Text color={APP.tool}>{`… +${more} lines`}</Text> : null}
        </Box>,
        APP.toolLine,
        APP.toolBackground,
      )
    }

    const all = isBash && e.props.isExpanded ? bashAll(e.props.output) : null

    if (all !== null) {
      const tint = await tintFor($, TOOL_BACKGROUND, DEFAULTS.toolBackground, seen)

      return (
        <Box flexDirection="column" marginBottom={1}>
          <Box flexDirection="column">
            <Box flexDirection="column" paddingLeft={4} backgroundColor={tint}>
              <Text color={TOOL} backgroundColor={tint}>
                {all}
              </Text>
            </Box>
            {edge(ui, TOOL_LINE, 0)}
          </Box>
        </Box>
      )
    }

    const lines = isBash && !e.props.isExpanded ? bashLines(e.props.output) : null

    if (lines === null) {
      const drawn = await next(e)
      const tint = await tintFor($, TOOL_BACKGROUND, DEFAULTS.toolBackground, seen)

      return (
        <Box flexDirection="column" marginBottom={1}>
          {toolRows(ui, drawn, TOOL_LINE, 0, tint)}
        </Box>
      )
    }

    const shown = lines.slice(0, MAX_RESULT_LINES)
    const hidden = lines.length - shown.length
    const tint = await tintFor($, TOOL_BACKGROUND, DEFAULTS.toolBackground, seen)
    const row = (key: string, text: string) => (
      <Text key={key} color={TOOL} backgroundColor={tint}>
        {text}
      </Text>
    )

    return (
      <Box flexDirection="column" marginBottom={1}>
        <Box flexDirection="column">
          <Box
            flexDirection="column"
            paddingLeft={4}
            backgroundColor={tint}
          >
            {shown.map((line, i) =>
              row(String(i), oneLine(line, MAX_RESULT_WIDTH)),
            )}
            {hidden > 0 ? row('more', `… +${hidden} lines`) : null}
          </Box>
          {edge(ui, TOOL_LINE, 0)}
        </Box>
      </Box>
    )
  })

  // Reads, searches and listings in a row, drawn as one line ("Read 2
  // files"): the same blank row after, and the tool's line from below the
  // blank row Claude Code's drawing opens with, on the tint in the
  // terminal. Expanded, each call is its own ToolUse row, styled above.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    if (e.props.isExpanded || e.surface !== 'terminal') {
      return next(e)
    }

    const ui = $.ui.resolve(e)
    const { Box } = ui
    const drawn = await next(e)
    const tint = await tintFor($, TOOL_BACKGROUND, DEFAULTS.toolBackground, seen)

    return (
      <Box flexDirection="column" marginBottom={1}>
        {toolRows(ui, drawn, TOOL_LINE, OPENING_ROWS, tint)}
      </Box>
    )
  })

  // /replies: Claude's replies and plans one at a time, newest first, in a
  // pane drawn as the transcript draws them, so they can be read, or heard,
  // away from the tool rows. j and k step through them; s reads one aloud
  // on macOS, in the voice set in System Settings; the arrows scroll.
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: REPLIES,
      description: "Read Claude's replies one at a time, newest first, in a pane",
    })

    return next(e)
  })

  on('command.run', { command: REPLIES }, async $ => {
    reading.items = await sessionReplies($)
    reading.at = 0
    await $.ui.open({ id: REPLIES, title: 'Replies', rows: REPLIES_ROWS, focus: true })

    return {
      text: reading.items.length === 0 ? NO_REPLIES : 'Replies: j older, k newer, s speaks, Esc back.',
    }
  })

  // A turn's end: its reply joins the list, and the newest shows if you
  // were on it.
  on('turn.complete', async ($, e, next) => {
    const done = await next(e)

    if ((await $.ui.panes()).some(pane => pane.id === REPLIES)) {
      const count = reading.items.length
      reading.items = await sessionReplies($)
      if (reading.at > 0) reading.at += reading.items.length - count
      $.ui.invalidate('ui.render')
    }

    return done
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === REPLIES) speechStopped($)

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: REPLIES }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Button, Text } = ui
    const { items, at } = reading
    const item = items[items.length - 1 - at]

    const isApp = e.surface !== 'terminal'

    if (item === undefined) return <Text color={isApp ? APP.tool : TOOL}>{NO_REPLIES}</Text>

    const codeTint = await tintFor($, CODE_BACKGROUND, DEFAULTS.codeBackground, seen)
    const isSpeaking = speaking?.at === at
    const spokenTint = await tintFor($, SPOKEN_BACKGROUND, DEFAULTS.spokenBackground, seen)
    const canSpeak = (await $.session.info()).platform === 'macos'
    const replies = items.filter(one => one.kind === 'reply')
    const label = item.kind === 'plan' ? 'Plan' : `Reply ${replies.indexOf(item) + 1} of ${replies.length}`
    const step = (by: number) => {
      speechStopped($)
      reading.at = Math.min(Math.max(reading.at + by, 0), items.length - 1)
      $.ui.invalidate('ui.render')
    }

    if (isApp) {
      return (
        <Box flexDirection="column" gap={1}>
          <Box flexDirection="row">
            <Text color={APP.prose} bold>
              {label}
            </Text>
            <Text color={APP.tool}>
              {` · ${clockOf(item.time)}${isSpeaking ? ' · speaking' : ''}`}
            </Text>
          </Box>
          <Box flexDirection="row" gap={1}>
            <Button key="older" hotkey="j" label="Older" onPress={() => step(1)} />
            <Button key="newer" hotkey="k" label="Newer" onPress={() => step(-1)} />
            {canSpeak ? (
              <Button
                key="speak"
                hotkey="s"
                label={isSpeaking ? 'Stop' : 'Speak'}
                onPress={() => spoken($, item.text, at)}
              />
            ) : null}
          </Box>
          {appSections(
            ui,
            sectionsOf(item.text) ?? [item.text.trim()],
            isSpeaking ? speaking?.part : undefined,
          )}
        </Box>
      )
    }

    return (
      <Box flexDirection="column">
        <Box flexDirection="row" height={1}>
          <Text color={PROSE} bold>
            {label}
          </Text>
          <Text color={TOOL}>
            {` · ${clockOf(item.time)}${isSpeaking ? ' · speaking' : ''}`}
          </Text>
        </Box>
        {e.props.isFocused ? (
          <Box flexDirection="row" height={1} marginBottom={1}>
            <Button key="older" hotkey="j" plain onPress={() => step(1)}>
              <Text color={TOOL}>older</Text>
            </Button>
            <Text>  </Text>
            <Button key="newer" hotkey="k" plain onPress={() => step(-1)}>
              <Text color={TOOL}>newer</Text>
            </Button>
            <Text>  </Text>
            {canSpeak ? (
              <Button key="speak" hotkey="s" plain onPress={() => spoken($, item.text, at)}>
                <Text color={TOOL}>{isSpeaking ? 'stop' : 'speak'}</Text>
              </Button>
            ) : null}
            {canSpeak ? <Text>  </Text> : null}
            <Text color={TOOL}>↑ ↓ scroll  Esc back</Text>
          </Box>
        ) : (
          <Box height={1} marginBottom={1}>
            <Text color={TOOL}>ctrl+x tab: read</Text>
          </Box>
        )}
        {sectionsDrawn(
          ui,
          sectionsOf(item.text) ?? [item.text.trim()],
          codeTint,
          isSpeaking && speaking !== undefined ? { part: speaking.part, tint: spokenTint } : undefined,
        )}
      </Box>
    )
  })
}
