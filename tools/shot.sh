#!/usr/bin/env bash
# Reproduce the four entry screenshots: real headless-Chrome renders of the
# game's own ?shot= scenes (deterministic simulated walks), 1280x720 JPEGs.
# Usage: bash tools/shot.sh [seed]
set -euo pipefail
cd "$(dirname "$0")/.."
SEED="${1:-7}"
mkdir -p screenshots
node tools/shot.mjs "$SEED"
for name in 1-start 2-play 3-map 4-end; do
  python3 - "$name" <<'PY'
import os, sys
from PIL import Image
name = sys.argv[1]
img = Image.open(f"/tmp/dawn-shots/{name}.png").convert("RGB")
assert img.size == (1280, 720), img.size
for quality in (88, 82, 76, 70, 62):
    img.save(f"screenshots/{name}.jpg", quality=quality, optimize=True)
    if os.path.getsize(f"screenshots/{name}.jpg") <= 256 * 1024:
        break
print(name, os.path.getsize(f"screenshots/{name}.jpg"), "bytes")
PY
done
ls -l screenshots/
