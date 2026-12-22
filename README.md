# cc-readable-transcript

A Claude Code mod that makes the terminal transcript easier to scan.
Claude's replies, your messages and the spinner each get a thin coloured
frame, and tool calls shrink to quiet one-line rows.

![Background tasks, replies and the spinner](docs/notice.png)

## What it changes

- **Claude's replies:** a line down the left and along the bottom.
- **Sections in a reply:** a line of `=` after a blank line, with an
  optional line of `-` under it, becomes a faint rule across the frame, its
  ├ joined to the line down the left.
- **Headings in a reply:** bold, the top two levels in the frame's colour,
  in place of Claude Code's underlined italics. A reply with a heading or
  a separator is drawn by the mod; any other as Claude Code draws it.
- **Sections in a plan:** Claude Code shows a plan for approval from its
  file, in a dialog no mod draws, so the same separators are written into
  a plan file under `~/.claude/plans/` as a plain line of `─`.
- **Code blocks:** on a tint of their own, their language at the right of
  a row above them, in a reply with sections too.
- **Questions:** a `Question` line above the dialog, in the frame's
  colour. Claude Code draws the dialog itself; a mod draws only above it.
- **Tool icons:** each tool row starts with a glyph for its kind of tool:
  `$` Bash, `◆` reading and searching, `✎` writing and editing, `⇣` the
  web, `◇` agents, `✦` skills, `›` the rest.
- **The welcome:** framed as a reply: the version, model and plan, the
  folder, and the repository's branch, ● with changes not yet committed or
  ✔ without, and its last commit. No folder or git where the logo hides
  the folder.
- **Notices under the welcome:** quiet grey lines after a `›`.
- **Your messages:** the same frame, in another colour.
- **The spinner:** framed in yellow, on the tool rows' faint yellow tint,
  while a turn runs.
- **The "Worked for 12s" line after it:** framed in green, on a faint green
  tint.
- **Tool calls:** one grey row each, such as `Bash(npm test)`, with a yellow
  line down the left and a faint yellow tint behind. Failed ones turn red.
- **Bash output:** the first 3 lines in grey on the same tint, then a count of
  the rest.
- **Other tool output:** rows Claude Code draws itself, such as "Read 2 files"
  and edit diffs, on the same line and tint. Diffs keep their own colours.
- **Background task notices:** a green line when the task finished, red when it failed or was stopped.
- **Messages from other agents, under ctrl+o:** drawn as markdown, as
  Claude's replies are, under the line naming who sent them, with the tool
  rows' grey line down the left.
- **No jump while Claude writes:** a reply is drawn once, when it is complete.
  The cost: you don't see it appear line by line. Until it is done, only the
  spinner moves.
- **Esc keeps what was written:** a reply stopped part way stays on screen.
- **Spacing:** a blank row after tool output, so replies don't crowd it.

`ctrl+o` still shows the full, expanded transcript, Bash output included, with
tool rows on the same line and tint. A Bash call there, its whole command
and all its output, is in the tool rows' grey, so a long one stays quiet.

![A long reply](docs/long.png)

## Install

Tested on Claude Code 2.1.326. Older versions are untested and may not load
the mod.

At the prompt of a Claude Code terminal session:

```
/plugin install cc-readable-transcript --marketplace paulalden/cc-readable-transcript
```

Answer `y` to add the marketplace, then pick a scope with Enter.

From a shell:

```
claude plugin install cc-readable-transcript --marketplace paulalden/cc-readable-transcript
```

In the desktop app: click + next to the prompt box, then Plugins, Add
marketplace with `paulalden/cc-readable-transcript`, then Add plugin.

From a clone, which the tmux scripts in `bin/` need:

```
git clone https://github.com/paulalden/cc-readable-transcript /path/to/cc-readable-transcript
```

Then add its folder to `~/.claude/settings.json` in place of the install
above. Separate more than one folder with `:`.

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/cc-readable-transcript" } }
```

## Colours

Each colour is an option, set when you install or later in `/config`. A
colour is a hex code, a name such as `magenta`, or `ansi256(N)`. The
defaults are from [Nord](https://www.nordtheme.com).

| Option              | What it colours                                      | Default   |
| ------------------- | ---------------------------------------------------- | --------- |
| `prose`             | the frame around Claude's replies                    | `#c895bf` |
| `prompt`            | the frame around your messages                       | `#88c0d0` |
| `tool`              | tool rows and Bash output                            | `#616d85` |
| `toolLine`          | the line down the left of tool rows and their output | `#ebcb8b` |
| `toolBackground`    | the tint behind tool rows and their output           | `#343942` |
| `spinner`           | the frame around the spinner                         | `#ebcb8b` |
| `spinnerBackground` | the tint behind the spinner                          | `#343942` |
| `turnEnd`           | the frame around the "Worked for 12s" line           | `#464f62` |
| `turnEndBackground` | the tint behind the "Worked for 12s" line            | `#323842` |
| `done`              | a finished background task's line                    | `#a3be8c` |
| `error`             | failed tool rows, and a failed task's line           | `#bf616a` |
| `separator`         | the rule between a reply's sections, past its ├      | `#464f62` |
| `codeBackground`    | the tint behind a code block in a reply              | `#333a47` |

