# Versi Windows dari usage-hook.sh: Windows PowerShell 5.1 atau lebih baru, tanpa jq.
# Menerima JSON status line Claude Code lewat stdin, atau lewat -Json dari skrip status line lain,
# lalu menyimpan biaya serta kuota sesi itu ke ~/.claude/herdr-board/<session>.json untuk panel Board.
# Tidak pernah menggagalkan status line. Tidak mencetak apa pun, kecuali dengan -Line: nama model,
# supaya bisa langsung dipakai sebagai perintah status line.
# File ini sengaja ASCII murni: PowerShell 5.1 membaca skrip tanpa BOM sebagai ANSI.
param([string]$Json, [switch]$Line)
Set-StrictMode -Off
$ErrorActionPreference = 'Stop'
$utf8 = [System.Text.UTF8Encoding]::new($false)
$tmp = $null
try {
    if (-not $Json) {
        if (-not [Console]::IsInputRedirected) { return }
        # Dibaca sebagai UTF-8 langsung dari stdin; bawaannya memakai code page konsol.
        $Json = [System.IO.StreamReader]::new([Console]::OpenStandardInput(), $utf8).ReadToEnd()
    }
    $data = $Json | ConvertFrom-Json
    if ($Line) {
        # Ditulis sebagai byte, supaya code page konsol yang dipakai bersama tidak ikut berubah.
        $bytes = $utf8.GetBytes([string]$data.model.display_name + "`n")
        $out = [Console]::OpenStandardOutput()
        $out.Write($bytes, 0, $bytes.Length)
        $out.Flush()
    }
    $id = [string]$data.session_id
    if ($id -cnotmatch '\A[A-Za-z0-9_-]+\z') { return }
    $dir = Join-Path $env:USERPROFILE '.claude\herdr-board'
    [void](New-Item -ItemType Directory -Force -Path $dir)
    $cwd = if ($data.workspace.current_dir) { $data.workspace.current_dir } else { $data.cwd }
    $text = [ordered]@{
        id          = $id
        cwd         = $cwd
        model       = $data.model.display_name
        cost        = $data.cost.total_cost_usd
        duration_ms = $data.cost.total_duration_ms
        five        = $data.rate_limits.five_hour
        week        = $data.rate_limits.seven_day
        at          = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    } | ConvertTo-Json -Compress -Depth 5
    # Lewat file sementara, supaya panel tidak pernah membaca file yang baru setengah tertulis.
    $tmp = Join-Path $dir ('.tmp.' + [Guid]::NewGuid().ToString('N'))
    $file = Join-Path $dir "$id.json"
    [IO.File]::WriteAllText($tmp, $text + "`n", $utf8)
    if (Test-Path -LiteralPath $file) { [IO.File]::Replace($tmp, $file, [NullString]::Value) }
    else { [IO.File]::Move($tmp, $file) }
    # Sesi yang sudah seminggu tidak bergerak tidak perlu disimpan.
    $old = (Get-Date).AddDays(-7)
    Get-ChildItem -LiteralPath $dir -File -Force |
        Where-Object { ($_.Extension -eq '.json' -or $_.Name -like '.tmp.*') -and $_.LastWriteTime -lt $old } |
        Remove-Item -Force -ErrorAction SilentlyContinue
} catch {
    if ($tmp -and (Test-Path -LiteralPath $tmp)) { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
}
