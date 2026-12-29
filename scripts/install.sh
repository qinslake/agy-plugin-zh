#!/bin/sh
# POSIX installer for agy-plugin-zh (macOS / Linux)
set -eu

RELEASE_BASE_URL="${RELEASE_BASE_URL:-https://github.com/qinslake/agy-plugin-zh/releases/latest/download}"
CONFIG_DIR="${ANTIGRAVITY_CONFIG_DIR:-$HOME/.gemini/config}"
TARGET_DIR="$CONFIG_DIR/plugins/agy-plugin-zh"

MODE="remote"
for arg in "$@"; do
  case "$arg" in
    --local) MODE="local" ;;
    --uninstall) MODE="uninstall" ;;
    -h|--help)
      echo "Usage: install.sh [--local | --uninstall]"
      exit 0
      ;;
  esac
done

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print tolower($1)}'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{print tolower($1)}'
  else
    echo "Error: neither sha256sum nor shasum found." >&2
    exit 1
  fi
}

if [ "$MODE" = "uninstall" ]; then
  if [ -d "$TARGET_DIR" ]; then
    rm -rf "$TARGET_DIR"
    echo "[agy-plugin-zh] Uninstalled from: $TARGET_DIR"
  else
    echo "[agy-plugin-zh] Not installed at: $TARGET_DIR"
  fi
  echo "Restart Antigravity if the plugin still appears in the UI."
  exit 0
fi

# Non-blocking Node.js >= 22 preflight warning
if ! command -v node >/dev/null 2>&1; then
  echo "[agy-plugin-zh] Warning: Node.js not found in PATH. Node.js >= 22 is required for the sidecar to run." >&2
else
  NODE_VER="$(node -v 2>/dev/null || true)"
  NODE_MAJOR="$(printf '%s' "$NODE_VER" | sed -n 's/^v\([0-9][0-9]*\).*/\1/p')"
  if [ -n "$NODE_MAJOR" ] && [ "$NODE_MAJOR" -lt 22 ]; then
    echo "[agy-plugin-zh] Warning: Detected Node.js $NODE_VER, but Node.js >= 22 is required." >&2
  fi
fi

if [ "$MODE" = "local" ]; then
  SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
  REPO_ROOT="$(dirname -- "$SCRIPT_DIR")"
  if [ ! -f "$REPO_ROOT/plugin.json" ]; then
    echo "Error: plugin.json not found in $REPO_ROOT" >&2
    exit 1
  fi
  echo "[agy-plugin-zh] Installing local copy -> $TARGET_DIR"
  rm -rf "$TARGET_DIR"
  mkdir -p "$TARGET_DIR"
  tar -C "$REPO_ROOT" --exclude='./.git' --exclude='./dist' --exclude='./node_modules' -cf - . | tar -C "$TARGET_DIR" -xf -
else
  TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/agy-plugin-zh.XXXXXX")"
  trap 'rm -rf "$TMP_DIR"' EXIT INT TERM
  TAR_FILE="$TMP_DIR/agy-plugin-zh.tar.gz"
  SHA_FILE="$TMP_DIR/agy-plugin-zh.tar.gz.sha256"

  echo "[agy-plugin-zh] Downloading latest release & SHA-256 checksum..."
  curl -fsSL "$RELEASE_BASE_URL/agy-plugin-zh.tar.gz" -o "$TAR_FILE"
  curl -fsSL "$RELEASE_BASE_URL/agy-plugin-zh.tar.gz.sha256" -o "$SHA_FILE"

  EXPECTED="$(awk '{print tolower($1); exit}' "$SHA_FILE")"
  ACTUAL="$(sha256_file "$TAR_FILE")"
  if [ -z "$EXPECTED" ] || [ "$EXPECTED" != "$ACTUAL" ]; then
    echo "Error: SHA-256 mismatch! Expected: $EXPECTED, Actual: $ACTUAL" >&2
    exit 1
  fi
  echo "[agy-plugin-zh] SHA-256 verified: $ACTUAL"

  UNPACK_DIR="$TMP_DIR/unpacked"
  mkdir -p "$UNPACK_DIR"
  tar -xzf "$TAR_FILE" -C "$UNPACK_DIR"

  BUNDLE_DIR="$UNPACK_DIR"
  if [ ! -f "$BUNDLE_DIR/plugin.json" ]; then
    FIRST_DIR="$(find "$UNPACK_DIR" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
    if [ -n "$FIRST_DIR" ] && [ -f "$FIRST_DIR/plugin.json" ]; then
      BUNDLE_DIR="$FIRST_DIR"
    fi
  fi
  if [ ! -f "$BUNDLE_DIR/plugin.json" ]; then
    echo "Error: extracted archive does not contain plugin.json" >&2
    exit 1
  fi

  rm -rf "$TARGET_DIR"
  mkdir -p "$TARGET_DIR"
  cp -R "$BUNDLE_DIR"/. "$TARGET_DIR"/
fi

echo "[agy-plugin-zh] Installed -> $TARGET_DIR"
echo ""
echo "Next steps:"
echo "  1. Ensure Antigravity starts with --remote-debugging-port=0 --remote-debugging-address=127.0.0.1"
if [ "$(uname -s)" = "Darwin" ]; then
  echo "     macOS: open -a Antigravity --args --remote-debugging-port=0 --remote-debugging-address=127.0.0.1"
else
  echo "     Linux: antigravity --remote-debugging-port=0 --remote-debugging-address=127.0.0.1"
fi
echo "  2. Restart Antigravity to load the plugin & sidecar."
echo "  3. Open control panel: sidecar://agy-plugin-zh/zh_translator/"
