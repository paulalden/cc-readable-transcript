#!/usr/bin/env bash
# Tests for the tmux tools in bin/: the copy cleaner, the replies popup and its
# helper, and jumping between replies, in a tmux server of the test's own.
#
#   bash tests/tools.test.sh
#
# Its files are left in the temporary folder, for the system to clear.

set -u

bin=$(cd "$(dirname "${BASH_SOURCE[0]}")/../bin" && pwd -P) || exit 1
work=$(mktemp -d "${TMPDIR:-/tmp}/reply-tools.XXXXXX") || exit 1
export HOME="$work/home" TMPDIR="$work" TZ=UTC PYTHONDONTWRITEBYTECODE=1
mkdir -p "$HOME/.claude/plans" "$work/fake" "$work/out" || exit 1

passed=0
failed=0

check() {
  local name=$1 got=$2 want=$3

  if [[ $got == "$want" ]]; then
    passed=$((passed + 1))
  else
    failed=$((failed + 1))
    printf 'FAIL %s\n  want: %q\n  got:  %q\n' "$name" "$want" "$got"
  fi
}

has() {
  local name=$1 got=$2 part=$3

  if [[ $got == *"$part"* ]]; then
    passed=$((passed + 1))
  else
    failed=$((failed + 1))
    printf 'FAIL %s\n  wanted it to hold: %q\n  got: %q\n' "$name" "$part" "$got"
  fi
}

plain() { sed $'s/\e\\[[0-9;]*m//g'; }

# --- copy-clean.pl -----------------------------------------------------------

clean() { perl "$bin/copy-clean.pl" "$@"; }

check 'copy: the bar, the sign and the border go' "$(clean claude 80 <<'T'
│ ⏺ Added the tax.
│
│   - one
│   - two
╰──── 12:34:56 ─
T
)" $'Added the tax.\n\n- one\n- two'

check 'copy: a border drawn by an older version' "$(clean claude 80 <<'T'
│ ⏺ Done.
└──── 12:34:56 ─
T
)" 'Done.'

check 'copy: a rule between sections is a blank line' "$(clean claude 80 <<'T'
│ ⏺ First.
├──────────
│   Second.
╰──── 12:34:56 ─
T
)" $'First.\n\nSecond.'

check 'copy: a wrapped line is joined up' "$(clean claude 30 <<'T'
│ ⏺ This line is wrapped at
│   thirty columns.
│   Short.
╰──── 12:34:56 ─
T
)" $'This line is wrapped at thirty columns.\nShort.'

check 'copy: line numbers go from a file' "$(clean claude 80 <<'T'
      1 def tax
      2   20
      3 end
T
)" $'def tax\n  20\nend'

check 'copy: an edit is left as the new code' "$(clean claude 80 <<'T'
      1  def tax
      2 -  10
      2 +  20
      3  end
T
)" $'def tax\n  20\nend'

numbered=$'      1 one\n      2 two'
check 'copy: another pane keeps its numbers' "$(clean zsh 80 <<<"$numbered")" "$numbered"
check 'copy: nothing in, nothing out' "$(clean claude 80 </dev/null)" ''

# --- claude-replies.py -------------------------------------------------------

helper() { python3 -I "$bin/claude-replies.py" "$@"; }

