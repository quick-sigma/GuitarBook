#!/usr/bin/env bash
# Publica el contenido de web/ en la rama gh-pages (origen de GitHub Pages).
# Uso: ./scripts/deploy_pages.sh
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -n "$(git status --porcelain -- web)" ]; then
  echo "Hay cambios sin commitear en web/; haz commit antes de publicar." >&2
  exit 1
fi
git subtree push --prefix=web origin gh-pages