Or from a shell:

```
echo '{"prose":"#b48ead"}' | claude plugin configure cc-readable-transcript@cc-readable-transcript --values-stdin
```

That saves it in `~/.claude/settings.json`:

```json
{
  "pluginConfigs": {
    "cc-readable-transcript@cc-readable-transcript": {
      "options": { "prose": "#b48ead" }
    }
  }
}
```

Restart Claude Code to apply it.

Under tmux, `toolBackground`, `spinnerBackground` and `turnEndBackground`
left at their defaults become the grey Claude Code puts behind your messages: the 256 colours tmux
gets have no faint yellow or green.

## Reply width

`replyWidth` is the widest Claude's replies are drawn, in columns. In a wide
pane, set it to about 90 so each line stays short and the eye finds the next
line's start. The default, `0`, draws them as wide as the pane. A pane
narrower than the option is unaffected.

With a width set, the mod draws every reply itself, as row tints do:
Claude Code won't draw a reply inside a fixed width.

## Row tints

`rowTint` puts a faint band behind every other paragraph and top-level
bullet of a reply, so the wrapped lines of one idea read as a group and the
eye finds the right line start. Pick a colour a step up from your
background, apart from `codeBackground`. Empty, the default, draws no bands.

With it set, the mod draws every reply in the terminal, not only those with
separators or headings. Headings and code blocks keep their own look, and a
nested bullet shares its parent's band.

## Light terminals

The default colours and the Nord theme are made for dark backgrounds. On a
light one:

- **Keep Claude's own light theme:** leave `/theme` as it is.
- **Use your terminal's own colours:** `ansi256(0)` to `ansi256(15)` are the
  16 colours your terminal's theme sets, so they suit its background.
- **Not colour names:** Claude Code draws a name such as `magenta` in a fixed
  shade of its own.

```
echo '{"prose":"ansi256(5)","prompt":"ansi256(4)","tool":"ansi256(8)","toolLine":"ansi256(3)","toolBackground":"ansi256(7)","spinner":"ansi256(3)","spinnerBackground":"ansi256(7)","turnEnd":"ansi256(8)","turnEndBackground":"ansi256(7)","done":"ansi256(2)","error":"ansi256(1)"}' \
  | claude plugin configure cc-readable-transcript@cc-readable-transcript --values-stdin
```

Not yet tried on a light terminal.

## Theme

The plugin also brings a Claude theme, Nord, which the screenshots use:

- **Your messages:** a grey background and dimmer text.
- **Diffs:** GitHub's dark tints, softer than the default red and green.
- **Permission prompts:** Nord orange, `#d08770`. The Kitty theme names
  slot 33, `ansi256(33)`.
- **Mode labels:** plan mode in Nord frost, accept edits in Nord purple,
  auto mode in Nord yellow. The Kitty theme names slots 20, 34 and 27.
- **Inline code is not the theme's:** Claude Code draws it in xterm colour
  153 whatever the theme says. To change it, remap 153 in your terminal, as
  Kitty's `color153 #d08770` does for Nord orange.

Pick it in `/theme`, or in `~/.claude/settings.json`:

```json
{ "theme": "custom:cc-readable-transcript:nord" }
```

## Under tmux

Under tmux, Claude Code draws with 256 colours and rounds each hex code to
the nearest step of that palette. Dark tints suffer most: with the `nord`
theme, added and removed diff lines both turn the same grey.

For exact colours, point spare entries of your terminal's palette at them
and use `ansi256(N)`. The `nord-kitty` theme and the options below use
entries 17 to 32. In Kitty:

```
# kitty.conf
color17 #333a47
color18 #929cb0
color19 #c895bf
color20 #88c0d0
color21 #616d85
color23 #2e4440
color24 #4c3841
color25 #2e5f41
color26 #7f4044
color27 #ebcb8b
color28 #a3be8c
color29 #bf616a
color30 #343942
color31 #323842
color32 #464f62
# Optional: inline code, which a Claude theme can't set.
color153 #ebcb8b
```