log="$work/session.jsonl"
cat >"$log" <<'J'
{"type":"user","timestamp":"2026-01-02T10:00:00Z","message":{"content":"add tax"}}
{"type":"assistant","timestamp":"2026-01-02T10:01:00Z","message":{"id":"a","content":[{"type":"text","text":"Looking."},{"type":"tool_use","id":"t","name":"Bash","input":{}}]}}
{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"t","content":"SECRET OUTPUT"}]}}
{"type":"assistant","isSidechain":true,"message":{"id":"s","content":[{"type":"text","text":"SUBAGENT"}]}}
{"type":"assistant","timestamp":"2026-01-02T10:02:00Z","message":{"id":"b","content":[{"type":"text","text":"**Added** tax."}]}}
{"type":"user","timestamp":"2026-01-02T11:00:00Z","message":{"content":"plan more"}}
{"type":"assistant","timestamp":"2026-01-02T11:01:00Z","message":{"id":"c","content":[{"type":"tool_use","id":"p","name":"ExitPlanMode","input":{"plan":"# More tax\n\nTL;DR\n\n## Steps\n\n1. Go"}}]}}
{"type":"user","timest
J
rows=$(helper extract "$log" "$work/out" 2>&1 | plain)
check 'replies: newest first, a plan by section' "$rows" \
  $'1\t    11:01  Plan 1/2 · More tax\n2\t    11:01  Plan 2/2 · Steps\n3\t 1  10:01  Added tax.'
check 'replies: one holds all its turn said, not tool output' \
  "$(cat "$work/out/3.md")" $'Looking.\n\n**Added** tax.'

printf '%s\n' '# Title' 'Some **bold words** and `code` here.' '- a list item that wraps' >"$work/out/9.md"
check 'replies: wrapped, with a list item indented' "$(helper render "$work/out/9.md" 20 | plain)" \
  $'Title\nSome bold words\nand code here.\n- a list item that\n  wraps'
has 'replies: bold is coloured' "$(helper render "$work/out/9.md" 80)" $'\e[1mbold words\e[0m'
echo '9 1' >"$work/out/speaking"
has 'replies: the line being read is tinted' "$(helper render "$work/out/9.md" 80)" $'\e[48;2;67;76;94mSome'

# --- Jumping between replies -------------------------------------------------

# tmux goes to a server of this test's own, never yours.
command -v tmux >/dev/null || { echo 'Install tmux to run these tests.' >&2; exit 1; }
printf '#!/bin/sh\nunset TMUX\nexec "%s" -f /dev/null -S "%s" "$@"\n' \
  "$(command -v tmux)" "$work/tmux" >"$work/fake/tmux"
chmod +x "$work/fake/tmux"
export PATH="$work/fake:$PATH"

cat >"$work/screen" <<'T'
│ ⏺ The first reply.
╰──── 10:00:00 ─

│ Ran a command

│ ⏺ The second reply,
│
│   on three lines.
╰──── 11:00:00 ─

│ a prompt being typed
T
tmux new-session -d -s test -x 60 -y 8 "cat '$work/screen'; sleep 60"
pane=$(tmux list-panes -t test -F '#{pane_id}')
for _ in $(seq 50); do
  [[ $(tmux capture-pane -p -t "$pane") != *typed* ]] || break
  sleep 0.1
done
nav() { "$BASH" "$bin/claude-reply-nav.sh" "$1" "$pane" 2>&1; }
picked() {
  tmux send -t "$pane" -X copy-selection-no-clear
  tmux show-buffer | clean claude 60
}
nav start
check 'jump: starts on the newest reply' "$(picked)" $'The second reply,\n\non three lines.'
nav older
check 'jump: older, past the tool row' "$(picked)" 'The first reply.'
nav older
check 'jump: stays when there is no older one' "$(picked)" 'The first reply.'
nav newer
check 'jump: newer' "$(picked)" $'The second reply,\n\non three lines.'

# s reads the highlighted reply, with a stand-in for the Mac's say.
printf '#!/bin/sh\n[ "$1" = -f ] && cat "$2" >"%s"\n' "$work/said" >"$work/fake/say"
printf '#!/bin/sh\nexit 1\n' >"$work/fake/defaults"
chmod +x "$work/fake/say" "$work/fake/defaults"
nav say
for _ in $(seq 50); do [ ! -s "$work/said" ] || break; sleep 0.1; done
check 'jump: s reads the reply out' "$(cat "$work/said" 2>&1)" $'The second reply,.\n\non three lines.'

# --- The popup's messages ----------------------------------------------------

printf '#!/bin/sh\ncat >"%s"\n' "$work/listed" >"$work/fake/fzf"
printf '#!/bin/sh\n[ ! -f "%s" ] || echo " 77 claude"\n' "$work/running" >"$work/fake/ps"
printf '#!/bin/sh\nexit 0\n' >"$work/fake/sleep"
chmod +x "$work/fake/fzf" "$work/fake/ps" "$work/fake/sleep"
popup() { TERM=xterm "$BASH" "$bin/claude-replies.sh" 2>&1; }

has 'popup: no Claude in the pane' "$(popup)" 'No Claude session in this pane'
touch "$work/running"
has 'popup: a session it cannot find' "$(popup)" 'Could not find the session'
mkdir -p "$HOME/.claude/sessions" "$HOME/.claude/projects/shop"
echo '{"sessionId":"abc"}' >"$HOME/.claude/sessions/77.json"
has 'popup: no transcript yet' "$(popup)" 'Could not find the transcript'
touch "$HOME/.claude/projects/shop/abc.jsonl"
has 'popup: no replies yet' "$(popup)" 'No replies yet'
cp "$log" "$HOME/.claude/projects/shop/abc.jsonl"
popup >/dev/null
check 'popup: lists the replies' "$(plain <"$work/listed")" "$rows"

tmux kill-server

echo "$passed passed, $failed failed"
[[ $failed -eq 0 ]]
