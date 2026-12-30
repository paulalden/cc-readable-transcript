import type { On } from 'claude-code'
import { expect, mock, test, type TestBody } from 'claude-code/testing'

// Run with `claude plugin test .` from the repo's root.
//
// Nothing sits beneath the mod in a test: the hooks registered here stand
// for Claude Code. The mod keeps held replies in module state, which may
// last from one test to the next, so every test uses ids of its own.

const PLUGIN = 'cc-readable-transcript'

type Display = (
  $: unknown,
  e: { index: number; delta: string },
) => Promise<{ displayContent?: string }> | { displayContent?: string }

// Claude Code's own drawing of a reply or message: its text, marked, so a
// test can find it among the mod's lines. Beneath the mod's hold-back, by
// default, nothing rewrites a reply's chunks. The environment: outside tmux
// unless given.
const engine = (
  on: On,
  display: Display = () => ({}),
  env: Record<string, string> = {},
): void => {
  mock.env(on, env)
  on('ui.render', ($, e, next) => {
    // A question dialog is Claude Code's own drawing, which no hook replaces.
    if (e.component === 'AskUserQuestion') return next(e)

    const { Text } = $.ui.resolve(e)
    const props = e.props as { text?: unknown }

    return <Text>{`engine:${String(props.text ?? '')}`}</Text>
  })
  on('classic.MessageDisplay', display)
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
}

const chunk = (message: string, index: number, delta: string, final = false) => ({
  turn_id: 't',
  message_id: message,
  index,
  final,
  delta,
})

type Found = { text: string; props: Record<string, unknown> } | undefined

type Drawing = {
  find: (query: { type?: string; text?: string | RegExp }) => Promise<Found>
  findAll: (query: { type?: string; text?: string | RegExp }) => Promise<NonNullable<Found>[]>
  unmount: () => Promise<void>
}

// What Claude Code passed to its own drawing, once the mod was done with it.
const shown = async (ui: Drawing): Promise<string | undefined> =>
  (await ui.find({ type: 'Text', text: /^engine:/ }))?.text.slice('engine:'.length)

const bar = async (ui: Drawing): Promise<unknown> =>
  (await ui.find({ type: 'Text', text: /^│/ }))?.props.color

const floor = async (ui: Drawing): Promise<unknown> =>
  (await ui.find({ type: 'Text', text: /^╰─/ }))?.props.color

test('a reply gets a line down the left and along the bottom', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'frame',
    props: { text: 'Hello', isFirstOfReply: true },
  })

  expect(await shown(ui)).toBe('Hello')
  expect(await bar(ui)).toBe('#c895bf')
  expect(await floor(ui)).toBe('#c895bf')
  await ui.unmount()
})

test("a reply's heavy separators are rules across its frame, joined to its line", async ($, on) => {
  engine(on)
  const heavy = `${'='.repeat(60)}\n${'-'.repeat(60)}`
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'sections',
    props: { text: `TL;DR: **done**\n\n${heavy}\n\n## What changed\n\n- one\n\n${heavy}\n\nNext: ship it`, isFirstOfReply: true },
  })
  const sections = (await ui.findAll({ type: 'Markdown' })).map(found => (found as { text: string }).text)
  const joins = (await ui.findAll({ type: 'Text', text: /^├$/ })).map(found => found.props.color)
  const lines = (await ui.findAll({ type: 'Text', text: /^─{20}/ })).map(found => found.props.color)

  expect(sections).toEqual(['TL;DR: **done**', '- one', 'Next: ship it'])
  expect((await ui.find({ type: 'Text', text: 'What changed' }))?.props).toMatchObject({ bold: true, color: '#c895bf' })
  // Each rule: its ├ in the frame's colour, the line past it faint.
  expect(joins).toEqual(['#c895bf', '#c895bf'])
  expect(lines).toEqual(['#464f62', '#464f62'])
  expect(await bar(ui)).toBe('#c895bf')
  expect(await floor(ui)).toBe('#c895bf')
  // Drawn by the mod, not Claude Code: the = and - are gone.
  expect(await shown(ui)).toBeUndefined()
  await ui.unmount()
})

test('the separator colour is an option', { options: { separator: 'ansi256(32)' } }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'separator-option',
    props: { text: 'One\n\n=====\n\nTwo', isFirstOfReply: true },
  })

  expect((await ui.find({ type: 'Text', text: /^─{20}/ }))?.props.color).toBe('ansi256(32)')
  await ui.unmount()
})

test("a reply's headings are drawn bold, the top two in the frame's colour", async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'headings',
    props: {
      text: '# The `fix` and **why**\n\nIt works.\n#hashtag, not a heading\n\n## Done\n\n### Details\n\n- one',
      isFirstOfReply: true,
    },
  })
  const heading = async (text: string) => (await ui.find({ type: 'Text', text }))?.props

  expect(await heading('The fix and why')).toMatchObject({ bold: true, color: '#c895bf' })
  expect(await heading('Done')).toMatchObject({ bold: true, color: '#c895bf' })
  expect((await heading('Details'))?.color).toBeUndefined()
  expect((await heading('Details'))?.bold).toBe(true)
  expect((await ui.findAll({ type: 'Markdown' })).map(found => (found as { text: string }).text)).toEqual([
    'It works.\n#hashtag, not a heading',
    '- one',
  ])
  // Drawn by the mod, with its frame.
  expect(await shown(ui)).toBeUndefined()
  expect(await bar(ui)).toBe('#c895bf')
  await ui.unmount()
})

test('a heading underlined with =, or = in a code block, is no separator', async ($, on) => {
  engine(on)

  for (const text of ['Title\n=====\n\nBody', 'See:\n\n```\n\n=====\n```']) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'AssistantMessage',
      requestId: `not-${text.length}`,
      props: { text, isFirstOfReply: true },
    })

    expect(await shown(ui), text).toBe(text)
    expect(await ui.find({ type: 'Markdown' }), text).toBeUndefined()
    await ui.unmount()
  }
})

