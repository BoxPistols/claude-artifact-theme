// artifact-theme の検査スクリプト
// 使い方: node check-theme.js <page.html>
// 必要: Node.js 18 以上と playwright。Chrome の場所は環境変数 CHROME_PATH で指定できる
// 結果: theme-0.png〜theme-4.png(スクリーンショット)と page-text.txt(本文)を作業フォルダに書き出す
let chromium;
try { ({ chromium } = require(require.resolve('playwright', { paths: [process.cwd(), __dirname] }))); }
catch (e) {
  console.error('playwright が見つかりません。作業フォルダで次を実行してください:\n  npm i playwright && npx playwright install chromium');
  process.exit(2);
}
if (!process.argv[2]) { console.error('使い方: node check-theme.js <page.html>'); process.exit(2); }
const path = require('path');
const fs = require('fs');
const file = 'file://' + path.resolve(process.argv[2]);
const states = [
  { name: 'OSライト・指定なし', scheme: 'light', attr: null, w: 1440, expectDark: false },
  { name: 'OSダーク・指定なし', scheme: 'dark', attr: null, w: 1440, expectDark: true },
  { name: 'OSライト・data-theme=dark', scheme: 'light', attr: 'dark', w: 1440, expectDark: true },
  { name: 'OSダーク・data-theme=light', scheme: 'dark', attr: 'light', w: 1440, expectDark: false },
  { name: '携帯幅・ダーク', scheme: 'dark', attr: null, w: 400, expectDark: true },
];
const NEUTRAL = ['--bg', '--chrome', '--surface', '--surface-2', '--line', '--fg', '--muted'];
// 見出しに出やすいキャッチコピーの形
const HEADING_NG = [/[:：]\s*\S/, /とは[？?]/, /のススメ/, /で変わる/, /を加速/, /の鍵/, /最適解/, /[!！]/, /徹底/, /完全ガイド/, /究極/];
let ng = 0;
const out = (s) => console.log(s);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  for (let i = 0; i < states.length; i++) {
    const s = states[i];
    const ctx = await browser.newContext({ colorScheme: s.scheme, viewport: { width: s.w, height: 900 } });
    const page = await ctx.newPage();
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    await page.goto(file);
    if (s.attr) await page.evaluate((a) => document.documentElement.setAttribute('data-theme', a), s.attr);
    await page.screenshot({ path: `theme-${i}.png` });

    const r = await page.evaluate((NEUTRAL) => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 1;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      const rgba = (c) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const bgOf = (el) => {
        const st = [];
        for (let e = el; e; e = e.parentElement) { const v = rgba(getComputedStyle(e).backgroundColor); if (v[3] > 0) st.push(v); if (v[3] >= 1) break; }
        let o = st.length ? st.pop() : [255, 255, 255, 1];
        while (st.length) { const t = st.pop(); o = [0, 1, 2].map((k) => t[k] * t[3] + o[k] * (1 - t[3])); }
        return o;
      };
      // 隠れたタブと閉じた details も開いて全部の文字を測る
      document.querySelectorAll('[hidden]').forEach((e) => (e.hidden = false));
      document.querySelectorAll('details').forEach((d) => (d.open = true));
      const fails = []; let n = 0, min = 99;
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const t = w.currentNode; if (!t.textContent.trim()) continue;
        const el = t.parentElement; const cs = getComputedStyle(el);
        if (el.closest('svg,script,style') || cs.visibility === 'hidden' || !el.getClientRects().length) continue;
        let hiddenByOpacity = false; for (let e = el; e; e = e.parentElement) if (+getComputedStyle(e).opacity === 0) { hiddenByOpacity = true; break; }
        if (hiddenByOpacity) continue;
        const a = lum(rgba(cs.color)), b = lum(bgOf(el)); const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        n++; if (ratio < min) min = ratio;
        const size = parseFloat(cs.fontSize);
        if (ratio < 4.5) fails.push(`コントラスト ${ratio.toFixed(2)} <${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).split(' ')[0] : ''}> 「${t.textContent.trim().slice(0, 16)}」`);
        if (size < 12) fails.push(`文字が12px未満 ${size}px 「${t.textContent.trim().slice(0, 16)}」`);
      }
      // 中立色トークンの彩度
      const root = getComputedStyle(document.documentElement);
      const chroma = NEUTRAL.map((k) => { const v = root.getPropertyValue(k).trim(); const m = v.match(/oklch\(\s*[\d.]+%?\s+([\d.]+)/); return [k, v, m ? +m[1] : null]; })
        .filter(([, v]) => v);
      chroma.forEach(([k, v, c]) => { if (c === null) fails.push(`${k} が oklch で書かれていない: ${v}`); else if (c > 0.003) fails.push(`${k} の彩度が高い: ${v}`); });
      const dark = lum(rgba(getComputedStyle(document.body).backgroundColor)) < 0.2;
      return { n, min: min.toFixed(2), fails: [...new Set(fails)], dark, overflow: document.documentElement.scrollWidth > innerWidth };
    }, NEUTRAL);

    const errs = [...r.fails];
    if (r.dark !== s.expectDark) errs.push(`${s.expectDark ? 'ダーク' : 'ライト'}になるはずが${r.dark ? 'ダーク' : 'ライト'}で表示された`);
    if (r.overflow) errs.push('横にはみ出している(横スクロールが出る)');
    ng += errs.length;
    out(`[${i}] ${s.name}: 文字${r.n}件 最小コントラスト${r.min} → ${errs.length ? 'NG' : 'OK'}`);
    errs.slice(0, 15).forEach((e) => out('    - ' + e));

    if (i === 0 || i === states.length - 1) {
      // 目次：目次に載る見出し（toc.js と同じ数え方）が2つ以上あるページでは、どこまでスクロールしても見えている(sticky)こと
      // 目次を外したページは <html data-no-toc>、読み上げを外したページは <html data-no-reader> を付ける
      await page.reload();
      const toc = await page.evaluate(async () => {
        const de = document.documentElement;
        const root = document.querySelector('main') || document.body;
        let hs = [...root.querySelectorAll('h1,h2,h3')].filter((h) => !h.closest('nav,header,[hidden],[data-toc-skip],.tts') && h.getClientRects().length > 0);
        if (hs.filter((h) => h.tagName === 'H1').length === 1) hs = hs.filter((h) => h.tagName !== 'H1');
        const nav = document.querySelector('nav.toc');
        const res = { targets: hs.length, noToc: de.hasAttribute('data-no-toc'), noReader: de.hasAttribute('data-no-reader'), has: !!nav, links: 0, lost: [] };
        if (!nav || res.noToc || hs.length < 2) return res;
        res.links = nav.querySelectorAll('a[href^="#"]').length;
        const max = de.scrollHeight - innerHeight;
        if (max < innerHeight * 0.5) return res; // 短いページは追従を調べない
        for (const f of [0.25, 0.5, 0.9]) {
          scrollTo(0, Math.round(max * f)); await new Promise((r) => setTimeout(r, 300));
          const r = nav.getBoundingClientRect(), cs = getComputedStyle(nav);
          const x = Math.min(innerWidth - 1, Math.max(0, r.left + Math.min(r.width, 200) / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + 12));
          const hit = document.elementFromPoint(x, y);
          const ok = !nav.hidden && cs.visibility !== 'hidden' && +cs.opacity > 0 && r.bottom > 0 && r.top < innerHeight / 2 && hit && hit.closest('nav.toc') === nav;
          if (!ok) res.lost.push(Math.round(f * 100) + '%');
        }
        return res;
      });
      if (!toc.noToc && toc.targets >= 2) {
        if (!toc.has) { out('    - NG: 目次(nav.toc)が無い。assets/toc/ を組み込むか、外すなら <html data-no-toc> を付ける'); ng++; }
        else if (!toc.links) { out('    - NG: 目次にリンクが無い'); ng++; }
        else if (toc.lost.length) { out(`    - NG: スクロールすると目次が見えなくなる(${toc.lost.join('・')}の位置)。sticky で追従させる`); ng++; }
      }
      // 読み上げ：標準で付ける。外したときは <html data-no-reader> を付け、理由を報告に書く
      if (!toc.noReader && !(await page.$('#tts'))) out('    - 確認: 読み上げのバー(#tts)が無い。外すなら <html data-no-reader> を付け、理由を報告に書く');
      await page.evaluate(() => scrollTo(0, 0));
    }
    if (i === 0) {
      // 切り替え・先頭へボタン・見出しの文言
      await page.reload();
      const has = await page.$('[data-theme-choice="dark"]');
      if (!has) { out('    - NG: テーマ切り替えのボタンが無い'); ng++; }
      else {
        const before = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        await page.click('[data-theme-choice="dark"]');
        const after = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        if (before === after) { out('    - NG: ダークを押しても背景が変わらない'); ng++; }
        await page.click('[data-theme-choice="auto"]');
      }
      const tall = await page.evaluate(() => document.documentElement.scrollHeight > innerHeight * 1.5);
      if (tall) {
        await page.mouse.wheel(0, 3000); await page.waitForTimeout(700);
        const btn = await page.$('.to-top, #to-top, [aria-label="ページの先頭へ"]');
        const shown = btn && await btn.isVisible() && await page.evaluate((b) => getComputedStyle(b).opacity !== '0' && getComputedStyle(b).pointerEvents !== 'none', btn);
        if (!shown) { out('    - NG: スクロールしても「ページの先頭へ」が出ない'); ng++; }
        else { await btn.click(); await page.waitForTimeout(1000); const y = await page.evaluate(() => scrollY); if (y > 5) { out(`    - NG: 「ページの先頭へ」を押しても先頭に戻らない(scrollY=${y})`); ng++; } }
      }
      const heads = await page.$$eval('h1,h2,h3,summary', (hs) => hs.map((h) => h.textContent.trim().replace(/\s+/g, ' ')));
      const bad = heads.filter((h) => HEADING_NG.some((re) => re.test(h)));
      bad.forEach((h) => { out(`    - 見出しを確認: 「${h}」(キャッチコピーの形)`); });
      const text = await page.evaluate(() => document.body.innerText);
      fs.writeFileSync('page-text.txt', text);
      out(`    見出し ${heads.length}件を確認。本文を page-text.txt に書き出した`);
    }
    await ctx.close();
  }
  await browser.close();
  out(ng ? `\nNG ${ng}件。直して、もう1回だけ走らせる` : '\nすべて OK。theme-1.png(ダーク)は目でも見る');
  process.exit(ng ? 1 : 0);
})();
