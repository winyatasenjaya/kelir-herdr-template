# Memasang template Kelir ke Herdr di Windows. Tidak pernah menimpa file yang sudah ada.
# Dari folder ini:  powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
# Herdr yang memakai WSL juga dipasang dari sini: folder pengaturannya tetap di Windows.
# File ini sengaja ASCII murni: PowerShell 5.1 membaca skrip tanpa BOM sebagai ANSI.
$ErrorActionPreference = 'Stop'
$dest = if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME }
elseif ($env:XDG_CONFIG_HOME) { Join-Path $env:XDG_CONFIG_HOME 'herdr-app' }
else { Join-Path $env:USERPROFILE '.config\herdr-app' }
if (-not (Test-Path -LiteralPath $dest -PathType Container)) {
    Write-Host "Folder Herdr tidak ditemukan: $dest (jalankan Herdr sekali dulu)"
    exit 1
}

$mods = 'board', 'workers', 'board-tabs', 'board-files', 'board-changes'
$items = @('layouts\board.json', 'themes\board.json', 'themes\board-dark.json') + ($mods | ForEach-Object { "mods\$_" })
foreach ($item in $items) {
    $to = Join-Path $dest $item
    if (Test-Path -LiteralPath $to) {
        Write-Host "Sudah ada, dilewati: $to"
        continue
    }
    [void](New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to))
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $item) -Destination $to -Recurse
    Write-Host "Dipasang: $to"
}
# File dari ZIP unduhan membawa tanda "dari internet", dan kebijakan RemoteSigned menolak skrip bertanda itu.
Unblock-File -LiteralPath (Join-Path $dest 'mods\board\usage-hook.ps1') -ErrorAction SilentlyContinue

# Garis miring biasa: Claude Code menjalankan status line lewat Git Bash kalau ada, dan Git Bash memakan "\".
$hook = (Join-Path $dest 'mods\board\usage-hook.ps1') -replace '\\', '/'
$claude = Join-Path $env:USERPROFILE '.claude'
$called = Get-ChildItem -Path (Join-Path $claude '*') -Include 'settings.json', '*.ps1', '*.sh', '*.js', '*.cjs', '*.mjs' -File -ErrorAction SilentlyContinue |
    Select-String -SimpleMatch -Pattern 'usage-hook.' -Quiet
# Dipanggil paling akhir, setelah keluaran herdr-app: di tengah keluaran, petunjuk ini mudah terlewat.
function Write-StatusLineHint {
    if ($called -contains $true) {
        Write-Host 'Status line Claude Code sudah memanggil usage-hook.'
        return
    }
    Write-Host ''
    Write-Host 'SATU LANGKAH LAGI: kartu biaya dan kuota Claude di panel Board masih kosong sampai'
    Write-Host 'Claude Code memanggil usage-hook.ps1 dari status line-nya.'
    Write-Host "- Belum punya status line: tambahkan ini ke $(Join-Path $claude 'settings.json')"
    Write-Host ('  "statusLine": { "type": "command", "command": "powershell -NoProfile -ExecutionPolicy Bypass -File \"' + $hook + '\" -Line" }')
    Write-Host '- Sudah punya skrip PowerShell: tambahkan ini setelah JSON dari stdin dibaca (di sini ke $raw)'
    Write-Host "  & '$($hook -replace "'", "''")' -Json `$raw"
    Write-Host "Skrip sh atau Node, dan Claude Code di dalam WSL: lihat README.md bagian 'Biaya dan kuota Claude'."
    Write-Host ''
}

$found = Get-Command herdr-app -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
$app = if ($found) { $found.Path } else { Join-Path $env:LOCALAPPDATA 'Programs\herdr-app\herdr-app.exe' }
if (-not (Test-Path -LiteralPath $app)) {
    Write-Host 'herdr-app tidak ditemukan: buka Herdr lalu pilih layout Kelir (Ctrl+Shift+L).'
    Write-StatusLineHint
    exit 0
}

# herdr-app.exe adalah program jendela: PowerShell baru menunggunya kalau keluarannya disalurkan.
function Invoke-HerdrApp([string[]]$Arguments) {
    $ErrorActionPreference = 'Continue'
    & $app $Arguments 2>&1 | ForEach-Object { Write-Host "$_" }
    $LASTEXITCODE -eq 0
}
foreach ($mod in $mods) {
    if (-not (Invoke-HerdrApp 'check', (Join-Path $dest "mods\$mod"))) {
        Write-Host "Mod $mod tidak lolos pemeriksaan, jadi layout tidak diganti."
        exit 1
    }
}
# Tema krem "kertas dan tinta" jadi tema terang layout ini, dan board-dark jadi tema gelapnya.
# Memakai bentuk --name, bukan JSON: PowerShell 5.1 membuang tanda kutip di argumen JSON.
if ((Invoke-HerdrApp 'do', 'layout.switch', '--name', 'board') -and
    (Invoke-HerdrApp 'do', 'app.theme', '--name', 'board') -and
    (Invoke-HerdrApp 'do', 'app.theme', '--name', 'board-dark')) {
    Write-Host 'Selesai: layout Kelir aktif.'
} else {
    Write-Host 'Herdr belum terbuka: buka Herdr lalu pilih layout Kelir (Ctrl+Shift+L).'
}
Write-StatusLineHint
