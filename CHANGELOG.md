# Changelog

## Unreleased

- **Desktop app:** replies and tool rows get a solid coloured line, replies one
  along the bottom too, with no text cut off. The terminal's drawing is unchanged.
- **Tool rows on desktop:** they sit on a faint tint, as in the terminal.
- **`ansi256(N)` colours on desktop:** they name a terminal's palette slot, so
  the default for that option is used there.

## 0.23.1 (2026-12-27)

- **Reading a reply aloud in tmux:** `s` no longer runs lines together when
  they have no full stop, such as list items.

## 0.23.0 (2026-12-26)

- **Exact colours under tmux:** with `CLAUDE_CODE_TMUX_TRUECOLOR` set, the
  default tints are kept, not switched to grey. No palette slots needed.
- **Readable dim text in `nord`:** its `inactive` colour now matches
  `nord-kitty`'s.

## 0.22.0 (2026-12-22)

- **`/replies` follows the voice:** while `s` reads a reply aloud, the pane
  scrolls so the part being read sits at its top, even in a short pane.

## 0.21.0 (2026-12-22)

- **Readable dim text in `nord-kitty`:** its `inactive` colour, used for
  "Worked for 12s" and the times on reply borders, is now slot 21, the tool
  rows' grey: 4.8:1 on the tint, up from 1.4:1.
- **`/replies` with nothing to show** says replies appear once a turn ends.
  A forked session has no transcript until then.

## 0.20.0 (2026-12-22)

- **Speech follows the text:** `s` in `/replies` reads a reply a heading,
  paragraph or bullet at a time, and the part being read sits on a tint
  that moves with the voice. The new `spokenBackground` option sets it.
- **Fixed:** `/replies` buttons read `j: older`, not `j: j older`.
- **Fixed:** with `replyWidth` set, a plain reply no longer fails to draw.
  Claude Code refuses its own drawing inside a fixed width, so a capped
  reply is drawn by the mod.

## 0.19.0 (2026-12-21)

- **`/replies`:** a pane that shows Claude's replies and plans one at a
  time, newest first, drawn as the transcript draws them. `j` and `k` step
  through them, the arrows scroll, and on macOS `s` reads one aloud in the
  voice set in System Settings. It works in any terminal, tmux or not.

## 0.18.0 (2026-12-21)

- **Row tints:** the new `rowTint` option puts a faint band behind every
  other paragraph and top-level bullet of a reply, so the eye finds the
  right line start. With it set, every reply in the terminal is drawn by
  the mod. Off by default.
- **Rounded corners:** frames end in `╰` instead of `└`.
- **Reading replies under tmux:** the replies popup, reply jumping and the
  copy cleaner moved here from the author's dotfiles, in `bin/`. Both
  jumping and the cleaner know the rounded corner.

## 0.17.0 (2026-12-20)

- **Reply width:** the new `replyWidth` option caps how wide Claude's
  replies are drawn, frame and bottom line included, so lines stay short in
  a wide pane. Off by default.

## 0.16.0 (2026-12-08)

- **Headings in replies:** a line of `#` and a space, after a blank line
  and outside code, is drawn bold: `#` and `##` in the frame's colour, the
  rest in the text's own. A reply with a heading is now drawn by the mod,
  as one with a separator is.

## 0.15.0 (2026-12-08)

- **Code blocks:** on a tint of their own, the new `codeBackground`
  option, with their language at the right of a row above them. A reply
  drawn in sections gets the same: Claude Code isn't asked for its code
  blocks, so the mod draws them.
- **Questions:** a `Question` line above the dialog, in the frame's colour.
- **Tool icons:** a glyph before each tool row for its kind of tool.
- **The welcome:** framed as a reply, with the repository's branch, its
  state and last commit; none of it where the logo hides the folder, and
  no git for a copy of the header.
- **Notices under the welcome:** quiet grey, after a `›`.
- **Mode labels:** the themes set plan mode, accept edits and auto mode in
  Nord frost, purple and yellow.

## 0.14.0 (2026-12-08)

