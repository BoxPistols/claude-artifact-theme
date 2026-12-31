# artifact-theme

Claude が HTML ページ(claude.ai の Artifact、単体の .html)を作るときに、配色・ライト/ダーク・アイコン・目次・読み上げ・文言・検査を一式で整えるスキルです。claude.ai(Web・デスクトップのチャット)と Claude Code(CLI・デスクトップの Code)の両方で使えます。

入れた後は、Claude に「〜のページを作って」と頼むだけで使われます。呼び出しの操作は要りません。

## できること

| 項目 | 内容 |
|---|---|
| ライト/ダーク | ページ内に「自動 / ライト / ダーク」の切り替えを付ける。OS の設定と閲覧側の指定の両方に従う |
| 配色 | 背景と文字は無彩色(`oklch(L 0 0)`)。色は意味を持つアクセントだけ。ダークは VS Code の Monokai の明るさ |
| アイコン | 見出し・目次・ボタン・状態に SVG のアイコンを付ける(雛形に約30種類) |
| ページの先頭へ | 縦に長いページの右下に付ける |
| 文言 | 見出しを中身の名詞にし、比喩・流行語・定型の締めを使わない |
| ケースの選択とAIの壁打ち | 方針や手順のページに、状況を選ぶと「やること・やらないこと・理由」が出る部品と、ページの本文を前提にClaudeへ相談できる入力欄を付ける(claude.aiのArtifactの`sample`能力) |
| 目次 | 見出し h1〜h3 から自動で作る。広い幅は左の列、狭い幅は上の帯で、スクロールに追従する |
| 読み上げ | Claudeの声でページを読み上げるバーを毎回付ける(claude.aiのArtifactの`tts`能力)。表示中の所から読む、文のクリックでそこへ移る、見出しごとの「読む」、話速と声の選択、読んでいる箇所の強調 |
| 検査 | 4つのテーマ状態と携帯幅で描画し、コントラスト比・文字の大きさ・中立色の彩度・切り替え・先頭へボタン・見出しの形・読み上げの動き・つまみを動かした結果が携帯の画面で見えるかを調べる |

## 見た目

雛形 `assets/starter.html` をそのまま表示したものです。ライト/ダークは右上の切り替えか、OS の設定で変わります。左に目次、左下に読み上げのバーが付きます。

| ライト | ダーク |
|---|---|
| ![ライト表示](docs/images/starter-light.png) | ![ダーク表示](docs/images/starter-dark.png) |

下までスクロールしたとき。目次は左の列に残り、今いる節が強調されます。右下に「ページの先頭へ」が出ます。

![スクロール後のダーク表示](docs/images/starter-dark-scrolled.png)

携帯幅(ダーク)。目次は上の帯になってスクロールに追従し、2段目に今いる節の小見出しが出ます。読み上げのバーは2段に収まります。

<img src="docs/images/starter-mobile-dark.png" alt="携帯幅のダーク表示" width="320">

検査スクリプトの出力例:

```text
[0] OSライト・指定なし: 文字72件 最小コントラスト4.75 → OK
    見出し 9件を確認。本文を page-text.txt に書き出した
[1] OSダーク・指定なし: 文字72件 最小コントラスト5.27 → OK
[2] OSライト・data-theme=dark: 文字72件 最小コントラスト5.27 → OK
[3] OSダーク・data-theme=light: 文字72件 最小コントラスト4.75 → OK
[4] 携帯幅・ダーク: 文字63件 最小コントラスト5.27 → OK

[読み上げ] 21行・228字を最後まで読む。文は page-voice.txt に書き出した
    読み上げ → OK。公開したら capabilities に tts を宣言し、実際の声を聞いて確かめる

すべて OK。theme-1.png(ダーク)は目でも見る
```

## 全体の構成

関係するリポジトリは2つです。Artifact(1枚の HTML)に関わることは、すべてこのリポジトリが正本です。

