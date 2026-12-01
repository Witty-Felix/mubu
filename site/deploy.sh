#!/usr/bin/env bash
# 把 site/ 同步到 mubu.324614917.xyz（192.0.2.10 上的静态容器）
# 用法：bash site/deploy.sh
set -euo pipefail

HOST="root@192.0.2.10"
KEY="$HOME/.ssh/id_ed25519"
DEST="/www/wwwroot/mubu"
SRC="$(cd "$(dirname "$0")" && pwd)"

tar -C "$SRC" -cf - . | ssh -i "$KEY" -o BatchMode=yes "$HOST" "tar -xf - -C $DEST"
echo "已上传到 $DEST"
ssh -i "$KEY" -o BatchMode=yes "$HOST" "docker exec mubu-web nginx -t -q && docker exec mubu-web nginx -s reload" 2>/dev/null || true
curl -sS -m 12 -o /dev/null -w "线上检查：https://mubu.324614917.xyz/  %{http_code}" https://mubu.324614917.xyz/
echo
