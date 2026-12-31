// Board: panel kanan dengan lima tampilan (PR, Issue, Kanban, Ringkasan, Worker).
// Tampilan dipilih lewat shared "board.view" (tombol di tab bar "board-tabs").
// PR dan Issue: menjalankan `git remote get-url origin` di folder tiap terminal lokal, lalu
// `glab` (GitLab) atau `gh` (GitHub) untuk membaca daftar yang terbuka. Hanya membaca; memakai
// login CLI itu sendiri. Klik kartu membuka URL-nya di browser.
// Biaya dan kuota Claude: membaca ~/.claude/herdr-board/*.json, yang ditulis usage-hook.sh
// (Windows: usage-hook.ps1) setiap status line Claude Code digambar ulang. Sisanya data live Herdr.
// Bacaan di mesin ini memakai sh; di Windows tanpa WSL memakai Windows PowerShell.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, spaces, panes, layout, run, exec, checking, window, theme, settings, shared, setShared } from "herdr";

// Aksen untuk tema gelap; tema terang memakai versi yang sedikit lebih pekat. Diperbarui di awal tiap render.
let LIME = "#d7f25a", PINK = "#ff5fa2", CYAN = "#5fd4ff", ORANGE = "#ffb347", INK = "#14160f";
// Tema terang = gaya "kertas dan tinta": aksen jadi isian, garis dan tulisan warna tinta.
let PAPER = false;
const SHEET = "#fffdf7";
// Aksen sebagai warna tulisan: di kertas selalu tinta.
const pen = (t, color) => PAPER ? t.foreground : color;
// Gelap atau terang dibaca dari warna latar tema yang sedang dipakai.
function isDark() {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(theme().background ?? "");
  if (!m) return true;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}
function usePalette() {
  PAPER = !isDark();
  [LIME, PINK, CYAN, ORANGE, INK] = PAPER
    ? ["#c8f03c", "#ff7ab0", "#6fd3ff", "#ffb648", "#17150f"]
    : ["#d7f25a", "#ff5fa2", "#5fd4ff", "#ffb347", "#14160f"];
}
// Dengan WSL, exec berjalan di dalam distro-nya, jadi jalur sh tetap dipakai.
const onWindows = () => window()?.platform === "windows" && !settings()?.wsl;
// Windows PowerShell 5.1 ada di semua Windows 10/11. Keluarannya disamakan: UTF-8 dan akhir baris \n.
async function powershell(script, timeout) {
  const r = await exec("powershell", ["-NoProfile", "-NonInteractive", "-Command", `[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)\n${script}`], { timeout });
  return { ...r, stdout: r.stdout.replace(/\r\n/g, "\n") };
}
// Kutip tunggal PowerShell; kutip lengkung juga dianggapnya kutip.
const psQuote = (text) => `'${text.replace(/['\u2018\u2019\u201a\u201b]/g, "$&$&")}'`;
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const USAGE_EVERY = 60000;
// glab membaca paling banyak 100 per halaman: sampai PAGES halaman per daftar. gh menerima batasnya langsung.
const REFRESH = 5 * 60000, PAGE = 100, PAGES = 3, PER_REPO = PAGE * PAGES, MAX_REPOS = 12;
const VIEWS = { pr: "PR", issue: "ISSUE", kanban: "KANBAN", ringkasan: "RINGKASAN", worker: "WORKER" };

// Sama seperti mod agents: buang glyph status di depan judul.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

// Judul agent kalau memang bercerita, bukan alamat terminal atau nama programnya.
function telling(a) {
  const title = clean(a?.title);
  return title && title !== a.address && title !== a.program?.name ? title : null;
}

function greeting(h) {
  if (h < 4) return "Udah larut";
  if (h < 11) return "Selamat pagi";
  if (h < 15) return "Selamat siang";
  if (h < 18) return "Selamat sore";
  if (h < 22) return "Selamat malam";
  return "Udah larut";
}

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}j` : `${Math.floor(h / 24)}h`;
}

// "https://user:token@host/group/repo.git" atau "git@host:group/repo.git" menjadi { host, path }, tanpa kredensial.
function parseRemote(url) {
  const m = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?([^:/]+)[:/](.+?)(?:\.git)?\/?$/i.exec((url ?? "").trim());
  return m ? { host: m[1].toLowerCase(), path: m[2] } : null;
}

const money = (n) => `$${n.toFixed(2)}`;
const two = (n) => String(n).padStart(2, "0");
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const clock = (ms) => { const d = new Date(ms); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const dateClock = (ms) => { const d = new Date(ms); return `${two(d.getDate())}/${two(d.getMonth() + 1)} ${clock(ms)}`; };

// Biaya sesi Claude Code bersifat kumulatif: biaya hari ini = biaya sekarang dikurangi biaya saat
// hari berganti. `base` per sesi disimpan di localStorage supaya bertahan saat Herdr dibuka ulang.
function todayCost(sessions, store, now) {
  const day = dayOf(now);
  const next = {}, rows = [];
  for (const s of sessions) {
    if (typeof s.cost !== "number" || typeof s.id !== "string") continue;
    const seenToday = dayOf(s.at * 1000) === day;
    let rec = store[s.id];
    if (!rec) {
      // Pertama kali terlihat: sesi yang mulai hari ini dihitung penuh, yang lebih lama dihitung dari sekarang.
      const startedToday = typeof s.duration_ms === "number" && dayOf(s.at * 1000 - s.duration_ms) === day;
      rec = { day, base: seenToday && startedToday ? 0 : s.cost, last: s.cost };
    } else if (rec.day !== day && seenToday) {
      rec = { day, base: rec.last, last: s.cost };
    } else {
      rec = { ...rec, last: s.cost };
    }
    if (s.cost < rec.base) rec.base = 0;
    next[s.id] = rec;
    if (seenToday && rec.day === day && s.cost - rec.base > 0.004)
      rows.push({ id: s.id, name: (s.cwd ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "sesi", cost: s.cost - rec.base });
  }
  rows.sort((a, b) => b.cost - a.cost);
  return { store: next, rows, total: rows.reduce((n, r) => n + r.cost, 0) };
}

// Kuota dari sesi yang paling baru melapor; jendela yang sudah lewat waktu reset-nya dianggap 0.
function quotaOf(sessions, now) {
  const latest = [...sessions].filter((s) => s.five || s.week).sort((a, b) => b.at - a.at)[0];
  if (!latest) return [];
  const one = (label, q, format) => {
    if (typeof q?.used_percentage !== "number") return null;
    const reset = typeof q.resets_at === "number" ? q.resets_at * 1000 : null;
    const passed = reset !== null && reset <= now;
    return { label, pct: passed ? 0 : Math.max(0, Math.min(100, q.used_percentage)), note: passed ? "sudah reset" : reset ? `reset ${format(reset)}` : "" };
  };
  return [one("5 JAM", latest.five, clock), one("7 HARI", latest.week, dateClock)].filter(Boolean);
}

// Kuota Codex: Codex CLI mencatat rate_limits di berkas sesinya (~/.codex/sessions/**/rollout-*.jsonl,
// event token_count). Format ini tidak resmi, jadi tiap kunci boleh tidak ada. Baris terbaru yang dipakai.
const CODEX_MARK = "===CODEX===";
const CODEX_SCRIPT = `d="$HOME/.codex/sessions"; echo "${CODEX_MARK}"
[ -d "$d" ] && for f in $(find "$d" -name 'rollout-*.jsonl' -mtime -8 2>/dev/null | xargs ls -t 2>/dev/null | head -6); do
  l=$(grep '"rate_limits"' "$f" | tail -1); [ -n "$l" ] && { printf '%s\\n' "$l"; break; }
