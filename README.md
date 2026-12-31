# Kelir

Layout untuk [Herdr](https://herdr.dev), buat yang sering menjalankan banyak agent sekaligus. Sekali lihat ketahuan mana yang masih jalan, mana yang sudah selesai, dan mana yang lagi nunggu jawaban.

Namanya dari kelir, layar putih di pertunjukan wayang kulit.

![Kelir mode gelap](preview.png)

![Kelir mode terang](preview-terang.png)

Di kiri ada daftar project. Tiap project digambar seperti garis metro, tab-tabnya jadi stasiun. Di tengah terminal seperti biasa. Di kanan ada panel Board yang isinya bisa diganti lewat tombol di atas:

- Worker, yang tampil pertama. Isinya agent yang perlu dijawab atau baru selesai, biaya hari ini, kuota Claude dan Codex, sama pemakaian CPU dan RAM.
- PR dan Issue yang masih terbuka di GitHub atau GitLab.
- Kanban, semua agent dikelompokkan per status.
- Ringkasan, satu kartu per project.
- Files dan Changes, bawaan Herdr.

Untuk ganti mode terang atau gelap, klik ikon matahari atau bulan di sebelah tombol PR.

## Install

Buka Herdr sekali dulu supaya folder config-nya terbentuk, lalu:

```sh
git clone https://github.com/winyatasenjaya/kelir-herdr-template.git
cd kelir-herdr-template
./install.sh
```

Di Windows, ganti baris terakhir dengan:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

Installer menyalin file Kelir ke folder config Herdr (biasanya `~/.config/herdr-app`) dan langsung mengaktifkan layout-nya. File yang sudah ada tidak ditimpa, jadi kalau mau update, hapus dulu yang lama. Daftarnya ada di bagian Uninstall.

Untuk pindah layout, tekan `cmd-shift-l` di macOS atau `ctrl-shift-l` di Windows dan Linux.

## Yang dibutuhkan

Sebagian besar langsung jalan. Yang butuh tambahan cuma ini:

- PR dan Issue butuh `git`, plus `gh` (GitHub) atau `glab` (GitLab) yang sudah login.
- Biaya dan kuota Claude butuh sedikit setting, caranya ada di bawah.
- Biaya opencode butuh `sqlite3`.

Kalau Herdr kamu pakai WSL, Kelir tetap di-install dari Windows lewat `install.ps1`. Program di atas dan hook Claude-nya dipasang di dalam WSL.

## Biaya dan kuota Claude

Angkanya diambil dari status line Claude Code, jadi status line kamu perlu memanggil skrip kecil dari Kelir. Installer tidak mengubah status line, cuma menampilkan baris yang perlu kamu tambahkan.

### macOS, Linux, dan WSL

Butuh `jq`. Kalau sudah punya skrip status line, tambahkan ini setelah `input=$(cat)`:

```sh
printf '%s' "$input" | sh "$HOME/.config/herdr-app/mods/board/usage-hook.sh" >/dev/null 2>&1
```

Di WSL path-nya jadi `/mnt/c/Users/NAMA/.config/herdr-app/mods/board/usage-hook.sh`. Ganti `NAMA` dengan nama user Windows kamu.

Kalau belum punya, buat file `~/.claude/statusline-command.sh`:

```sh
#!/bin/sh
input=$(cat)
printf '%s' "$input" | sh "$HOME/.config/herdr-app/mods/board/usage-hook.sh" >/dev/null 2>&1
printf '%s' "$input" | jq -r '.model.display_name // ""'
```

Lalu tambahkan ini di `~/.claude/settings.json`:

```json
"statusLine": { "type": "command", "command": "sh ~/.claude/statusline-command.sh" }
```

### Windows

Kalau belum punya status line, tambahkan ini di `%USERPROFILE%\.claude\settings.json`. Ganti `NAMA` dengan nama user kamu, dan biarkan garis miringnya `/`.

```json
"statusLine": { "type": "command", "command": "powershell -NoProfile -ExecutionPolicy Bypass -File \"C:/Users/NAMA/.config/herdr-app/mods/board/usage-hook.ps1\" -Line" }
```

Kalau sudah punya skrip PowerShell, tambahkan ini setelah JSON dari stdin dibaca. Di contoh ini JSON-nya ada di `$raw`:

```powershell
& "$env:USERPROFILE\.config\herdr-app\mods\board\usage-hook.ps1" -Json $raw
```

Kalau skripnya `sh` (Git Bash), tambahkan ini setelah `input=$(cat)`:

```sh
printf '%s' "$input" | powershell -NoProfile -ExecutionPolicy Bypass -File "$HOME/.config/herdr-app/mods/board/usage-hook.ps1"
```

Kalau skripnya Node (`.js` atau `.cjs`), tambahkan ini setelah JSON dari stdin dibaca. Di contoh ini JSON-nya ada di `input`:

```js
try {
  const hook = require('node:path').join(require('node:os').homedir(), '.config/herdr-app/mods/board/usage-hook.ps1');
  require('node:child_process').execFileSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', hook], { input, stdio: ['pipe', 'ignore', 'ignore'] });
} catch {
  // Hook gagal: status line tetap jalan.
}
```

Untuk file `.mjs`, `require` tidak tersedia, jadi pakai `import` untuk ketiga modul itu.

Setelah itu kirim satu pesan di Claude Code, nanti angkanya muncul. Biayanya dihitung pakai harga API, jadi kalau kamu langganan, itu bukan tagihan sungguhan. Kuota juga cuma ada di akun langganan.

## Uninstall

Pindah ke layout lain dulu, lalu hapus ini dari `~/.config/herdr-app`:

```
layouts/board.json
themes/board.json
themes/board-dark.json
mods/board
mods/board-changes
mods/board-files
mods/board-tabs
mods/workers
```

Baris `usage-hook` di status line dan folder `~/.claude/herdr-board` juga bisa dihapus.

## Catatan

- Di Windows belum pernah dicoba langsung, baru disimulasikan di Mac.
- PR dan Issue dari GitHub juga belum diuji. Yang GitLab sudah.
- Kelir cuma membaca PR dan issue, tidak mengubah apa pun di repo kamu.
- Beberapa mod di sini salinan dari Herdr 0.1.21. Kalau Herdr update, salinannya tidak ikut berubah.
- Nama file-nya `board`, bukan `kelir`. Kelir cuma judul yang tampil di Herdr.
- Screenshot di atas pakai data contoh.
- `RECIPE.md` itu spesifikasi lengkapnya, dalam bahasa Inggris. Bisa dikasih ke agent kalau mau bikin ulang untuk versi Herdr lain.

## Lisensi

[Apache-2.0](LICENSE). Kelir bukan proyek resmi Herdr.

Beberapa bagian diambil dari Herdr 0.1.21, yang juga Apache-2.0, lalu diubah:

- `mods/board-tabs` dari `sheet-tabs`. Ditambah tombol Board dan mode terang/gelap, baris tab-nya diganti nama project dan tab.
- `mods/board-files` dan `mods/board-changes` dari `files` dan `changes`. Ditambah tombol ×.
- `layouts/board.json` dari layout `main`. Yang diganti sidebar, baris atas, dan panel kanannya.
- `themes/board-dark.json` dari tema `atom-one-dark`. Beda satu warna.
- `mods/board` dan `mods/workers` ditulis khusus untuk Kelir, kecuali beberapa fungsi kecil dari `agents`, `sheet-tabs`, dan `sheet-side`.

Ikon panah, file, folder, dan Changes dari [Lucide](https://lucide.dev), lisensinya di [licenses/LICENSE-Lucide.txt](licenses/LICENSE-Lucide.txt).
