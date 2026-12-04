#!/usr/bin/env bash
# Run from your clone of the repo: bash scripts/install-antigravity.sh
# The folder Antigravity installs plugins into is read-only and replaced on update, so dependencies
# are installed here, in the clone, and `npm link` puts `ecocrew-qa` on the PATH from this clone. Keep the clone.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' || { echo "Node 24 or newer is needed (found $(node -v))."; exit 1; }

npm install --silent
npm link --silent || echo "npm link failed (permissions?). Run the tool with: node $ROOT/bin/ecocrew-qa.mjs"

if command -v agy >/dev/null 2>&1; then
  agy plugin install "$ROOT"
else
  echo "The ecocrew-qa command is ready, but the plugin is NOT registered in Antigravity: agy (its CLI) is not on your PATH."
  echo "Put agy on your PATH (see Antigravity's plugin docs: https://antigravity.google/docs/plugins), then run:"
  echo "  agy plugin install $ROOT"
  exit 0
fi
echo "Done. Open Antigravity in any workspace and ask it to test your Web Admin URL, or click a suggested prompt on the plugin page."