| リポジトリ | 公開 | 役割 |
|---|---|---|
| [BoxPistols/claude-artifact-theme](https://github.com/BoxPistols/claude-artifact-theme)(ここ) | 公開・MIT | artifact-theme スキル。Artifact の配色・目次・読み上げ・文言・検査の正本。claude.ai 用の zip と Claude Code のプラグインを配る |
| BoxPistols/private-skills の `skills/voice-tts` | 非公開 | アプリ(ブラウザのアプリ・Electron・Node)に読み上げを足す手引きと TypeScript の見本。VOICEVOX やクラウドの音声合成も扱う。Artifact 向けはここを案内するだけで、写しは置かない |

### 直したいこと別の、直す場所

| 直したいこと | 直すファイル | その後 |
|---|---|---|
| Claude の進め方・守ること | `plugins/artifact-theme/skills/artifact-theme/SKILL.md` | 版を上げる |
| 色・アイコン・レイアウト・目次の決まり | `references/design.md` | 版を上げる |
| 文言の決まり | `references/writing.md` | 版を上げる |
| 目次の動き・見た目 | `assets/toc/toc.js`・`toc.css` | `node tools/sync-starter.mjs` で雛形に流し込み、版を上げる |
| 読み上げの動き・見た目 | `assets/read-aloud/reader.js`・`reader.css`・`reader.html`、説明は `references/read-aloud.md` | 同上 |
| 雛形のそれ以外(見本の中身・レイアウト) | `assets/starter.html` の `@inline` の印の外 | 版を上げる。印の間は手で直さない(流し込みで上書きされる) |
| 検査の項目 | `scripts/check-theme.js` | 版を上げる |
| 配布の設定 | `.claude-plugin/marketplace.json`・`plugins/artifact-theme/.claude-plugin/plugin.json` | `claude plugin validate` を通す |

どれを直したときも、最後に「[新しい版を出す](#新しい版を出す作者向け)」の手順で zip とプラグインを更新します。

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
│       ├── references/interaction.md    ケースの選択とAIの壁打ちの作り方
│       ├── references/read-aloud.md     読み上げの動きと組み込み方
│       ├── assets/starter.html          雛形(トークン・切り替え・アイコン・目次・読み上げ・先頭へボタン入り)
│       ├── assets/toc/                  目次の部品(CSS・JS)。正本
│       ├── assets/read-aloud/           読み上げの部品(CSS・HTML・JS)。正本
│       ├── scripts/check-theme.js       描画して調べる検査スクリプト
│       └── scripts/tts-mock.js          検査で使う偽の tts(読み上げの動きを確かめる)
├── docs/images/                         README のスクリーンショット
├── tools/sync-starter.mjs               部品を雛形に流し込む(雛形の印の間は手で直さない)
├── tools/build-zip.sh                   claude.ai 用の zip を dist/ に作る(雛形と部品がずれていたら止まる)
├── tools/install-local.sh               ~/.claude/skills/ にリンクを張る
└── dist/artifact-theme.zip              claude.ai にアップロードする zip
```

## 入れ方

新しい版が出たことを知るには、GitHub でこのリポジトリの **Watch** → **Custom** → **Releases** をオンにします。版が出るたびに通知が届き、その本文に更新のしかたが書いてあります。

使う場所に合わせて選びます。claude.ai と Claude Code は別々に入れます(片方に入れても、もう片方には入りません)。Claude Code の中では、同じスキルを2通りで入れると一覧に2つ並ぶので、どちらか1つにします。

| 使う場所 | 入れ方 | 新しい版を受け取る |
|---|---|---|
| claude.ai の Web、デスクトップアプリのチャット、スマホアプリ | zip をアップロード(下の手順)。アカウントに入るので、どの端末でも使える | 自動では更新されない。古いものを消して新しい zip をアップロードし直す |
| 組織のメンバー全員(Team・Enterprise) | 組織のオーナーが zip を登録 | オーナーが新しい zip を登録し直す |
| Claude Code の CLI、デスクトップアプリの Code | プラグインとして入れる(下の手順) | `/plugin marketplace update boxpistols-artifact-theme`。Mac ごとに自動更新をオンにすれば自動 |
| 手元でスキルを書き換えながら使う | 個人のスキルとしてリンク(下の手順) | `git pull` |

### claude.ai(Web・デスクトップアプリ)

1. [Releases](https://github.com/BoxPistols/claude-artifact-theme/releases) か `dist/` から `artifact-theme.zip` を取得する
2. claude.ai の **Customize > Skills** で「+」→「Create skill」→「Upload a skill」を選び、zip をアップロードする
3. 一覧で artifact-theme をオンにする

コード実行(Code execution and file creation)がオンになっている必要があります。

スキルはアカウントに入るので、1回アップロードすれば、同じアカウントでサインインしたどの Mac・ブラウザ・スマホでも使えます。

#### 新しい版に入れ替える

claude.ai のスキルは自動では更新されません。新しい版が出たら、次の手順で入れ替えます(どれか1台で行えば、すべての端末に反映されます)。

1. [Releases](https://github.com/BoxPistols/claude-artifact-theme/releases) で新しい版の `artifact-theme.zip` を取得する
2. **Customize > Skills** の一覧で、古い artifact-theme を削除する(残すと新旧2つが並びます)
3. 「+」→「Create skill」→「Upload a skill」で新しい zip をアップロードし、オンにする
4. 新しいチャットで使う

### claude.ai(組織のメンバー全員に配る)

Team・Enterprise プランの組織のオーナーが、**Organization settings > Plugins & skills** の「Add」から zip をアップロードすると、組織の全員の **Customize > Skills** に入ります。Claude アカウントでサインインしている Claude Code にも届きます。

### Claude Code(プラグインとして入れる)

更新を受け取りたい人向けです。

```bash
claude plugin marketplace add BoxPistols/claude-artifact-theme
claude plugin install artifact-theme@boxpistols-artifact-theme
```

セッションの中では `/plugin marketplace add BoxPistols/claude-artifact-theme` でも登録できます。呼び出しは `/artifact-theme:artifact-theme`。HTML ページを作る依頼なら、呼ばなくても自動で読まれます。

GitHub の SSH 鍵が無い環境では、環境変数 `CLAUDE_CODE_PLUGIN_PREFER_HTTPS=1` を設定してください。

#### 新しい版に更新する

手で更新するときは、セッションで `/plugin marketplace update boxpistols-artifact-theme`、またはシェルで `claude plugin update artifact-theme@boxpistols-artifact-theme` を実行します。

自動で更新するには、マーケットプレイスの自動更新をオンにします。公式以外のマーケットプレイスは、最初はオフです。設定は Mac ごと(`~/.claude`)なので、使う Mac それぞれで1回行います。

- 画面で行う(ターミナルの CLI だけ):セッションで `/plugin` を開き、Marketplaces タブで boxpistols-artifact-theme を選んで自動更新をオンにする。デスクトップアプリの Code では `/plugin` のパネルが開かないので、次の設定ファイルの方法を使う
- 設定ファイルで行う(CLI・デスクトップアプリ共通):`~/.claude/settings.json` に次を書く。ファイルが既にあり、`extraKnownMarketplaces` や `enabledPlugins` が書かれているときは、同じキーをもう1つ作らず、それぞれの中に項目を足す。まだ入れていない Mac でも、次に起動したときにマーケットプレイスの登録とプラグインの取得まで自動で行われます。dotfiles で設定を同期していれば、全部の Mac が同じ状態になります

```json
{
  "extraKnownMarketplaces": {
    "boxpistols-artifact-theme": {
      "source": { "source": "github", "repo": "BoxPistols/claude-artifact-theme" },
      "autoUpdate": true
    }
  },
  "enabledPlugins": {
    "artifact-theme@boxpistols-artifact-theme": true
  }
}
```

自動更新は、セッションで最初のメッセージを送ってから最大10分ほど後に確認されます。「Plugin updated」と出たら `/reload-plugins` を実行すると、そのセッションから新しい版になります。実行しなくても、次に起動したときには新しい版です。版番号(`plugin.json` の `version`)が上がったときだけ更新されます。環境変数 `DISABLE_AUTOUPDATER=1` などを設定していると自動更新は止まります。

### Claude Code(個人のスキルとして入れる)

リポジトリを手元で書き換えて使う人向けです。

```bash
git clone https://github.com/BoxPistols/claude-artifact-theme.git
cd claude-artifact-theme
./tools/install-local.sh        # ~/.claude/skills/artifact-theme にリンクを張る
```

呼び出しは `/artifact-theme`。プロジェクトだけで使うときは、`plugins/artifact-theme/skills/artifact-theme` をそのプロジェクトの `.claude/skills/` にコピーしてコミットします。

## 使い方

入れた後は、ふだんどおり頼むだけです。

- 「〜をまとめたページを作って」「このメモを Artifact にして」→ 雛形から作られ、ライト/ダーク・目次・読み上げ・先頭へボタンが付き、検査してから公開されます
- 「目次は付けないで」「読み上げは要らない」→ その部品を外し、`<html data-no-toc>`・`<html data-no-reader>` の印を付けます(検査がその部品を求めなくなります)
- 「この見出しは目次で短く」→ 見出しに `data-toc-label` が付きます
- すでにあるページに付けたいとき →「このページに artifact-theme の目次と読み上げを付けて」

## 目次と読み上げ

どちらも標準で付きます。要らないときは「目次は付けないで」「読み上げは要らない」と頼みます。

- 目次は見出し h1〜h3 から作ります。広い幅では左の列、狭い幅では上の帯に出て、スクロールしても見えたままです。今いる節の小見出し(h3)も出ます
- 読み上げのバーはページの左下に出ます。再生すると、いま画面に見えている所から読みます。読んでいる間は、文をクリックするとそこへ移ります

- 声はClaudeの声です。claude.ai の Artifact の `tts` 能力を使い、合成と再生は claude.ai が行います。APIキーは要りません
- ブラウザ内蔵の機械音声は使いません。Claudeの声が使えない表示(手元の .html を直接開いたとき、組織の外の人が開いたときなど)では、バーの代わりに、使える開き方を案内します
- 見出しごとの「読む」、再生・一時停止・前へ・次へ、話速と声の選択、読んでいる箇所の強調があります。日本語では、声を選び直しても同じ声に聞こえることがあります
- 声を出すには、公開したページに `tts` の宣言が要ります。Claude が手順の中で行います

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

作業はブランチで行い、PR を通して `main` にマージします。`main` に入った時点で、Claude Code のプラグインの利用者に届きます(版を上げている場合)。claude.ai の利用者には、Releases の zip で届けます。

1. ブランチを切って直す(直す場所は「[全体の構成](#全体の構成)」)
2. 部品(`assets/toc/`・`assets/read-aloud/`)を直したら `node tools/sync-starter.mjs` で雛形に流し込む
3. 検査する: `node plugins/artifact-theme/skills/artifact-theme/scripts/check-theme.js plugins/artifact-theme/skills/artifact-theme/assets/starter.html`
4. `plugins/artifact-theme/.claude-plugin/plugin.json` の `version` を上げる。上げないと、プラグインの利用者に変更が届きません
5. `claude plugin validate .` と `claude plugin validate ./plugins/artifact-theme` が通ることを確かめる
6. `./tools/build-zip.sh` で `dist/artifact-theme.zip` を作り直す。雛形と部品がずれていると止まります。表示される一覧のすべての行が `artifact-theme/` で始まっていれば正しい形です
7. 見た目が変わったら `docs/images/` のスクリーンショットも撮り直す
8. コミットして PR を出し、レビューを通してマージする
9. タグ `v<版>` で GitHub の Releases を作り、`dist/artifact-theme.zip` を添付する。本文には変更点と、利用者向けの更新手順へのリンクを入れる(Watch で通知を受けた人は、この本文を見て更新します)
10. 自分の環境を新しい版にする。claude.ai は zip を入れ替える([手順](#新しい版に入れ替える))。Claude Code にプラグインとして入れた Mac は、`claude plugin list` を実行し、`artifact-theme` の Version が新しい版になっているかを見る。古いままなら `claude plugin update artifact-theme@boxpistols-artifact-theme`。個人のスキルとしてリンクした Mac は、リポジトリのフォルダで `git pull`(プラグインの更新は届きません)

```bash
v=$(node -p 'require("./plugins/artifact-theme/.claude-plugin/plugin.json").version')   # 今回の版。plugin.json から取る
gh release create "v$v" dist/artifact-theme.zip --title "v$v" --notes "$(cat <<EOT
## 変更点
- (ここに書く)

## 更新のしかた
- claude.ai:古い artifact-theme を消して、この zip をアップロードし直す([手順](https://github.com/BoxPistols/claude-artifact-theme#新しい版に入れ替える))
- Claude Code(プラグイン):自動更新がオンなら何もしなくてよい。環境変数 \`DISABLE_AUTOUPDATER=1\` などで自動更新を止めているときや、手で行うときは \`claude plugin update artifact-theme@boxpistols-artifact-theme\`([手順](https://github.com/BoxPistols/claude-artifact-theme#新しい版に更新する))
- Claude Code(個人のスキルとしてリンク):リポジトリのフォルダで \`git pull\`
EOT
)"
```

## ライセンス

MIT。配るときは `LICENSE` を同梱してください(zip には入っています)。
