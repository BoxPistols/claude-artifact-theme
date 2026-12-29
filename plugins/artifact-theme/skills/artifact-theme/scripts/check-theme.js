// artifact-theme の検査スクリプト
// 使い方: node check-theme.js <page.html>
// 必要: Node.js 18 以上と playwright。Chrome の場所は環境変数 CHROME_PATH で指定できる
// 結果: theme-0.png〜theme-4.png(スクリーンショット)と page-text.txt(本文)、page-voice.txt(読み上げる文)を作業フォルダに書き出す
let chromium;
try { ({ chromium } = require(require.resolve('playwright', { paths: [process.cwd(), __dirname] }))); }
catch (e) {
  console.error('playwright が見つかりません。作業フォルダで次を実行してください:\n  npm i playwright && npx playwright install chromium');
  process.exit(2);
}
if (!process.argv[2]) { console.error('使い方: node check-theme.js <page.html>'); process.exit(2); }
const path = require('path');
const fs = require('fs');
const ttsMock = require('./tts-mock.js');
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

// 読み上げ：バーがあり、Claude の声だけを使い、使えない表示では隠れること。声そのものは claude.ai の中でしか出ない
async function checkReader(browser) {
  const bad = [];
  const open = async (mode) => {
    const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    await page.addInitScript(ttsMock, mode);
    await page.goto(file); await page.waitForTimeout(300);
    return { page, errors, close: () => ctx.close() };
  };
  const voiceFile = 'page-voice.txt';
  fs.rmSync(voiceFile, { force: true }); // 前のページの文を残さない
  const vis = (page, sel) => page.locator(sel).evaluateAll((els) => els.filter((e) => e.getClientRects().length).length);
  const ok = await open('ok'), p = ok.page;
  if (await p.evaluate(() => document.documentElement.hasAttribute('data-no-reader'))) { await ok.close(); out('[読み上げ] data-no-reader が付いているので調べない。外した理由を報告に書く'); return 0; }
  // 本文や注釈に名前が出るだけなら問わない。機械音声を鳴らすには new SpeechSynthesisUtterance が要る
  const code = [...fs.readFileSync(process.argv[2], 'utf8').matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '');
  if (/new\s+(window\.)?SpeechSynthesisUtterance\b/.test(code)) bad.push('ブラウザ内蔵の機械音声(SpeechSynthesisUtterance)を使っている。assets/read-aloud/ の部品に替える');
  if (!(await p.$('#tts'))) bad.push('読み上げのバー(#tts)が無い。assets/read-aloud/ を組み込むか、外すなら <html data-no-reader> を付ける');
  else if (!(await vis(p, '#tts'))) bad.push('tts が使える表示でバーが出ない');
  else try {
    if (await p.evaluate(() => window.__tts.calls.length)) bad.push('押す前に読み始めている');
    await p.evaluate(() => { window.__ttsMs = 5000; }); // 確かめている間に読み終わらないようにする
    await p.click('#tts-play'); await p.waitForTimeout(400);
    const c = await p.evaluate(() => window.__tts.calls);
    if (!c.some((x) => x.said)) bad.push('再生を押しても読まない');
    if (!c.some((x) => x.call === 'speak' && x.language)) bad.push('読む言語(language)を渡していない');
    if (!(await vis(p, '.tts-on'))) bad.push('読んでいる箇所が強調されない');
    await p.click('#tts-play');
    if (!/続き/.test(await p.getAttribute('#tts-play', 'aria-label'))) bad.push('一時停止しない');
    await p.click('#tts-stop'); await p.waitForTimeout(50);
    if (await vis(p, '.tts-on')) bad.push('終えても強調が残る');
    // 全文を最後まで流す。強調された項目を控え、表示中の項目を全部読んだかを比べる
    await p.evaluate(() => {
      window.__ttsMs = 4; window.__tts.calls.length = 0;
      document.documentElement.style.scrollBehavior = 'auto'; scrollTo(0, 0);
      window.__marked = new Set();
      new MutationObserver((ms) => ms.forEach((m) => { if (m.target.classList.contains('tts-on') || / ?tts-on/.test(m.oldValue || '')) window.__marked.add(m.target); })).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
    });
    await p.waitForTimeout(150); await p.click('#tts-play');
    const done = await p.waitForFunction(() => document.querySelector('#tts-stop').disabled, null, { timeout: 30000 }).then(() => true, () => false);
    const { said, given, missed } = await p.evaluate(() => {
      const { calls, given } = window.__tts;
      const shown = (el) => { for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).display === 'none') return false; return getComputedStyle(el).visibility !== 'hidden'; };
      return { said: calls.filter((x) => x.said).map((x) => x.said), given: given.slice(-calls.reduce((n, x) => n + (x.lines || 0), 0)),
        missed: [...document.querySelectorAll('.tts-unit')].filter((e) => shown(e) && !window.__marked.has(e)).map((e) => e.textContent.trim().slice(0, 20)) };
    });
    if (!done || !said.length || said.join('\n') !== given.join('\n') || missed.length) bad.push(`最後まで読み終わらない${missed.length ? `。読まなかった項目 ${missed.length}件: 「${missed[0]}」など` : ''}`);
    else {
      fs.writeFileSync(voiceFile, said.join('\n'));
      out(`[読み上げ] ${said.length}行・${said.join('').length}字を最後まで読む。文は ${voiceFile} に書き出した`);
    }
  } catch (e) { bad.push('読み上げの操作ができない: ' + e.message.split('\n')[0]); }
  if (ok.errors.length) bad.push('スクリプトのエラー: ' + ok.errors[0]);
  await ok.close();
  if (!bad.length) {
    const none = await open('none');
    if (await vis(none.page, '#tts, .tts-sec')) bad.push('tts が使えない表示でもバーや「読む」が出ている');
    if (!(await vis(none.page, '#tts-off'))) bad.push('tts が使えない表示で、使える開き方の案内(#tts-off)が出ない');
    else { await none.page.click('#tts-off-close'); if (await vis(none.page, '#tts-off')) bad.push('案内(#tts-off)が閉じない'); }
    if (none.errors.length) bad.push('使えない表示にスクリプトのエラー: ' + none.errors[0]);
    await none.close();
    const off = await open('not_granted');
    await off.page.click('#tts-play'); await off.page.waitForTimeout(100);
    if (await vis(off.page, '#tts, .tts-sec')) bad.push('利用者が読み上げを切っても(not_granted)バーが残る');
    if (off.errors.length) bad.push('切ったときにスクリプトのエラー: ' + off.errors[0]);
    await off.close();
    const lim = await open('rate_limited');
    await lim.page.click('#tts-play'); await lim.page.waitForTimeout(100);
    if (!/上限/.test(await lim.page.innerText('#tts'))) bad.push('上限(rate_limited)に達した理由が出ない');
    if (lim.errors.length) bad.push('上限のときにスクリプトのエラー: ' + lim.errors[0]);
    await lim.close();
  }
  bad.forEach((b) => out('    - NG: ' + b));
  out(bad.length ? '    読み上げ → NG' : '    読み上げ → OK。公開したら capabilities に tts を宣言し、実際の声を聞いて確かめる');
  return bad.length;
}

