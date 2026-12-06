#!/usr/bin/env bash
# Writes our changes to mGBA (.env/src/mgba, edited in place) to patches/mgba.patch,
# new files included. Run it after editing mGBA, before core/build.sh (which resets the
# tree to the pinned commit plus this patch whenever the patch changes).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/.env/src/mgba"
git -C "$SRC" ls-files --others --exclude-standard -- include src | xargs -r git -C "$SRC" add -N
git -C "$SRC" diff > "$ROOT/patches/mgba.patch"
git -C "$SRC" diff --stat | tail -1
