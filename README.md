# artifact-theme

Claude が HTML ページ(claude.ai の Artifact、単体の .html)を作るときに、配色・ライト/ダーク・アイコン・文言・検査を一式で整えるスキルです。claude.ai と Claude Code(CLI・デスクトップ)の両方で使えます。

## できること

| 項目 | 内容 |
|---|---|
| ライト/ダーク | ページ内に「自動 / ライト / ダーク」の切り替えを付ける。OS の設定と閲覧側の指定の両方に従う |
| 配色 | 背景と文字は無彩色(`oklch(L 0 0)`)。色は意味を持つアクセントだけ。ダークは VS Code の Monokai の明るさ |
| アイコン | 見出し・目次・ボタン・状態に SVG のアイコンを付ける(雛形に約30種類) |
| ページの先頭へ | 縦に長いページの右下に付ける |
| 文言 | 見出しを中身の名詞にし、比喩・流行語・定型の締めを使わない |
| 目次 | 見出し h1〜h3 から自動で作る。広い幅は左の列、狭い幅は上の帯で、スクロールに追従する |
| 読み上げ | ブラウザ内蔵の声でページを読み上げるバーを付ける。表示中の所から読む、文のクリックでそこへ移る、見出しごとの「読む」、話速と声の選択、読んでいる箇所の強調 |
| 検査 | 4つのテーマ状態と携帯幅で描画し、コントラスト比・文字の大きさ・中立色の彩度・切り替え・先頭へボタン・見出しの形を調べる |

## 見た目

雛形 `assets/starter.html` をそのまま表示したものです。ライト/ダークは右上の切り替えか、OS の設定で変わります。

| ライト | ダーク |
|---|---|
| ![ライト表示](docs/images/starter-light.png) | ![ダーク表示](docs/images/starter-dark.png) |

下までスクロールしたとき。右下に「ページの先頭へ」が出ます。

![スクロール後のダーク表示](docs/images/starter-dark-scrolled.png)

携帯幅(ダーク)。目次は横に並び、テーマの切り替えはアイコンだけになります。

<img src="docs/images/starter-mobile-dark.png" alt="携帯幅のダーク表示" width="320">

検査スクリプトの出力例:

```text
[0] OSライト・指定なし: 文字67件 最小コントラスト4.75 → OK
    見出し 9件を確認。本文を page-text.txt に書き出した
[1] OSダーク・指定なし: 文字67件 最小コントラスト5.27 → OK
[2] OSライト・data-theme=dark: 文字67件 最小コントラスト5.27 → OK
[3] OSダーク・data-theme=light: 文字67件 最小コントラスト4.75 → OK
[4] 携帯幅・ダーク: 文字63件 最小コントラスト5.27 → OK

すべて OK。theme-1.png(ダーク)は目でも見る
```

## 中身

```text
claude-artifact-theme/
├── .claude-plugin/marketplace.json      Claude Code のマーケットプレイス定義
├── plugins/artifact-theme/
│   ├── .claude-plugin/plugin.json       プラグイン定義
│   └── skills/artifact-theme/           スキル本体(claude.ai の zip もこのフォルダ)
│       ├── SKILL.md                     手順と守ること
│       ├── references/design.md         色・アイコン・レイアウトの決まり
│       ├── references/writing.md        文言の決まりと点検表
│       ├── references/read-aloud.md     読み上げの動きと組み込み方
│       ├── assets/starter.html          雛形(トークン・切り替え・アイコン・目次・読み上げ・先頭へボタン入り)
│       ├── assets/toc/                  目次の部品(CSS・JS)。正本
│       ├── assets/read-aloud/           読み上げの部品(CSS・HTML・JS)。正本
│       └── scripts/check-theme.js       描画して調べる検査スクリプト
├── docs/images/                         README のスクリーンショット
├── tools/sync-starter.mjs               部品を雛形に流し込む(雛形の印の間は手で直さない)
├── tools/build-zip.sh                   claude.ai 用の zip を dist/ に作る(雛形と部品がずれていたら止まる)
├── tools/install-local.sh               ~/.claude/skills/ にリンクを張る
└── dist/artifact-theme.zip              claude.ai にアップロードする zip
```

## 入れ方

