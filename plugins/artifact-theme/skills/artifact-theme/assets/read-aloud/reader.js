(function () {
"use strict";
// 即時関数で包む。{ } だけだと、厳格モードでないスクリプトでは関数宣言が window に漏れ、window.stop やページ側の同名の関数を上書きする
// 読み上げ。ブラウザ内蔵の音声合成（Web Speech）だけを使う。アーティファクトは外部への通信が塞がれているため
// 層：ページ→項目（ハイライトの単位）→塊（120字以内。1回の発話）→プレーヤー（世代番号で二重に鳴らさない）
// ページに合わせて変えるのはここだけ
const CFG = {
  // 読み上げのまとまり（見出しの「読む」ボタンの単位）。h2を持つsectionごと。無ければページ全体を1つに
  groups: () => {
    const secs = [...document.querySelectorAll("section")].filter((s) => s.querySelector("h2"));
    if (!secs.length) return [{ name: document.title, el: document.querySelector("main") || document.body, select: "h1,h2,h3,p,li,tbody tr,summary" }];
    // 入れ子のsectionは、内側の見出しと項目を内側のまとまりに入れる（build() が一番近いまとまりに割り当てる）
    return secs.map((s) => {
      const h = [...s.querySelectorAll("h2")].find((x) => x.closest("section") === s);
      return { name: (h || s.querySelector("h2")).textContent.trim(), el: s, select: "h2,h3,p,li,tbody tr,summary", heading: h };
    });
  },
  skip: "button,svg,.tts,[data-tts-skip]", // 読まない要素
  pause: "[data-tts-pause]",               // 後ろに句点を足して間を空ける要素（ラベルと本文が続けて読まれるとき）
  maxChunk: 120,
};
const OK = "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
const synth = OK ? window.speechSynthesis : null;
const $ = (id) => document.getElementById(id);
const escH = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const playB = $("tts-play"), prevB = $("tts-prev"), nextB = $("tts-next"), stopB = $("tts-stop"), lab = $("tts-lab"), rateS = $("tts-rate"), voiceS = $("tts-voice");
const reduce = matchMedia("(prefers-reduced-motion: reduce)");

const PREF_KEY = "tts-pref";
const pref = { rate: 1.1, voice: "" };
try { Object.assign(pref, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) {}
const savePref = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(pref)); } catch (e) {} };

// 読み方の整形。記号を読ませない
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

function clean(el) {
  const c = el.cloneNode(true);
  c.querySelectorAll(CFG.skip).forEach((x) => x.remove());
  c.querySelectorAll(CFG.pause).forEach((x) => x.append("。"));
  return c.textContent.trim();
}
function textOf(el) {
  if (el.tagName !== "TR") return clean(el);
  // 表の行は「列の見出し、値」で読む。セルの中の読まない要素・間の指定も通常と同じに扱う
  return [...el.cells].filter((td) => !td.matches(CFG.skip)).map((td, i) => {
    const t = clean(td);
    return !t || i === 0 || !td.dataset.l ? t : `${td.dataset.l}、${t}`;
  }).filter(Boolean).join("。");
}

// 項目と塊を作る
const groups = [], units = [], chunks = [];
function build() {
  const defs = CFG.groups().filter((g) => g.el);
  const owners = new Set(defs.map((g) => g.el));
  const ownerOf = (c) => { for (let p = c; p; p = p.parentElement) if (owners.has(p)) return p; return null; };
  for (const g of defs) {
    const all = [...g.el.querySelectorAll(g.select)].filter((c) => !c.closest(CFG.skip) && ownerOf(c) === g.el);
    const outer = all.filter((c) => !all.some((o) => o !== c && o.contains(c)));
    const gi = groups.length;
    const grp = { name: g.name, heading: g.heading, firstUnit: units.length, firstChunk: chunks.length };
    for (const el of outer) {
      const parts = split(norm(textOf(el)), CFG.maxChunk);
      if (!parts.length) continue;
      units.push({ el, g: gi, first: chunks.length });
      for (const t of parts) chunks.push({ u: units.length - 1, t });
    }
    grp.endUnit = units.length; grp.endChunk = chunks.length;
    if (grp.endChunk > grp.firstChunk) groups.push(grp);
  }
}

