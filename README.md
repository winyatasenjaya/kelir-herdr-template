# Kelir

Template tampilan untuk [Herdr](https://herdr.dev) di macOS, Linux, dan Windows. Kelir adalah layar
tempat wayang dimainkan; sehari-hari juga berarti warna.

Tiga kolom: sidebar "garis metro" di kiri (satu garis berwarna per project, satu stasiun per tab),
terminal di tengah, dan panel Board di kanan dengan tombol PR, Issue, Kanban, Ringkasan, dan Worker
di baris atas. Ada mode terang ("kertas dan tinta") dan mode gelap.

**Mode gelap**

![Kelir, mode gelap](preview.png)

**Mode terang**

![Kelir, mode terang](preview-terang.png)

## Pasang

Buka Herdr sekali dulu, clone atau unduh repo ini, lalu jalankan dari dalam foldernya:

**macOS atau Linux**

```sh
./install.sh
```

**Windows** (PowerShell)

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

`-ExecutionPolicy Bypass` hanya berlaku untuk perintah itu; bawaan Windows menolak semua skrip.

Skrip menyalin satu layout, dua tema, dan lima mod ke folder pengaturan Herdr, menjalankan
`herdr-app check`, lalu pindah ke layout Kelir. File yang sudah ada tidak ditimpa. Foldernya
`$HERDR_APP_HOME`, kalau tidak ada `$XDG_CONFIG_HOME/herdr-app`, kalau tidak ada juga
`~/.config/herdr-app` (di Windows `%USERPROFILE%\.config\herdr-app`).

Berpindah antar layout: `cmd-shift-l` di macOS, `ctrl-shift-l` di Linux dan Windows.

### Yang dibutuhkan tiap bagian

| Bagian | macOS dan Linux | Windows |
| --- | --- | --- |
| Sidebar, Worker, Kanban, Ringkasan, CPU dan RAM, kuota Codex | tidak ada | tidak ada |
| PR dan Issue | `git`, dan `gh` atau `glab` yang sudah login | sama (`winget install GitHub.cli` atau `GLab.GLab`) |
| Biaya dan kuota Claude | hook status line, `jq` | hook status line |
| Baris opencode | `sqlite3` | `sqlite3` (`winget install SQLite.SQLite`) |

**Herdr yang memakai WSL:** pasang juga lewat `install.ps1` dari Windows, karena folder pengaturan
Herdr tetap di Windows. Tapi semua bacaan berjalan di dalam distro-nya, jadi `git`, `gh` atau `glab`,
`jq`, `sqlite3`, dan hook-nya dipasang di sana, seperti di Linux.

## Biaya dan kuota Claude

Kotak "Biaya hari ini" dan "Kuota Claude" membaca `~/.claude/herdr-board/<sesi>.json`. File itu
ditulis oleh hook dari JSON yang Claude Code kirim ke status line, jadi status line harus
memanggilnya. Skrip pemasang tidak mengubah status line Anda; ia hanya mencetak baris yang perlu
ditambahkan, dengan jalur yang sudah benar.

### macOS, Linux, dan WSL

- **Sudah punya skrip status line:** tambahkan setelah baris yang membaca stdin (`input=$(cat)`):

  ```sh
  printf '%s' "$input" | sh "$HOME/.config/herdr-app/mods/board/usage-hook.sh" >/dev/null 2>&1
  ```

  Di WSL jalurnya `/mnt/c/Users/NAMA/.config/herdr-app/mods/board/usage-hook.sh`.

- **Belum punya:** buat `~/.claude/statusline-command.sh` berisi

  ```sh
  #!/bin/sh
  input=$(cat)
  printf '%s' "$input" | sh "$HOME/.config/herdr-app/mods/board/usage-hook.sh" >/dev/null 2>&1
  printf '%s' "$input" | jq -r '.model.display_name // ""'
  ```

  lalu di `~/.claude/settings.json`:
  `"statusLine": { "type": "command", "command": "sh ~/.claude/statusline-command.sh" }`.

### Windows

- **Belum punya status line:** di `%USERPROFILE%\.claude\settings.json` tambahkan

  ```json
  "statusLine": { "type": "command", "command": "powershell -NoProfile -ExecutionPolicy Bypass -File \"C:/Users/NAMA/.config/herdr-app/mods/board/usage-hook.ps1\" -Line" }
  ```

  Pakai garis miring biasa (`/`). `-Line` menampilkan nama model sebagai status line.

- **Sudah punya skrip PowerShell:** tambahkan setelah JSON dari stdin dibaca (di sini ke `$raw`):

  ```powershell
  & "$env:USERPROFILE\.config\herdr-app\mods\board\usage-hook.ps1" -Json $raw
  ```

- **Sudah punya skrip `sh` (Git Bash):** tambahkan setelah `input=$(cat)`:

  ```sh
  printf '%s' "$input" | powershell -NoProfile -ExecutionPolicy Bypass -File "$HOME/.config/herdr-app/mods/board/usage-hook.ps1"
  ```

Angka muncul setelah status line digambar ulang (kirim satu pesan di Claude Code). Biaya adalah
harga setara API yang dilaporkan Claude Code, dihitung per hari sejak hook dipasang; kuota hanya
ada untuk akun langganan Claude.

## Hapus

Hapus dari folder pengaturan Herdr: `layouts/board.json`, `themes/board.json`,
`themes/board-dark.json`, dan folder `board`, `workers`, `board-tabs`, `board-files`,
`board-changes` di `mods`. Lalu hapus baris hook dari status line dan folder `~/.claude/herdr-board`.

## Catatan

- Nama file di dalam Herdr memakai `board`; "Kelir" adalah judul yang tampil di daftar layout.
- Jalur Windows diuji di Mac, dengan PowerShell 7 dan Herdr yang dibuat mengira dirinya di Windows,
  ditambah pemeriksaan kecocokan untuk PowerShell 5.1. Di PC Windows sungguhan belum pernah.
- Di Windows, CPU dan RAM dibaca tiap 30 detik (di macOS dan Linux 15 detik), karena tiap bacaan
  memulai PowerShell, yang jauh lebih berat daripada `ps`. Hanya selama panel Worker terlihat.
- Memakai mod bawaan `sheet-side` dan `sheet-pane`. Salinan mod Herdr di sini (lihat Lisensi) tetap
  di versi 0.1.21 dan tidak ikut diperbarui oleh Herdr.
- Untuk PR dan Issue, mod `board` menjalankan `git remote get-url origin` di folder tiap terminal
  lokal, lalu `glab` (GitLab) atau `gh` (GitHub) untuk membaca daftar yang terbuka. Hanya membaca,
  tiap 5 menit selama jendela terlihat. Klik kartu membuka URL-nya di browser.
  Jalur `gh` belum pernah diuji; jalur `glab` sudah.
- `workers` tidak menjalankan program apa pun.
- `RECIPE.md` adalah brief untuk membangun ulang dari nol kalau file ini tidak cocok dengan versi Herdr lain.
- `preview.png` dan `preview-terang.png` adalah foto Herdr yang dibuka terpisah, dengan project, agent,
  biaya, dan kuota contoh.
  Yang asli hanya angka CPU dan RAM mesin yang dipakai memotret.

## Lisensi

Kelir dibagikan dengan lisensi Apache-2.0, lihat `LICENSE`. Ini bukan proyek resmi Herdr.

Sebagian isinya berasal dari [Herdr](https://herdr.dev) 0.1.21, yang juga berlisensi Apache-2.0:

| Di sini | Asalnya di Herdr | Yang diubah |
| --- | --- | --- |
| `mods/board-tabs` | mod `sheet-tabs` | tombol Board dan terang/gelap; baris tab diganti nama project dan tab yang tampil |
| `mods/board-files`, `mods/board-changes` | mod `files` dan `changes` | tombol × |
| `layouts/board.json` | layout `main` | sidebar, baris atas, dan panel kanan |
| `themes/board-dark.json` | tema `atom-one-dark` | satu warna (bright black) |
| `mods/board`, `mods/workers` | beberapa fungsi kecil dari mod `agents`, `sheet-tabs`, dan `sheet-side` | selebihnya ditulis untuk Kelir |

Ikon panah, file, folder, dan Changes berasal dari [Lucide](https://lucide.dev), diambil dari Herdr;
lisensinya di `licenses/LICENSE-Lucide.txt`.
