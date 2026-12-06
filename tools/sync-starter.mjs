#!/usr/bin/env node
// 部品（assets/toc/ と assets/read-aloud/）の中身を、雛形 starter.html の印の間に流し込む。
// 部品の正本は assets/ のファイル。starter.html の印の間は手で直さない。
//   node tools/sync-starter.mjs          流し込む
//   node tools/sync-starter.mjs --check  ずれていれば 1 で終わる（build-zip.sh が使う）
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skill = path.join(root, 'plugins/artifact-theme/skills/artifact-theme');
const starter = path.join(skill, 'assets/starter.html');
const src = fs.readFileSync(starter, 'utf8');

// /* @inline 相対パス */ … /* @end */ と <!-- @inline 相対パス --> … <!-- @end -->
const re = /(\/\* @inline (\S+) \*\/|<!-- @inline (\S+) -->)\n[\s\S]*?(\/\* @end \*\/|<!-- @end -->)/g;
let count = 0;
const out = src.replace(re, (_m, open, a, b, close) => {
  const rel = a || b;
  const file = path.join(skill, rel);
  if (!file.startsWith(skill + path.sep)) throw new Error(`スキルの外は読まない: ${rel}`);
  count++;
  return `${open}\n${fs.readFileSync(file, 'utf8').replace(/\n*$/, '\n')}${close}`;
});
if (!count) { console.error('starter.html に @inline の印がありません'); process.exit(1); }

if (process.argv.includes('--check')) {
  if (out !== src) { console.error('starter.html が部品とずれています。node tools/sync-starter.mjs を実行してください'); process.exit(1); }
  console.log(`starter.html は部品と一致（${count}か所）`);
} else {
  fs.writeFileSync(starter, out);
  console.log(`starter.html に部品を流し込みました（${count}か所）`);
}