// 声。日本語の実用的な声を先に、macOSの遊び声は最後に
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Eddy|Flo|Fred|Good News|Grandma|Grandpa|Jester|Junior|Organ|Ralph|Reed|Rocko|Sandy|Shelley|Superstar|Trinoids|Whisper|Wobble|Zarvox)\b/;
const rank = (v) => NOVELTY.test(v.name) ? 9 : /Natural|Online|Neural/i.test(v.name) ? 0 : /(Kyoko|O-ren|Otoya|Hattori).*(Enhanced|Premium)|拡張|プレミアム/.test(v.name) ? 1 : /Kyoko|O-ren|Otoya|Hattori/.test(v.name) ? 2 : /Google/.test(v.name) ? 3 : 5;
const jaVoices = () => synth.getVoices().filter((v) => /^ja/i.test(v.lang)).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
const shortName = (n) => n.replace(/^Microsoft\s+/, "").replace(/\s*-\s*Japanese.*$/, "").replace(/\s*\((Japanese|日本語).*?\)/, "").trim();
function fillVoices() {
  const vs = jaVoices();
  voiceS.innerHTML = vs.length
    ? vs.map((v) => `<option value="${escH(v.voiceURI)}">${escH(shortName(v.name))}</option>`).join("")
    : `<option value="">日本語の声が見つかりません</option>`;
  voiceS.value = vs.some((v) => v.voiceURI === pref.voice) ? pref.voice : (vs[0] ? vs[0].voiceURI : "");
}
const pickVoice = () => { const vs = jaVoices(); return vs.find((v) => v.voiceURI === voiceS.value) || vs[0] || null; };
const waitVoices = () => jaVoices().length ? Promise.resolve() : new Promise((r) => {
  const done = () => { synth.removeEventListener("voiceschanged", done); fillVoices(); r(); };
  synth.addEventListener("voiceschanged", done); setTimeout(done, 1000);
});

// プレーヤー
let state = "idle", pos = 0, limit = 0, gen = 0, utt = null, marked = null, watchdog = 0;
function finish() { gen++; state = "idle"; pos = 0; unmark(); ui(); }
function speakAt(i) {
  const g = ++gen;
  synth.cancel();
  clearTimeout(watchdog);
  if (i >= limit || i >= chunks.length) { finish(); return; }
  pos = i; state = "playing";
  mark(chunks[i].u); ui();
  const u = new SpeechSynthesisUtterance(chunks[i].t);
  const v = pickVoice();
  if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "ja-JP";
  u.rate = pref.rate;
  u.onstart = () => clearTimeout(watchdog);
  u.onend = () => { if (g === gen && state === "playing") speakAt(i + 1); };
  u.onerror = (e) => {
    if (g !== gen || e.error === "canceled" || e.error === "interrupted") return;
    gen++; state = "paused"; ui(`読み上げが止まりました（${e.error}）。声を選び直して、再生を押してください`);
  };
  utt = u; // 発話の途中で参照が消えると onend が来ないブラウザがある
  watchdog = setTimeout(() => { if (g === gen) ui("音が出ないときは、端末の音量と、声の選択を確かめてください"); }, 4000);
  if (synth.paused) synth.resume();
  synth.speak(u);
}
// 声の一覧を待つ間に停止や別の再生が来たら、待ち終わっても始めない
async function play(from, to) { const g = ++gen; await waitVoices(); if (g !== gen) return; limit = to; speakAt(from); }
function pause() { gen++; synth.cancel(); clearTimeout(watchdog); state = "paused"; ui(); }
function stop() { if (!OK) return; synth.cancel(); clearTimeout(watchdog); finish(); }
function toggle() {
  if (state === "saying") { stop(); return; }
  if (!chunks.length) return;
  if (state === "playing") pause();
  else if (state === "paused") speakAt(pos);
  else play(0, chunks.length);
}
function jump(i) {
  if (!chunks.length) return;
  i = Math.max(0, Math.min(i, chunks.length - 1));
  if (i >= limit || i < (groups[units[chunks[i].u].g] || {}).firstChunk) limit = chunks.length;
  if (state === "playing") speakAt(i); else { pos = i; mark(chunks[i].u); ui(); }
}
function next() { const u = chunks[pos].u; if (u + 1 < units.length) jump(units[u + 1].first); }
function prev() { const u = chunks[pos].u, s = units[u].first; jump(pos > s ? s : u > 0 ? units[u - 1].first : 0); }
function playGroup(gi) {
  const g = groups[gi];
  const cur = state === "playing" || state === "paused" ? units[chunks[pos].u].g : -1;
  if (cur === gi && state === "playing") { pause(); return; }
  if (cur === gi && state === "paused") { speakAt(pos); return; }
  play(g.firstChunk, g.endChunk);
}
// 短い文を1回だけ読む。プレーヤーは止める
// 読んでいる間は state を "saying" にし、停止ボタンとEscで止められるようにする
async function say(text) {
  if (!OK) return;
  const g = ++gen;
  await waitVoices();
  if (g !== gen) return;
  synth.cancel(); clearTimeout(watchdog); unmark();
  const parts = split(norm(text), CFG.maxChunk);
  if (!parts.length) { state = "idle"; ui(); return; }
  state = "saying"; ui();
  const v = pickVoice();
  utt = []; // 全部の発話の参照を持つ（途中の発話の参照が消えると onend が来ないブラウザがある）
  parts.forEach((t, i) => {
    const u = new SpeechSynthesisUtterance(t);
    if (v) { u.voice = v; u.lang = v.lang; } else u.lang = "ja-JP";
    u.rate = pref.rate;
    if (i === parts.length - 1) u.onend = () => { if (g === gen) { state = "idle"; ui(); } };
    utt.push(u);
    u.onerror = (e) => { if (g === gen && e.error !== "canceled" && e.error !== "interrupted") { gen++; state = "idle"; ui(`読み上げが止まりました（${e.error}）`); } };
    synth.speak(u);
  });
}