test("a plan file's separators are written as rules, as its approval dialog shows the file", async ($, on) => {
  engine(on)
  const seen: Record<string, unknown>[] = []
  on('tool.call', (_, e) => {
    seen.push(e as unknown as Record<string, unknown>)

    return { result: {} }
  })
  const heavy = `${'='.repeat(60)}\n${'-'.repeat(60)}`
  const rule = '─'.repeat(60)
  const plan = `# Fix\n\n**TL;DR:** done\n\n${heavy}\n\n## Structure\n\nTitle\n=====\n\n\`\`\`\n\n=====\n\`\`\``

  await $.tool.call({ tool: 'Write', file_path: '/home/me/.claude/plans/fix.md', content: plan })
  await $.tool.call({ tool: 'Write', file_path: '/work/notes.md', content: plan })
  await $.tool.call({
    tool: 'Edit',
    file_path: '/home/me/.claude/plans/fix.md',
    old_string: `${heavy}\n\n## Structure`,
    new_string: `${heavy}\n\n## Shape`,
  })

  // The plan: its separator one rule; a heading's underline and code kept.
  expect(seen[0]?.content).toBe(
    `# Fix\n\n**TL;DR:** done\n\n${rule}\n\n## Structure\n\nTitle\n=====\n\n\`\`\`\n\n=====\n\`\`\``,
  )
  // Any other file, as written.
  expect(seen[1]?.content).toBe(plan)
  // An edit's old text too, so it matches the file as written.
  expect(seen[2]?.old_string).toBe(`${rule}\n\n## Structure`)
  expect(seen[2]?.new_string).toBe(`${rule}\n\n## Shape`)
})

test('each tool row starts with a glyph for its kind of tool', async ($, on) => {
  engine(on)

  for (const [tool, input, icon] of [
    ['Read', { file_path: '/work/a.rb' }, '◆'],
    ['Edit', { file_path: '/work/a.rb' }, '✎'],
    ['WebSearch', { query: 'nord' }, '⇣'],
    ['mcp__thing__do', {}, '›'],
  ] as const) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'ToolUse',
      requestId: `icon-${tool}`,
      props: { tool_use_id: 'toolu_1', tool, input, isRunning: false, isErrored: false, isInterrupted: false },
    })

    expect((await ui.find({ type: 'Text' }))?.text.startsWith(`${icon} ${tool}(`), tool).toBe(true)
    await ui.unmount()
  }
})

test('a closed code block sits on its own tint, its language at the right; an open one as drawn', async ($, on) => {
  engine(on)
  const block = async (isClosed: boolean, language: string) => {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'CodeBlock',
      requestId: `code-${isClosed}-${language}`,
      props: { language, source: 'puts 1', isClosed },
    })
    const label = (await ui.find({ type: 'Text', text: /^ruby / }))?.props
    const tinted = (await ui.findAll({ type: 'Box' })).some(found => found.props.backgroundColor === '#333a47')
    await ui.unmount()

    return { label, tinted }
  }

  expect(await block(true, 'ruby')).toEqual({ label: { color: '#616d85', backgroundColor: '#333a47' }, tinted: true })
  expect((await block(true, '')).label).toBeUndefined()
  expect(await block(false, 'ruby')).toEqual({ label: undefined, tinted: false })
})

test('a notice under the welcome is a quiet line after a ›', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'InfoNotice',
    requestId: 'notice',
    props: { text: 'Model from settings', command: '/model' },
  })

  expect((await ui.find({ type: 'Text' }))?.text).toBe('› Model from settings /model')
  expect((await ui.find({ type: 'Text' }))?.props.color).toBe('#616d85')
  await ui.unmount()
})

test("the welcome is framed as a reply, with the repository's branch, state and last commit", async ($, on) => {
  engine(on, () => ({}), { HOME: '/home/me' })
  const asked: string[][] = []
  on('process.run', (_, e) => {
    asked.push([...e.argv])
    const stdout = e.argv.includes('rev-parse') ? 'main\n' : e.argv.includes('status') ? ' M a.rb\n' : 'abc1234 Fix the thing\n'

    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  const welcome = async (cwd: string, isLive: boolean, id: string) => {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'Welcome',
      requestId: id,
      props: { version: '2.1.330', model: 'Opus 5.5', plan: 'Claude Max', cwd, agent: null, isLive },
    })
    const texts = (await ui.findAll({ type: 'Text' })).map(found => found.text)
    const line = await bar(ui)
    await ui.unmount()

    return { texts, line }
  }

  const live = await welcome('~/work', true, 'welcome-live')

  expect(live.texts).toEqual(expect.arrayContaining(['Claude Code', ' v2.1.330', 'Opus 5.5 · Claude Max', '~/work', '● main', ' · abc1234 Fix the thing']))
  expect(live.line).toBe('#c895bf')
  // git asked in the folder the ~ names.
  expect(asked[0]).toEqual(['git', '-C', '/home/me/work', 'rev-parse', '--abbrev-ref', 'HEAD'])

  // A copy of the header asks no git; a hidden folder shows none.
  const before = asked.length
  const copy = await welcome('~/elsewhere', false, 'welcome-copy')
  const hidden = await welcome('', true, 'welcome-hidden')

  expect(asked.length).toBe(before)
  expect(copy.texts.some(text => text.includes('main'))).toBe(false)
  expect(hidden.texts.some(text => text.includes('main') || text.includes('~'))).toBe(false)
})

test("a sectioned reply's code fences sit on the code tint, labelled, and no text is lost", async ($, on) => {
  engine(on)
  const fence = '```'
  const first = [
    'Run it:',
    `${fence}bash`,
    '# a comment, not a heading',
    '#!/bin/sh',
    'echo hi',
    fence,
    '- a list with a fence in it:',
    `  ${fence}`,
    '  indented, so text',
    `  ${fence}`,
    '| a | b |',
    '| --- | --- |',
    '| 1 | 2 |',
  ].join('\n')
  const second = ['````md', `${fence}ruby`, 'puts 1', fence, '````', 'After it.'].join('\n')
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'fences',
    props: { text: `${first}\n\n${'='.repeat(20)}\n\n${second}`, isFirstOfReply: true },
  })
  const parts = (await ui.findAll({ type: 'Markdown' })).map(found => (found as { text: string }).text)
  const labels = (await ui.findAll({ type: 'Text', text: /^(bash|md) $/ })).map(found => found.text)
  const tinted = (await ui.findAll({ type: 'Box' })).filter(found => found.props.backgroundColor === '#333a47').length

  expect(parts).toEqual([
    'Run it:',
    [`${fence}bash`, '# a comment, not a heading', '#!/bin/sh', 'echo hi', fence].join('\n'),
    ['- a list with a fence in it:', `  ${fence}`, '  indented, so text', `  ${fence}`, '| a | b |', '| --- | --- |', '| 1 | 2 |'].join('\n'),
    ['````md', `${fence}ruby`, 'puts 1', fence, '````'].join('\n'),
    'After it.',
  ])
  // Nothing lost: the parts, joined, are the sections.
  expect(parts.slice(0, 3).join('\n')).toBe(first)
  expect(parts.slice(3).join('\n')).toBe(second)
  expect(labels).toEqual(['bash ', 'md '])
  expect(tinted).toBe(2)
  await ui.unmount()
})

