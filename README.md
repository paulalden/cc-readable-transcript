# readable-transcript

A Claude Code mod that makes the terminal transcript easier to scan.
Claude's replies, your messages and the spinner each get a thin coloured
frame, and tool calls shrink to quiet one-line rows.

![Background tasks, replies and the spinner](docs/notice.png)

## What it changes

- **Claude's replies:** a line down the left and along the bottom.
- **Your messages:** the same frame, in another colour.
- **The spinner:** framed while a turn runs, and the "Worked for 12s" line after it.
- **Tool calls:** one grey row each, such as `Bash(npm test)`. Failed ones turn red.
- **Bash output:** the first 3 lines in grey, then a count of the rest.
- **Background task notices:** a green line when the task finished, red when it failed or was stopped.
- **No jump while Claude writes:** a reply is drawn once, when it is complete.
- **Esc keeps what was written:** a reply stopped part way stays on screen.
- **Spacing:** a blank row after tool output, so replies don't crowd it.

`ctrl+o` still shows the full, expanded transcript.

![A long reply](docs/long.png)

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install readable-transcript --marketplace paulalden/readable-transcript
```

Answer `y` to add the marketplace, then pick a scope with Enter.

From a shell:

```
claude plugin install readable-transcript --marketplace paulalden/readable-transcript
```

In the desktop app: click + next to the prompt box, then Plugins, Add
marketplace with `paulalden/readable-transcript`, then Add plugin.

## Colours

Each colour is an option, set when you install or later in `/config`. A
colour is a hex code, a name such as `magenta`, or `ansi256(N)`. The
defaults are from [Nord](https://www.nordtheme.com).

| Option    | What it colours                                    | Default   |
| --------- | -------------------------------------------------- | --------- |
| `prose`   | the frame around Claude's replies                  | `#c895bf` |
| `prompt`  | the frame around your messages                     | `#88c0d0` |
| `tool`    | tool rows and Bash output                          | `#616d85` |
| `spinner` | the frame around the spinner and the closing line  | `#ebcb8b` |
| `done`    | a finished background task's line                  | `#a3be8c` |
| `error`   | failed tool rows, and a failed task's line         | `#bf616a` |

Or from a shell:

```
echo '{"prose":"#b48ead"}' | claude plugin configure readable-transcript@readable-transcript --values-stdin
```

That saves it in `~/.claude/settings.json`:

```json
{
  "pluginConfigs": {
    "readable-transcript@readable-transcript": {
      "options": { "prose": "#b48ead" }
    }
  }
}
```

Restart Claude Code to apply it.

### Exact colours under tmux

Under tmux, Claude Code draws with 256 colours, so a hex code shows as the
nearest of them. For the exact colour, set one of your terminal's palette
entries to it and use `ansi256(N)`. In Kitty:

```
# kitty.conf
color19 #c895bf
```

Then set `prose` to `ansi256(19)`. Pick entries nothing else you use draws
with.

## Times on replies

With a timestamps plugin that prefixes replies with a dim `[HH:MM:SS]`, the
time moves to the right end of the reply's bottom line. Without one, the
line has no time.

## Stopped replies

![A reply stopped with Esc](docs/esc.png)

## Tested on

- **Claude Code:** 2.1.326.
- **View:** the standard terminal view, not fullscreen.
- **Terminal:** Kitty, inside tmux.
- **Not tested:** the desktop app.
