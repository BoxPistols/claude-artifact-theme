#!/usr/bin/env bash
# Claude Code の個人スキル(~/.claude/skills/)にリンクを張る。
# リポジトリを更新すれば、次のセッションから新しい内容が読まれる。
# プラグインとして入れた人は、これを使わない(同じスキルが2つ並ぶ)。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/plugins/artifact-theme/skills/artifact-theme"
DEST="$HOME/.claude/skills/artifact-theme"
mkdir -p "$HOME/.claude/skills"
if [ -e "$DEST" ] && [ ! -L "$DEST" ]; then
  echo "$DEST がすでにあります。中身を確かめてから消すか、名前を変えてください。" >&2
  exit 1
fi
ln -sfn "$SRC" "$DEST"
echo "リンクしました: $DEST -> $SRC"
