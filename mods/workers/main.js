// Workers: sidebar kiri bergaya "garis metro". Tiap space (project) punya garis berwarna,
// dan tiap tab-nya adalah satu stasiun di garis itu. Space yang dilipat memperlihatkan
// status tab-tabnya sebagai titik. Menggantikan baris tab di atas.
// Hanya membaca data live Herdr: tidak menjalankan program dan tidak memakai jaringan.

import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, spaces, panes, layout, run, theme, settings, openOverlay, keys, window, shared, checking } from "herdr";

// Aksen untuk tema gelap; di tema terang dipakai versi yang lebih tua supaya terbaca sebagai teks,
// Diperbarui di awal tiap render.
let LIME = "#d7f25a", PINK = "#ff5fa2", CYAN = "#5fd4ff";
// Tema terang = gaya "kertas dan tinta": aksen jadi isian, garis dan tulisan warna tinta.
let PAPER = false;
const SHEET = "#fffdf7";
// Gelap atau terang dibaca dari warna latar tema yang sedang dipakai.
function isDark() {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(theme().background ?? "");
  if (!m) return true;
  const [r, g, b] = m.slice(1).map((x) => parseInt(x, 16));
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
}
function usePalette() {
  PAPER = !isDark();
  [LIME, PINK, CYAN] = PAPER ? ["#c8f03c", "#ff7ab0", "#6fd3ff"] : ["#d7f25a", "#ff5fa2", "#5fd4ff"];
}
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const STATUS = { get blocked() { return LIME; }, get working() { return CYAN; }, get done() { return PINK; } };
const WORD = { blocked: "perlu dijawab", working: "jalan", done: "selesai", idle: "siaga" };

// Sama seperti mod agents: buang glyph status di depan judul.
const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

// Judul tab seperti di tab bar bawaan: nama yang diberi orang tetap; selain itu judul live
// agent-nya kalau bercerita, lalu nama programnya.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

