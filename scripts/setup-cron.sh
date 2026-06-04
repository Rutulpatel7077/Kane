#!/bin/bash
# Installs the daily launchd job that runs `bun run ingest`.
# Usage: bun run setup-cron   (or: bash scripts/setup-cron.sh)
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BUN="$(command -v bun)"
LABEL="com.kane.ingest"
DEST="$HOME/Library/LaunchAgents/$LABEL.plist"
TEMPLATE="$PROJECT_DIR/scripts/$LABEL.plist"

if [ -z "$BUN" ]; then
  echo "Could not find 'bun' on PATH. Install Bun first." >&2
  exit 1
fi

mkdir -p "$PROJECT_DIR/logs" "$HOME/Library/LaunchAgents"

# Fill the template placeholders with real paths.
sed -e "s|__BUN__|$BUN|g" -e "s|__PROJECT_DIR__|$PROJECT_DIR|g" "$TEMPLATE" > "$DEST"

# Reload (ignore errors if it isn't loaded yet).
launchctl unload "$DEST" 2>/dev/null || true
launchctl load "$DEST"

echo "Installed job '$LABEL' (runs at login + every 6h, catches up on wake)."
echo "  plist:  $DEST"
echo "  logs:   $PROJECT_DIR/logs/ingest.log"
echo ""
echo "Run it once now to test:   launchctl start $LABEL"
echo "Remove it later:           bun run stop-cron"