test('a question Claude asks gets a line above its dialog, in the frame colour', async ($, on) => {
  engine(on)

  for (const [questions, label] of [
    [[{ question: 'Which?' }], 'Question'],
    [[{ question: 'Which?' }, { question: 'And?' }], '2 questions'],
  ] as const) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'AskUserQuestion',
      requestId: `ask-${label}`,
      props: { tool: 'AskUserQuestion', questions: [...questions] },
    })
    const texts = (await ui.findAll({ type: 'Text' })).map(found => [found.text, found.props.color])

    expect(texts[0]).toEqual(['│ ', '#c895bf'])
    expect(texts[1]).toEqual([label, '#c895bf'])
    // Claude Code's dialog, once, last: below the line.
    const types = (await ui.findAll({})).map(found => (found as unknown as { type?: string }).type)

    expect(types.filter(type => type === 'engine')).toEqual(['engine'])
    expect(types[types.length - 1]).toBe('engine')
    await ui.unmount()
  }
})

test('a colour set in the options is used', { options: { prose: 'ansi256(19)' } }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'option',
    props: { text: 'Hello', isFirstOfReply: true },
  })

  expect(await bar(ui)).toBe('ansi256(19)')
  await ui.unmount()
})

test('a value that is not a colour falls back to the default', { options: { prose: 'not a colour!' } }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'fallback',
    props: { text: 'Hello', isFirstOfReply: true },
  })

  expect(await bar(ui)).toBe('#c895bf')
  await ui.unmount()
})

// The outermost Box's width: undefined where the reply takes the pane's.
const replyIn = async (
  $: Parameters<TestBody>[0],
  requestId: string,
  columns: number,
): Promise<unknown> => {
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId,
    props: { text: 'Hello', isFirstOfReply: true },
    viewport: { columns, rows: 40 },
  })
  const drawn = await ui.drawn()
  const width = 'props' in drawn ? (drawn.props as { width?: unknown }).width : undefined

  await ui.unmount()

  return width
}

test('a reply is no wider than the reply width option', { options: { replyWidth: 90 } }, async ($, on) => {
  engine(on)

  expect(await replyIn($, 'width-wide', 150)).toBe(90)
  // A pane narrower than the option: the pane's width.
  expect(await replyIn($, 'width-narrow', 80)).toBeUndefined()
})

// Claude Code refuses its own drawing under a Box given a width, so a capped
// reply is drawn by the mod.
test('a reply capped by the reply width option is drawn by the mod', { options: { replyWidth: 90 } }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'width-mod',
    props: { text: 'Hello', isFirstOfReply: true },
    viewport: { columns: 150, rows: 40 },
  })

  expect(await shown(ui)).toBeUndefined()
  expect((await ui.findAll({ type: 'Markdown' })).map(found => found.text)).toEqual(['Hello'])
  await ui.unmount()
})

test('with no reply width set, a reply is as wide as the pane', async ($, on) => {
  engine(on)

  expect(await replyIn($, 'width-unset', 150)).toBeUndefined()
})

// A reply drawn with row tints: each chunk's text and its band.
const banded = async ($: Parameters<TestBody>[0], requestId: string, text: string) => {
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId,
    props: { text, isFirstOfReply: true },
  })
  const boxes = await ui.findAll({ type: 'Box' })
  const parts = (await ui.findAll({ type: 'Markdown' })).map(found => (found as { text: string }).text)
  const tinted = boxes.filter(found => found.props.backgroundColor === 'ansi256(33)').map(found => found.text)
  const engine = await shown(ui)

  await ui.unmount()

  return { parts, tinted, engine }
}

test('with row tints, every other paragraph or bullet is on the band', { options: { rowTint: 'ansi256(33)' } }, async ($, on) => {
  engine(on)
  const text = [
    'First paragraph,',
    'wrapped.',
    '',
    '- one',
    '- two',
    '  - nested, with two',
    '3. three',
    '',
    'Last.',
  ].join('\n')
  const { parts, tinted, engine: drawn } = await banded($, 'bands', text)

  expect(parts).toEqual(['First paragraph,\nwrapped.', '- one', '- two\n  - nested, with two', '3. three', 'Last.'])
  expect(tinted).toEqual(['- one', '3. three'])
  // A plain reply is drawn by the mod when tints are on.
  expect(drawn).toBeUndefined()
})

test('with row tints, code and headings keep their own look, and no text is lost', { options: { rowTint: 'ansi256(33)' } }, async ($, on) => {
  engine(on)
  const fence = '```'
  const text = ['Intro.', '', '## Steps', '', '- a', '', '  more about a', '- b', '', `${fence}sh`, 'ls', fence].join('\n')
  const { parts, tinted } = await banded($, 'bands-code', text)

  expect(parts).toEqual(['Intro.', '- a\n\n  more about a', '- b', `${fence}sh\nls\n${fence}`])
  expect(tinted).toEqual(['- b'])
})

test('without row tints, a plain reply is drawn by Claude Code', async ($, on) => {
  engine(on)
  const { engine: drawn, tinted } = await banded($, 'bands-off', 'One.\n\nTwo.')

  expect(drawn).toBe('One.\n\nTwo.')
  expect(tinted).toEqual([])
})

test('a summary row gets the line alone', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'summary',
    props: { text: 'Checked 3 files', isFirstOfReply: false, isSummary: true },
  })

  expect(await bar(ui)).toBe('#c895bf')
  expect(await floor(ui)).toBeUndefined()
  await ui.unmount()
})

test('a timestamp moves from the text to the bottom line', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'stamp',
    props: { text: '\u001b[2m[12:34:56]\u001b[0m Hello', isFirstOfReply: true },
  })

  expect(await shown(ui)).toBe('Hello')
  expect((await ui.find({ type: 'Text', text: '12:34:56' }))?.text).toBe('12:34:56')
  await ui.unmount()
})

