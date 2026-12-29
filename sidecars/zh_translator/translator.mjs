import { PROTECTED_TERMS, lookupBuiltin, shouldTranslateText } from './dict.mjs';
import { normalizeKey } from './store.mjs';

const ESCAPE_RE = /[.*+?^${}()|[\]\\]/g;
const TERM_PATTERNS = PROTECTED_TERMS.map((term) => {
  const escaped = term.replace(ESCAPE_RE, '\\$&');
  const startBoundary = /^[A-Za-z0-9]/.test(term) ? '(?<![A-Za-z0-9_])' : '';
  const endBoundary = /[A-Za-z0-9]$/.test(term) ? '(?![A-Za-z0-9_])' : '';
  return {
    term,
    regex: new RegExp(`${startBoundary}${escaped}${endBoundary}`, 'gi'),
  };
});

export function protectTerms(text) {
  const tokens = [];
  let protectedText = String(text ?? '');
  for (const { regex } of TERM_PATTERNS) {
    regex.lastIndex = 0;
    protectedText = protectedText.replace(regex, (match) => {
      const idx = tokens.length;
      tokens.push(match);
      return `[[T${idx}]]`;
    });
  }
  return { text: protectedText, tokens };
}

export function restoreTerms(text, tokens = []) {
  let out = String(text ?? '');
  for (let i = 0; i < tokens.length; i++) {
    const original = tokens[i];
    // Handle ASCII/fullwidth brackets and optional whitespace inserted by MT engines.
    const re = new RegExp(`(?:\\[\\[|【【|\\[【|【\\[|\\[|\\uFF3B\\uFF3B)\\s*[Tt]\\s*${i}\\s*(?:\\]\\]|】】|】\\]|\\]】|\\]|\\uFF3D\\uFF3D)`, 'g');
    out = out.replace(re, () => original);
  }
  return out;
}

