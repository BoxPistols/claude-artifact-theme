(function () {
"use strict";
// 読み上げ。ブラウザ内蔵の音声合成（Web Speech）を使う。Artifact は外部への通信が塞がれているため
// 層：ページ → 項目（ハイライトと移動の単位）→ 塊（120字以内。1回の発話）→ プレーヤー（世代番号で二重に鳴らさない）
// 声は端末の中で合成するもの（localService）だけを既定にする。オンラインの声は文章が提供元に送られるので、利用者が選んだときだけ使う
// 即時関数で包む。{ } だけだと、厳格モードでないスクリプトでは関数宣言が window に漏れ、window.stop などを上書きする

// ページに合わせて変えるのはここだけ
const CFG = {
  root: () => document.querySelector("main") || document.body, // 読み上げる範囲
  // 読み上げのまとまり（見出しの「読む」の単位）。既定は h2 を持つ section ごと
  groups: () => [...document.querySelectorAll("section")].filter((s) => s.querySelector("h2")).map((s) => {
    const h = [...s.querySelectorAll("h2")].find((x) => x.closest("section") === s);
    return { name: (h || s.querySelector("h2")).textContent.trim(), el: s, select: "h2,h3,p,li,tbody tr,summary", heading: h };
  }),
  // まとまりの外の本文（最初の section より前の導入文など）。読まないときは "" にする
  outside: "h1,h2,h3,p,li,tbody tr,summary",
  outsideName: "本文",
  skip: "button,svg,nav,.tts,[data-tts-skip]", // 読まない要素
  pause: "[data-tts-pause],.label",            // 後ろに句点を足して間を空ける要素（雛形の .label など、ラベルと本文が続く所）
  maxChunk: 120,
};

const OK = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const synth = OK ? window.speechSynthesis : null;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const playB = $("tts-play"), prevB = $("tts-prev"), nextB = $("tts-next"), stopB = $("tts-stop"), lab = $("tts-lab"), rateS = $("tts-rate"), voiceS = $("tts-voice");
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
// 上に固定した帯の下端（目次の部品が scroll-padding-top に入れる）。帯が無いページは 0
const topGap = () => (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0) + 8;

const PREF_KEY = "tts-pref";
const pref = { rate: 1.1, voice: "" };
try { Object.assign(pref, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) {}
const savePref = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(pref)); } catch (e) {} };