test('colour codes and control characters are taken out of a reply', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'control',
    props: { text: 'a\u001b[31mred\u001b[0m\u0007b\tc', isFirstOfReply: true },
  })

  expect(await shown(ui)).toBe('aredb\tc')
  await ui.unmount()
})

test('your message gets its own colour of frame', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'UserMessage',
    requestId: 'mine',
    props: { text: 'hi', origin: { kind: 'composer' }, isExpanded: false },
  })

  expect(await shown(ui)).toBe('hi')
  expect(await bar(ui)).toBe('#88c0d0')
  expect(await floor(ui)).toBe('#88c0d0')
  await ui.unmount()
})

test("another agent's message, in full under ctrl+o, is drawn as markdown under who sent it", async ($, on) => {
  engine(on)
  const props = {
    text: '- **Marker pinned:** `asana.marker`\n\n```\n M a.sh\n```',
    origin: { kind: 'unclassified' },
    from: { name: 'general-purpose' },
  } as const
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'UserMessage',
    requestId: 'agent-expanded',
    props: { ...props, isExpanded: true },
  })

  expect((await ui.find({ type: 'Markdown' }))?.text).toBe(props.text)
  expect((await ui.find({ type: 'Text', text: /Message from/ }))?.text).toBe('› Message from general-purpose')
  expect(await bar(ui)).toBe('#616d85')
  expect(await shown(ui)).toBeUndefined()
  await ui.unmount()

  // Folded: Claude Code's one line naming the sender.
  const folded = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'UserMessage',
    requestId: 'agent-folded',
    props: { ...props, isExpanded: false },
  })

  expect(await shown(folded)).toBe(props.text)
  expect(await folded.find({ type: 'Markdown' })).toBeUndefined()
  await folded.unmount()
})

test("a background task's notice gets a green or red line, and nothing else does", async ($, on) => {
  engine(on)
  const cases = [
    { status: 'completed', colour: '#a3be8c' },
    { status: 'failed', colour: '#bf616a' },
    { status: 'killed', colour: '#bf616a' },
    { status: undefined, colour: undefined },
  ]

  for (const { status, colour } of cases) {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'UserMessage',
      requestId: `task-${String(status)}`,
      props: {
        text: 'done',
        origin: { kind: 'sdk' },
        isExpanded: false,
        ...(status ? { task: { status } } : {}),
      },
    })

    expect(await bar(ui), String(status)).toBe(colour)
    expect(await floor(ui), String(status)).toBeUndefined()
    await ui.unmount()
  }
})

test('a tool call is one grey row on the tint, red when it failed', async ($, on) => {
  engine(on)
  const row = async (props: { isRunning?: boolean; isErrored?: boolean; command?: string }) => {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'ToolUse',
      requestId: `tool-${JSON.stringify(props)}`,
      props: {
        tool_use_id: 'toolu_1',
        tool: 'Bash',
        input: { command: props.command ?? 'npm   test\n' },
        isRunning: props.isRunning ?? false,
        isErrored: props.isErrored ?? false,
        isInterrupted: false,
      },
    })
    const text = await ui.find({ type: 'Text' })
    const line = await bar(ui)
    await ui.unmount()

    return { text: text?.text, colour: text?.props.color, tint: text?.props.backgroundColor, line }
  }

  expect(await row({})).toEqual({
    text: '$ Bash(npm test)',
    colour: '#616d85',
    tint: '#343942',
    line: '#ebcb8b',
  })
  expect(await row({ isRunning: true })).toMatchObject({ text: '$ Bash(npm test) …', colour: '#616d85' })
  expect(await row({ isErrored: true })).toMatchObject({ text: '$ Bash(npm test)', colour: '#bf616a' })

  const long = await row({ command: 'x'.repeat(150) })
  expect(long.text).toBe(`$ Bash(${'x'.repeat(99)}…)`)
})

test('Bash output shows its first 3 lines, then a count of the rest', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolResult',
    requestId: 'bash',
    props: {
      tool_use_id: 'toolu_2',
      tool: 'Bash',
      output: { stdout: 'one\n\ntwo\nthree\nfour\n', stderr: 'oops' },
      isErrored: false,
    },
  })
  const lines = (await ui.findAll({ type: 'Text' })).filter(line => !line.text.startsWith('│'))

  expect(lines.map(line => line.text)).toEqual(['one', 'two', 'three', '… +2 lines'])
  expect(lines.every(line => line.props.color === '#616d85')).toBe(true)
  expect(lines.every(line => line.props.backgroundColor === '#343942')).toBe(true)
  expect(await bar(ui)).toBe('#ebcb8b')
  await ui.unmount()
})

test("a reply's chunks are held back, then shown whole with the last", async ($, on) => {
  engine(on)
  const first = await $.classic.MessageDisplay(chunk('hold', 0, 'one\n'))
  const last = await $.classic.MessageDisplay(chunk('hold', 1, 'two', true))

  expect(first.displayContent).toBe('')
  expect(last.displayContent).toBe('one\ntwo')
})

test('chunks that settle out of order are joined in order', async ($, on) => {
  let release = (): void => {}
  const gate = new Promise<void>(resolve => {
    release = resolve
  })

  // Beneath the mod, a hook that rewrites each chunk, slowest on the first.
  engine(on, async (_, e) => {
    if (e.index === 0) {
      await gate
    }

    return { displayContent: e.delta.toUpperCase() }
  })

  const first = $.classic.MessageDisplay(chunk('order', 0, 'one\n'))
  const last = $.classic.MessageDisplay(chunk('order', 1, 'two', true))
  release()

  expect((await last).displayContent).toBe('ONE\nTWO')
  expect((await first).displayContent).toBe('')
})

test('a reply stopped with Esc keeps what was written, and only that reply', async ($, on) => {
  engine(on)
  await $.turn.start({ text: 'go', turnId: 'esc-1' })
  await $.classic.MessageDisplay(chunk('esc', 0, 'partial\n'))

  const stopped = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'esc-reply',
    props: { text: '', isFirstOfReply: true },
  })
  expect(await shown(stopped)).toBe('partial\n')
  await stopped.unmount()

  // The next turn's reply, stopped before any text: not the old one's.
  await $.turn.start({ text: 'again', turnId: 'esc-2' })
  const next = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'esc-next',
    props: { text: '', isFirstOfReply: true },
  })
  expect(await shown(next)).toBe('')
  await next.unmount()

  // The stopped reply drawn again keeps its text.
  const again = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'esc-reply',
    props: { text: '', isFirstOfReply: true },
  })
  expect(await shown(again)).toBe('partial\n')
  await again.unmount()
})