function isBadMyMemoryResult(translated) {
  if (!translated || typeof translated !== 'string') return true;
  const upper = translated.toUpperCase();
  if (upper.includes('MYMEMORY WARNING')) return true;
  if (upper.includes('QUERY LENGTH LIMIT EXCEEDED')) return true;
  return false;
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const count = Math.min(limit, items.length);
  const runners = Array.from({ length: count }, async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

export function createTranslator({ store, fetchImpl = globalThis.fetch, timeoutMs = 6000, maxConcurrency = 4 } = {}) {
  const inflight = new Map();

  async function fetchGoogleGtx(protectedText) {
    const url =
      'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-CN&dt=t&q=' +
      encodeURIComponent(protectedText);
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`google_gtx HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data?.[0])) throw new Error('google_gtx invalid response');
    const joined = data[0]
      .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    if (!joined) throw new Error('google_gtx empty translation');
    return joined;
  }

  async function fetchMyMemory(protectedText) {
    const url =
      'https://api.mymemory.translated.net/get?q=' +
      encodeURIComponent(protectedText) +
      '&langpair=en|zh-CN';
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`mymemory HTTP ${res.status}`);
    const data = await res.json();
    if (Number(data?.responseStatus) !== 200) {
      throw new Error(`mymemory status ${data?.responseStatus}`);
    }
    const text = String(data?.responseData?.translatedText ?? '').trim();
    if (isBadMyMemoryResult(text)) {
      throw new Error('mymemory rejected translation');
    }
    return text;
  }

  async function translateOnline(rawText) {
    const normalized = normalizeKey(rawText);
    if (!normalized) return null;

    if (inflight.has(normalized)) {
      return inflight.get(normalized);
    }

    const promise = (async () => {
      const { text: masked, tokens } = protectTerms(normalized);
      let rawZh = '';
      let provider = '';
      try {
        rawZh = await fetchGoogleGtx(masked);
        provider = 'google_gtx';
      } catch {
        try {
          rawZh = await fetchMyMemory(masked);
          provider = 'mymemory';
        } catch {
          return null;
        }
      }
      const restored = restoreTerms(rawZh, tokens).trim();
      if (!restored) return null;
      return { zh: restored, provider };
    })().finally(() => {
      inflight.delete(normalized);
    });

    inflight.set(normalized, promise);
    return promise;
  }

  async function translateBatch(texts = [], options = {}) {
    const prefs = store.getPrefs();
    const allowOnline = options.allowOnline !== undefined ? Boolean(options.allowOnline) : prefs.autoTranslate;
    const preserveBrandNames = prefs.preserveBrandNames !== false;

    const map = {};
    const stats = {
      overrideHits: 0,
      dictHits: 0,
      cacheHits: 0,
      onlineHits: 0,
      skipped: 0,
      failed: 0,
    };

    const seen = new Set();
    const pendingOnline = [];

    for (const raw of texts) {
      if (typeof raw !== 'string') continue;
      if (seen.has(raw)) continue;
      seen.add(raw);

      const normalized = normalizeKey(raw);
      if (!normalized) {
        stats.skipped++;
        continue;
      }

      // 1. User overrides have highest priority (even over brand preservation / skip rules)
      const ov = store.lookupOverride(raw);
      if (typeof ov === 'string' && ov.trim()) {
        map[raw] = ov.trim();
        stats.overrideHits++;
        continue;
      }

      if (!shouldTranslateText(raw, { preserveBrandNames })) {
        stats.skipped++;
        continue;
      }

      // 2. Built-in curated dictionary
      const builtIn = lookupBuiltin(raw, { preserveBrandNames });
      if (builtIn) {
        map[raw] = builtIn;
        stats.dictHits++;
        continue;
      }

      // 3. Persistent local cache
      const cached = store.getCached(normalized);
      if (cached) {
        map[raw] = cached.zh;
        stats.cacheHits++;
        continue;
      }

      if (allowOnline) {
        pendingOnline.push({ raw, normalized });
      } else {
        stats.skipped++;
      }
    }

    if (pendingOnline.length > 0) {
      const toCache = {};
      let lastProvider = 'google_gtx';
      const results = await runWithConcurrency(pendingOnline, maxConcurrency, async ({ raw, normalized }) => {
        const res = await translateOnline(normalized);
        return { raw, normalized, res };
      });

      for (const { raw, normalized, res } of results) {
        if (res && res.zh) {
          map[raw] = res.zh;
          toCache[normalized] = res.zh;
          lastProvider = res.provider || lastProvider;
          stats.onlineHits++;
        } else {
          stats.failed++;
        }
      }

      if (Object.keys(toCache).length > 0) {
        // Persist cache by provider if mixed
        const byProvider = new Map();
        for (const { normalized, res } of results) {
          if (!res || !res.zh) continue;
          const p = res.provider || 'google_gtx';
          if (!byProvider.has(p)) byProvider.set(p, {});
          byProvider.get(p)[normalized] = res.zh;
        }
        for (const [provider, entries] of byProvider.entries()) {
          store.setCachedBatch(entries, provider);
        }
      }
    }

    return { map, stats };
  }

  async function translateOne(text, options = {}) {
    const prefs = store.getPrefs();
    const allowOnline = options.allowOnline !== undefined ? Boolean(options.allowOnline) : prefs.autoTranslate;
    const preserveBrandNames = prefs.preserveBrandNames !== false;
    const normalized = normalizeKey(text);
    if (!normalized) return { original: text, translated: text, source: 'skipped' };

    const ov = store.lookupOverride(text);
    if (typeof ov === 'string' && ov.trim()) {
      return { original: text, translated: ov.trim(), source: 'override' };
    }

    if (!shouldTranslateText(text, { preserveBrandNames })) {
      return { original: text, translated: text, source: 'skipped' };
    }

    const builtIn = lookupBuiltin(text, { preserveBrandNames });
    if (builtIn) {
      return { original: text, translated: builtIn, source: 'dict' };
    }

    const cached = store.getCached(normalized);
    if (cached) {
      return { original: text, translated: cached.zh, source: `cache:${cached.provider || 'online'}` };
    }

    if (!allowOnline) {
      return { original: text, translated: text, source: 'disabled-online' };
    }

    const online = await translateOnline(normalized);
    if (online?.zh) {
      store.setCachedBatch({ [normalized]: online.zh }, online.provider);
      return { original: text, translated: online.zh, source: online.provider };
    }

    return { original: text, translated: text, source: 'failed' };
  }

  return {
    protectTerms,
    restoreTerms,
    translateOnline,
    translateBatch,
    translateOne,
  };
}