// Warna tiap space sama dengan yang dipakai Herdr (shared "space.colors", bisa diganti dari menu
// klik kanan space): nama warna tema dipetakan ke satu warna kuat, hex dipakai apa adanya.
const STRONG = { ansi6: "#1b8a7e", ansi3: "#c8653a", ansi4: "#3f74d9", ansi5: "#7461e0", ansi2: "#2f8f55", ansi1: "#c24f84" };
const HUES = Object.keys(STRONG);
function fillOf(s, i) {
  const color = (shared("space.colors") ?? {})[s.id];
  if (/^#[0-9a-f]{6}$/i.test(color ?? "")) return color;
  return STRONG[color] ?? STRONG[HUES[i % HUES.length]];
}

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// "cmd-shift-p" menjadi "⇧⌘P" di macOS, "Ctrl+Shift+P" di tempat lain.
function shortcut(combo, mac) {
  if (!combo) return "";
  const parts = combo.split("-"), key = parts.pop();
  if (!mac) return [...parts.map((m) => m[0].toUpperCase() + m.slice(1)), key.toUpperCase()].join("+");
  const glyph = { ctrl: "⌃", alt: "⌥", shift: "⇧", cmd: "⌘" };
  return ["ctrl", "alt", "shift", "cmd"].filter((m) => parts.includes(m)).map((m) => glyph[m]).join("") + key.toUpperCase();
}

function duration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}j` : `${Math.floor(h / 24)}h`;
}

// Yang paling mendesak dulu, lalu yang paling baru berubah.
const urgent = (list) => [...list].sort((x, y) => (RANK[y.status] ?? 0) - (RANK[x.status] ?? 0) || (y.since ?? 0) - (x.since ?? 0))[0] ?? null;

export default class Workers extends View {
  init(_props, cx) {
    // Seret baris space untuk mengurutkan: yang ditekan, dan yang di bawah pointer.
    this.pressed = null;
    this.over = null;
    this.hovered = null;
    // Seret stasiun untuk mengurutkan tab di dalam space-nya: { id, space } yang ditekan, id yang di bawah pointer.
    this.tabPressed = null;
    this.tabOver = null;
    // Buka-lipat yang dipilih orangnya, per space. Tanpa pilihan: hanya space yang tampil yang terbuka.
    try { this.fold = JSON.parse(localStorage.getItem("fold") ?? "{}") ?? {}; } catch { this.fold = {}; }
    // Lama status: cukup sekali per menit.
    cx.timer.every(60000, (cx) => cx.notify());
  }

  // Tulisan berwarna status; di kertas jadi label berisi warna itu dengan tulisan tinta.
  tag(t, text, color, size) {
    if (!color) return div().text_size(size).text_color(t.dim).child(text);
    if (!PAPER) return div().text_size(size).font_bold().text_color(color).child(text);
    return h_flex().child(div().px(4).bg(color).text_size(size).font_bold().text_color(t.foreground).child(text));
  }

  // Label status bergaris: garis dan tulisan warna statusnya, abu-abu kalau tanpa warna.
  // strong (perlu dijawab) dan tema kertas: terisi warna itu dengan tulisan tinta.
  label(t, text, color, strong) {
    const filled = Boolean(color) && (strong || PAPER);
    return h_flex().child(div().px(4).h(15).flex().items_center().text_size(9).font_bold()
      .border(1).border_color(PAPER ? t.foreground : color ?? t.border)
      .when(filled, (el) => el.bg(color))
      .text_color(filled ? "#14160f" : color ?? t.dim).child(text));
  }

  menu(s) {
    openOverlay({ mod: "sheet-side", kind: "popup", width: 216, height: 260, props: { menu: "space", space: s.id } });
  }

  opened(s) {
    return typeof this.fold[s.id] === "boolean" ? this.fold[s.id] : s.active;
  }

  toggle(s, cx) {
    this.fold[s.id] = !this.opened(s);
    if (!checking()) localStorage.setItem("fold", JSON.stringify(this.fold));
    cx.notify();
  }

  cancelDrag(cx) {
    if (this.pressed === null && this.tabPressed === null) return;
    this.pressed = this.over = null;
    this.tabPressed = this.tabOver = null;
    cx.notify();
  }

  // Kotak "Search or run" seperti di sidebar bawaan: membuka palette.
  search(t, mac, width) {
    const hint = shortcut(keys().find((k) => k.section === "global" && k.action === "app.palette")?.keys, mac);
    return h_flex().id("workers-search").h(28).flex_none().mx(10).px(9).gap(8).items_center().rounded(7)
      .bg(t.hover).text_color(t.dim).hover((s) => s.bg(t.selected).text_color(t.foreground)).cursor_pointer()
      .on_click(() => run("app.palette"))
      .child(image("frame/welcome/herdr.png").size(16).rounded(4).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child("Search or run"))
      .when(Boolean(hint) && width >= 210, (el) => el.child(div().flex_none().text_size(11).child(hint)));
  }

  // Kotak berwarna space dengan ikon program agent utamanya (shell kalau belum ada agent).
  mark(s, i, lead, size) {
    const p = lead?.program?.icon ? lead.program : { icon: "icons/shell.svg", tint: true };
    const glyph = Math.round(size * 0.62);
    return div().size(size).flex_none().flex().items_center().justify_center().bg(fillOf(s, i))
      .child(p.tint ? svg(p.icon).size(glyph).text_color("#ffffff") : image(p.icon).size(glyph));
  }

  // Titik status satu tab: terisi warna status, atau cincin kosong untuk siaga dan terminal biasa.
  dot(t, status) {
    const color = STATUS[status];
    return color
      ? div().size(PAPER ? 8 : 7).flex_none().rounded(4).bg(color).when(PAPER, (el) => el.border(1).border_color(t.foreground)).when(status === "working", (el) => el.loop("opacity", { from: 0.35, to: 1, period: 1200 }))
      : div().size(7).flex_none().rounded(4).border(1.5).border_color(status ? t.dim : t.border);
  }

  // Sidebar dilipat jadi rail: satu kotak ikon berwarna per space, garisnya warna status.
  rail(t, s, lead, i) {
    const color = STATUS[lead?.status] ?? t.border;
    return div().id(`wk-${s.id}`).size(30).flex_none().flex().items_center().justify_center()
      .border(1).border_r(3).border_b(3).border_color(s.active ? (PAPER ? t.foreground : LIME) : color)
      .cursor_pointer().tooltip(s.name)
      .on_click(() => run("space.select", { id: s.id }))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(s); })
      .child(this.mark(s, i, lead, 26));
  }

  // Satu stasiun: satu tab di garis space-nya.
  station(t, s, tab, lead, agent, color, now, i) {
    const dragged = this.tabPressed?.id === tab.id && this.tabOver !== tab.id;
    const fromIndex = this.tabPressed?.space === s.id ? s.tabs.findIndex((x) => x.id === this.tabPressed.id) : -1;
    const target = fromIndex !== -1 && this.tabOver === tab.id && this.tabPressed.id !== tab.id;
    const shown = s.active && tab.active;
    const fill = STATUS[tab.status] ?? t.chrome;
    const since = agent?.since ?? tab.changed_at ?? null;
    const word = tab.status ? WORD[tab.status] : lead?.program?.shell === false ? lead.program.name : "terminal";
    const name = label(tab, lead);
    const hover = this.hovered === tab.id;
    const program = lead?.program;
    const ink = shown || tab.active ? t.foreground : t.muted;
    return h_flex().id(`st-${tab.id}`).relative().min_h(42).py(4).items_center().cursor_pointer()
      .on_hover((on, cx) => {
        if (on) this.hovered = tab.id;
        else if (this.hovered === tab.id) this.hovered = null;
        cx.notify();
      })
      .when(dragged, (el) => el.opacity(0.5))
      // Garis lime di sisi stasiun tempat tab yang diseret akan mendarat.
      .when(target, (el) => el.child(div().absolute().left(34).right(0).h(3).bg(PAPER ? t.foreground : LIME)
        .when(fromIndex < i, (mark) => mark.bottom(0))
        .when(fromIndex > i, (mark) => mark.top(0))))
      .on_mouse_down("left", (e) => {
        if (e.click_count === 2) { run("tab.rename", { id: tab.id }); return; }
        this.tabPressed = { id: tab.id, space: s.id };
        this.tabOver = tab.id;
      })
      .on_mouse_move((_e, cx) => {
        if (this.tabPressed === null) return;
        // Tab hanya bisa diurutkan di dalam space-nya sendiri.
        const over = this.tabPressed.space === s.id ? tab.id : null;
        if (this.tabOver !== over) { this.tabOver = over; cx.notify(); }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.tabPressed, over = this.tabOver;
        this.tabPressed = this.tabOver = null;
        if (from && from.space === s.id && over === tab.id && from.id !== tab.id) {
          run("tab.move", { id: from.id, index: i + 1 });
        } else if (from?.id === tab.id) {
          if (!s.active) run("space.select", { id: s.id });
          run("tab.select", { id: tab.id });
        }
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => {
        cx.stop_propagation();
        openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: tab.id, space: s.id } } });
      })
      // Simpul di garis: cincin lime untuk tab yang sedang tampil, selain itu warna space.
      .child(h_flex().w(26).flex_none().justify_center()
        .child(div().size(16).flex_none().rounded(8).border(3).border_color(shown ? (PAPER ? t.foreground : LIME) : color).bg(t.chrome)
          .flex().items_center().justify_center()
          .when(fill !== t.chrome, (el) => el.child(div().size(6).rounded(3).bg(fill)
            .when(tab.status === "working", (inner) => inner.loop("opacity", { from: 0.35, to: 1, period: 1200 }))))))
      .child(v_flex().flex_1().min_w(0).ml(8).px(8).py(4).gap(2).rounded(6)
        .when(shown, (el) => PAPER ? el.bg(SHEET).border(1).border_r(3).border_b(3).border_color(t.foreground) : el.bg(t.selected))
        .when(!shown && hover, (el) => el.bg(t.hover))
        // Ikon program yang membuka tab ini (Claude Code, Codex, opencode, shell, ...), dari tabel program Herdr.
        .child(h_flex().w_full().gap(6).items_start()
          .when(Boolean(program?.icon), (el) => el.child(div().flex_none().mt(1).tooltip(program.name)
            .child(program.tint ? svg(program.icon).size(13).text_color(ink) : image(program.icon).size(13))))
          .child(div().flex_1().min_w(0).text_size(11.5).text_color(ink).when(shown, (el) => el.font_bold()).child(name))
          // Indikator di kanan: lama status, lalu titik statusnya.
          .child(h_flex().flex_none().h(16).gap(5).items_center()
            .when(Boolean(since && tab.status), (el) => el.child(div().text_size(10).text_color(t.dim).child(duration(now - since))))
            .child(this.dot(t, tab.status))))
        .child(this.label(t, word.toUpperCase(), STATUS[tab.status], tab.status === "blocked")))
      .when(hover, (el) => el.child(div().id(`st-close-${tab.id}`).absolute().right(4).top(6).px(4).rounded(4)
        .bg(t.chrome).text_size(12).text_color(t.dim).hover((x) => x.text_color(t.foreground)).tooltip("Tutup tab")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: tab.id }); }).child("×")));
  }

  // Baris space, dan kalau terbuka: garis dengan stasiun-stasiunnya.
  line(t, s, i, all, d) {
    const mine = d.agents.filter((a) => a.space === s.id);
    const lead = urgent(mine);
    const color = fillOf(s, i);
    const open = this.opened(s);
    const fromIndex = this.pressed === null ? -1 : all.findIndex((x) => x.id === this.pressed);
    const target = this.pressed !== null && this.over === s.id && this.pressed !== s.id;
    const head = h_flex().id(`wk-${s.id}`).relative().h(38).flex_none().px(6).gap(10).items_center().rounded(6).cursor_pointer()
      .hover((st) => st.bg(t.hover))
      .when(this.pressed === s.id && this.over !== s.id, (el) => el.opacity(0.5))
      // Garis lime di sisi baris tempat space yang diseret akan mendarat.
      .when(target, (el) => el.child(div().absolute().left(0).right(0).h(3).bg(PAPER ? t.foreground : LIME)
        .when(fromIndex < i, (mark) => mark.bottom(0))
        .when(fromIndex > i, (mark) => mark.top(0))))
      .on_mouse_down("left", () => { this.pressed = s.id; this.over = s.id; })
      .on_mouse_move((_e, cx) => {
        if (this.pressed === null) return;
        // Urutan hanya bisa diubah di dalam mesin yang sama.
        const source = all.find((x) => x.id === this.pressed);
        const over = source && (source.machine ?? null) === (s.machine ?? null) ? s.id : null;
        if (this.over !== over) { this.over = over; cx.notify(); }
      })
      .on_mouse_up("left", (_e, cx) => {
        const from = this.pressed, over = this.over;
        this.pressed = this.over = null;
        if (from !== null && over === s.id && from !== s.id) {
          const index = spaces().findIndex((x) => x.id === s.id);
          if (index !== -1) run("space.move", { id: from, index: index + 1 });
        } else if (from === s.id) {
          // Klik: tampilkan space ini; kalau sudah tampil, buka-lipat.
          if (s.active) this.toggle(s, cx);
          else run("space.select", { id: s.id });
        }
        cx.notify();
      })
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); this.menu(s); })
      .child(this.mark(s, i, lead, 26))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().text_size(12.5).font_bold().text_color(s.active ? t.foreground : t.muted).child(s.name))
        .child(div().truncate().text_size(10).text_color(t.dim)
          .child(`${s.tabs.length} tab · ${mine.length} agent${s.machine ? ` · ${s.machine}` : ""}`)))
      // Dilipat: satu titik per tab.
      .when(!open, (el) => el.child(h_flex().flex_none().gap(4).items_center().children(s.tabs.slice(0, 12).map((tab) => this.dot(t, tab.status)))))
      .child(div().id(`wk-fold-${s.id}`).flex_none().w(16).h(20).flex().items_center().justify_center().rounded(4)
        .text_color(t.dim).hover((st) => st.bg(t.selected).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => { cx.stop_propagation(); this.toggle(s, cx); })
        .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(12)));
    if (!open) return v_flex().flex_none().child(head);

    return v_flex().flex_none().rounded(8).pb(6).when(s.active, (el) => el.bg(t.background))
      .child(head)
      .child(v_flex().relative().mx(6)
        // Garisnya: dari bawah kotak ikon sampai stasiun "+ tab baru".
        .child(div().absolute().left(11).top(0).bottom(16).w(4).bg(color))
        .children(s.tabs.map((tab, at) => {
          const inTab = d.panes.filter((p) => p.tab === tab.id);
          const lead = inTab.find((p) => p.program?.agent) ?? inTab[0];
          return this.station(t, s, tab, lead, urgent(mine.filter((a) => a.tab === tab.id)), color, d.now, at);
        }))
        .child(h_flex().id(`st-new-${s.id}`).h(30).items_center().cursor_pointer().text_color(t.dim)
          .hover((st) => st.text_color(t.foreground))
          .on_click(() => {
            if (!s.active) run("space.select", { id: s.id });
            openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 });
          })
          .child(h_flex().w(26).flex_none().justify_center()
            .child(div().size(12).flex_none().rounded(6).border(2).border_color(color).bg(t.chrome)))
          .child(div().ml(16).text_size(11).child("+ tab baru"))));
  }

  render(cx) {
    usePalette();
    const t = theme();
    const all = spaces();
    const d = { now: Date.now(), agents: agents(), panes: panes() };
    const of = (s) => d.agents.filter((a) => a.space === s.id);
    const width = find(layout(), "sidebar")?.size?.px ?? 268;
    const narrow = width < 160;
    // Di macOS tombol jendela memakai baris atas, jadi kotak pencarian ada di sini (seperti bawaan).
    const w = window();
    const mac = w?.platform === "macos";
    const searchRow = mac && !w?.fullscreen;
    const total = (status) => d.agents.filter((a) => a.status === status).length;
    const root = v_flex().id("workers-root").size_full().min_h(0).bg(t.chrome)
      // Tombol dilepas di luar baris atau di luar jendela: batal.
      .on_window_mouse_move((e, cx) => { if (e.pressed_button !== "left") this.cancelDrag(cx); })
      .font_family(settings().font_family ?? "JetBrains Mono").text_size(12);

    if (narrow) {
      return root.child(v_flex().id("workers-rail").flex_1().min_h(0).py(8).gap(8).items_center().overflow_y_scrollbar()
        .children(all.map((s, i) => this.rail(t, s, urgent(of(s)), i))));
    }

    return root
      .when(searchRow, (el) => el.child(this.search(t, mac, width)))
      .child(h_flex().h(34).flex_none().px(14).gap(8).items_center()
        .child(div().text_size(10.5).font_bold().text_color(t.dim).child("EXPLORER"))
        .child(div().flex_1())
        .child(this.tag(t, `JALAN ${total("working")}`, total("working") ? CYAN : null, 10))
        .child(div().text_size(10).text_color(t.dim).child("·"))
        .child(this.tag(t, `PUTUSAN ${total("blocked")}`, total("blocked") ? LIME : null, 10))
        .child(div().id("workers-new").px(5).text_size(13).text_color(t.dim).cursor_pointer().hover((s) => s.text_color(t.foreground))
          .tooltip("Space baru").on_click(() => run("space.new")).child("+")))
      .when(all.length === 0, (el) => el.child(div().px(14).text_size(11).text_color(t.dim).child("Belum ada space. Klik + untuk membuat.")))
      .child(v_flex().id("workers-list").flex_1().min_h(0).px(8).pb(10).gap(6).overflow_y_scrollbar()
        .on_mouse_up("left", (_e, cx) => this.cancelDrag(cx))
        .children(all.map((s, i) => this.line(t, s, i, all, d))));
  }
}
