(function () {
"use strict";
// 目次：main の h1〜h3 から自動で作り、スクロールに追従させる
// - h1 が1つだけなら題名として扱い、目次には入れない
// - 広い幅：左の列に縦の一覧。h3 は今いる節の下だけ開く
// - 狭い幅（または nav に toc--bar）：上の帯に横の一覧。2段目に今いる節の小見出しを出す
// - 見出しに id が無ければ付ける。[data-toc-skip] の付いた見出し、隠れた見出しは入れない
// - 目次の文字は見出しと同じ。長いときは見出しに data-toc-label="短い名前" を付ける
const nav = document.querySelector("nav.toc");
if (!nav || document.documentElement.hasAttribute("data-no-toc")) { if (nav) nav.hidden = true; return; } // 目次を外したページは <html data-no-toc>
const box = nav.querySelector("[data-toc-list]") || nav;
const root = document.querySelector("main") || document.body;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NARROW = matchMedia("(max-width: 820px)");
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const horizontal = () => nav.classList.contains("toc--bar") || NARROW.matches;

// 表示されていない見出し（display:none、閉じた details の中など）は入れない。飛べず、現在位置の判定も狂うため
let hs = [...root.querySelectorAll("h1,h2,h3")].filter((h) => !h.closest("nav,header,[hidden],[data-toc-skip],.tts") && h.getClientRects().length > 0);
if (hs.filter((h) => h.tagName === "H1").length === 1) hs = hs.filter((h) => h.tagName !== "H1");
if (!hs.length) { nav.hidden = true; return; }
const top = Math.min(...hs.map((h) => +h.tagName[1]));
// 目次に出す文字。長い見出しは data-toc-label で短くできる
const label = (h) => {
  if (h.dataset.tocLabel) return h.dataset.tocLabel;
  const c = h.cloneNode(true);
  c.querySelectorAll("button,svg,small,[data-toc-skip]").forEach((x) => x.remove());
  return c.textContent.replace(/\s+/g, " ").trim();
};
const icon = (h) => { const u = h.querySelector("svg use"); return u ? `<svg class="i" aria-hidden="true"><use href="${esc(u.getAttribute("href"))}"/></svg>` : ""; };

// 見出しを木にする（最大3段）
let n = 0;
const items = [], tops = [], stack = [];
for (const h of hs) {
  const lv = +h.tagName[1] - top;
  if (lv > 2) continue;
  if (!h.id) { do { h.id = "toc-" + (++n); } while (document.querySelectorAll("#" + h.id).length > 1); }
  const it = { h, lv, kids: [], parent: null };
  while (stack.length && stack[stack.length - 1].lv >= lv) stack.pop();
  it.parent = stack[stack.length - 1] || null;
  (it.parent ? it.parent.kids : tops).push(it);
  stack.push(it); items.push(it);
}
const li = (it) => `<li><a href="#${esc(it.h.id)}" data-lv="${it.lv}">${it.lv === 0 ? icon(it.h) : ""}<span>${esc(label(it.h))}</span></a>${it.kids.length ? `<ol>${it.kids.map(li).join("")}</ol>` : ""}</li>`;
box.innerHTML = `<ol class="toc-main">${tops.map(li).join("")}</ol><ol class="toc-sub" aria-label="この節の小見出し"></ol>`;
const main = box.querySelector(".toc-main"), sub = box.querySelector(".toc-sub");
items.forEach((it) => { it.a = main.querySelector(`a[href="#${CSS.escape(it.h.id)}"]`); });

// 上に固定された帯の高さを、目次の位置とスクロールの余白に使う
const head = document.querySelector("header.top, header");
const SUB_ROW = 44; // 2段目（小見出し）の高さの見込み
let headH = 0;
const hasSub = tops.some((t) => t.kids.length);
function measure() {
  const hp = head ? getComputedStyle(head).position : "";
  // 帯の下端 = 帯の top（iPhone の安全領域など）+ 高さ
  headH = head && (hp === "sticky" || hp === "fixed") ? (parseFloat(getComputedStyle(head).top) || 0) + head.getBoundingClientRect().height : 0;
  const bar = horizontal() && getComputedStyle(nav).position === "sticky";
  // 2段目は重ねて出すので、小見出しのある節が1つでもあれば常にその高さを取っておく
  // （目次から飛んだ先で2段目が出ても、見出しが隠れないように。出る・出ないで余白を変えると判定もずれる）
  const navH = bar ? nav.getBoundingClientRect().height + (hasSub ? SUB_ROW : 0) : 0;
  const s = document.documentElement.style;
  s.setProperty("--head-h", headH + "px");
  s.setProperty("--sticky-h", headH + navH + "px");
  watchStuck();
}

// 横の帯が上に貼り付いているときだけ2段目を出す。貼り付く前（ページの先頭付近）は、
// 2段目が本文の上に重なって見出しや文章を隠すため
// 帯の上端が「帯の高さ+1px」の線より上にあれば貼り付いている。線の上下が変わったときだけ知らせが来る
let stuckIO = null, stuckAt = -1;
function watchStuck() {
  if (!("IntersectionObserver" in window)) { nav.classList.add("is-stuck"); return; }
  const at = Math.round(headH);
  if (stuckIO && at === stuckAt) return;
  stuckAt = at;
  if (stuckIO) stuckIO.disconnect();
  stuckIO = new IntersectionObserver(([e]) => {
    nav.classList.toggle("is-stuck", e.intersectionRatio < 1 && e.boundingClientRect.top <= at + 1);
  }, { rootMargin: `-${at + 1}px 0px 0px 0px`, threshold: 1 });
  stuckIO.observe(nav);
}

// 今いる見出し
let cur = null, curTop = null;
function keepVisible(list, a) {
  if (!list || !a || list.scrollWidth <= list.clientWidth) return;
  const l = a.offsetLeft, r = l + a.offsetWidth;
  if (l < list.scrollLeft || r > list.scrollLeft + list.clientWidth) list.scrollTo({ left: Math.max(0, l - 24), behavior: reduce.matches ? "auto" : "smooth" });
}
// 今いる見出しを決める線。横の帯では、帯の下から2段目の分だけ下に固定する。
// 2段目（小見出し）の有無で線を動かすと、2段目が出る→線が下がる→節が変わって2段目が消える→線が上がる、を繰り返して点滅する
function readLine() {
  // 帯が上に貼り付いたときの位置で決める（読み込み直後の、まだ流れの中にある位置では決めない）
  if (horizontal() && getComputedStyle(nav).position === "sticky") return headH + nav.getBoundingClientRect().height + SUB_ROW + 8;
  return (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 72) + 8;
}
// 今いる見出しを目次に示す
function show(it) {
  if (!it || it === cur) return;
  cur = it;
  let t = it; while (t.parent) t = t.parent;
  items.forEach((x) => { x.a.removeAttribute("aria-current"); x.a.parentElement.classList.remove("open"); });
  it.a.setAttribute("aria-current", "true");
  for (let p = it; p; p = p.parent) p.a.parentElement.classList.add("open");
  if (t !== curTop) {
    curTop = t;
    // 2段目には、その節の下の見出しを全部（孫の見出しも）並べる
    const desc = []; (function walk(n) { n.kids.forEach((k) => { desc.push(k); walk(k); }); })(t);
    sub.innerHTML = desc.map((k) => `<li><a href="#${esc(k.h.id)}" data-lv="${k.lv}"><span>${esc(label(k.h))}</span></a></li>`).join("");
    measure();
  }
  sub.querySelectorAll("a").forEach((a) => { if (a.getAttribute("href") === "#" + it.h.id) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
  if (horizontal()) { keepVisible(main, t.a); keepVisible(sub, sub.querySelector("[aria-current]")); }
  else if (nav.scrollHeight > nav.clientHeight) {
    const r = it.a.getBoundingClientRect(), nr = nav.getBoundingClientRect();
    if (r.top < nr.top || r.bottom > nr.bottom) nav.scrollTop += r.top - nr.top - nr.height / 3;
  }
}

// 見出しが線をまたいだときだけ、今いる見出しを決め直す（スクロールのたびには計算しない）
// Intersection Observer は「見える・見えない」が変わった見出ししか知らせない。画面の外から外へ一気に飛んだ見出しは
// 知らせが来ないので、知らせが来たら全部の見出しの位置を1回だけ読んで決める
let atEnd = false, io = null, lineNow = -1;
function pick() {
  const line = lineNow < 0 ? readLine() : lineNow;
  let it = items[0];
  for (const x of items) { if (x.h.getBoundingClientRect().top <= line) it = x; else break; }
  show(atEnd ? items[items.length - 1] : it);
}
function observe() {
  if (!("IntersectionObserver" in window)) return;
  const line = Math.max(0, Math.round(readLine()));
  if (io && line === lineNow) return; // 線が動いていなければ作り直さない
  lineNow = line;
  if (io) io.disconnect();
  // 監視の枠は「線から画面の下端まで」。見出しがこの枠に出入りしたら決め直す
  io = new IntersectionObserver(pick, { rootMargin: `-${line}px 0px 0px 0px`, threshold: 0 });
  items.forEach((x) => io.observe(x.h));
}
// 見出しのない長い節の中で一気に飛んだときの備え。スクロールが止まったときに1回だけ決め直す
addEventListener("scrollend", pick);
// 本文の終わりに1pxの印を置き、見えたら最後の見出しを今いる所にする（最後の節が短くて線まで届かないとき）
if ("IntersectionObserver" in window) {
  const end = document.createElement("div");
  end.setAttribute("aria-hidden", "true"); end.dataset.tocSkip = ""; end.style.cssText = "height:1px;margin-top:-1px";
  root.append(end);
  new IntersectionObserver(([e]) => { atEnd = e.isIntersecting && scrollY > 0; pick(); }).observe(end);
}
addEventListener("resize", () => { measure(); cur = null; observe(); pick(); });
if (window.ResizeObserver) new ResizeObserver(() => { measure(); observe(); }).observe(nav);
measure(); observe(); pick();
})();
