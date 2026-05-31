#!/bin/bash
# Removes the daily launchd job installed by `bun run setup-cron`.
# Usage: bun run stop-cron   (or: bash scripts/stop-cron.sh)
set -euo pipefail

LABEL="com.kane.ingest"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"

# Unload it if it's currently loaded (ignore errors if it isn't).
launchctl unload "$DEST" 2>/dev/null || true

if [ -f "$DEST" ]; then
  rm "$DEST"
  echo "Removed daily job '$LABEL'."
  echo "  plist:  $DEST (deleted)"
else
  echo "Job '$LABEL' is not installed (nothing to remove)."
fi
