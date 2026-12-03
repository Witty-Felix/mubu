#!/usr/bin/env bash
# 把 site/ 同步到线上静态目录（生产机地址不进仓库，放在未跟踪的 .deploy.env 里）
# 用法：cp .deploy.env.example .deploy.env 并填好，然后 bash site/deploy.sh
set -euo pipefail
export LC_ALL=C.UTF-8
export LANG=C.UTF-8

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -f "$ROOT/.deploy.env" ] && set -a && . "$ROOT/.deploy.env" && set +a

HOST="${DEPLOY_HOST:?缺少 DEPLOY_HOST，请在 .deploy.env 里写 root@你的服务器}"
KEY="${DEPLOY_KEY:-$HOME/.ssh/id_ed25519}"
DEST="${DEPLOY_PATH:-/www/wwwroot/mubu}"
URL="${DEPLOY_URL:-}"
SRC="$ROOT/site"

if [ ! -f "$KEY" ]; then
  echo "找不到私钥：$KEY（在 .deploy.env 里用 DEPLOY_KEY 指定）" >&2
  exit 1
fi

tar --exclude='./js/seed-data.local.js' -C "$SRC" -cf - . | ssh -i "$KEY" -o BatchMode=yes "$HOST" "tar -xf - -C $DEST"
echo "已上传到 $HOST:$DEST"

ssh -i "$KEY" -o BatchMode=yes "$HOST" "docker exec mubu-web nginx -t -q && docker exec mubu-web nginx -s reload" 2>/dev/null || true

if [ -n "$URL" ]; then
  curl -sS -m 12 -o /dev/null -w "线上检查：$URL  %{http_code}" "$URL"
  echo
fi
