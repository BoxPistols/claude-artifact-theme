(function () {
"use strict";
// 読み上げ。claude.ai の Artifact の tts 能力（Claude の声）を使う。公開後に capabilities: {tts: {}} を宣言しておく
// ブラウザ内蔵の機械音声には切り替えない。tts が使えない表示では、バーも見出しの「読む」も出さず、使える開き方を案内する
// 層：ページ → 項目（ハイライトと移動の単位。1項目が1行）→ プレーヤー（世代番号で古い結果を捨てる）
// 即時関数で包む。{ } だけだと、厳格モードでないスクリプトでは関数宣言が window に漏れ、window.stop などを上書きする

// ページに合わせて変えるのはここだけ
const SEL = "h1,h2,h3,p,li,tbody tr,summary,[data-tts-text]"; // [data-tts-text="…"] は図や操作の部品。中身の代わりに、この文を読む
const CFG = {
  root: () => document.querySelector("main") || document.body, // 読み上げる範囲
  // 読み上げのまとまり（見出しの「読む」の単位）。既定は h2 を持つ section ごと
  groups: () => [...document.querySelectorAll("section")].filter((s) => s.querySelector("h2")).map((s) => {
    const h = [...s.querySelectorAll("h2")].find((x) => x.closest("section") === s);
    return { name: (h || s.querySelector("h2")).textContent.trim(), el: s, select: SEL, heading: h };
  }),
  // まとまりの外の本文（最初の section より前の導入文など）。読まないときは "" にする
  outside: SEL,
  outsideName: "本文",
  skip: "button,svg,nav,pre,.tts,[data-tts-skip]", // 読まない要素
  pause: "[data-tts-pause],.label",            // 後ろに句点を足して間を空ける要素（雛形の .label など、ラベルと本文が続く所）
  yomi: {},                                    // 読み替え。{ "zero-one": "ゼロワン" } のように、英字の名前や読みにくい語を書く
  lang: () => (document.documentElement.lang || "ja").split("-")[0], // 読む言語
  maxLine: 1000, // 1行の上限（tts の上限は2,000字）
  batch: 12,     // 一度に渡す行数。全部を先に渡すと、1時間あたりの上限に掛かって丸ごと断られることがある
};

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const playB = $("tts-play"), prevB = $("tts-prev"), nextB = $("tts-next"), stopB = $("tts-stop"), lab = $("tts-lab"), rateS = $("tts-rate"), voiceS = $("tts-voice");
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
// 上に固定した帯の下端（目次の部品が scroll-padding-top に入れる）。帯が無いページは 0
const topGap = () => (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) + 8;

const PREF_KEY = "tts-claude-pref";
const pref = { rate: 1, voice: "" };
try { Object.assign(pref, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) {}
const savePref = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(pref)); } catch (e) {} };

