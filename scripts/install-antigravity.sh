#!/usr/bin/env bash
# Run from your clone of the repo: bash scripts/install-antigravity.sh
# The folder Antigravity installs plugins into is read-only and replaced on update, so dependencies
# are installed here, in the clone, and `npm link` puts `ecocrew` on the PATH from this clone. Keep the clone.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' || { echo "Node 24 or newer is needed (found $(node -v))."; exit 1; }

npm install --silent
npm link --silent || echo "npm link failed (permissions?). Run the tool with: node $ROOT/bin/ecocrew.mjs"

if command -v agy >/dev/null 2>&1; then
  agy plugin install "$ROOT"
else
  # No agy: copy the plugin in by hand. A symlink to the clone does not work: Antigravity blocks reads
  # that resolve outside its plugins folder. Only git-tracked files, so sessions/, .env and runs/ stay out.
  DEST="${HOME}/.gemini/config/plugins/ecocrew-qa"
  rm -rf "$DEST"
  mkdir -p "$DEST"
  git -C "$ROOT" archive HEAD | tar -x -C "$DEST"
  echo "agy is not on your PATH, so the plugin was copied to $DEST (committed files only)."
  echo "After each git pull, run this script again to refresh that copy."
fi
echo "Done. Open Antigravity in any workspace and ask it to test your Web Admin URL, or click a suggested prompt on the plugin page."
