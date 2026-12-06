(function () {
"use strict";
// 目次：main の h1〜h3 から自動で作り、スクロールに追従させる
// - h1 が1つだけなら題名として扱い、目次には入れない
// - 広い幅：左の列に縦の一覧。h3 は今いる節の下だけ開く
// - 狭い幅（または nav に toc--bar）：上の帯に横の一覧。2段目に今いる節の小見出しを出す
// - 見出しに id が無ければ付ける。[data-toc-skip] の付いた見出し、隠れた見出しは入れない
// - 目次の文字は見出しと同じ。長いときは見出しに data-toc-label="短い名前" を付ける
const nav = document.querySelector("nav.toc");
if (!nav) return;
const box = nav.querySelector("[data-toc-list]") || nav;
const root = document.querySelector("main") || document.body;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const NARROW = matchMedia("(max-width: 820px)");
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
const horizontal = () => nav.classList.contains("toc--bar") || NARROW.matches;

let hs = [...root.querySelectorAll("h1,h2,h3")].filter((h) => !h.closest("nav,header,[hidden],[data-toc-skip],.tts"));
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
function measure() {
  const hp = head ? getComputedStyle(head).position : "";
  const headH = head && (hp === "sticky" || hp === "fixed") ? head.getBoundingClientRect().height : 0;
  const navH = horizontal() && getComputedStyle(nav).position === "sticky" ? nav.getBoundingClientRect().height : 0;
  const s = document.documentElement.style;
  s.setProperty("--head-h", headH + "px");
  s.setProperty("--sticky-h", headH + navH + "px");
}

// 今いる見出し
let cur = null, curTop = null;
function keepVisible(list, a) {
  if (!list || !a || list.scrollWidth <= list.clientWidth) return;
  const l = a.offsetLeft, r = l + a.offsetWidth;
  if (l < list.scrollLeft || r > list.scrollLeft + list.clientWidth) list.scrollTo({ left: Math.max(0, l - 24), behavior: reduce.matches ? "auto" : "smooth" });
}
function update() {
  const line = (parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 72) + 8;
  let it = items[0];
  for (const x of items) { if (x.h.getBoundingClientRect().top <= line) it = x; else break; }
  if ((innerHeight + scrollY) >= document.documentElement.scrollHeight - 2) it = items[items.length - 1];
  if (it === cur) return;
  cur = it;
  let t = it; while (t.parent) t = t.parent;
  items.forEach((x) => { x.a.removeAttribute("aria-current"); x.a.parentElement.classList.remove("open"); });
  it.a.setAttribute("aria-current", "true");
  for (let p = it; p; p = p.parent) p.a.parentElement.classList.add("open");
  if (t !== curTop) {
    curTop = t;
    sub.innerHTML = t.kids.map((k) => `<li><a href="#${esc(k.h.id)}" data-lv="${k.lv}"><span>${esc(label(k.h))}</span></a></li>`).join("");
    measure();
  }
  sub.querySelectorAll("a").forEach((a) => { if (a.getAttribute("href") === "#" + it.h.id || (it.parent && a.getAttribute("href") === "#" + it.parent.h.id && it.lv > 1)) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); });
  if (horizontal()) { keepVisible(main, t.a); keepVisible(sub, sub.querySelector("[aria-current]")); }
  else if (nav.scrollHeight > nav.clientHeight) {
    const r = it.a.getBoundingClientRect(), nr = nav.getBoundingClientRect();
    if (r.top < nr.top || r.bottom > nr.bottom) nav.scrollTop += r.top - nr.top - nr.height / 3;
  }
}
let raf = 0;
const onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; update(); }); };
addEventListener("scroll", onScroll, { passive: true });
addEventListener("resize", () => { measure(); cur = null; update(); });
if (window.ResizeObserver) new ResizeObserver(() => measure()).observe(nav);
measure(); update();
})();
