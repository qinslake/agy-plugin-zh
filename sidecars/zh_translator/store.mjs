import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const DEFAULT_PREFS = Object.freeze({
  enabled: true,
  autoTranslate: true,
  showFloatingPill: true,
  preserveBrandNames: true,
  scopeMode: 'plugins-only',
});

const MAX_CACHE_ENTRIES = 5000;
const ALLOWED_SCOPE_MODES = new Set(['plugins-only', 'all-ui']);

export function resolveDataDir(options = {}) {
  if (options.dataDir) return options.dataDir;
  if (process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR?.trim()) {
    return process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR.trim();
  }
  return join(homedir(), '.gemini', 'antigravity', 'sidecar_data', 'agy-plugin-zh', 'zh_translator', 'data');
}

export function normalizeKey(text) {
  return String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function readJsonSafe(filePath, fallback) {
  try {
    const raw = readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
  writeFileSync(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  renameSync(tmpPath, filePath);
}

function sanitizePrefs(raw = {}, base = DEFAULT_PREFS) {
  const merged = { ...base };
  if (typeof raw.enabled === 'boolean') merged.enabled = raw.enabled;
  if (typeof raw.autoTranslate === 'boolean') merged.autoTranslate = raw.autoTranslate;
  if (typeof raw.showFloatingPill === 'boolean') merged.showFloatingPill = raw.showFloatingPill;
  if (typeof raw.preserveBrandNames === 'boolean') merged.preserveBrandNames = raw.preserveBrandNames;
  if (typeof raw.scopeMode === 'string' && ALLOWED_SCOPE_MODES.has(raw.scopeMode)) {
    merged.scopeMode = raw.scopeMode;
  }
  return merged;
}

export function createStore(options = {}) {
  const dataDir = resolveDataDir(options);
  mkdirSync(dataDir, { recursive: true });

  const prefsPath = join(dataDir, 'prefs.json');
  const cachePath = join(dataDir, 'cache.json');
  const overridesPath = join(dataDir, 'overrides.json');

  let prefs = sanitizePrefs(readJsonSafe(prefsPath, DEFAULT_PREFS));
  const rawCache = readJsonSafe(cachePath, { version: 1, entries: {} });
  let cache = {
    version: 1,
    entries: rawCache.entries && typeof rawCache.entries === 'object' && !Array.isArray(rawCache.entries)
      ? { ...rawCache.entries }
      : {},
  };
  const rawOverrides = readJsonSafe(overridesPath, {});
  let overrides = !Array.isArray(rawOverrides) && rawOverrides && typeof rawOverrides === 'object'
    ? { ...rawOverrides }
    : {};

  function persistPrefs() {
    writeJsonAtomic(prefsPath, prefs);
  }

  function persistCache() {
    writeJsonAtomic(cachePath, cache);
  }

  function persistOverrides() {
    writeJsonAtomic(overridesPath, overrides);
  }

  function pruneCacheIfNeeded() {
    const keys = Object.keys(cache.entries);
    if (keys.length <= MAX_CACHE_ENTRIES) return;
    const sorted = keys.sort((a, b) => (cache.entries[a]?.updatedAt || 0) - (cache.entries[b]?.updatedAt || 0));
    const dropCount = keys.length - MAX_CACHE_ENTRIES;
    for (let i = 0; i < dropCount; i++) {
      delete cache.entries[sorted[i]];
    }
  }

  return {
    dataDir,
    paths: { prefsPath, cachePath, overridesPath },

    getPrefs() {
      return { ...prefs };
    },

    updatePrefs(patch = {}) {
      prefs = sanitizePrefs(patch, prefs);
      persistPrefs();
      return { ...prefs };
    },

    getCache() {
      return { version: cache.version, entries: { ...cache.entries } };
    },

    getCached(key) {
      const k = normalizeKey(key);
      if (!k) return null;
      const hit = cache.entries[k];
      if (!hit || typeof hit.zh !== 'string' || !hit.zh) return null;
      return hit;
    },

    setCachedBatch(map, provider = 'google_gtx') {
      if (!map || typeof map !== 'object') return 0;
      const now = Date.now();
      let written = 0;
      for (const [rawKey, zh] of Object.entries(map)) {
        const k = normalizeKey(rawKey);
        if (!k || typeof zh !== 'string' || !zh.trim()) continue;
        cache.entries[k] = { zh: zh.trim(), provider, updatedAt: now };
        written++;
      }
      if (written > 0) {
        pruneCacheIfNeeded();
        persistCache();
      }
      return written;
    },

    clearCache() {
      const cleared = Object.keys(cache.entries).length;
      cache = { version: 1, entries: {} };
      persistCache();
      return cleared;
    },

    getOverrides() {
      return { ...overrides };
    },

    lookupOverride(text) {
      if (typeof text !== 'string') return null;
      if (Object.prototype.hasOwnProperty.call(overrides, text)) return overrides[text];
      const k = normalizeKey(text);
      if (k && Object.prototype.hasOwnProperty.call(overrides, k)) return overrides[k];
      return null;
    },

    setOverride(en, zh) {
      const k = normalizeKey(en);
      const val = typeof zh === 'string' ? zh.trim() : '';
      if (!k) throw new Error('英文原文不能为空');
      if (!val) throw new Error('中文译文不能为空');
      overrides[k] = val;
      persistOverrides();
      return { ...overrides };
    },

    deleteOverride(en) {
      const k = normalizeKey(en);
      if (Object.prototype.hasOwnProperty.call(overrides, en)) {
        delete overrides[en];
        persistOverrides();
      } else if (k && Object.prototype.hasOwnProperty.call(overrides, k)) {
        delete overrides[k];
        persistOverrides();
      }
      return { ...overrides };
    },

    getStats() {
      return {
        cacheCount: Object.keys(cache.entries).length,
        overrideCount: Object.keys(overrides).length,
      };
    },
  };
}
