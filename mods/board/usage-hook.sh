#!/bin/sh
# Dipanggil dari status line Claude Code: menerima JSON status line di stdin dan menyimpan
# biaya serta kuota sesi itu ke ~/.claude/herdr-board/<session>.json untuk panel Board.
# Tidak mencetak apa pun dan tidak pernah menggagalkan status line.
command -v jq >/dev/null 2>&1 || exit 0
dir="$HOME/.claude/herdr-board"
mkdir -p "$dir" 2>/dev/null || exit 0
tmp=$(mktemp "$dir/.tmp.XXXXXX" 2>/dev/null) || exit 0
jq -c --argjson at "$(date +%s)" '{
  id: .session_id,
  cwd: (.workspace.current_dir // .cwd),
  model: .model.display_name,
  cost: .cost.total_cost_usd,
  duration_ms: .cost.total_duration_ms,
  five: .rate_limits.five_hour,
  week: .rate_limits.seven_day,
  at: $at
}' > "$tmp" 2>/dev/null
id=$(jq -r '.id // empty' "$tmp" 2>/dev/null)
case "$id" in
  ""|*[!A-Za-z0-9_-]*) rm -f "$tmp" ;;
  *) mv -f "$tmp" "$dir/$id.json" ;;
esac
# Sesi yang sudah seminggu tidak bergerak tidak perlu disimpan.
find "$dir" -type f \( -name '*.json' -o -name '.tmp.*' \) -mtime +7 -delete 2>/dev/null
exit 0