Then in `~/.claude/settings.json`:

```json
{
  "theme": "custom:cc-readable-transcript:nord-kitty",
  "pluginConfigs": {
    "cc-readable-transcript@cc-readable-transcript": {
      "options": {
        "prose": "ansi256(19)",
        "prompt": "ansi256(20)",
        "tool": "ansi256(21)",
        "toolLine": "ansi256(27)",
        "toolBackground": "ansi256(30)",
        "spinner": "ansi256(27)",
        "spinnerBackground": "ansi256(30)",
        "turnEnd": "ansi256(32)",
        "turnEndBackground": "ansi256(31)",
        "done": "ansi256(28)",
        "error": "ansi256(29)"
      }
    }
  }
}
```

Anything else that draws with those palette entries changes too. Few
programs use them.

## /replies

`/replies` opens a pane above the prompt with Claude's replies and plans,
one at a time, newest first. Each is drawn as the transcript draws it,
frame and row tints included, away from the tool rows around it.

| Key       | Action                                                   |
| --------- | -------------------------------------------------------- |
| `j` / `k` | Older / newer reply                                      |
| `↑` / `↓` | Scroll the reply                                         |
| `s`       | Read it aloud; `s` again stops (macOS)                   |
| `Esc`     | Back to the prompt; `ctrl+x tab` comes back to the pane  |

Speech uses `say` in the voice and rate set in System Settings ›
Accessibility › Spoken Content. It reads a heading, paragraph or bullet
at a time, and the part being read sits on its own tint, set by the
`spokenBackground` option. Code blocks are skipped. The list comes from the session's
transcript, so replies from before the pane opened are there too, and a
reply joins it when its turn ends.

## Reading replies under tmux

Three scripts in `bin/` work on the frames the mod draws. They need tmux;
the mod itself, `/replies` included, works in any terminal.

- **`claude-replies.sh`:** a popup listing every reply and plan in the
  session, newest first, with the one picked shown below. Needs fzf 0.53 or
  later and Python 3. `s` reads the reply aloud with macOS `say`, in your
  System Settings voice, tinting each line as it is spoken.
- **`claude-reply-nav.sh`:** jumps between replies in copy mode, putting each
  at the top of the pane. `s` reads the highlighted one aloud.
- **`copy-clean.pl`:** strips the frames from text copied out of the pane, so
  a reply pastes as plain text with its wrapped lines joined.

They run from a clone of this repo: see Install. Bind them in
`tmux.conf`, with the path to your clone:

```
bind r display-popup -E -w 90 -h 90% "/path/to/cc-readable-transcript/bin/claude-replies.sh"
bind k run-shell '/path/to/cc-readable-transcript/bin/claude-reply-nav.sh start #{pane_id}'
bind -T copy-mode-vi Tab run-shell '/path/to/cc-readable-transcript/bin/claude-reply-nav.sh newer #{pane_id}'
bind -T copy-mode-vi BTab run-shell '/path/to/cc-readable-transcript/bin/claude-reply-nav.sh older #{pane_id}'
bind -T copy-mode-vi s run-shell '/path/to/cc-readable-transcript/bin/claude-reply-nav.sh say #{pane_id}'
set-hook -g pane-mode-changed "if -F '#{&&:#{!=:#{pane_in_mode},1},#{@claude_reply_snap}}' 'set -pu @claude_reply_snap'"
bind -T copy-mode-vi y send-keys -X copy-pipe-and-cancel "perl /path/to/cc-readable-transcript/bin/copy-clean.pl claude #{pane_width} | pbcopy"
```

The hook clears the copy of the pane `claude-reply-nav.sh` keeps while you
are in copy mode.

## Times on replies

With a timestamps plugin that prefixes replies with a dim `[HH:MM:SS]`, the
time moves to the right end of the reply's bottom line. Without one, the
line has no time.

## Stopped replies

![A reply stopped with Esc](docs/esc.png)

## Tested on

- **Claude Code:** 2.1.326 to 2.1.352.
- **View:** the standard terminal view, not fullscreen.
- **Terminal:** Kitty, inside tmux.
- **Not tested:** the desktop app, light terminals.

## Developing

- **Run it:** `claude --plugin-dir .` from a clone. Claude Code reloads the
  mod when its files change.
- **Test:** `claude plugin test .` runs `tests/register.test.tsx`.
- **Check:** `claude plugin validate .`
- **Type-check:** `npx -p typescript tsc -p .`, once Claude Code has loaded
  the mod and written its types to `.claude-plugin/types/`.

Changes are listed in [CHANGELOG.md](CHANGELOG.md).