- **Plan separators:** the plan approval dialog shows a plan from its file,
  and no mod draws it, so a plan file Claude writes or edits under
  `~/.claude/plans/` gets its `=` and `-` separator lines as one line of
  `─` instead. An edit's old text is rewritten too, so it still matches.

## 0.13.0 (2026-12-07)

- **Section separators:** a line of `=` after a blank line, with an
  optional line of `-` under it, is drawn as a faint rule across the
  reply's frame, not as the characters: its `├` in the frame's colour, the
  line in Nord grey11, the new `separator` option. A heading underlined
  with `=`, and anything in a code block, are left alone.

## 0.12.0 (2026-12-02)

- **Messages from other agents under ctrl+o:** drawn as markdown, bold,
  code and fences as in Claude's replies, under the line naming who sent
  them, with the tool rows' grey line down the left. Folded, they stay
  Claude Code's one line.

## 0.11.0 (2026-11-30)

- **Turn end:** the line around "Worked for 12s" is grey, `#464f62`, not
  green, so it stands out less. The `turnEnd` option still sets it.
- **Bash under ctrl+o:** the whole command and all of its output, in the
  tool rows' grey, as in the normal view, so a long one stays quiet.

## 0.10.0 (2026-11-27)

- **ctrl+o:** tool calls and their output in the expanded transcript sit on
  the tool rows' line and tint, as in the normal view.
- **Bash output under ctrl+o:** shown in full, as Claude Code draws it, not
  cut to its first 3 lines.

## 0.9.0 (2026-11-27)

- **Tool output Claude Code draws itself:** "Read 2 files" rows, edit diffs,
  written files and the like sit on the tool rows' faint yellow tint, full
  width, as Bash output does. Diffs keep their own colours. ctrl+o leaves the
  tint off.

## 0.8.0 (2026-11-27)

- **The spinner:** sits on the tool rows' faint yellow tint while a turn
  runs, its line down the left too; the bottom line below the tint. A new
  option, `spinnerBackground`.

## 0.7.0 (2026-11-27)

- **Renamed** from `readable-transcript` to `cc-readable-transcript`, the
  repository too: `paulalden/cc-readable-transcript`. Installed under the old
  name? Remove it, install the new one, and rename `readable-transcript` to
  `cc-readable-transcript` in your settings: the `pluginConfigs` key and the
  theme, `custom:cc-readable-transcript:nord`.
- **"Worked for 12s":** the bottom line sits below the green tint, as under
  your messages, not in the middle of a tinted row.

## 0.6.0 (2026-11-27)

- **"Worked for 12s":** the line left when a turn ends is framed in green,
  apart from the yellow of the spinner and tool rows, and the whole box sits
  on a faint green tint: 3% of Nord green over Nord's background. Two new
  options, `turnEnd` and `turnEndBackground`.
- **Under tmux:** that tint left at its default is the grey behind your
  messages, as with the tool rows' tint.

## 0.5.0 (2026-11-27)

- **Tool rows:** a yellow line down the left of tool calls and their output,
  and a faint yellow tint behind tool calls and Bash output. Two new options,
  `toolLine` and `toolBackground`.
- **Under tmux:** the tint left at its default is the grey behind your
  messages, as tmux's 256 colours have no faint yellow.

## 0.4.0 (2026-11-26)

- **Tests:** `claude plugin test .` runs `tests/register.test.tsx`.
- **Stopped replies:** a reply stopped with Esc keeps its text for the whole
  session. Copies kept for finished replies are dropped when the next turn
  starts.
- **Failed last chunk:** when a hook beneath fails on a reply's last chunk,
  the reply is no longer shown in place of the next one.
- **README:** what holding replies back costs, light terminals, the tested
  version, and how to develop the mod.

## 0.3.0 (2026-11-26)

- **Theme:** a Nord Claude theme in two versions, `nord` in hex and
  `nord-kitty` for Kitty's palette under tmux.

## 0.2.1 (2026-11-26)

- **Stopped replies:** a reply stopped with Esc before any text no longer
  shows the previous reply's text.
- **README:** the right key for the options in `settings.json`.

## 0.2.0 (2026-11-26)

- First release.