test('a reply whose last chunk failed is not recovered into the next', async ($, on) => {
  // Beneath the mod, a hook that fails on the last chunk.
  engine(on, (_, e) => {
    if (e.index === 1) {
      throw new Error('beneath')
    }

    return {}
  })
  await $.turn.start({ text: 'go', turnId: 'fail-1' })
  await $.classic.MessageDisplay(chunk('fail', 0, 'kept\n'))
  await $.classic.MessageDisplay(chunk('fail', 1, 'end', true)).catch(() => undefined)

  // A reply drawn empty in the same turn, as one stopped before any text.
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'AssistantMessage',
    requestId: 'fail-next',
    props: { text: '', isFirstOfReply: true },
  })
  expect(await shown(ui)).toBe('')
  await ui.unmount()
})

test("a finished reply's copy is dropped when the next turn starts; a stopped one's is kept", async ($, on) => {
  engine(on)
  const draw = async (requestId: string): Promise<string | undefined> => {
    const ui = await $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'AssistantMessage',
      requestId,
      props: { text: '', isFirstOfReply: true },
    })
    const text = await shown(ui)
    await ui.unmount()

    return text
  }

  await $.turn.start({ text: 'go', turnId: 'prune-1' })
  // A finished reply: Claude Code draws it empty just before its last chunk.
  await $.classic.MessageDisplay(chunk('prune-done', 0, 'done\n'))
  expect(await draw('prune-done')).toBe('done\n')
  await $.classic.MessageDisplay(chunk('prune-done', 1, 'end', true))
  // A reply stopped with Esc: no last chunk.
  await $.classic.MessageDisplay(chunk('prune-esc', 0, 'stopped\n'))
  expect(await draw('prune-esc')).toBe('stopped\n')

  await $.turn.start({ text: 'again', turnId: 'prune-2' })
  expect(await draw('prune-done')).toBe('')
  expect(await draw('prune-esc')).toBe('stopped\n')

  // Still kept turns later.
  await $.turn.start({ text: 'more', turnId: 'prune-3' })
  expect(await draw('prune-esc')).toBe('stopped\n')
})

test('the tool line and tint are options', { options: { toolLine: 'ansi256(27)', toolBackground: 'ansi256(30)' } }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolUse',
    requestId: 'tool-options',
    props: {
      tool_use_id: 'toolu_3',
      tool: 'Bash',
      input: { command: 'ls' },
      isRunning: false,
      isErrored: false,
      isInterrupted: false,
    },
  })

  expect(await bar(ui)).toBe('ansi256(27)')
  expect((await ui.find({ type: 'Text', text: 'Bash(ls)' }))?.props.backgroundColor).toBe('ansi256(30)')
  await ui.unmount()
})

test('under tmux, the default tool tint is the grey behind your messages', async ($, on) => {
  engine(on, undefined, { TMUX: '/tmp/tmux-501/default,1,0' })
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolUse',
    requestId: 'tool-tmux',
    props: {
      tool_use_id: 'toolu_4',
      tool: 'Bash',
      input: { command: 'ls' },
      isRunning: false,
      isErrored: false,
      isInterrupted: false,
    },
  })

  expect((await ui.find({ type: 'Text', text: 'Bash(ls)' }))?.props.backgroundColor).toBe('ansi256(237)')
  await ui.unmount()
})

test('under tmux in exact colours, the default tool tint is kept', async ($, on) => {
  engine(on, undefined, { TMUX: '/tmp/tmux-501/default,1,0', CLAUDE_CODE_TMUX_TRUECOLOR: '1' })
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolUse',
    requestId: 'tool-tmux-exact',
    props: {
      tool_use_id: 'toolu_6',
      tool: 'Bash',
      input: { command: 'ls' },
      isRunning: false,
      isErrored: false,
      isInterrupted: false,
    },
  })

  expect((await ui.find({ type: 'Text', text: 'Bash(ls)' }))?.props.backgroundColor).toBe('#343942')
  await ui.unmount()
})

test('under tmux, a tool tint set in the options is kept', { options: { toolBackground: 'ansi256(30)' } }, async ($, on) => {
  engine(on, undefined, { TMUX: '/tmp/tmux-501/default,1,0' })
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolUse',
    requestId: 'tool-tmux-option',
    props: {
      tool_use_id: 'toolu_5',
      tool: 'Bash',
      input: { command: 'ls' },
      isRunning: false,
      isErrored: false,
      isInterrupted: false,
    },
  })

  expect((await ui.find({ type: 'Text', text: 'Bash(ls)' }))?.props.backgroundColor).toBe('ansi256(30)')
  await ui.unmount()
})

const tint = async (ui: Drawing): Promise<unknown> =>
  (await ui.findAll({ type: 'Box' })).find(box => box.props.backgroundColor !== undefined)?.props
    .backgroundColor

test('the line left when a turn ends is framed in green, on a green tint above its bottom line', async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'TurnDuration',
    requestId: 'turn-end',
    props: { word: 'Worked', durationMs: 12000 },
  })

  // Claude Code's own line, in the tinted Box.
  expect(await shown(ui)).toBe('')
  expect(await tint(ui)).toBe('#323842')
  expect(await bar(ui)).toBe('#464f62')
  expect(await floor(ui)).toBe('#464f62')
  expect((await ui.find({ type: 'Text', text: /^╰─/ }))?.props.backgroundColor).toBeUndefined()
  await ui.unmount()

  const spinner = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'Spinner',
    requestId: 'turn-running',
    props: { word: 'Mustering', message: null, suffix: '…', mode: 'responding' },
  })

  expect(await bar(spinner)).toBe('#ebcb8b')
  expect(await tint(spinner)).toBe('#343942')
  await spinner.unmount()
})