// ---- 文を整える・分ける ----
const norm = (s) => s
  .replace(/(\d)\s*×\s*(?=\d)/g, "$1かける").replace(/×(?=\d)/g, "かける")
  .replace(/○×/g, "マルバツ").replace(/○/g, "マル").replace(/×/g, "バツ")
  .replace(/#\//g, "").replace(/[→⇒]/g, "、").replace(/[・／]/g, "、").replace(/\//g, " ")
  .replace(/[※*_`|]/g, " ").replace(/\s+/g, " ").trim();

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
const pieces = (text) => split(norm(text), CFG.maxChunk);

function clean(el) {
  const c = el.cloneNode(true);
  c.querySelectorAll(CFG.skip).forEach((x) => x.remove());
  c.querySelectorAll(CFG.pause).forEach((x) => x.append("。"));
  return c.textContent.trim();
}
// 表の行は「列の見出し、値」で読む。見出しはセルの data-l から取る
const textOf = (el) => el.tagName !== "TR" ? clean(el)
  : [...el.cells].filter((td) => !td.matches(CFG.skip)).map((td, i) => {
      const t = clean(td);
      return !t || i === 0 || !td.dataset.l ? t : `${td.dataset.l}、${t}`;
    }).filter(Boolean).join("。");


// ---- 項目と塊 ----
// 項目は本文の並び（DOM の順）に並べる。どのまとまりに入るかは別に持つ（入れ子の section でも順が逆にならない）
const groups = [], units = [], chunks = [];
function build() {
  const root = CFG.root();
  const defs = CFG.groups().filter((g) => g.el);
  const owners = new Map(defs.map((g, i) => [g.el, i]));
  const ownerOf = (c) => { for (let p = c; p && p !== document.body.parentElement; p = p.parentElement) if (owners.has(p)) return owners.get(p); return -1; };
  const cand = new Map(); // 要素 → まとまりの番号（-1 はまとまりの外）
  defs.forEach((g, i) => g.el.querySelectorAll(g.select).forEach((c) => { if (ownerOf(c) === i) cand.set(c, i); }));
  if (CFG.outside) root.querySelectorAll(CFG.outside).forEach((c) => { if (ownerOf(c) === -1) cand.set(c, -1); });
  const all = [...cand.keys()].filter((c) => !c.closest(CFG.skip));
  all.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const outer = all.filter((c) => !all.some((o) => o !== c && o.contains(c)));
  defs.forEach((g) => groups.push({ name: g.name, heading: g.heading, units: [] }));
  let outsideGi = -1;
  for (const el of outer) {
    const parts = pieces(textOf(el));
    if (!parts.length) continue;
    let gi = cand.get(el);
    if (gi === -1) { if (outsideGi < 0) { outsideGi = groups.length; groups.push({ name: CFG.outsideName, heading: null, units: [] }); } gi = outsideGi; }
    el.classList.add("tts-unit");
    const u = units.length;
    units.push({ el, g: gi, first: chunks.length, n: parts.length });
    groups[gi].units.push(u);
    parts.forEach((t) => chunks.push({ u, t }));
  }
}
const unitOfEl = (el) => units.findIndex((u) => u.el === el || u.el.contains(el));
// 画面に見えている最初の項目の、最初の塊（途中から読み始める位置）
function firstVisible() {
  if (scrollY < 8) return 0; // ページの先頭にいるときは最初から
  const line = topGap();
  const i = units.findIndex((u) => u.el.getClientRects().length && u.el.getBoundingClientRect().bottom > line);
  return i < 0 ? 0 : units[i].first;
}

// ---- 声 ----
// 端末の中で合成する声（localService が false でないもの）を既定の候補にする。オンラインの声は別の欄に分け、選ばれたときだけ使う
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Eddy|Flo|Fred|Good News|Grandma|Grandpa|Jester|Junior|Organ|Ralph|Reed|Rocko|Sandy|Shelley|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/;
const isLocal = (v) => v.localService !== false;
const rank = (v) => NOVELTY.test(v.name) ? 9 : /Enhanced|Premium|拡張|プレミアム|Natural|Neural/i.test(v.name) ? 0 : /Kyoko|O-ren|Otoya|Hattori|Haruka|Ayumi|Ichiro|Nanami/.test(v.name) ? 1 : 5;
const jaVoices = () => synth.getVoices().filter((v) => /^ja/i.test(v.lang)).sort((a, b) => (isLocal(b) - isLocal(a)) || rank(a) - rank(b) || a.name.localeCompare(b.name));
const shortName = (n) => n.replace(/^Microsoft\s+/, "").replace(/\s*-\s*Japanese.*$/, "").replace(/\s*\((Japanese|日本語).*?\)/, "").trim();
function fillVoices() {
  const vs = jaVoices(), local = vs.filter(isLocal), remote = vs.filter((v) => !isLocal(v));
  const opt = (v) => `<option value="${esc(v.voiceURI)}">${esc(shortName(v.name))}</option>`;
  voiceS.innerHTML = (local.length ? "" : `<option value="">${remote.length ? "この端末の日本語の声がありません" : "日本語の声が見つかりません"}</option>`)
    + (local.length ? `<optgroup label="この端末の声">${local.map(opt).join("")}</optgroup>` : "")
    + (remote.length ? `<optgroup label="オンラインの声（文章が提供元に送られる）">${remote.map(opt).join("")}</optgroup>` : "");
  // 既定はこの端末の声。オンラインの声は、利用者が前に選んでいたときだけ選んだままにする
  voiceS.value = vs.some((v) => v.voiceURI === pref.voice) ? pref.voice : (local[0] ? local[0].voiceURI : "");
}
const pickVoice = () => jaVoices().find((v) => v.voiceURI === voiceS.value) || null;
const waitVoices = () => jaVoices().length ? Promise.resolve() : new Promise((r) => {
  const done = () => { synth.removeEventListener("voiceschanged", done); fillVoices(); r(); };
  synth.addEventListener("voiceschanged", done); setTimeout(done, 1000);
});
// 使える声が無いときは読まない（声を指定しないと、ブラウザがオンラインの声を使うことがある）
function canSpeak() {
  if (pickVoice()) return true;
  const remote = jaVoices().length > 0;
  ui(remote ? "この端末に日本語の声がありません。声の一覧でオンラインの声を選ぶと読めます（文章が提供元に送られます）"
            : "日本語の声が見つかりません。OS の設定で日本語の読み上げの声を入れてください");
  return false;
}
// 1回の発話を作る。止めた発話の通知は g（世代番号）で捨てる
function utter(text, g, onend) {
  const v = pickVoice();
  if (!v) return;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = v; u.lang = v.lang; u.rate = pref.rate;
  u.onstart = () => clearTimeout(watchdog);
  if (onend) u.onend = () => { if (g === gen) onend(); };
  u.onerror = (e) => {
    if (g !== gen || e.error === "canceled" || e.error === "interrupted") return;
    halt(); state = state === "saying" ? "idle" : "paused";
    ui(`読み上げが止まりました（${e.error}）。声を選び直して、もう一度押してください`);
  };
  held.push(u); // 参照が消えると onend が来ないブラウザがある
  synth.speak(u);
}

// ---- プレーヤー ----
// state: idle 待機 / playing 読み上げ中 / paused 一時停止 / saying 単発の読み上げ中
// queue は読む塊の番号の並び。ページ全体（mode -1）か、1つのまとまり（mode = まとまりの番号）
let state = "idle", queue = [], qi = 0, mode = -1, gen = 0, held = [], marked = null, watchdog = 0;
const queueOf = (gi) => gi < 0 ? chunks.map((_, i) => i) : groups[gi].units.flatMap((u) => Array.from({ length: units[u].n }, (_, k) => units[u].first + k));
const curChunk = () => chunks[queue[qi]];
function halt() { gen++; if (OK) synth.cancel(); clearTimeout(watchdog); held = []; return gen; }
function speakAt(q) {
  const g = halt();
  if (q >= queue.length) { stop(); return; }
  qi = q; state = "playing";
  mark(curChunk().u); ui();
  watchdog = setTimeout(() => { if (g === gen) ui("音が出ないときは、端末の音量と声の選択を確かめてください"); }, 4000);
  if (synth.paused) synth.resume();
  utter(curChunk().t, g, () => speakAt(q + 1));
}
// 声の一覧を待つ間に止められたら、待ち終わっても始めない
async function play(gi, fromChunk) {
  const g = halt();
  await waitVoices();
  if (g !== gen || !canSpeak()) return;
  mode = gi; queue = queueOf(gi);
  const q = fromChunk == null ? 0 : queue.indexOf(fromChunk);
  speakAt(q < 0 ? 0 : q);
}
function pause() { halt(); state = "paused"; ui(); }
function stop() { halt(); state = "idle"; queue = []; qi = 0; mode = -1; unmark(); ui(); }
function toggle() {
  if (state === "saying") return stop();
  if (!chunks.length) return;
  if (state === "playing") pause();
  else if (state === "paused") speakAt(qi);
  else play(-1, firstVisible());
}
// 塊の番号へ移る。いまの並びに無ければ（節の外へ出たら）ページ全体の並びに切り替える
function jump(ci) {
  if (!chunks.length || ci < 0) return;
  if (!queue.includes(ci)) { mode = -1; queue = queueOf(-1); }
  const q = queue.indexOf(ci);
  if (state === "playing") speakAt(q); else { qi = q; state = "paused"; mark(curChunk().u); ui(); }
}
const unitStart = (q) => { const u = chunks[queue[q]].u; while (q > 0 && chunks[queue[q - 1]].u === u) q--; return q; };
function next() { const u = curChunk().u; let q = qi; while (q < queue.length && chunks[queue[q]].u === u) q++; if (q < queue.length) jump(queue[q]); }
function prev() { const s = unitStart(qi); jump(queue[qi > s ? s : s > 0 ? unitStart(s - 1) : 0]); }
// 見出しの「読む」：その節を頭から読む。その節を読んでいる最中なら一時停止・再開
function playGroup(gi) {
  if (mode === gi && state === "playing") return pause();
  if (mode === gi && state === "paused") return speakAt(qi);
  play(gi, null);
}
// 短い文を1回だけ読む（クイズの問題など）。プレーヤーは止める。読んでいる間は停止ボタンと Esc で止まる
async function say(text) {
  if (!OK) return;
  const g = halt();
  await waitVoices();
  if (g !== gen) return;
  unmark();
  const parts = pieces(text);
  if (!parts.length || !canSpeak()) { if (state !== "idle") { state = "idle"; ui(); } return; }
  state = "saying"; ui();
  parts.forEach((t, i) => utter(t, g, i === parts.length - 1 ? () => { state = "idle"; ui(); } : null));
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
  for (let d = el.closest("details"); d; d = d.parentElement && d.parentElement.closest("details")) d.open = true;
  if (Date.now() - userScrolledAt < 4000) return;
  const r = el.getBoundingClientRect(), bar = $("tts").getBoundingClientRect();
  if (r.top < topGap() || r.bottom > bar.top - 12) el.scrollIntoView({ block: "center", behavior: reduce.matches ? "auto" : "smooth" });
}
function unmark() { if (marked) marked.classList.remove("tts-on"); marked = null; }

// ---- 表示 ----
const SECBTN = [];
const LABEL = { playing: "一時停止", saying: "読み上げを止める", paused: "続きを読む", idle: "表示している所から読む" };
function ui(msg) {
  const idle = state === "idle", saying = state === "saying", playing = state === "playing";
  playB.innerHTML = `<svg class="i"><use href="#i-${playing ? "pause" : saying ? "stop" : "play"}"/></svg>`;
  playB.setAttribute("aria-label", LABEL[state]); playB.title = LABEL[state] + "（Esc で終了）";
  playB.disabled = !saying && !chunks.length;
  prevB.disabled = nextB.disabled = idle || saying;
  stopB.disabled = idle;
  const c = idle || saying ? null : curChunk();
  const gi = c ? units[c.u].g : -1;
  SECBTN.forEach((b, i) => b && b.setAttribute("aria-pressed", String(i === gi && playing && mode === i)));
  document.documentElement.classList.toggle("tts-active", playing || state === "paused");
  lab.classList.toggle("err", !!msg || (idle && !chunks.length));
  if (msg) { lab.textContent = msg; return; }
  if (saying) { lab.innerHTML = `<svg class="i"><use href="#i-vol"/></svg><span>読み上げ中</span>`; return; }
  if (idle && !chunks.length) { lab.textContent = "読み上げる文が見つかりません（CFG.groups を確かめてください）"; return; }
  if (idle) { lab.innerHTML = `<svg class="i"><use href="#i-vol"/></svg><span>表示中の所から読む</span>`; return; }
  const g = groups[gi], k = g.units.indexOf(c.u) + 1, n = g.units.length;
  lab.innerHTML = `<b>${esc(g.name)}</b><span class="n">${k} / ${n}</span><span>${state === "paused" ? "一時停止中。" : ""}文をクリックでそこへ</span>`;
}

function init() {
  // 別の入口（クイズの問題、選択範囲など）から使う。非対応のブラウザでは何もしない
  window.artifactReader = { say, stop };
  const RATES = [0.8, 1, 1.1, 1.25, 1.5, 1.75, 2];
  if (!RATES.includes(+pref.rate)) pref.rate = 1.1;
  rateS.innerHTML = RATES.map((r) => `<option value="${r}">${r}倍</option>`).join("");
  rateS.value = String(pref.rate);
  if (!OK) {
    [playB, rateS, voiceS].forEach((x) => { x.disabled = true; });
    lab.classList.add("err"); lab.textContent = "このブラウザは読み上げに対応していません";
    return;
  }
  build();
  groups.forEach((g, i) => {
    if (!g.heading) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "tts-sec"; b.setAttribute("aria-pressed", "false");
    b.setAttribute("aria-label", `「${g.name}」を読み上げる`);
    b.innerHTML = `<svg class="i"><use href="#i-vol"/></svg><span class="t">読む</span>`;
    b.addEventListener("click", () => playGroup(i));
    g.heading.append(b); SECBTN[i] = b;
  });
  fillVoices();
  synth.addEventListener("voiceschanged", fillVoices);
  playB.addEventListener("click", toggle);
  prevB.addEventListener("click", prev);
  nextB.addEventListener("click", next);
  stopB.addEventListener("click", stop);
  rateS.addEventListener("change", () => { pref.rate = +rateS.value; savePref(); });
  voiceS.addEventListener("change", () => { pref.voice = voiceS.value; savePref(); if (state === "playing") speakAt(qi); });
  // 読み上げ中・一時停止中は、文をクリックするとそこへ移る（リンク・ボタン・入力欄・文字の選択は邪魔しない）
  document.addEventListener("click", (e) => {
    if (state !== "playing" && state !== "paused") return;
    if (e.target.closest("a,button,input,select,textarea,label,summary,[contenteditable],.tts,nav")) return;
    if (String(getSelection && getSelection()).trim()) return;
    const u = unitOfEl(e.target);
    if (u >= 0) jump(units[u].first);
  });
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || state === "idle") return;
    if (e.target.closest && e.target.closest("input,textarea,select,[contenteditable]")) return;
    stop();
  });
  addEventListener("pagehide", () => synth.cancel());
  ui();
}
init();
})();
