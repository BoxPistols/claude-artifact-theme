#!/usr/bin/env bash
# claude.ai にアップロードする zip を dist/ に作る。
# zip の最上位はスキルのフォルダ(artifact-theme/)にする必要がある。
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
# 雛形が部品（assets/toc・assets/read-aloud）とずれていたら止める
node "$ROOT/tools/sync-starter.mjs" --check
SKILLS="$ROOT/plugins/artifact-theme/skills"
mkdir -p "$ROOT/dist"
rm -f "$ROOT/dist/artifact-theme.zip"
cp "$ROOT/LICENSE" "$SKILLS/artifact-theme/LICENSE"
(cd "$SKILLS" && zip -rq "$ROOT/dist/artifact-theme.zip" artifact-theme -x '*.DS_Store' -x '*/node_modules/*')
unzip -l "$ROOT/dist/artifact-theme.zip"