test("Claude Code's own tool rows sit on the tool tint, under ctrl+o too", async ($, on) => {
  engine(on)
  const group = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolGroup',
    requestId: 'group-tint',
    props: { calls: [], isActive: false, isExpanded: false },
  })

  expect(await tint(group)).toBe('#343942')
  expect(await bar(group)).toBe('#ebcb8b')
  // The blank row the group opens with is drawn over, untinted, by a row of
  // spaces at the top.
  const boxes = await group.findAll({ type: 'Box' })
  expect(boxes.some(box => box.props.position === 'absolute' && box.props.top === 0 && box.props.height === 1)).toBe(true)
  for (const spaces of await group.findAll({ type: 'Text', text: /^ +$/ })) {
    expect(spaces.props.backgroundColor).toBeUndefined()
  }
  await group.unmount()

  const result = (requestId: string, isExpanded: boolean) =>
    $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'ToolResult',
      requestId,
      props: { tool_use_id: requestId, tool: 'Edit', output: {}, isErrored: false, isExpanded },
    })

  const edit = await result('result-tint', false)
  expect(await tint(edit)).toBe('#343942')
  expect(await bar(edit)).toBe('#ebcb8b')
  await edit.unmount()

  const expanded = await result('result-expanded', true)
  expect(await tint(expanded)).toBe('#343942')
  expect(await bar(expanded)).toBe('#ebcb8b')
  await expanded.unmount()

  // ctrl+o: Claude Code's full row for a call, on the tint, its line below
  // the blank row it opens with, which stays clear.
  const call = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolUse',
    requestId: 'call-expanded',
    props: {
      tool_use_id: 'toolu_6',
      tool: 'Edit',
      input: { file_path: 'a.rb' },
      isRunning: false,
      isErrored: false,
      isInterrupted: false,
      isExpanded: true,
    },
  })

  expect(await shown(call)).toBe('')
  expect(await tint(call)).toBe('#343942')
  expect(await bar(call)).toBe('#ebcb8b')
  const callBoxes = await call.findAll({ type: 'Box' })
  expect(callBoxes.some(box => box.props.position === 'absolute' && box.props.top === 0 && box.props.height === 1)).toBe(true)
  await call.unmount()
})

test('under ctrl+o, a Bash call shows its whole command, in the same quiet grey', async ($, on) => {
  engine(on)
  const command = `grep -n "x" ${'a'.repeat(120)} | head\necho done`
  const call = (requestId: string, props: { isErrored?: boolean; isRunning?: boolean }) =>
    $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'ToolUse',
      requestId,
      props: {
        tool_use_id: requestId,
        tool: 'Bash',
        input: { command, description: 'Find x' },
        isRunning: false,
        isErrored: false,
        isInterrupted: false,
        isExpanded: true,
        ...props,
      },
    })

  const ui = await call('bash-call', {})
  const row = await ui.find({ type: 'Text', text: /^\$ Bash\(/ })

  // Not cut to a line, as in the normal view, and not Claude Code's row.
  expect(row?.text).toBe(`$ Bash(${command})`)
  expect(row?.props.color).toBe('#616d85')
  expect(await shown(ui)).toBeUndefined()
  expect(await tint(ui)).toBe('#343942')
  expect(await bar(ui)).toBe('#ebcb8b')
  await ui.unmount()

  const failed = await call('bash-failed', { isErrored: true })

  expect((await failed.find({ type: 'Text', text: /^\$ Bash\(/ }))?.props.color).toBe('#bf616a')
  await failed.unmount()

  const running = await call('bash-running', { isRunning: true })

  expect((await running.find({ type: 'Text', text: /^\$ Bash\(/ }))?.text).toBe(`$ Bash(${command}) …`)
  await running.unmount()
})

test('under ctrl+o, Bash output is all shown, in the same quiet grey', async ($, on) => {
  engine(on)
  const expanded = (requestId: string, output: unknown) =>
    $.ui.mount({
      plugin: PLUGIN,
      surface: 'terminal',
      component: 'ToolResult',
      requestId,
      props: { tool_use_id: requestId, tool: 'Bash', output, isErrored: false, isExpanded: true },
    })

  const ui = await expanded('bash-expanded', {
    stdout: '\na\n\nb\tc  \nd\ne\n\n',
    stderr: 'warning: f\n',
  })
  const all = await ui.find({ type: 'Text', text: /^a\n/ })

  // Every line, blank ones between kept, none at the ends; not the first 3.
  expect(all?.text).toBe('a\n\nb    c\nd\ne\nwarning: f')
  expect(all?.props.color).toBe('#616d85')
  expect(await ui.find({ type: 'Text', text: /\+\d+ lines/ })).toBeUndefined()
  expect(await shown(ui)).toBeUndefined()
  expect(await tint(ui)).toBe('#343942')
  expect(await bar(ui)).toBe('#ebcb8b')
  await ui.unmount()

  // Nothing printed: Claude Code's own drawing, "(No output)".
  const empty = await expanded('bash-empty', { stdout: '', stderr: '' })

  expect(await shown(empty)).toBe('')
  await empty.unmount()
})

test("under tmux, Claude Code's own tool rows take the grey tint", async ($, on) => {
  engine(on, undefined, { TMUX: '/tmp/tmux-501/default,1,0' })
  const group = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'terminal',
    component: 'ToolGroup',
    requestId: 'group-tmux',
    props: { calls: [], isActive: false, isExpanded: false },
  })

  expect(await tint(group)).toBe('ansi256(237)')
  await group.unmount()
})

// The /replies pane, over a transcript of two replies and a plan.
const TRANSCRIPT = [
  { type: 'user', message: { content: 'First question' } },
  { type: 'assistant', timestamp: '2026-12-21T10:00:00Z', message: { id: 'm1', content: [{ type: 'text', text: 'First answer.' }] } },
  { type: 'user', message: { content: 'Plan it' } },
  {
    type: 'assistant',
    timestamp: '2026-12-21T10:05:00Z',
    message: { id: 'm2', content: [{ type: 'tool_use', id: 'p1', name: 'ExitPlanMode', input: { plan: '# The plan' } }] },
  },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'p1' }] }, toolUseResult: { plan: '# The plan, as shown' } },
  { type: 'user', message: { content: 'Second question' } },
  { type: 'assistant', timestamp: '2026-12-21T10:10:00Z', message: { id: 'm3', content: [{ type: 'text', text: 'Second answer,' }] } },
  { type: 'assistant', timestamp: '2026-12-21T10:10:05Z', message: { id: 'm3', content: [{ type: 'text', text: 'in two parts.' }] } },
  { type: 'assistant', isSidechain: true, message: { id: 'm4', content: [{ type: 'text', text: 'A subagent.' }] } },
]
  .map(entry => JSON.stringify(entry))
  .join('\n')

