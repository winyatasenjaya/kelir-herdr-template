#!/bin/sh
# Memasang template Kelir ke Herdr di macOS atau Linux. Tidak pernah menimpa file yang sudah ada.
# Windows (juga yang memakai WSL): install.ps1.
set -eu
SRC="$(cd "$(dirname "$0")" && pwd)"
DEST="${HERDR_APP_HOME:-${XDG_CONFIG_HOME:-$HOME/.config}/herdr-app}"
[ -d "$DEST" ] || { echo "Folder Herdr tidak ditemukan: $DEST (jalankan Herdr sekali dulu)"; exit 1; }

for item in layouts/board.json themes/board.json themes/board-dark.json mods/board mods/workers mods/board-tabs mods/board-files mods/board-changes; do
  if [ -e "$DEST/$item" ]; then
    echo "Sudah ada, dilewati: $DEST/$item"
  else
    mkdir -p "$(dirname "$DEST/$item")"
    cp -R "$SRC/$item" "$DEST/$item"
    echo "Dipasang: $DEST/$item"
  fi
done

HOOK="$DEST/mods/board/usage-hook.sh"
if grep -qs "usage-hook.sh" "$HOME/.claude/statusline-command.sh" "$HOME/.claude/settings.json"; then
  echo "Status line Claude Code sudah memanggil usage-hook.sh."
else
  echo "Biaya dan kuota Claude: tambahkan baris ini ke skrip status line Claude Code, setelah input dibaca:"
  echo "  printf '%s' \"\$input\" | sh \"$HOOK\" >/dev/null 2>&1"
  echo "Lihat README.md bagian 'Biaya dan kuota Claude'."
fi

KEYS=ctrl-shift-l; [ "$(uname)" != Darwin ] || KEYS=cmd-shift-l
APP="$(command -v herdr-app || echo "$HOME/.local/bin/herdr-app")"
if [ -x "$APP" ]; then
  "$APP" check "$DEST/mods/board"
  "$APP" check "$DEST/mods/workers"
  "$APP" check "$DEST/mods/board-tabs"
  "$APP" check "$DEST/mods/board-files"
  "$APP" check "$DEST/mods/board-changes"
  # Tema krem "kertas dan tinta" jadi tema terang layout ini, dan board-dark jadi tema gelapnya.
  "$APP" do layout.switch '{"name":"board"}' && "$APP" do app.theme '{"name":"board"}' && "$APP" do app.theme '{"name":"board-dark"}' || echo "Herdr belum terbuka: buka Herdr lalu pilih layout Kelir ($KEYS)."
else
  echo "herdr-app tidak ditemukan: buka Herdr lalu pilih layout Kelir ($KEYS)."
fi
