#!/bin/sh
# Spike #518: rebuild the environment pieces headless and export them (run from client/). The .blend and .json are committed.
set -e
BL=${BLENDER:-$HOME/opt/blender-5.2.5-linux-x64/blender}
for p in bridge wallkit kit3; do
  "$BL" --background --python scripts/blender/env/$p.py -- assets-src/env/$p.blend >/dev/null
  "$BL" --background assets-src/env/$p.blend --python scripts/blender/export-skin.py -- assets-src/env/$p.json | grep exported
done
rm -f assets-src/env/*.blend1  # Blender's backups
