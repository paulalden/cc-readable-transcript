# Changelog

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