// ハイライトと追従。利用者が自分でスクロールした直後は追いかけない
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
  if (r.top < 70 || r.bottom > bar.top - 12) el.scrollIntoView({ block: "center", behavior: reduce.matches ? "auto" : "smooth" });
}
function unmark() { if (marked) marked.classList.remove("tts-on"); marked = null; }

// UI
const SECBTN = [];
function ui(msg) {
  const idle = state === "idle", saying = state === "saying";
  const playing = state === "playing";
  playB.innerHTML = `<svg class="i"><use href="#i-${playing ? "pause" : saying ? "stop" : "play"}"/></svg>`;
  const pl = playing ? "一時停止" : saying ? "読み上げを止める" : state === "paused" ? "続きを読む" : "読み上げを始める";
  playB.setAttribute("aria-label", pl); playB.title = pl + "（バーの外ではEscで終了）";
  playB.disabled = !saying && !chunks.length;
  prevB.disabled = nextB.disabled = idle || saying;
  stopB.disabled = idle;
  const gi = idle || saying ? -1 : units[chunks[pos].u].g;
  SECBTN.forEach((b, i) => b.setAttribute("aria-pressed", String(i === gi && playing)));
  lab.classList.toggle("err", !!msg);
  if (msg) { lab.textContent = msg; return; }
  if (saying) { lab.innerHTML = `<svg class="i"><use href="#i-vol"/></svg><span>読み上げ中</span>`; return; }
  if (idle && !chunks.length) { lab.classList.add("err"); lab.textContent = "読み上げる文が見つかりません（CFG.groups を確かめてください）"; return; }
  if (idle) { lab.innerHTML = `<svg class="i"><use href="#i-vol"/></svg><span>全体、または各見出しの「読む」から</span>`; return; }
  const g = groups[gi], k = chunks[pos].u - g.firstUnit + 1, n = g.endUnit - g.firstUnit;
  lab.innerHTML = `<b>${escH(g.name)}</b><span class="n">${k} / ${n}</span>${state === "paused" ? "<span>一時停止中</span>" : ""}`;
}

function init() {
  const RATES = [0.8, 1, 1.1, 1.25, 1.5, 1.75, 2];
  if (!RATES.includes(+pref.rate)) pref.rate = 1.1;
  rateS.innerHTML = RATES.map((r) => `<option value="${r}">${r}倍</option>`).join("");
  rateS.value = String(pref.rate);
  // 別の入口（クイズの問題、選択範囲など）から短い文を読むときに使う。プレーヤーは止まる。非対応のブラウザでは何もしない
  window.artifactReader = { say, stop };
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
  voiceS.addEventListener("change", () => { pref.voice = voiceS.value; savePref(); if (state === "playing") speakAt(pos); });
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