const VOICE_PLIST = `<plist><dict>
<key>SelectedVoiceCreator</key><integer>1886745202</integer>
<key>SelectedVoiceID</key><integer>-1</integer>
<key>SelectedVoiceName</key><string>Zoe (Premium)</string>
<key>VoiceRateDataArray</key><array>
<array><integer>1</integer><integer>2</integer><integer>150</integer></array>
<array><integer>1886745202</integer><integer>4294967295</integer><integer>194</integer></array>
</array>
</dict></plist>`

const replies = (on: Parameters<TestBody>[1], platform = 'macos', hasTranscript = true) => {
  const spoken: { argv: readonly string[]; input?: string }[] = []
  // Each say runs until the test finishes it; settle lets the speech loop
  // run on after each step.
  const finish: (() => void)[] = []
  const clock = mock.clock(on)
  const opened: unknown[] = []

  engine(on)
  on('session.info', () => ({ value: { transcriptPath: '/t.jsonl', platform } as never }))
  on('fs.stat', () => {
    if (!hasTranscript) throw new Error('ENOENT')

    return { value: { size: TRANSCRIPT.length } as never }
  })
  on('fs.read', () => ({ value: TRANSCRIPT }))
  on('process.run', () => ({
    value: { exitCode: 0, stdout: VOICE_PLIST, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('process.spawn', async function* (_, e) {
    spoken.push({ argv: e.argv, input: e.input })
    // say, still speaking until the test finishes it.
    await new Promise<void>(resolve => finish.push(resolve))

    return { value: { code: 0, signal: null } } as never
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }) as never)
  on('command.register', () => ({ value: { command: 'replies' } }) as never)
  on('ui.panes', () => ({ value: [] }) as never)
  on('ui.open', (_, e) => {
    opened.push(e)

    return { value: { isPlaced: true } as never }
  })

  return { spoken, opened, finish, settle: () => clock.advance(1000) }
}

const openReplies = async ($: Parameters<TestBody>[0]) =>
  $.command.run({
    command: 'replies',
    args: '',
    origin: { kind: 'composer' },
    presentation: { isFullscreen: false, columns: 120 },
  } as never)

const repliesPane = (isFocused: boolean) => ({
  plugin: PLUGIN,
  surface: 'terminal' as const,
  component: 'Pane' as const,
  requestId: 'replies',
  props: { title: 'Replies', isFocused, bodyColumns: 100, placement: 'inline', scroll: { offset: 0, bodyRows: 30 } },
})

const texts = async (ui: Drawing): Promise<string> =>
  (await ui.findAll({ type: 'Text' })).map(found => found.text).join('|')

// A forked session has no transcript file until its first turn ends.
test('/replies with no transcript yet says when replies will show', async ($, on) => {
  replies(on, 'macos', false)
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)

  expect(String((await openReplies($) as { text?: string }).text)).toBe('No replies yet: they show here once a turn ends.')

  const ui = await $.ui.mount(repliesPane(true) as never)

  expect(await texts(ui)).toContain('No replies yet: they show here once a turn ends.')
  await ui.unmount()
})

test('/replies opens a pane on the newest reply, and j and k step through replies and plans', async ($, on) => {
  const { opened } = replies(on)
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)

  expect(String((await openReplies($) as { text?: string }).text)).toContain('j older')
  expect(opened).toHaveLength(1)

  const ui = await $.ui.mount(repliesPane(true) as never)
  const parts = async () => (await ui.findAll({ type: 'Markdown' })).map(found => (found as { text: string }).text)

  expect(await texts(ui)).toContain('Reply 2 of 2')
  expect(await parts()).toEqual(['Second answer,\n\nin two parts.'])

  await ui.press({ key: 'older' })
  expect(await texts(ui)).toContain('Plan')
  expect((await ui.find({ type: 'Text', text: 'The plan, as shown' }))?.props.bold).toBe(true)

  await ui.press({ key: 'older' })
  expect(await texts(ui)).toContain('Reply 1 of 2')
  expect(await parts()).toEqual(['First answer.'])
  // At the oldest, j stays there; the subagent's text is never listed.
  await ui.press({ key: 'older' })
  expect(await texts(ui)).toContain('Reply 1 of 2')

  await ui.press({ key: 'newer' })
  await ui.press({ key: 'newer' })
  expect(await texts(ui)).toContain('Reply 2 of 2')
  await ui.unmount()
})

// Slow: each look at the drawing takes about half a second.
test('/replies reads a reply aloud part by part in the Spoken Content voice, tinting each; s again stops', { timeoutMs: 15000 }, async ($, on) => {
  const { spoken, finish, settle } = replies(on)
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  await openReplies($)

  const ui = await $.ui.mount(repliesPane(true) as never)
  // The part being read carries the key the pane scrolls to. The test kit
  // has no answer for $.ui.scroll, so the scroll itself is checked live.
  const keyed = async () =>
    (await ui.findAll({ type: 'Box' })).filter(found => found.key === 'spoken part').map(found => found.text)
  const tinted = async () =>
    (await ui.findAll({ type: 'Box' }))
      .filter(found => found.props.backgroundColor === '#434c5e')
      .map(found => found.text)

  await ui.press({ key: 'speak' })
  await settle()
  expect(spoken[0]?.argv).toEqual(['say', '-v', 'Zoe (Premium)', '-r', '194', '-f', '-'])
  expect(spoken.map(one => one.input)).toEqual(['Second answer,'])
  expect(await tinted()).toEqual(['Second answer,'])
  expect(await keyed()).toEqual(['Second answer,'])
  expect(await texts(ui)).toContain('speaking')
  expect(await texts(ui)).toContain('stop')

  // The first part done: the next is read and tinted.
  finish[0]?.()
  await settle()
  expect(spoken.map(one => one.input)).toEqual(['Second answer,', 'in two parts.'])
  expect(await tinted()).toEqual(['in two parts.'])
  expect(await keyed()).toEqual(['in two parts.'])

  // Stopping waits on say ending, as the engine kills it; the stand-in's
  // say must be let go while the press is under way.
  const stopping = ui.press({ key: 'speak' })
  for (const done of finish) done()
  await stopping
  await settle()
  expect(await texts(ui)).not.toContain('speaking')
  expect(await texts(ui)).toContain('speak')
  expect(await tinted()).toEqual([])
  // Stopped, not started again.
  expect(spoken).toHaveLength(2)
  await ui.unmount()
})

test('/replies offers no speech off macOS, and needs focus for its keys', async ($, on) => {
  replies(on, 'linux')
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive: true } as never)
  await openReplies($)

  const focused = await $.ui.mount(repliesPane(true) as never)

  expect(await hotkeys(focused)).toEqual(['j', 'k'])
  await focused.unmount()

  const resting = await $.ui.mount(repliesPane(false) as never)

  expect(await hotkeys(resting)).toEqual([])
  expect(await texts(resting)).toContain('ctrl+x tab: read')
  await resting.unmount()
})

