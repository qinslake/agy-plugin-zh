---
name: agy-plugin-zh
description: Manage the agy-plugin-zh plugin that translates Antigravity Plugins / Marketplace / Customizations pages into Simplified Chinese via a CDP sidecar, built-in dictionary, local cache, and free online translation fallback.
---

# 插件页汉化 (`agy-plugin-zh`)

Use this skill when the user wants to open, configure, troubleshoot, or customize the **插件页汉化 · Plugin ZH** plugin.

## Quick Links

- Control panel (Sidebar): `[插件页汉化 · Plugin ZH](sidecar://agy-plugin-zh/zh_translator/)`
- Plugin management page (enable/disable/uninstall): `[插件页汉化 · Plugin ZH](customization://agy-plugin-zh)`

## Persistent Data Files

Sidecar data is stored under the Antigravity sidecar data directory (or `$ANTIGRAVITY_EXECUTABLE_DATA_DIR` when launched by Antigravity):

- **Windows**: `%USERPROFILE%\.gemini\antigravity\sidecar_data\agy-plugin-zh\zh_translator\data\`
- **macOS / Linux**: `~/.gemini/antigravity/sidecar_data/agy-plugin-zh/zh_translator/data/`

Files:
- `prefs.json`: `{ enabled, autoTranslate, showFloatingPill, preserveBrandNames, scopeMode }`
- `cache.json`: `{ version: 1, entries: { [normalizedEn]: { zh, provider, updatedAt } } }`
- `overrides.json`: `{ [englishText]: chineseOverride }`

## Common Tasks

- **Open control panel**: Give the user `[插件页汉化 · Plugin ZH](sidecar://agy-plugin-zh/zh_translator/)`.
- **Toggle Chinese / English**: Use the floating `中 / EN` pill on the Plugins page or toggle `启用插件页汉化` in the Sidebar control panel.
- **Custom translation override**: Add `English -> 中文` entries in the Sidebar control panel (persisted to `overrides.json`; highest priority over built-in dictionary, cache, and online translation).
- **Clear cache**: Click `清空缓存` in the Sidebar control panel.
- **Troubleshoot CDP connection**:
  - Windows checks `%APPDATA%\Antigravity\DevToolsActivePort` and `%LOCALAPPDATA%\Antigravity\DevToolsActivePort`.
  - macOS checks `~/Library/Application Support/Antigravity/DevToolsActivePort`.
  - Linux checks `$XDG_CONFIG_HOME/Antigravity/DevToolsActivePort` and `~/.config/Antigravity/DevToolsActivePort`.
  - Custom overrides: `AGY_CDP_PORT_FILE` (explicit file path) or `AGY_CDP_PORT` (explicit numeric port).
  - Antigravity must be launched with `--remote-debugging-port=0 --remote-debugging-address=127.0.0.1` for the CDP bridge to attach. On Windows, run `scripts/enable-cdp.ps1` to configure shortcuts safely.
