// The /replies pane's data: the session's replies and plans, read from its
// transcript, and what `say` is given to read one aloud.

export type Reply = { kind: 'reply' | 'plan'; time: string; text: string }

type Entry = {
  type?: string
  isSidechain?: boolean
  timestamp?: string
  toolUseResult?: unknown
  message?: { id?: string; content?: unknown }
}

type Block = { type?: string; text?: string; name?: string; id?: string; input?: unknown; tool_use_id?: string }

// A prompt you typed: text, not a tool's result or a notice the engine
// wrapped in tags.
const isPrompt = (content: unknown): boolean =>
  typeof content === 'string'
    ? !content.trimStart().startsWith('<')
    : Array.isArray(content) &&
      (content as Block[]).some(block => block.type === 'text' && !(block.text ?? '').trimStart().startsWith('<'))

// Oldest first. A reply is all the text Claude wrote between one prompt and
// the next, its parts joined; a plan is the one you were shown, or with no
// answer yet, the one in the call.
export const repliesOf = (jsonl: string): Reply[] => {
  const items: Reply[] = []
  const plans = new Map<string, Reply>()
  const seen = new Set<string>()
  let current: Reply | undefined

  for (const line of jsonl.split('\n')) {
    let entry: Entry

    try {
      entry = JSON.parse(line) as Entry
    } catch {
      continue
    }

    if (entry.isSidechain) continue

    const content = entry.message?.content

    if (entry.type === 'user' && isPrompt(content)) {
      current = undefined
      continue
    }

    if (entry.type === 'user' && Array.isArray(content)) {
      for (const block of content as Block[]) {
        const plan = plans.get(block.tool_use_id ?? '')
        const result = entry.toolUseResult as { plan?: unknown } | undefined

        if (plan && typeof result?.plan === 'string' && result.plan !== '') plan.text = result.plan
        if (plan) plans.delete(block.tool_use_id ?? '')
      }
      continue
    }

    if (entry.type !== 'assistant' || !Array.isArray(content)) continue

    for (const block of content as Block[]) {
      if (block.type === 'tool_use' && block.name === 'ExitPlanMode') {
        const input = block.input as { plan?: unknown } | undefined
        const plan: Reply = {
          kind: 'plan',
          time: entry.timestamp ?? '',
          text: typeof input?.plan === 'string' ? input.plan : '',
        }

        plans.set(block.id ?? '', plan)
        items.push(plan)
        current = undefined
        continue
      }

      const text = block.type === 'text' ? (block.text ?? '').trim() : ''
      const key = `${entry.message?.id ?? ''}\n${text}`

      if (text === '' || seen.has(key)) continue

      seen.add(key)

      if (current === undefined) {
        current = { kind: 'reply', time: entry.timestamp ?? '', text }
        items.push(current)
      } else {
        current.text = `${current.text}\n\n${text}`
      }
    }
  }

  return items.filter(item => item.text.trim() !== '')
}

// HH:MM in local time, or nothing for a stamp that isn't one.
export const clockOf = (time: string): string => {
  const date = new Date(time)

  return Number.isNaN(date.getTime())
    ? ''
    : `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

// What is read aloud: the words, without code blocks, table rules or the
// marks of markdown, each paragraph or bullet a line of its own.
export const spokenOf = (text: string): string => {
  const lines: string[] = []
  let isFenced = false

  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      isFenced = !isFenced
      continue
    }

    if (isFenced || /^\s*([=\-|:]{3,}|\|[\s|:-]+\|)\s*$/.test(line)) continue

    const words = line
      .replace(/^\s*#{1,6}\s+/, '')
      .replace(/^\s*([-*+]|\d+[.)])\s+/, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/[*_`>|]/g, '')
      .trim()

    if (words !== '') lines.push(words)
  }

  return lines.join('\n')
}

// `say`'s voice and rate as System Settings > Accessibility > Spoken Content
// has them, from `defaults export com.apple.speech.voice.prefs -`: plain
// `say` ignores that voice. Rates are kept per voice, by creator and id; an
// id may be stored signed.
export const voiceArgs = (plist: string): string[] => {
  const value = (key: string, kind: string) =>
    new RegExp(`<key>${key}</key>\\s*<${kind}>([^<]*)</${kind}>`).exec(plist)?.[1]
  const name = value('SelectedVoiceName', 'string')

  if (name === undefined || name === '') return []

  const unsigned = (n: string | undefined) => (Number(n ?? 0) + 2 ** 32) % 2 ** 32
  const creator = Number(value('SelectedVoiceCreator', 'integer') ?? NaN)
  const id = unsigned(value('SelectedVoiceID', 'integer'))
  const rates = /<key>VoiceRateDataArray<\/key>\s*<array>([\s\S]*?)<\/array>\s*(<key>|<\/dict>)/.exec(plist)?.[1] ?? ''

  for (const [, entry] of rates.matchAll(/<array>([\s\S]*?)<\/array>/g)) {
    const numbers = [...(entry ?? '').matchAll(/<(?:integer|real)>([^<]*)</g)].map(match => match[1])

    if (Number(numbers[0]) === creator && unsigned(numbers[1]) === id && numbers[2] !== undefined) {
      return ['-v', name, '-r', String(Math.round(Number(numbers[2])))]
    }
  }

  return ['-v', name]
}
