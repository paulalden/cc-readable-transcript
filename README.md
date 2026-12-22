<p align="center">
  <img width="320" alt="cc-readable-transcript logo: a prism splitting a beam of light into coloured lines of code" src="docs/logo.png" />
</p>

# cc-readable-transcript

A Claude Code mod that makes the terminal transcript easier to scan.
Replies, your messages and the spinner get thin coloured frames, and tool
calls shrink to quiet one-line rows.

![Your message, quiet tool rows, and a reply with row tints, a code block and a section rule](docs/overview.png)

## What it changes

- **Replies:** a line down the left and along the bottom, with the time if
  a timestamps plugin is installed.
- **Your messages:** the same frame, in another colour.
- **Sections:** a `===` line in a reply becomes a faint rule across the
  frame. In a plan file it becomes a line of `─`.
- **Headings:** bold, in the frame's colour.
- **Code blocks:** on their own tint, with the language above.
- **Tool calls:** one grey row each, with an icon for the kind of tool.
  Failed ones turn red.
- **Bash output:** the first 3 lines, then a count of the rest.
- **The spinner and "Worked for 12s" line:** framed in yellow and green.
- **Background tasks:** a green line when done, red when failed.
- **No jumping while Claude writes:** a reply appears once it's complete.
- **Esc keeps what was written:** a stopped reply stays on screen.

`ctrl+o` still shows everything in full.

![A longer reply, each paragraph and list item on its own band](docs/tints.png)

## Install

In Claude Code:

```
/plugin install cc-readable-transcript --marketplace paulalden/cc-readable-transcript
```

Answer `y` to add the marketplace, then press Enter.

The tmux scripts in `bin/` need a clone instead:

```
git clone https://github.com/paulalden/cc-readable-transcript /path/to/cc-readable-transcript
```

Then load it from `~/.claude/settings.json`:

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "/path/to/cc-readable-transcript" } }
```

## Options

Set them in `/config`. Colours take a hex code, a name such as `magenta`,
or `ansi256(N)`. The defaults are from [Nord](https://www.nordtheme.com).

| Option              | What it sets                                 | Default   |
| ------------------- | -------------------------------------------- | --------- |
| `prose`             | the frame around replies                     | `#c895bf` |
| `prompt`            | the frame around your messages               | `#88c0d0` |
| `tool`              | tool rows and Bash output                    | `#616d85` |
| `toolLine`          | the line beside tool rows                    | `#ebcb8b` |
| `toolBackground`    | the tint behind tool rows                    | `#343942` |
| `spinner`           | the frame around the spinner                 | `#ebcb8b` |
| `spinnerBackground` | the tint behind the spinner                  | `#343942` |
| `turnEnd`           | the frame around "Worked for 12s"            | `#464f62` |
| `turnEndBackground` | the tint behind "Worked for 12s"             | `#323842` |
| `done`              | a finished task's line                       | `#a3be8c` |
| `error`             | failed tool rows and tasks                   | `#bf616a` |
| `separator`         | the rule between sections                    | `#464f62` |
| `codeBackground`    | the tint behind code blocks                  | `#333a47` |
| `rowTint`           | a band behind every other paragraph          | none      |
| `spokenBackground`  | the part being read aloud in `/replies`      | `#434c5e` |
| `replyWidth`        | the widest a reply is drawn, in columns      | `0`, full |

- **Row tints:** help the eye find the right line start. Pick a colour one
  step up from your background.
- **Reply width:** about 90 keeps lines short in a wide pane.

Restart Claude Code after changing an option.

## /replies

`/replies` opens a pane with Claude's replies and plans, one at a time,
newest first, away from the tool rows.

| Key       | Action                                       |
| --------- | -------------------------------------------- |
| `j` / `k` | older / newer                                |
| `↑` / `↓` | scroll                                       |
| `s`       | read aloud, a paragraph at a time, the pane following; again to stop (macOS) |
| `Esc`     | back to the prompt; `ctrl+x tab` returns     |

Speech uses the voice set in System Settings › Accessibility › Spoken
Content.

![/replies reading a reply aloud, the part being read on its own tint](docs/replies.png)

## Theme

The plugin brings a Nord theme for Claude Code, used in the screenshots.
Pick it in `/theme`.

## Under tmux

tmux rounds colours to its 256-colour palette, so dark tints can blur
together. Default tints switch to grey under tmux.

For exact colours, set spare palette slots in your terminal and use
`ansi256(N)`. The `nord-kitty` theme uses slots 17 to 32. In `kitty.conf`:

```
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

### tmux scripts

Three scripts in `bin/`, run from a clone:

- **`claude-replies.sh`:** a popup of every reply, with speech. Needs fzf
  0.53+ and Python 3.
- **`claude-reply-nav.sh`:** jumps between replies in copy mode.
- **`copy-clean.pl`:** strips the frames from copied text.

![The replies popup under tmux](docs/popup.png)

In `tmux.conf`:

```
bind r display-popup -E -w 90 -h 90% "/path/to/cc-readable-transcript/bin/claude-replies.sh"
bind k run-shell '/path/to/cc-readable-transcript/bin/claude-reply-nav.sh start #{pane_id}'
bind -T copy-mode-vi Tab run-shell '/path/to/cc-readable-transcript/bin/claude-reply-nav.sh newer #{pane_id}'
bind -T copy-mode-vi BTab run-shell '/path/to/cc-readable-transcript/bin/claude-reply-nav.sh older #{pane_id}'
bind -T copy-mode-vi s run-shell '/path/to/cc-readable-transcript/bin/claude-reply-nav.sh say #{pane_id}'
set-hook -g pane-mode-changed "if -F '#{&&:#{!=:#{pane_in_mode},1},#{@claude_reply_snap}}' 'set -pu @claude_reply_snap'"
bind -T copy-mode-vi y send-keys -X copy-pipe-and-cancel "perl /path/to/cc-readable-transcript/bin/copy-clean.pl claude #{pane_width} | pbcopy"
```

## Tested on

Claude Code 2.1.326 to 2.1.352, in Kitty and tmux. Not tested on the
desktop app or light terminals.

## Developing

- **Run:** `claude --plugin-dir .`
- **Test:** `claude plugin test .`
- **Check:** `claude plugin validate .`

Changes are in [CHANGELOG.md](CHANGELOG.md).
