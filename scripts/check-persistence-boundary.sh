#!/usr/bin/env bash
# FR-110: all storage flows through src/lib/persistence/ repositories.
# Fails if storage APIs are referenced anywhere else in src/, and if the
# banned Web Storage APIs appear anywhere at all (CLAUDE.md Don'ts).
#
# The SOLE sanctioned IndexedDB-outside-Dexie exception (DR-011): the LaTeX
# engine's own emscripten preload cache (EM_PRELOAD_CACHE), which lives
# inside the UNMODIFIED texlyre-busytex assets served from /static/busytex/.
# papr code never touches it — enforced below: no EM_PRELOAD_CACHE reference
# may appear in src/, and the busytex engine may only be referenced from the
# whitelisted LaTeX seam (worker, typeset latex modules, service worker).
set -euo pipefail
cd "$(dirname "$0")/.."

status=0

# Code references only — comment lines (documentation) are fine.
strip_comment_lines() {
	grep -vE '^[^:]+:[0-9]+:[[:space:]]*(//|\*|/\*)' || true
}

matches=$(grep -RIn "EM_PRELOAD_CACHE" src \
	--include='*.ts' --include='*.svelte' --include='*.js' | strip_comment_lines)
if [ -n "$matches" ]; then
	echo "✗ EM_PRELOAD_CACHE belongs to the engine's own assets only (DR-011):"
	echo "$matches"
	status=1
fi

busytex_matches=$(grep -RIni "busytex" src \
	--include='*.ts' --include='*.svelte' --include='*.js' | strip_comment_lines |
	grep -vE '^src/(workers/latex-worker\.ts|lib/typeset/latex/|lib/typeset/engines/latex-engine\.(ts|test\.ts)|service-worker\.ts)' || true)
if [ -n "$busytex_matches" ]; then
	echo "✗ busytex engine referenced outside the whitelisted LaTeX seam (DR-011):"
	echo "$busytex_matches"
	status=1
fi

storage_pattern='\bindexedDB\b|from '\''dexie'\''|from "dexie"|navigator\.storage|showSaveFilePicker|showOpenFilePicker|showDirectoryPicker|getDirectory\(\)'
matches=$(grep -RInE "$storage_pattern" src \
	--include='*.ts' --include='*.svelte' --include='*.js' \
	--exclude-dir=persistence || true)
if [ -n "$matches" ]; then
	echo "✗ storage API usage outside src/lib/persistence/ (FR-110):"
	echo "$matches"
	status=1
fi

webstorage_pattern='\blocalStorage\b|\bsessionStorage\b'
matches=$(grep -RInE "$webstorage_pattern" src \
	--include='*.ts' --include='*.svelte' --include='*.js' || true)
if [ -n "$matches" ]; then
	echo "✗ localStorage/sessionStorage are banned everywhere (CLAUDE.md):"
	echo "$matches"
	status=1
fi

if [ "$status" -eq 0 ]; then
	echo "✓ persistence boundary OK"
fi
exit "$status"
