#!/usr/bin/env bash
# 지금사 OpenPrice 동기화 1회 실행 — 워크플로가 이 스크립트만 부른다.
#  · 매 실행: /api/catalog 1회 → data/index.json
#  · MODE=history 또는 auto(UTC 18시대)만: 90일 이력 (호출 간 1.2초, 캐시 파괴 파라미터 없음)
set -euo pipefail

MODE="${MODE:-auto}"
DELAY="${DELAY:-1200}"
LIMIT="${LIMIT:-320}"

echo "mode=$MODE delay=${DELAY}ms limit=$LIMIT"
node scripts/sync_prices.mjs --mode="$MODE" --delay="$DELAY" --limit="$LIMIT"
node scripts/sync_prices.mjs --mode=meta

git config user.name "jigumbuy-openprice-bot"
git config user.email "bot@jigumbuy.com"
git add -A data
if git diff --cached --quiet; then
  echo "변경 없음"
  exit 0
fi
COUNT=$(git diff --cached --name-only | wc -l | tr -d ' ')
DATE=$(TZ=Asia/Seoul date +'%Y-%m-%d %H:%M KST')
git commit -m "data: 가격 동기화 $DATE — 파일 ${COUNT}개 [skip ci]"
git push origin HEAD:main