// ---- 文を整える・分ける ----
const yomi = (s) => Object.keys(CFG.yomi).sort((a, b) => b.length - a.length).reduce((t, k) => t.split(k).join(CFG.yomi[k]), s);
const norm = (s) => yomi(s)
  .replace(/(\d)\s*×\s*(?=\d)/g, "$1かける").replace(/×(?=\d)/g, "かける")
  .replace(/〜/g, "から")
  .replace(/○×/g, "マルバツ").replace(/○/g, "マル").replace(/×/g, "バツ")
  .replace(/#\//g, "").replace(/[→⇒]/g, "、").replace(/[・／]/g, "、").replace(/\//g, " ")
  .replace(/[※*_`|―]/g, " ").replace(/\s+/g, " ").trim();

function split(text, max) {
  const out = [];
  let buf = "";
  const push = (s) => { s = s.trim(); if (s) out.push(s); };
  for (const sent of text.split(/(?<=[。！？!?])/)) {
    if (buf.length + sent.length <= max) { buf += sent; continue; }
    push(buf); buf = "";
    if (sent.length <= max) { buf = sent; continue; }
    let part = "";
    for (const p of sent.split(/(?<=[、，,])/)) {
      if (part.length + p.length <= max) { part += p; continue; }
      push(part); part = "";
      for (let i = 0; i < p.length; i += max) { const piece = p.slice(i, i + max); if (piece.length === max) push(piece); else part = piece; }
    }
    buf = part;
  }
  push(buf);
  return out;
}
const pieces = (text) => split(norm(text), CFG.maxLine);

function clean(el) {
  if (el.dataset.ttsText) return el.dataset.ttsText;
  const c = el.cloneNode(true);
  c.querySelectorAll("[data-tts-text]:not([data-tts-skip])").forEach((x) => x.replaceWith(x.dataset.ttsText)); // 段落や表のセルの中の図も、代わりの文で読む
  c.querySelectorAll(CFG.skip).forEach((x) => x.remove());
  c.querySelectorAll(CFG.pause).forEach((x) => x.append("。"));
  return c.textContent.trim();
}
// 表の行は「列の見出し、値」で読む。見出しはセルの data-l から取る
const textOf = (el) => el.dataset.ttsText || el.tagName !== "TR" ? clean(el)
  : [...el.cells].filter((td) => !td.matches(CFG.skip)).map((td, i) => {
      const t = clean(td);
      return !t || i === 0 || !td.dataset.l ? t : `${td.dataset.l}、${t}`;
    }).filter(Boolean).join("。");


// ---- 項目 ----
// 項目は本文の並び（DOM の順）に並べる。どのまとまりに入るかは別に持つ（入れ子の section でも順が逆にならない）
// 文章は読む直前にその時点の本文から作る（タブの切り替えなどで本文が変わっても、表示どおりに読む）
const groups = [], units = [];
// 読み始めるたびに作り直す（ページが中身を描き直しても、いまの要素を読む）
function build() {
  units.forEach((u) => u.el.classList.remove("tts-unit"));
  groups.length = units.length = 0;
  const root = CFG.root();
  const defs = CFG.groups().filter((g) => g.el);
  const owners = new Map(defs.map((g, i) => [g.el, i]));
  const ownerOf = (c) => { for (let p = c; p; p = p.parentElement) if (owners.has(p)) return owners.get(p); return -1; };
  const cand = new Map(); // 要素 → まとまりの番号（-1 はまとまりの外）
  defs.forEach((g, i) => g.el.querySelectorAll(g.select).forEach((c) => { if (ownerOf(c) === i) cand.set(c, i); }));
  if (CFG.outside) root.querySelectorAll(CFG.outside).forEach((c) => { if (ownerOf(c) === -1) cand.set(c, -1); });
  // data-tts-text を付けた要素は、svg や button のような「読まない要素」でも代わりの文を読む
  const skipped = (c) => (c.matches("[data-tts-text]:not([data-tts-skip])") ? c.parentElement : c).closest(CFG.skip);
  const all = [...cand.keys()].filter((c) => !skipped(c));
  all.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const picked = new Set(all), inner = (c) => { for (let p = c.parentElement; p; p = p.parentElement) if (picked.has(p)) return true; return false; };
  const outer = all.filter((c) => !inner(c) && norm(textOf(c))); // 入れ子は外側だけ。文の無いもの（ボタンだけの行など）は入れない
  defs.forEach((g) => groups.push({ name: g.heading ? clean(g.heading) : g.name, heading: g.heading, units: [] }));
  let outsideGi = -1;
  for (const el of outer) {
    let gi = cand.get(el);
    if (gi === -1) { if (outsideGi < 0) { outsideGi = groups.length; groups.push({ name: CFG.outsideName, heading: null, units: [] }); } gi = outsideGi; }
    el.classList.add("tts-unit");
    groups[gi].units.push(units.length);
    units.push({ el, g: gi });
  }
}
// 表示されているか。閉じた details の中は、読むときに開くので「表示されている」に数える
const shown = (el) => {
  for (let p = el; p; p = p.parentElement) if (getComputedStyle(p).display === "none") return false;
  return getComputedStyle(el).visibility !== "hidden";
};
const folded = (el) => { for (let d = el.closest("details"); d; d = d.parentElement && d.parentElement.closest("details")) if (!d.open && !el.matches("summary")) return true; return false; };
const unitOfEl = (el) => units.findIndex((u) => u.el === el || u.el.contains(el));
// 画面に見えている最初の項目（途中から読み始める位置）。ページの先頭にいるときは最初の項目
function firstVisible() {
  const line = scrollY < 8 ? -Infinity : topGap();
  const i = units.findIndex((u) => shown(u.el) && !folded(u.el) && u.el.getBoundingClientRect().bottom > line);
  return i < 0 ? 0 : i;
}

// ---- プレーヤー ----
// state: idle 待機 / playing 読み上げ中 / paused 一時停止 / saying 単発の読み上げ中
// queue は読む項目の番号の並び。ページ全体（mode -1）か、1つのまとまり（mode = まとまりの番号）
// qi は並びの何番目か、sent は次に渡す番目、left は読み終わりを待っている呼び出しの数
// held は tts 側で音を止めているだけの一時停止（続きは文の途中から）。そうでない一時停止は項目の頭から読み直す
let tts = null, state = "idle", queue = [], qi = 0, sent = 0, left = 0, held = false, starting = false, stalled = null, mode = -1, gen = 0, ms = 0, marked = null, slow = 0;
const queueOf = (gi) => gi < 0 ? units.map((_, i) => i) : groups[gi].units.slice();
const curUnit = () => queue[qi];
const quiet = () => { gen++; held = false; left = 0; stalled = null; clearTimeout(slow); if (tts && tts.active()) tts.stop().catch(() => {}); return gen; };
const opts = () => ({ rate: pref.rate, language: CFG.lang(), ...(pref.voice ? { voice: pref.voice } : {}) });

// 並びの q 番目の項目から読む。表示されていない項目は飛ばす
function speakFrom(q) {
  const g = ++gen; // speak() は前の読み上げを置き換えるので、止めてから呼ばない
  while (q < queue.length && !shown(units[queue[q]].el)) q++;
  if (q >= queue.length) { stop(); return; }
  qi = sent = q; ms = 0; left = 0; held = false; stalled = null; state = "playing"; starting = true;
  mark(curUnit()); ui();
  clearTimeout(slow);
  slow = setTimeout(() => { if (g === gen && starting && state !== "paused") ui("声を待っています。画面の隅に音のボタンが出ていたら、押してください"); }, 4000);
  feed(g, true);
}
// 続きの行を渡す。最初は speak()、その後は読み終わる前に add() で足す
function feed(g, first) {
  const from = sent, lines = [];
  for (; sent < queue.length && lines.length < CFG.batch; sent++) {
    const u = units[queue[sent]];
    if (!shown(u.el)) continue;
    const gap = /^H[1-3]$/.test(u.el.tagName) ? 500 : 200;
    const ps = pieces(textOf(u.el));
    if (lines.length && lines.length + ps.length > CFG.batch) break; // 次に渡すときに、この項目から
    ps.forEach((text, k) => lines.push({ text, id: `${g}:${sent}`, gapBeforeMs: k ? 0 : gap }));
  }
  if (!lines.length) { if (first) stop(); return; }
  left++;
  (first ? tts.speak(lines, opts()) : tts.add(lines, opts())).then(
    () => { if (g === gen) { left--; settle(); } },
    (e) => {
      if (g !== gen) return;
      left--;
      if (!first && left > 0 && e.code !== "stopped") { stalled = { q: from, e }; sent = queue.length; return; } // 足せなかった。読んでいる分は最後まで読む
      fail(e);
    });
}
function settle() {
  if (left > 0) return;
  if (stalled) { qi = stalled.q; mark(curUnit()); return fail(stalled.e); }
  if (sent >= queue.length) stop();
}
// 途中で終わったときは、読んでいた項目を覚えておき、もう一度押すとそこから読む
const WHY = {
  busy: "マイクを使っている間は読めません。終わってから押してください",
  no_gesture: "数秒待ってから、もう一度押してください",
  rate_limited: "声を使える量の上限に達しました。時間をおいて押すと、続きから読みます",
  upstream_error: "声が途切れました。もう一度押すと、続きから読みます",
};
function fail(e) {
  const saying = state === "saying";
  gen++; held = false; starting = false; left = 0; stalled = null; clearTimeout(slow);
  if (e.code === "not_granted" || e.code === "unavailable") { state = "idle"; unmark(); return offer(false); } // 利用者が切った、または使えない。ほかの声では読まない
  state = saying ? "idle" : "paused";
  let msg = WHY[e.code] || (e.code === "stopped" ? "" : WHY.upstream_error);
  if (e.code === "rate_limited" && e.retryAfterMs > 0) msg = `声を使える量の上限に達しました。約${Math.ceil(e.retryAfterMs / 60000)}分後に押すと、続きから読みます`;
  ui(msg);
}
const groupOf = (h) => groups.findIndex((g) => g.heading === h);
function play(heading) {
  build();
  const gi = heading ? groupOf(heading) : -1; // 節の番号は作り直すと変わるので、見出しの要素で探す
  if (heading && gi < 0) { stop(); return; }
  mode = gi; queue = queueOf(gi);
  if (!queue.length) { stop(); return; }
  speakFrom(gi < 0 ? firstVisible() : 0);
}
function pause() { held = true; state = "paused"; tts.pause().catch(() => {}); ui(); }
function resume() {
  if (!held) return speakFrom(qi);
  held = false; state = "playing"; ui();
  const g = gen;
  tts.resume().catch(() => { if (g === gen) speakFrom(qi); });
}
function stop() { quiet(); state = "idle"; starting = false; queue = []; qi = 0; mode = -1; unmark(); ui(); }
function toggle() {
  if (state === "saying") return stop();
  if (state === "playing") pause();
  else if (state === "paused") resume();
  else play();
}
// 項目の番号へ移る。いまの並びに無ければ（節の外へ出たら）ページ全体の並びに切り替える
function jump(u) {
  if (u < 0 || !units.length) return;
  if (!queue.includes(u)) { mode = -1; queue = queueOf(-1); }
  const q = queue.indexOf(u);
  if (state === "playing") return speakFrom(q);
  quiet(); qi = q; state = "paused"; mark(u); ui();
}
function next() { for (let q = qi + 1; q < queue.length; q++) if (shown(units[queue[q]].el)) return jump(queue[q]); }
// 読み始めて2秒を過ぎていれば項目の頭へ、頭なら1つ前の（表示されている）項目へ
function prev() {
  if (ms > 2000) return jump(queue[qi]);
  for (let q = qi - 1; q >= 0; q--) if (shown(units[queue[q]].el)) return jump(queue[q]);
  jump(queue[qi]);
}
// 見出しの「読む」：その節を頭から読む。その節を読んでいる最中なら一時停止・再開
function playGroup(heading) {
  const gi = groupOf(heading);
  if (mode === gi && state === "playing") return pause();
  if (mode === gi && state === "paused") return resume();
  play(heading);
}
// 短い文を1回だけ読む（クイズの問題など）。ページの読み上げは終わる。クリックの中から呼ぶ
function say(text) {
  const lines = pieces(text).map((t) => ({ text: t }));
  if (!tts || !lines.length) return;
  unmark(); clearTimeout(slow);
  const g = ++gen;
  held = false; stalled = null; left = 0; queue = []; mode = -1; state = "saying"; starting = true; ui();
  tts.speak(lines, opts()).then(() => { if (g === gen) stop(); }, (e) => { if (g === gen) fail(e); });
}
// tts からの知らせ。id の世代が違うもの（置き換えた読み上げの残り）は捨てる
function listen() {
  const at = (id) => { const [g, q] = String(id || "").split(":").map(Number); return g === gen && q < queue.length ? q : -1; };
  tts.onState((e) => { if (e.state === "speaking" && starting) { starting = false; clearTimeout(slow); ui(); } });
  tts.onLine((e) => {
    const q = at(e.id);
    if (q < 0) return;
    if (q !== qi) { qi = q; mark(curUnit()); }
    ms = 0; ui();
    if (q >= sent - 4 && sent < queue.length) feed(gen, false);
  });
  tts.onPosition((e) => { if (at(e.id) === qi) ms = e.ms; });
}

// ---- ハイライトと追従。利用者が自分でスクロールした直後は追いかけない ----
let userScrolledAt = 0;
const touched = () => { userScrolledAt = Date.now(); };
addEventListener("wheel", touched, { passive: true });
addEventListener("touchmove", touched, { passive: true });
addEventListener("keydown", (e) => { if (["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown"].includes(e.key)) touched(); });
function mark(ui_) {
  const el = units[ui_].el;
  if (marked !== el) { unmark(); marked = el; el.classList.add("tts-on"); }
  for (let d = el.closest("details"); d; d = d.parentElement && d.parentElement.closest("details")) if (!el.matches("summary") || d !== el.parentElement) d.open = true;
  if (Date.now() - userScrolledAt < 4000) return;
  const r = el.getBoundingClientRect(), box = $("tts").getBoundingClientRect();
  if (r.top < topGap() || r.bottom > box.top - 12) el.scrollIntoView({ block: "center", behavior: reduce.matches ? "auto" : "smooth" });
}
function unmark() { if (marked) marked.classList.remove("tts-on"); marked = null; }

// ---- 表示 ----
const SECBTN = [];
const LABEL = { playing: "一時停止", saying: "読み上げを止める", paused: "続きを読む", idle: "表示している所から読む" };
function ui(msg) {
  const idle = state === "idle", busy = state === "saying", playing = state === "playing";
  playB.innerHTML = `<svg class="i" aria-hidden="true"><use href="#i-tts-${playing ? "pause" : busy ? "stop" : "play"}"/></svg>`;
  playB.setAttribute("aria-label", LABEL[state]); playB.title = LABEL[state];
  prevB.disabled = nextB.disabled = idle || busy;
  stopB.disabled = idle;
  const u = idle || busy ? -1 : curUnit();
  const gi = u >= 0 ? units[u].g : -1;
  SECBTN.forEach((b) => b.setAttribute("aria-pressed", String(playing && mode >= 0 && mode === gi && groups[gi].heading === b.parentElement)));
  document.documentElement.classList.toggle("tts-active", playing || state === "paused");
  lab.classList.toggle("err", !!msg);
  if (msg) { lab.textContent = msg; return; }
  const vol = `<svg class="i" aria-hidden="true"><use href="#i-tts-vol"/></svg>`;
  if (starting && !idle) { lab.innerHTML = `${vol}<span>声を準備しています</span>`; return; }
  if (busy) { lab.innerHTML = `${vol}<span>読み上げ中</span>`; return; }
  if (idle) { lab.innerHTML = `${vol}<span>Claudeの声で読む</span>`; return; }
  const g = groups[gi], k = g.units.indexOf(u) + 1, n = g.units.length;
  lab.innerHTML = `<b>${esc(g.name)}</b><span class="n">${k} / ${n}</span><span>${state === "paused" ? "一時停止中。" : ""}文をクリックでそこへ</span>`;
}

// 読み上げの部品を出す・しまう
const bar = $("tts");
function offer(on) { bar.hidden = !on; SECBTN.forEach((b) => { b.hidden = !on; }); if (on) ui(); else document.documentElement.classList.remove("tts-active"); }

// 声が使えない画面では、その理由と使える開き方を出す。閉じたら、その端末では出さない
const OFF_KEY = "tts-off-closed";
function explain() {
  const box = $("tts-off");
  if (!box) return;
  try { if (localStorage.getItem(OFF_KEY)) return; } catch (e) {}
  box.hidden = false;
  const pad = () => document.documentElement.style.setProperty("--tts-h", Math.ceil(box.getBoundingClientRect().height) + "px");
  const watch = window.ResizeObserver ? new ResizeObserver(pad) : null; // 幅が変わると文が折り返し、高さも変わる
  if (watch) watch.observe(box); else pad();
  $("tts-off-close").addEventListener("click", () => {
    if (watch) watch.disconnect();
    box.hidden = true;
    document.documentElement.style.removeProperty("--tts-h");
    try { localStorage.setItem(OFF_KEY, "1"); } catch (e) {}
  });
}

async function init() {
  // 別の入口（クイズの問題、選択範囲など）から使う。声が使えない表示では何もしない
  window.artifactReader = { say, stop };
  await null;
  try { tts = window.claude && window.claude.use ? await window.claude.use("tts") : null; } catch (e) { tts = null; }
  if (!tts) return explain(); // バーは hidden のまま
  build();
  if (!units.length) return;
  listen();
  const RATES = [0.8, 1, 1.15, 1.3, 1.5];
  if (!RATES.includes(+pref.rate)) pref.rate = 1;
  rateS.innerHTML = RATES.map((r) => `<option value="${r}">${r}倍</option>`).join("");
  rateS.value = String(pref.rate);
  // 声の名前は tts から取る。先頭は、利用者が Claude の設定で選んでいる声
  const names = await tts.voices().catch(() => []);
  voiceS.innerHTML = `<option value="">設定の声</option>` + names.map((v) => `<option value="${esc(v)}">${esc(v[0].toUpperCase() + v.slice(1))}</option>`).join("");
  if (!names.includes(pref.voice)) pref.voice = "";
  voiceS.value = pref.voice;
  groups.forEach((g) => {
    if (!g.heading) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "tts-sec"; b.setAttribute("aria-pressed", "false");
    b.setAttribute("aria-label", `「${g.name}」を読み上げる`);
    b.innerHTML = `<svg class="i" aria-hidden="true"><use href="#i-tts-vol"/></svg><span class="t">読む</span>`;
    b.addEventListener("click", () => playGroup(g.heading));
    g.heading.append(b); SECBTN.push(b);
  });
  playB.addEventListener("click", toggle);
  prevB.addEventListener("click", prev);
  nextB.addEventListener("click", next);
  stopB.addEventListener("click", stop);
  rateS.addEventListener("change", () => { pref.rate = +rateS.value; savePref(); if (tts.setRate) tts.setRate(pref.rate).catch(() => {}); });
  voiceS.addEventListener("change", () => { pref.voice = voiceS.value; savePref(); if (state === "playing") speakFrom(qi); else if (held) { quiet(); ui(); } });
  // 読み上げ中・一時停止中は、文をクリックするとそこへ移る（リンク・ボタン・入力欄・文字の選択は邪魔しない）
  document.addEventListener("click", (e) => {
    if (state !== "playing" && state !== "paused") return;
    if (e.target.closest("a,button,input,select,textarea,label,summary,[contenteditable],.tts,nav")) return;
    if (String(getSelection && getSelection()).trim()) return;
    const u = unitOfEl(e.target);
    if (u >= 0) jump(u);
  });
  // Esc は Claude 側が読み上げを止める合図に使う。ここでは受け取らない（二重に止めない）
  // 固定のバーが最後の行を隠さないよう、バーの実際の高さだけ下に余白を取る（携帯幅では段数が変わる）
  const pad = () => document.documentElement.style.setProperty("--tts-h", Math.ceil(bar.getBoundingClientRect().height) + "px");
  offer(true);
  if (window.ResizeObserver) new ResizeObserver(pad).observe(bar); else pad();
}
init();
})();