// つまみ(range)：携帯の画面で動かしたとき、つまみと値の表示のほかに、見えている範囲で何か変わるか
// 結果が画面の外にあると、動いていても壊れて見える。音量のように見た目が変わらないものもあるので、NG にせず「確認」として出す
async function checkNearFeedback(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 660 } }); // iPhone のブラウザで、上下の帯を除いた高さの目安
  const page = await ctx.newPage();
  await page.addInitScript(ttsMock, 'ok');
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await page.goto(file); await page.waitForTimeout(300);
  await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important;scroll-behavior:auto!important;caret-color:transparent!important}' });
  // 固定の帯などは、何も変えなくても文字のにじみがわずかに描き直される。目で分かる差(1色24段階を超える画素が60個以上)だけを数える
  const cmp = await ctx.newPage();
  const differs = (a, b) => cmp.evaluate(async (srcs) => {
    const [x, y] = await Promise.all(srcs.map(async (s) => {
      const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode();
      const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0); return g.getImageData(0, 0, c.width, c.height).data;
    }));
    let k = 0;
    for (let i = 0; i < x.length; i += 4) if (Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])) > 24) k++;
    return k >= 60;
  }, [a.toString('base64'), b.toString('base64')]);
  const far = []; let n = 0;
  for (const el of await page.$$('input[type="range"]')) {
    if (!(await el.isVisible()) || !(await el.isEnabled())) continue;
    n++;
    const name = await el.evaluate((e) => {
      e.scrollIntoView({ block: 'center' });
      const label = e.labels && e.labels[0];
      const own = [e, label, ...document.querySelectorAll('output')].filter((x) => x && (x === e || x === label || (e.id && x.htmlFor.contains(e.id))));
      own.forEach((x) => { x.style.visibility = 'hidden'; x.querySelectorAll('*').forEach((c) => { c.style.visibility = 'hidden'; }); }); // 動かした本人は比べない
      return ((label && label.textContent) || e.getAttribute('aria-label') || e.id || 'range').trim().replace(/\s+/g, ' ').slice(0, 24);
    });
    await page.waitForTimeout(100);
    const before = await page.screenshot();
    let changed = false;
    for (const f of [0.1, 0.5, 0.9]) { // 今の値と同じになる位置があっても、残りで差が出る
      await el.evaluate((e, f) => {
        const lo = +(e.min || 0), hi = +(e.max || 100);
        e.value = lo + (hi - lo) * f;
        e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true }));
      }, f);
      await page.waitForTimeout(150);
      if (await differs(before, await page.screenshot())) { changed = true; break; }
    }
    if (!changed) far.push(name);
    await page.evaluate(() => document.querySelectorAll('[style*="visibility"]').forEach((x) => { x.style.visibility = ''; }));
  }
  await ctx.close();
  if (!n) return;
  out(`[操作の結果] つまみ${n}個を携帯の画面(390×660)で動かした${far.length ? '' : ' → 見える範囲で変化あり'}`);
  far.forEach((x) => out(`    - 確認: 「${x}」を動かしても、見えている範囲で何も変わらない。結果をつまみの近くにも出す`));
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  for (let i = 0; i < states.length; i++) {
    const s = states[i];
    const ctx = await browser.newContext({ colorScheme: s.scheme, viewport: { width: s.w, height: 900 } });
    const page = await ctx.newPage();
    await page.addInitScript(ttsMock, 'ok'); // 読み上げのバーも出した状態で測る
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    await page.goto(file);
    await page.waitForTimeout(200);
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation:none!important}' }); // 色が変わる途中を測らない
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
  await checkNearFeedback(browser);
  ng += await checkReader(browser);
  await browser.close();
  out(ng ? `\nNG ${ng}件。直して、もう1回だけ走らせる` : '\nすべて OK。theme-1.png(ダーク)は目でも見る');
  process.exit(ng ? 1 : 0);
})();
