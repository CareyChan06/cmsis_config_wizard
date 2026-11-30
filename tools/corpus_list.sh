#!/bin/sh
# Build the local annotated-header corpus list used by packages/core/test/corpus.test.ts.
# Usage: sh tools/corpus_list.sh [pack-root]
PACKS="${1:-C:/Users/Administrator/AppData/Local/Arm/Packs}"
OUT="$(dirname "$0")/.tmp/corpus.txt"
mkdir -p "$(dirname "$OUT")"
grep -rl --include=*.h --include=*.c -a "Use Configuration Wizard in Context Menu" "$PACKS" > "$OUT"
wc -l < "$OUT" | tr -d ' ' | sed "s/^/corpus files: /"