done; true`;
function codexQuota(text, now) {
  let line;
  try { line = JSON.parse(text.trim().split("\n").pop() || "null"); } catch { return []; }
  const limits = line?.payload?.rate_limits ?? line?.payload?.info?.rate_limits ?? line?.rate_limits;
  if (!limits) return [];
  const at = Date.parse(line.timestamp ?? "") || now;
  const one = (q, fallback) => {
    if (typeof q?.used_percent !== "number") return null;
    const minutes = q.window_minutes ?? fallback;
    const reset = typeof q.resets_at === "number" ? q.resets_at * 1000
      : typeof q.resets_in_seconds === "number" ? at + q.resets_in_seconds * 1000 : null;
    const passed = reset !== null && reset <= now;
    const label = minutes >= 1440 ? `${Math.round(minutes / 1440)} HARI` : `${Math.round(minutes / 60)} JAM`;
    return { label, pct: passed ? 0 : Math.max(0, Math.min(100, q.used_percent)),
      note: passed ? "sudah reset" : reset ? `reset ${(minutes >= 1440 ? dateClock : clock)(reset)}` : "" };
  };
  return [one(limits.primary, 300), one(limits.secondary, 10080)].filter(Boolean);
}

// opencode: sesi ada di database SQLite-nya; tiap jawaban (session_message bertipe assistant) mencatat
// cost dan tokens. Dibaca hanya-baca lewat sqlite3, dijumlahkan per sesi untuk jawaban sejak awal hari ini.
// opencode tidak mencatat kuota, jadi yang ada hanya biaya dan token.
const OPENCODE_MARK = "===OPENCODE===";
const opencodeSql = (since) => `select coalesce(sum(json_extract(m.data,'$.cost')),0), coalesce(sum(json_extract(m.data,'$.tokens.input')+json_extract(m.data,'$.tokens.output')+json_extract(m.data,'$.tokens.reasoning')),0), s.directory from session_message m join session_v2 s on s.id=m.session_id where m.type='assistant' and m.time_created>=${since} group by s.id`;
const opencodeScript = (since) => `echo "${OPENCODE_MARK}"
db="\${XDG_DATA_HOME:-$HOME/.local/share}/opencode/opencode.db"
[ -f "$db" ] && command -v sqlite3 >/dev/null && sqlite3 -readonly -separator '|' "$db" "${opencodeSql(since)}" 2>/dev/null; true`;
function opencodeToday(text) {
  const rows = text.split("\n").map((line) => line.split("|")).filter((c) => c.length >= 3)
    .map(([cost, tokens, ...dir]) => ({ name: `opencode ${dir.join("|").split(/[\\/]/).filter(Boolean).pop() ?? ""}`.trim(), cost: Number(cost) || 0, tokens: Number(tokens) || 0 }));
  return { rows, cost: rows.reduce((n, r) => n + r.cost, 0), tokens: rows.reduce((n, r) => n + r.tokens, 0) };
}

// Semua bacaan biaya dan kuota sekali jalan: sesi Claude, lalu Codex, lalu opencode, dipisah penandanya.
const usageScript = (since) => `for f in "$HOME"/.claude/herdr-board/*.json; do [ -f "$f" ] && cat "$f" && echo; done
${CODEX_SCRIPT}
${opencodeScript(since)}`;
const usageScriptWindows = (since) => `$h=$env:USERPROFILE
Get-ChildItem -LiteralPath (Join-Path $h '.claude\\herdr-board') -Filter '*.json' -File -ErrorAction SilentlyContinue | ForEach-Object { [IO.File]::ReadAllText($_.FullName).Trim() }
'${CODEX_MARK}'
$key=[char]34+'rate_limits'+[char]34
Get-ChildItem -LiteralPath (Join-Path $h '.codex\\sessions') -Filter 'rollout-*.jsonl' -File -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime -gt (Get-Date).AddDays(-8) } | Sort-Object LastWriteTime -Descending | Select-Object -First 6 | ForEach-Object { Select-String -LiteralPath $_.FullName -SimpleMatch -Pattern $key | Select-Object -Last 1 } | Select-Object -First 1 -ExpandProperty Line
'${OPENCODE_MARK}'
$data=if ($env:XDG_DATA_HOME) { $env:XDG_DATA_HOME } else { Join-Path $h '.local\\share' }
$db=Join-Path $data 'opencode\\opencode.db'
if ((Test-Path -LiteralPath $db) -and (Get-Command sqlite3 -ErrorAction SilentlyContinue)) { sqlite3 -readonly -separator '|' $db ${psQuote(opencodeSql(since))} }`;
const compact = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(1)}jt` : n >= 1000 ? `${(n / 1000).toFixed(n >= 1e5 ? 0 : 1)}rb` : String(n);

const firstLine = (s) => (s ?? "").trim().split("\n")[0].slice(0, 160);

async function json(cmd, args, cwd) {
  const r = await exec(cmd, args, { cwd, timeout: 30000 });
  if (r.code !== 0) throw new Error(firstLine(r.stderr) || `${cmd} gagal (kode ${r.code})`);
  return JSON.parse(r.stdout);
}

// Semua halaman daftar glab, berhenti di halaman yang tidak penuh.
async function glabList(what, cwd) {
  const all = [];
  for (let page = 1; page <= PAGES; page++) {
    const got = await json("glab", [what, "list", "--output", "json", "--per-page", String(PAGE), "--page", String(page)], cwd);
    all.push(...got);
    if (got.length < PAGE) break;
  }
  return all;
}

// Daftar terbuka satu repo, disamakan bentuknya antara GitLab (glab) dan GitHub (gh).
async function loadRepo(repo, me) {
  const base = { repo: repo.name };
  if (repo.cli === "glab") {
    const [prs, issues] = await Promise.all([
      glabList("mr", repo.cwd),
      glabList("issue", repo.cwd),
    ]);
    return {
      prs: prs.map((m) => ({ ...base, ref: `!${m.iid}`, title: m.title, url: m.web_url, author: m.author?.username ?? "", draft: Boolean(m.draft),
        updated: Date.parse(m.updated_at), detail: m.source_branch, mine: m.author?.username === me,
        review: (m.reviewers ?? []).some((u) => u.username === me) })),
      issues: issues.map((m) => ({ ...base, ref: `#${m.iid}`, title: m.title, url: m.web_url, author: m.author?.username ?? "", draft: false,
        updated: Date.parse(m.updated_at), detail: (m.labels ?? []).join(", "), mine: (m.assignees ?? []).some((u) => u.username === me), review: false })),
    };
  }
  const [prs, issues] = await Promise.all([
    json("gh", ["pr", "list", "--limit", String(PER_REPO), "--json", "number,title,url,author,isDraft,updatedAt,headRefName,reviewRequests"], repo.cwd),
    json("gh", ["issue", "list", "--limit", String(PER_REPO), "--json", "number,title,url,author,updatedAt,labels,assignees"], repo.cwd),
  ]);
  return {
    prs: prs.map((m) => ({ ...base, ref: `#${m.number}`, title: m.title, url: m.url, author: m.author?.login ?? "", draft: Boolean(m.isDraft),
      updated: Date.parse(m.updatedAt), detail: m.headRefName, mine: m.author?.login === me,
      review: (m.reviewRequests ?? []).some((u) => u.login === me) })),
    issues: issues.map((m) => ({ ...base, ref: `#${m.number}`, title: m.title, url: m.url, author: m.author?.login ?? "", draft: false,
      updated: Date.parse(m.updatedAt), detail: (m.labels ?? []).map((l) => l.name).join(", "), mine: (m.assignees ?? []).some((u) => u.login === me), review: false })),
  };
}

const SECTIONS = [
  { status: "blocked", title: "PERLU DIJAWAB", badge: "PUTUSAN", get color() { return LIME; }, empty: "Tidak ada yang menunggu jawaban." },
  { status: "working", title: "DIKERJAIN", badge: "JALAN", get color() { return CYAN; }, empty: "Tidak ada yang sedang berjalan." },
  { status: "done", title: "SELESAI", badge: "SELESAI", get color() { return PINK; }, empty: "Belum ada yang baru selesai." },
  { status: "idle", title: "SIAGA", badge: "IDLE", color: null, empty: "Tidak ada worker siaga." },
];
const section = (status) => SECTIONS.find((s) => s.status === status);

// CPU dan RAM mesin ini: satu perintah ringan tiap MACHINE_EVERY, hanya selama panel Worker terlihat.
// Di Windows tiap bacaan memulai PowerShell, yang jauh lebih berat daripada ps, jadi jedanya dua kali lipat.
const MACHINE_EVERY = 15000, MACHINE_EVERY_WINDOWS = 30000;
const MACHINE_SCRIPT = `ps -A -o pid=,ppid=,%cpu=,rss=
echo ---
if [ "$(uname)" = Darwin ]; then echo "ncpu $(sysctl -n hw.ncpu)"; echo "mem $(sysctl -n hw.memsize)"; vm_stat
else echo "ncpu $(nproc)"; cat /proc/meminfo; fi`;
// Windows tidak punya %CPU per proses yang murah: yang dicetak waktu CPU total tiap proses (ms), dan
// persennya dihitung dari selisih dua bacaan. Tiap proses: pid, induk, waktu CPU, RAM (kB), waktu mulai (detik).
const MACHINE_SCRIPT_WINDOWS = `$ErrorActionPreference='Stop'
'at '+[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,KernelModeTime,UserModeTime,WorkingSetSize,CreationDate | ForEach-Object {
$born=if ($_.CreationDate) { [DateTimeOffset]::new($_.CreationDate).ToUnixTimeSeconds() } else { 0 }
'{0} {1} {2} {3} {4}' -f $_.ProcessId,$_.ParentProcessId,[long](($_.KernelModeTime+$_.UserModeTime)/10000),[long]($_.WorkingSetSize/1024),$born }
'---'
'ncpu '+[Environment]::ProcessorCount
$os=Get-CimInstance Win32_OperatingSystem -Property TotalVisibleMemorySize,FreePhysicalMemory
'MemTotal: '+$os.TotalVisibleMemorySize+' kB'
'MemAvailable: '+$os.FreePhysicalMemory+' kB'`;
// before: bacaan Windows sebelumnya ({ at, procs }); yang lebih tua dari STALE tidak dipakai.
const STALE = 90000;
function parseMachine(text, before) {
  const cut = text.indexOf("\n---\n");
  if (cut === -1) return null;
  const out = text.slice(cut + 5);
  const at = Number(/^at (\d+)/.exec(text)?.[1] ?? 0);
  const span = at && before && at - before.at < STALE ? at - before.at : 0;
  // Tiap proses: pid, induk, %CPU (dari satu core), RSS dalam kB.
  const procs = new Map();
  let cpu = 0;
  for (const line of text.slice(0, cut).split("\n")) {
    const [pid, ppid, load, rss, born = 0] = line.trim().split(/\s+/).map(Number);
    if (!pid) continue;
    let pc = load || 0;
    if (at) {
      const was = span ? before.procs.get(pid) : null;
      const spent = was?.born === born ? load - was.spent : span && born * 1000 >= before.at ? load : 0;
      pc = span ? (Math.max(0, spent) / span) * 100 : 0;
    }
    procs.set(pid, { ppid, cpu: pc, rss: rss || 0, born, spent: load });
    cpu += pc;
  }
  const num = (re) => { const m = re.exec(out); return m ? Number(m[1]) : null; };
  const ncpu = num(/^ncpu (\d+)/m);
  if (!ncpu) return null;
  let total = num(/^mem (\d+)/m), used = null;
  if (total) {
    const page = num(/page size of (\d+) bytes/) ?? 4096;
    const pages = (name) => num(new RegExp(`${name}:\\s+(\\d+)`)) ?? 0;
    used = (pages("Pages active") + pages("Pages wired down") + pages("Pages occupied by compressor")) * page;
  } else {
    const kb = (name) => num(new RegExp(`^${name}:\\s+(\\d+) kB`, "m"));
    total = (kb("MemTotal") ?? 0) * 1024;
    used = total - (kb("MemAvailable") ?? 0) * 1024;
  }
  if (!total) return null;
  return { cpu: Math.min(100, Math.round(cpu / ncpu)), ncpu, used, total, ram: Math.round((used / total) * 100), procs, at, first: Boolean(at) && !span };
}

// Pemakaian tiap terminal lokal: proses akarnya (terminals().pid) beserta semua turunannya.
function usageByTerminal(procs) {
  const kids = new Map();
  for (const [pid, p] of procs) {
    if (!kids.has(p.ppid)) kids.set(p.ppid, []);
    kids.get(p.ppid).push(pid);
  }
  const rows = [];
  for (const k of terminals()) {
    if (k.state !== "live" || !k.pid || k.address.includes("/") || !procs.has(k.pid)) continue;
    let cpu = 0, rss = 0, count = 0;
    const seen = new Set(), stack = [k.pid];
    while (stack.length) {
      const pid = stack.pop();
      if (seen.has(pid)) continue;
      seen.add(pid);
      const p = procs.get(pid);
      if (!p) continue;
      cpu += p.cpu; rss += p.rss; count += 1;
      // Windows memakai ulang nomor proses: "anak" yang lebih tua dari induknya milik proses lain.
      stack.push(...(kids.get(pid) ?? []).filter((kid) => procs.get(kid).born >= p.born));
    }
    rows.push({ address: k.address, space: k.labels?.["herdr.space"], title: k.title, program: k.program?.name, cpu, rss, count });
  }
  return rows.sort((x, y) => y.rss - x.rss);
}
const memory = (kb) => kb >= 1048576 ? `${(kb / 1048576).toFixed(1)} GB` : `${Math.round(kb / 1024)} MB`;
const TOP_WORKERS = 5;
const gb = (bytes) => (bytes / 1073741824).toFixed(1);

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export default class Board extends View {
  init(_props, cx) {
    this.folded = new Set();
    this.git = { loading: false, at: 0, repos: [], prs: [], issues: [], errors: [] };
    this.usage = { at: 0, rows: [], total: 0, quota: [], codex: [] };
    if (!checking()) this.start(cx);
  }

  // Saat Herdr baru dibuka, init berjalan sebelum window(), panes() dan terminals() terisi; ketiganya
  // datang bersamaan sesaat kemudian. Tanpa menunggu, daftar PR dan Issue kosong sampai REFRESH berikutnya.
  start(cx) {
    if (!window()) { cx.timer.after(100, (cx) => this.start(cx)); return; }
    this.readUsage(cx);
    cx.timer.every(USAGE_EVERY, (cx) => { if (window()?.visible) this.readUsage(cx); });
    this.refresh(cx);
    // Jendela tidak terlihat: tidak perlu memanggil jaringan.
    cx.timer.every(REFRESH, (cx) => { if (window()?.visible) this.refresh(cx); });
    // Jam dan lama status: cukup sekali per menit.
    cx.timer.every(60000, (cx) => cx.notify());
    this.readMachine(cx);
    cx.timer.every(onWindows() ? MACHINE_EVERY_WINDOWS : MACHINE_EVERY, (cx) => this.readMachine(cx));
  }

  // Dilewati kalau jendela atau panel Worker tidak terlihat, atau bacaan sebelumnya belum selesai.
  readMachine(cx) {
    const view = VIEWS[shared("board.view")] ? shared("board.view") : "worker";
    if (this.machineBusy || !window()?.visible || view !== "worker" || find(layout(), "board")?.hidden) return;
    this.machineBusy = true;
    cx.spawn(async (cx) => {
      let next = null;
      try { next = await this.machineNow(); } catch {}
      this.machineBusy = false;
      this.workers = next ? usageByTerminal(next.procs) : [];
      if (next) delete next.procs;
      this.machine = next;
      cx.notify();
    });
  }

  async machineNow() {
    if (!onWindows()) {
      const r = await exec("sh", ["-c", MACHINE_SCRIPT], { timeout: 4000 });
      return r.code === 0 ? parseMachine(r.stdout) : null;
    }
    const read = async () => {
      const r = await powershell(MACHINE_SCRIPT_WINDOWS, 20000);
      const got = r.code === 0 ? parseMachine(r.stdout, this.before) : null;
      this.before = got && { at: got.at, procs: got.procs };
      return got;
    };
    // Bacaan pertama belum punya pembanding untuk persen CPU, jadi langsung dibaca sekali lagi.
    const got = await read();
    return got?.first ? read() : got;
  }

  // File kecil per sesi dari usage-hook; satu baris JSON per file.
  readUsage(cx) {
    cx.spawn(async (cx) => {
      try {
        const since = new Date().setHours(0, 0, 0, 0);
        const r = onWindows() ? await powershell(usageScriptWindows(since), 30000) : await exec("sh", ["-c", usageScript(since)], { timeout: 10000 });
        const [claudeOut, rest = ""] = r.stdout.split(CODEX_MARK);
        const [codexOut, opencodeOut = ""] = rest.split(OPENCODE_MARK);
        const oc = opencodeToday(opencodeOut);
        const sessions = claudeOut.split("\n").filter(Boolean).flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } })
          .filter((s) => s && typeof s.at === "number");
        const now = Date.now();
        let store = {};
        try { store = JSON.parse(localStorage.getItem("usage.base") ?? "{}") ?? {}; } catch {}
        const cost = todayCost(sessions, store, now);
        localStorage.setItem("usage.base", JSON.stringify(cost.store));
        const rows = [...cost.rows, ...oc.rows].sort((x, y) => y.cost - x.cost);
        this.usage = { at: sessions.length || oc.rows.length ? now : 0, rows, total: cost.total + oc.cost, quota: quotaOf(sessions, now), codex: codexQuota(codexOut, now),
          opencode: oc.rows.length ? `opencode · ${oc.rows.length} sesi · ${compact(oc.tokens)} token` : null };
      } catch {
        this.usage = { at: 0, rows: [], total: 0, quota: [], codex: [] };
      }
      cx.notify();
    });
  }

  // Satu baris batang 20 ruas: label, batang, persen, catatan.
  meter(t, label, pct, note) {
    const tone = pct >= 90 ? PINK : pct >= 70 ? ORANGE : LIME;
    return h_flex().gap(8).items_center().text_size(11)
      .child(div().w(46).flex_none().font_bold().text_color(t.muted).child(label))
      .child(h_flex().flex_1().min_w(0).gap(2).h(8).children(Array.from({ length: 20 }, (_, i) => div().flex_1().h(8)
        .when(PAPER, (seg) => seg.border(1).border_color(t.foreground)).bg(i < Math.round(pct / 5) ? tone : PAPER ? SHEET : t.border))))
      .child(div().w(34).flex_none().text_right().font_bold().text_color(pen(t, tone)).child(`${Math.round(pct)}%`))
      .child(div().w(112).flex_none().whitespace_nowrap().text_right().text_size(10).text_color(t.dim).child(note));
  }

  // Judul kecil kartu. Di kertas kartunya putih, jadi judulnya yang membawa warna aksen.
  title(t, text, color) {
    if (!PAPER) return div().text_size(10).font_semibold().text_color(t.dim).child(text);
    return h_flex().child(div().px(5).h(16).flex().items_center().border(1).border_color(t.foreground).bg(color)
      .text_size(10).font_bold().text_color(INK).child(text));
  }

  // Biaya hari ini dan kuota Claude dalam satu kartu.
  spend(t) {
    const u = this.usage;
    return this.card(t, PINK).p(10).gap(8)
      .child(div().flex().gap(12)
        .child(v_flex().flex_1().min_w(0).gap(5)
          .child(this.title(t, "BIAYA HARI INI", PINK))
          .child(div().text_size(22).font_bold().text_color(pen(t, PINK)).child(u.at ? `≈${money(u.total)}` : "–"))
          .child(div().text_size(10.5).text_color(t.muted).truncate().child(u.at ? `${u.rows.length} sesi · harga API` : "status line belum terhubung"))
          .when(Boolean(u.opencode), (el) => el.child(div().text_size(10.5).text_color(t.muted).truncate().child(u.opencode))))
        // Tanpa sesi, kolom ini tidak dibuat supaya tulisan di kiri memakai lebar kartu.
        .when(u.rows.length > 0, (el) => el.child(v_flex().flex_1().min_w(0).gap(5).pt(2).children(u.rows.slice(0, 4).map((r) => h_flex().gap(6).text_size(10.5)
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(`sesi ${r.name}`))
          .child(div().flex_none().text_color(t.foreground).child(money(r.cost))))))))
      // Belum ada data: petunjuknya memakai lebar kartu dan boleh membungkus, supaya tidak terpotong.
      .when(!u.at, (el) => el.child(div().w_full().text_size(10.5).text_color(t.dim)
        .child("Cara menyambungkan: README Kelir, bagian \"Biaya dan kuota Claude\".")))
      .when(u.quota.length > 0, (el) => el
        .child(div().h(1).bg(PAPER ? t.foreground : t.border))
        .child(this.title(t, "KUOTA CLAUDE", LIME))
        .children(u.quota.map((q) => this.meter(t, q.label, q.pct, q.note))))
      // Hanya kalau Codex ada di mesin ini dan pernah mencatat kuotanya.
      .when(u.codex.length > 0, (el) => el
        .child(div().h(1).bg(PAPER ? t.foreground : t.border))
        .child(this.title(t, "KUOTA CODEX", ORANGE))
        .children(u.codex.map((q) => this.meter(t, q.label, q.pct, q.note))));
  }

  // Pemakaian CPU dan RAM mesin ini.
  host(t) {
    const m = this.machine;
    return this.card(t, CYAN).p(10).gap(8)
      .child(this.title(t, "MESIN INI", CYAN))
      .child(this.meter(t, "CPU", m.cpu, `${m.ncpu} core`))
      .child(this.meter(t, "RAM", m.ram, `${gb(m.used)} / ${gb(m.total)} GB`))
      .when((this.workers ?? []).length > 0, (el) => el.child(this.load(t)));
  }

  // Pemakaian per worker: yang paling banyak memakai RAM dulu, lalu jumlah semuanya.
  load(t) {
    const rows = this.workers;
    const names = new Map(spaces().map((s) => [s.id, s.name]));
    const local = panes();
    const line = (id, name, cpu, rss, strong, pane) => h_flex().id(id).gap(8).items_center().text_size(10.5)
      .when(Boolean(pane), (el) => el.cursor_pointer().hover((s) => s.bg(t.hover)).on_click(() => run("pane.focus", { pane })))
      .child(div().flex_1().min_w(0).truncate().text_color(strong ? t.foreground : t.muted).when(strong, (el) => el.font_bold()).child(name))
      .child(div().w(44).flex_none().text_right().text_color(cpu >= 50 ? pen(t, ORANGE) : t.foreground).when(strong, (el) => el.font_bold()).child(`${Math.round(cpu)}%`))
      .child(div().w(58).flex_none().text_right().text_color(t.foreground).when(strong, (el) => el.font_bold()).child(memory(rss)));
    const sum = (key) => rows.reduce((n, r) => n + r[key], 0);
    return v_flex().gap(5)
      .child(div().h(1).bg(PAPER ? t.foreground : t.border))
      .child(h_flex().gap(8).text_size(10).font_semibold().text_color(t.dim)
        .child(div().flex_1().child("WORKER"))
        .child(div().w(44).flex_none().text_right().child("CPU"))
        .child(div().w(58).flex_none().text_right().child("RAM")))
      .children(rows.slice(0, TOP_WORKERS).map((r) => line(`bd-load-${r.address}`,
        `${names.get(r.space) ?? "?"} · ${r.title || r.program || r.address}`, r.cpu, r.rss, false, local.find((p) => p.terminal === r.address)?.id)))
      .child(line("bd-load-all", `Semua ${rows.length} terminal`, sum("cpu"), sum("rss"), true, null));
  }

  // Repo dari folder tiap terminal lokal, satu per remote origin.
  async repos() {
    const cwds = [...new Set(panes().filter((p) => p.terminal && !p.terminal.includes("/") && p.cwd).map((p) => p.cwd))];
    const found = new Map();
    await Promise.all(cwds.map(async (cwd) => {
      try {
        const r = await exec("git", ["-C", cwd, "remote", "get-url", "origin"], { timeout: 10000 });
        const remote = r.code === 0 ? parseRemote(r.stdout) : null;
        if (!remote) return;
        const key = `${remote.host}/${remote.path}`;
        if (!found.has(key)) found.set(key, { key, cwd, host: remote.host, name: remote.path.split("/").pop(), cli: remote.host.includes("github") ? "gh" : "glab" });
      } catch {}
    }));
    return [...found.values()].sort((a, b) => a.key.localeCompare(b.key)).slice(0, MAX_REPOS);
  }

  refresh(cx) {
    if (this.git.loading) return;
    this.git.loading = true;
    cx.notify();
    cx.spawn(async (cx) => {
      const next = { loading: false, at: Date.now(), repos: [], prs: [], issues: [], errors: [] };
      try {
        next.repos = await this.repos();
        // Siapa saya, sekali per CLI: untuk menandai "perlu review" dan "punya saya".
        const me = {};
        await Promise.all([...new Set(next.repos.map((r) => r.cli))].map(async (cli) => {
          try { const u = await json(cli, ["api", "user"], next.repos.find((r) => r.cli === cli).cwd); me[cli] = u.username ?? u.login ?? null; } catch { me[cli] = null; }
        }));
        await Promise.all(next.repos.map(async (repo) => {
          try {
            const got = await loadRepo(repo, me[repo.cli]);
            next.prs.push(...got.prs);
            next.issues.push(...got.issues);
          } catch (e) {
            const text = String(e?.message ?? e);
            next.errors.push(`${repo.name}: ${/not found|No such file|cannot find/i.test(text) ? `${repo.cli} belum terpasang` : firstLine(text)}`);
          }
        }));
        const order = (x, y) => Number(y.review) - Number(x.review) || Number(y.mine) - Number(x.mine) || (y.updated || 0) - (x.updated || 0);
        next.prs.sort(order);
        next.issues.sort(order);
      } catch (e) {
        next.errors.push(firstLine(String(e?.message ?? e)));
      }
      this.git = next;
      // Untuk angka di tombol PR dan Issue (tab bar). Hanya saat berubah: setShared menggambar ulang semua mod.
      const counts = { pr: next.prs.length, issue: next.issues.length, review: next.prs.filter((m) => m.review).length };
      if (JSON.stringify(shared("board.counts")) !== JSON.stringify(counts)) setShared("board.counts", counts);
      cx.notify();
    });
  }

  // PR atau Issue: yang menunggu review Anda dulu, lalu punya Anda, lalu yang terbaru.
  remote(t, d, kind) {
    const g = this.git;
    const items = kind === "pr" ? g.prs : g.issues;
    const noun = kind === "pr" ? "PR" : "issue";
    const review = items.filter((m) => m.review).length, mine = items.filter((m) => m.mine).length;
    const sub = kind === "pr" ? `${review} menunggu review Anda · ${mine} punya Anda` : `${mine} ditugaskan ke Anda`;
    const look = (m) => m.review ? { label: "REVIEW", color: LIME } : m.mine ? { label: "SAYA", color: CYAN }
      : m.draft ? { label: "DRAFT", color: null } : { label: "OPEN", color: kind === "pr" ? PINK : ORANGE };
    return [
      v_flex().gap(4)
        .child(div().text_size(20).font_bold().text_color(t.foreground)
          .child(!g.at ? "Memuat…" : g.repos.length ? `${items.length} ${noun} terbuka` : "Tidak ada repo"))
        .child(div().text_size(11.5).text_color(review ? pen(t, LIME) : t.muted)
          .child(!g.at ? "Membaca repo dari folder terminal." : g.repos.length ? `${sub} · ${g.repos.length} repo` : "Tidak ada terminal lokal di repo yang punya remote origin."))
        .child(h_flex().gap(8).text_size(10.5).text_color(t.dim)
          .child(g.loading ? "Memuat ulang…" : g.at ? `Diperbarui ${duration(d.now - g.at)} lalu` : "")
          .when(!g.loading, (el) => el.child(div().id(`bd-refresh-${kind}`).cursor_pointer().text_color(t.muted)
            .hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => this.refresh(cx)).child("↻ Muat ulang")))),
      ...g.errors.map((e) => div().text_size(11).text_color(pen(t, ORANGE)).child(e)),
      ...items.map((m, i) => {
        const l = look(m);
        return this.card(t, l.color ?? t.border).id(`${kind}-${i}`).p(9).gap(5).cursor_pointer()
          .hover((st) => st.bg(t.hover)).tooltip(m.title)
          .on_click((_e, cx) => { if (/^https?:\/\//.test(m.url ?? "")) cx.open_url(m.url); })
          .child(h_flex().gap(8).items_center()
            .child(div().flex_1().min_w(0).truncate().text_size(11).font_bold().text_color(t.muted).child(`${m.repo} ${m.ref}`))
            .child(this.badge(t, l.label, l.color)))
          .child(div().truncate().text_size(12.5).font_bold().text_color(t.foreground).child(m.title))
          .child(h_flex().gap(8).items_center().text_size(11)
            .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(m.detail ? `${m.author} · ${m.detail}` : m.author))
            .when(Number.isFinite(m.updated), (el) => el.child(div().flex_none().text_color(t.dim).child(duration(d.now - m.updated)))));
      }),
    ];
  }

  pr(t, d) { return this.remote(t, d, "pr"); }
  issue(t, d) { return this.remote(t, d, "issue"); }

  // Kartu dengan bayangan keras: garis kanan dan bawah lebih tebal.
  // Di kertas: garis tinta lebih tebal, dan fill (ubin) mengisi kartu dengan warna aksennya.
  card(t, color) {
    if (PAPER) return v_flex().bg(SHEET).border(2).border_r(5).border_b(5).border_color(t.foreground);
    return v_flex().bg(t.background).border(1).border_r(3).border_b(3).border_color(color);
  }

  badge(t, label, color) {
    return div().flex_none().px(5).h(16).flex().items_center().text_size(9.5).font_bold()
      .when(PAPER, (el) => el.border(1).border_color(t.foreground))
      .bg(color ?? t.raised).text_color(color ? INK : t.muted).child(label);
  }

  // Kartu satu agent; klik untuk lompat ke pane-nya. prefix membedakan id antar tampilan.
  row(t, a, s, now, prefix = "bd") {
    return this.card(t, s.color ?? t.border).id(`${prefix}-${a.address}`).p(9).gap(5).cursor_pointer()
      .when(a.focused, (el) => el.bg(t.selected))
      .hover((st) => st.bg(t.hover))
      .on_click(() => run("pane.focus", { pane: a.pane }))
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_bold().text_color(t.foreground).child(a.space_name || a.program?.name || a.address))
        .child(this.badge(t, s.badge, s.color)))
      .child(h_flex().gap(8).items_center().text_size(11)
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted)
          .child(`${a.program?.name ?? "Agent"} · ${telling(a) ?? `tab ${a.tab_name}`}`))
        .when(a.since != null, (el) => el.child(div().flex_none().text_color(t.dim).child(duration(now - a.since)))));
  }

  heading(t, s, number, count, open) {
    return h_flex().id(`bd-sec-${s.status}`).gap(8).items_center()
      .when(open !== null, (el) => el.cursor_pointer()
        .on_click((_e, cx) => { open ? this.folded.add(s.status) : this.folded.delete(s.status); cx.notify(); }))
      .child(div().text_size(11).font_bold().text_color(s.color ? pen(t, s.color) : t.muted).child(number))
      .child(div().text_size(11).font_bold().text_color(t.foreground).child(`/ ${s.title}`))
      .child(div().text_size(11).text_color(t.dim).child(String(count)))
      .child(div().flex_1().h(1).bg(t.border))
      .when(open !== null, (el) => el.child(div().text_size(10).text_color(t.dim).child(open ? "–" : "+")));
  }

  section(t, s, i, list, now) {
    const open = !this.folded.has(s.status);
    return v_flex().gap(8)
      .child(this.heading(t, s, `0${i + 1}`, list.length, open))
      .when(open && list.length === 0, (el) => el.child(div().text_size(11).text_color(t.dim).child(s.empty)))
      .when(open, (el) => el.children(list.map((a) => this.row(t, a, s, now))));
  }

  // Worker: sapaan, biaya dan kuota, mesin, lalu hanya yang menunggu orangnya.
  // Yang jalan dan siaga ada di sidebar; jumlah PR dan issue ada di tombol atas.
  worker(t, d) {
    const ask = d.by.blocked.length, done = d.by.done.length, going = d.by.working.length;
    const sum = [ask && `${ask} perlu dijawab`, done && `${done} selesai`, going && `${going} jalan`].filter(Boolean).join(" · ");
    return [
      v_flex().gap(4)
        .child(div().text_size(20).font_bold().text_color(t.foreground).child(greeting(new Date(d.now).getHours())))
        .child(div().text_size(11.5).text_color(ask ? pen(t, LIME) : t.muted)
          .child(sum || (d.list.length ? "Semua worker siaga, tidak ada yang menunggu." : "Belum ada worker yang melapor."))),
      v_flex().gap(10)
        .child(this.spend(t))
        .when(Boolean(this.machine), (el) => el.child(this.host(t))),
      ...["blocked", "done"].map((st, i) => this.section(t, section(st), i, d.by[st], d.now)),
      div().text_size(10.5).text_color(t.dim).child("Yang jalan dan siaga: lihat sidebar kiri."),
    ];
  }

  // Kanban: satu kolom per status. Panel sempit: dua kolom per baris supaya kartu cukup lebar;
  // judul kartu membungkus ke baris berikutnya, tidak dipotong.
  kanban(t, d) {
    const column = (s) => v_flex().flex_1().min_w(0).gap(7)
      .child(v_flex().gap(4).pb(5).border_b(2).border_color(s.color ?? t.border)
        .child(div().truncate().text_size(10).font_bold().text_color(s.color ? pen(t, s.color) : t.muted).child(s.title))
        .child(div().text_size(16).font_bold().text_color(t.foreground).child(String(d.by[s.status].length))))
      .children(d.by[s.status].map((a) => this.card(t, s.color ?? t.border).id(`kb-${a.address}`).p(8).gap(4).cursor_pointer()
        .when(a.focused, (el) => el.bg(t.selected))
        .hover((st) => st.bg(t.hover))
        .tooltip(`${a.space_name} · ${telling(a) ?? a.program?.name ?? a.address}`)
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .child(div().w_full().text_size(11.5).font_bold().text_color(t.foreground).child(a.space_name || a.address))
        .child(div().w_full().text_size(10.5).text_color(t.muted).child(telling(a) ?? `tab ${a.tab_name}`))
        .when(a.since != null, (el) => el.child(div().text_size(10).text_color(t.dim).child(duration(d.now - a.since))))));
    if ((this.width ?? 0) >= 720) return [div().flex().gap(10).children(SECTIONS.map(column))];
    return [0, 2].map((i) => div().flex().gap(10).children(SECTIONS.slice(i, i + 2).map(column)));
  }

  // Ringkasan: satu kalimat, lalu satu kartu per space dengan hitungan dan pekerjaan terakhirnya.
  ringkasan(t, d) {
    const n = (status) => d.by[status].length;
    const cards = d.all.map((s) => {
      const mine = d.list.filter((a) => a.space === s.id);
      const lead = [...mine].sort((x, y) => (RANK[y.status] ?? 0) - (RANK[x.status] ?? 0) || (y.since ?? 0) - (x.since ?? 0))[0];
      const latest = [...mine].sort((x, y) => (y.since ?? 0) - (x.since ?? 0))[0];
      const counts = SECTIONS.map((sec) => ({ sec, count: mine.filter((a) => a.status === sec.status).length })).filter((c) => c.count > 0);
      return this.card(t, section(lead?.status)?.color ?? t.border).id(`rk-${s.id}`).p(9).gap(6).cursor_pointer()
        .when(s.active, (el) => el.bg(t.selected))
        .hover((st) => st.bg(t.hover))
        .on_click(() => run("space.select", { id: s.id }))
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_bold().text_color(t.foreground).child(s.name))
          .child(div().flex_none().text_size(10.5).text_color(t.dim).child(`${s.tabs.length} tab · ${mine.length} agent`)))
        .when(counts.length > 0, (el) => el.child(h_flex().gap(5).children(counts.map((c) => this.badge(t, `${c.sec.badge} ${c.count}`, c.sec.color)))))
        .child(h_flex().gap(8).text_size(11)
          .child(div().flex_none().text_color(t.dim).child("Terakhir"))
          .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(latest ? telling(latest) ?? latest.program?.name ?? "Agent" : "Belum ada agent"))
          .when(latest?.since != null, (el) => el.child(div().flex_none().text_color(t.dim).child(duration(d.now - latest.since)))))
        .child(h_flex().gap(8).text_size(11)
          .child(div().flex_none().text_color(t.dim).child("Ditunggu"))
          .child(div().flex_1().min_w(0).truncate().text_color(lead?.status === "blocked" ? pen(t, LIME) : t.muted)
            .child(lead?.status === "blocked" ? "Jawaban Anda" : lead?.status === "done" ? "Dilihat hasilnya" : lead?.status === "working" ? "Sedang berjalan" : "Tidak ada")));
    });
    return [
      v_flex().gap(4)
        .child(div().text_size(20).font_bold().text_color(t.foreground).child(`${d.list.length} worker di ${d.all.length} space`))
        .child(div().text_size(11.5).text_color(n("blocked") ? pen(t, LIME) : t.muted)
          .child(`${n("working")} jalan · ${n("blocked")} perlu dijawab · ${n("done")} selesai · ${n("idle")} siaga`)),
      ...cards,
    ];
  }

  render(cx) {
    usePalette();
    const t = theme();
    const list = agents();
    const all = spaces();
    const by = {};
    for (const s of SECTIONS) by[s.status] = list.filter((a) => a.status === s.status).sort((x, y) => (y.since ?? 0) - (x.since ?? 0));
    const d = { now: Date.now(), list, all, by, tabs: all.reduce((n, s) => n + s.tabs.length, 0),
      helpers: terminals().filter((k) => k.parent && k.state === "live").length };
    const view = VIEWS[shared("board.view")] ? shared("board.view") : "worker";

    return v_flex().id("board-root").size_full().min_h(0).bg(t.background)
      .on_size_change((size, cx) => {
        // Ukuran dilaporkan dalam px jendela: bagi dengan zoom.
        const width = Math.round(size.width / (settings().zoom || 1));
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .font_family(settings().font_family ?? "JetBrains Mono").text_size(12)
      .child(h_flex().h(32).flex_none().px(14).items_center().gap(8)
        .child(div().text_size(12.5).font_bold().text_color(t.foreground).child("BOARD"))
        .child(div().text_size(10).text_color(t.dim).child(VIEWS[view]))
        .child(div().flex_1())
        .child(div().id("board-hide").px(6).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .on_click(() => run("layout.hide", { id: "board" })).child("×")))
      .child(v_flex().id(`board-scroll-${view}`).flex_1().min_h(0).px(14).pb(14).gap(view === "ringkasan" ? 10 : 16).overflow_y_scrollbar()
        .children(this[view](t, d)));
  }
}