使う場所に合わせて1つ選びます。同じスキルを2通りで入れると、一覧に2つ並びます。

### claude.ai(Web・デスクトップアプリ)

1. [Releases](https://github.com/BoxPistols/claude-artifact-theme/releases) か `dist/` から `artifact-theme.zip` を取得する
2. claude.ai の **Customize > Skills** で「+」→「Create skill」→「Upload a skill」を選び、zip をアップロードする
3. 一覧で artifact-theme をオンにする

コード実行(Code execution and file creation)がオンになっている必要があります。

### Claude Code(プラグインとして入れる)

更新を受け取りたい人向けです。

```bash
claude plugin marketplace add BoxPistols/claude-artifact-theme
claude plugin install artifact-theme@boxpistols-artifact-theme
```

セッションの中では `/plugin marketplace add BoxPistols/claude-artifact-theme` でも登録できます。呼び出しは `/artifact-theme:artifact-theme`。HTML ページを作る依頼なら、呼ばなくても自動で読まれます。

更新はセッションで `/plugin marketplace update boxpistols-artifact-theme`、またはシェルで `claude plugin update artifact-theme@boxpistols-artifact-theme`。自動で更新したいときは、`/plugin` の Marketplaces でこのマーケットプレイスの自動更新をオンにします。GitHub の SSH 鍵が無い環境では、環境変数 `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1` を設定してください。

### Claude Code(個人のスキルとして入れる)

リポジトリを手元で書き換えて使う人向けです。

```bash
git clone https://github.com/BoxPistols/claude-artifact-theme.git
cd claude-artifact-theme
./tools/install-local.sh        # ~/.claude/skills/artifact-theme にリンクを張る
```

呼び出しは `/artifact-theme`。プロジェクトだけで使うときは、`plugins/artifact-theme/skills/artifact-theme` をそのプロジェクトの `.claude/skills/` にコピーしてコミットします。

## 目次と読み上げ

どちらも標準で付きます。要らないときは「目次は付けないで」「読み上げは要らない」と頼みます。

- 目次は見出し h1〜h3 から作ります。広い幅では左の列、狭い幅では上の帯に出て、スクロールしても見えたままです。今いる節の小見出し(h3)も出ます
- 読み上げのバーはページの左下に出ます。再生すると、いま画面に見えている所から読みます。読んでいる間は、文をクリックするとそこへ移ります

- 声はブラウザと OS に入っているものを使います。Artifact は外部への通信ができないため、VOICEVOX やクラウドの音声合成は使えません
- 見出しごとの「読む」、再生・一時停止・前へ・次へ、話速と声の選択、読んでいる箇所の強調があります
- Edge の「Nanami Online (Natural)」や macOS の Kyoko(拡張)など、自然な声があれば一覧の先頭に出ます

手順と制約は `references/read-aloud.md` にあります。

## 検査の準備

検査スクリプトは Node.js 18 以上と Playwright を使います。Claude Code では、初めての実行時に Bash の許可を求められます。

```bash
npm i playwright
npx playwright install chromium
node <スキルのフォルダ>/scripts/check-theme.js page.html
```

手元の Chrome を使うときは `CHROME_PATH=/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome` のように指定します。

## 文言の辞書

決まり文句の検出は [BoxPistols/ux-writing-dead-cliche](https://github.com/BoxPistols/ux-writing-dead-cliche) と併用できます。検査スクリプトが書き出す `page-text.txt` を、ux-microcopy のプリセットで調べます。

## 新しい版を出す(作者向け)

1. `plugins/artifact-theme/.claude-plugin/plugin.json` の `version` を上げる。上げないと、プラグインの利用者に変更が届きません
2. `claude plugin validate .` と `claude plugin validate ./plugins/artifact-theme` が通ることを確かめる
3. 部品(`assets/toc/`・`assets/read-aloud/`)を直したら `node tools/sync-starter.mjs` で雛形に流し込む
4. `./tools/build-zip.sh` で `dist/artifact-theme.zip` を作り直す。表示される一覧のすべての行が `artifact-theme/` で始まっていれば正しい形です
5. コミットして push し、GitHub の Releases に zip を添付する

## ライセンス

MIT。配るときは `LICENSE` を同梱してください(zip には入っています)。
