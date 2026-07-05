#!/usr/bin/env bash
# FR-110: all storage flows through src/lib/persistence/ repositories.
# Fails if storage APIs are referenced anywhere else in src/, and if the
# banned Web Storage APIs appear anywhere at all (CLAUDE.md Don'ts).
set -euo pipefail
cd "$(dirname "$0")/.."

status=0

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
