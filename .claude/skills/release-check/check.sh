#!/usr/bin/env bash
# Share-readiness checks. Read-only: clones to a temp dir, changes nothing in the repo.
set -u
cd "$(git rev-parse --show-toplevel)"
fail=0
ok() { echo "OK    $1"; }
bad() { echo "FAIL  $1"; fail=1; }

[ -z "$(git status --porcelain)" ] && ok "working tree clean" || bad "uncommitted changes: $(git status --short | head -5 | tr '\n' ' ')"
[ "$(git rev-parse HEAD)" = "$(git rev-parse '@{u}' 2>/dev/null)" ] && ok "HEAD matches its upstream (pushed)" || bad "HEAD differs from upstream or none set"

v=$(node -p "require('./package.json').version")
vs=$(node -p "[require('./.claude-plugin/plugin.json').version, require('./plugin.json').version, require('./package-lock.json').version].join(' ')")
[ "$vs" = "$v $v $v" ] && ok "version $v matches both manifests and the lockfile" || bad "version mismatch: package.json $v vs manifests/lock $vs"

t=$(git ls-files | grep -Ei '(^|/)\.env$|ecocrew\.qa\.config\.json$|^runs/|^sessions/|\.csv$|feedback-bundles/' || true)
[ -z "$t" ] && ok "no .env, config, runs, sessions or csv tracked" || bad "tracked private files: $t"

h=$(git log --all --name-only --format= | grep -Ei '(^|/)\.env$|ecocrew\.qa\.config\.json$|^sessions/' | sort -u || true)
[ -z "$h" ] && ok "no secret files anywhere in history" || bad "secret files in history: $h"

p=$(git grep -nEi 'password\s*[:=]\s*[^$<{[:space:]"'"'"']{6,}|[A-Za-z0-9._%+-]+@(gmail|yahoo|outlook)\.com' -- . ':!package-lock.json' ':!tests' ':!.claude' || true)
[ -z "$p" ] && ok "no password literals or personal emails in tracked files" || bad "possible secrets/personal data:\n$p"

d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
git clone -q . "$d/c" && cd "$d/c" && npm ci --silent 2>&1 | tail -2
out=$(env -i HOME="$d/home" PATH="$PATH" npm test 2>&1 | grep -E '^ℹ (tests|pass|fail) ')
echo "$out" | grep -q '^ℹ fail 0' && ok "fresh clone, no .env or config: $(echo "$out" | tr '\n' ' ')" || bad "fresh-clone tests: $out"
env -i HOME="$d/home" PATH="$PATH" node bin/ecocrew-qa.mjs doctor --profile web 2>&1 | grep -q 'ECOCREW_SUPERADMIN_PASSWORD is not set' && ok "fresh doctor asks for the Super Admin password" || bad "fresh doctor output unexpected"

exit $fail