const hotkeys = async (ui: Drawing): Promise<string[]> =>
  (await ui.findAll({ type: 'Button' })).flatMap(found => {
    const key = (found.props as { hotkey?: string }).hotkey

    return key === undefined ? [] : [key]
  })

// Off the terminal: text is proportional and lines have no fixed height, so
// nothing may be drawn in line characters, pulled up over what is above it,
// or coloured with a terminal's palette slot.
const SLOTS = {
  prose: 'ansi256(19)',
  prompt: 'ansi256(20)',
  tool: 'ansi256(21)',
  toolLine: 'ansi256(27)',
  toolBackground: 'ansi256(30)',
  codeBackground: 'ansi256(17)',
  separator: 'ansi256(32)',
  rowTint: 'ansi256(22)',
  spokenBackground: 'ansi256(36)',
}

const expectNoTerminalDrawing = async (ui: Drawing): Promise<void> => {
  const boxes = await ui.findAll({ type: 'Box' })
  const words = await ui.findAll({ type: 'Text' })

  for (const { props } of [...boxes, ...words]) {
    expect(JSON.stringify(props)).not.toContain('ansi256')
    expect(Number(props.marginTop ?? 0)).toBeGreaterThanOrEqual(0)
  }

  for (const { text } of words) expect(text).not.toMatch(/[│╰├─]/)
}

const desktopBars = async (ui: Drawing): Promise<unknown[]> =>
  (await ui.findAll({ type: 'Box' }))
    .filter(({ props }) => props.position === 'absolute')
    .map(({ props }) => props.backgroundColor)

// The tint behind a row: the background of the Box holding all of it.
const desktopTint = async (ui: Drawing): Promise<unknown> =>
  (await ui.findAll({ type: 'Box' })).find(({ props }) => props.position !== 'absolute')?.props.backgroundColor

// A reply's frame: a rounded border, its top and right clipped away.
const desktopFrame = async (ui: Drawing): Promise<Record<string, unknown>[]> =>
  (await ui.findAll({ type: 'Box' })).filter(({ props }) => props.borderStyle === 'round').map(({ props }) => props)

test('desktop: a reply gets a line down the left and along the bottom, with its time', { options: SLOTS }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'AssistantMessage',
    requestId: 'desktop reply',
    props: { text: '\u001b[2m[11:27:31]\u001b[0m Hello', isFirstOfReply: true },
  })

  expect(await shown(ui)).toBe('Hello')
  expect(await desktopFrame(ui)).toMatchObject([{ borderColor: '#c895bf', left: 0, bottom: 0.5, top: -1, right: -2 }])
  // The end of the bottom line, past the time.
  expect(await desktopBars(ui)).toContain('#c895bf')
  // Figures of one width, as the line is cut to fit them.
  expect((await ui.find({ type: 'Text', text: '11:27:31' }))?.props.tabular).toBe(true)
  await expectNoTerminalDrawing(ui)
  await ui.unmount()
})

test('desktop: a hex colour from the options is used as it is', { options: { prose: '#123456' } }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'AssistantMessage',
    requestId: 'desktop hex',
    props: { text: 'Hello', isFirstOfReply: true },
  })

  expect(await desktopFrame(ui)).toMatchObject([{ borderColor: '#123456' }])
  await ui.unmount()
})

test('desktop: a tool call is one quiet line beside a solid one', { options: SLOTS }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'ToolUse',
    requestId: 'desktop tool',
    props: { tool: 'Bash', input: { command: 'ls' }, isRunning: false, isErrored: false, isInterrupted: false },
  } as never)

  expect((await ui.find({ type: 'Text', text: /Bash\(ls\)/ }))?.props.color).toBe('inactive')
  expect(await desktopBars(ui)).toEqual(['#ebcb8b'])
  expect(await desktopTint(ui)).toBe('#ebcb8b14')
  await expectNoTerminalDrawing(ui)
  await ui.unmount()
})

test('desktop: a tint set as a hex colour is used as it is', { options: { toolBackground: '#123456' } }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'ToolUse',
    requestId: 'desktop tint',
    props: { tool: 'Bash', input: { command: 'ls' }, isRunning: false, isErrored: false, isInterrupted: false },
  } as never)

  expect(await desktopTint(ui)).toBe('#123456')
  await ui.unmount()
})

test('desktop: Bash output keeps its first lines, beside a solid line', { options: SLOTS }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'ToolResult',
    requestId: 'desktop output',
    props: { tool: 'Bash', output: { stdout: 'a\nb\nc\nd\ne', stderr: '' }, isErrored: false },
  } as never)

  expect(await texts(ui)).toBe('a|b|c|… +2 lines')
  expect(await desktopBars(ui)).toEqual(['#ebcb8b'])
  expect(await desktopTint(ui)).toBe('#ebcb8b14')
  await expectNoTerminalDrawing(ui)
  await ui.unmount()
})

test('desktop: your messages are drawn as the app draws them', { options: SLOTS }, async ($, on) => {
  engine(on)
  const ui = await $.ui.mount({
    plugin: PLUGIN,
    surface: 'desktop',
    component: 'UserMessage',
    requestId: 'desktop mine',
    props: { text: 'Hi', origin: { kind: 'composer' } },
  } as never)

  expect(await shown(ui)).toBe('Hi')
  expect(await ui.findAll({ type: 'Box' })).toHaveLength(0)
  await ui.unmount()
})

test('desktop: /replies shows its buttons without focus, in no line characters', { options: SLOTS }, async ($, on) => {
  replies(on)
  await $.session.start({ cwd: '/w', surface: 'desktop', isInteractive: true } as never)
  await openReplies($)

  const ui = await $.ui.mount({ ...repliesPane(false), surface: 'desktop' } as never)

  expect(await texts(ui)).toContain('Reply 2 of 2')
  expect(await texts(ui)).not.toContain('ctrl+x')
  await ui.press({ key: 'older' })
  expect(await texts(ui)).toContain('Plan')
  await expectNoTerminalDrawing(ui)
  await ui.unmount()
})
