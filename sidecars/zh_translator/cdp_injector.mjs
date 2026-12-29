import { readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { posix as posixPath, win32 as win32Path } from 'node:path';

const RUNTIME_VERSION = '1.0.3';
const BINDING_NAME = '__agyPluginZhBridge';
const POLL_INTERVAL_MS = 4000;

export function getCandidatePortFiles(env = process.env, platform = process.platform, home = homedir()) {
  if (env.AGY_CDP_PORT_FILE?.trim()) {
    return [env.AGY_CDP_PORT_FILE.trim()];
  }
  if (platform === 'win32') {
    const appData = env.APPDATA || win32Path.join(home, 'AppData', 'Roaming');
    const localAppData = env.LOCALAPPDATA || win32Path.join(home, 'AppData', 'Local');
    return [...new Set([
      win32Path.join(appData, 'Antigravity', 'DevToolsActivePort'),
      win32Path.join(localAppData, 'Antigravity', 'DevToolsActivePort'),
    ])];
  }
  if (platform === 'darwin') {
    return [posixPath.join(home, 'Library', 'Application Support', 'Antigravity', 'DevToolsActivePort')];
  }
  const xdg = env.XDG_CONFIG_HOME || posixPath.join(home, '.config');
  return [...new Set([
    posixPath.join(xdg, 'Antigravity', 'DevToolsActivePort'),
    posixPath.join(home, '.config', 'Antigravity', 'DevToolsActivePort'),
  ])];
}

export function readCdpPorts(portFiles, env = process.env) {
  const ports = new Set();
  let foundFile = false;

  if (env.AGY_CDP_PORT?.trim()) {
    const rawPort = env.AGY_CDP_PORT.trim();
    if (/^\d{1,5}$/.test(rawPort)) {
      const num = Number(rawPort);
      if (num >= 1 && num <= 65535) {
        ports.add(String(num));
        foundFile = true;
      }
    }
  }

  const list = Array.isArray(portFiles) ? portFiles : [portFiles];
  const files = [];
  for (const base of list) {
    if (!base) continue;
    files.push(base);
    try {
      const dir = base + '.d';
      for (const name of readdirSync(dir).sort()) {
        if (/^[1-9]\d{0,4}\.\d+$/.test(name)) files.push((process.platform === 'win32' ? win32Path : posixPath).join(dir, name));
      }
    } catch {
      // optional directory
    }
  }

  for (const file of files) {
    try {
      const firstLine = readFileSync(file, 'utf8').split(/\r?\n/)[0].trim();
      foundFile = true;
      if (/^\d{1,5}$/.test(firstLine)) {
        const num = Number(firstLine);
        if (num >= 1 && num <= 65535) ports.add(String(num));
      }
    } catch {
      // missing or unreadable
    }
  }
  return { ports: [...ports], foundFile };
}

function buildBrowserRuntime(version, initialPrefs, initialVersionStamp, initialSessionId) {
  const initJson = JSON.stringify({
    version,
    prefs: initialPrefs,
    stamp: initialVersionStamp,
    sessionId: initialSessionId,
  });
  return `(() => {
  const INIT = ${initJson};
  if (window.__AGY_PLUGIN_ZH_VERSION__ === INIT.version && window.__AGY_PLUGIN_ZH__) {
    window.__AGY_PLUGIN_ZH__.syncConfig(INIT.prefs, INIT.stamp, INIT.sessionId);
    return 'already-installed';
  }
  if (window.__AGY_PLUGIN_ZH__ && typeof window.__AGY_PLUGIN_ZH__.destroy === 'function') {
    try { window.__AGY_PLUGIN_ZH__.destroy(); } catch {}
  }

  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'SVG', 'PATH', 'CODE', 'PRE', 'KBD', 'SAMP', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION']);
  const CHAT_EXCLUDE_SELECTOR = '[data-testid*="message" i], [data-testid*="composer" i], [data-testid*="chat-input" i], [data-testid*="transcript" i], [contenteditable="true"], [data-agy-zh-ignore], #agy-plugin-zh-host';
  const NAV_EXCLUDE_SELECTOR = 'nav, [role="navigation"]';
  const PRIMARY_MARKERS = ['Plugins', 'Marketplace', 'Agent Marketplace', 'Customizations', '插件', '插件市场', '自定义'];
  const PLUGIN_MARKERS = ['Plugins', 'Marketplace', 'Agent Marketplace', 'Installed', 'Featured', 'Discover', 'Customizations', 'Browse', 'Suggested prompts', 'MCP Servers', 'Automations', '插件', '插件市场', '已安装', '精选', '搜索插件', '搜索插件...'];
  const ROUTE_RE = /(plugins?|marketplace|customizations?|extensions?)/i;
  const ENV_PATH_RE = /^%[A-Za-z0-9_]+%[\\\\/]/;
  const CJK_RE = /[\\u4e00-\\u9fff]/g;
  const LATIN_RE = /[A-Za-z]/g;
  const INFLIGHT_TTL_MS = 15000;

  const textRecords = new WeakMap();
  const trackedTexts = new Set();
  const placeholderRecords = new WeakMap();
  const trackedInputs = new Set();
  const dict = new Map();
  const inFlightKeys = new Map();

  let prefs = { ...INIT.prefs };
  let stamp = INIT.stamp || 0;
  let currentSessionId = INIT.sessionId || '';
  let pageActive = false;
  let translatedCount = 0;
  let scanTimer = null;
  let flushTimer = null;
  let reportTimer = null;
  let urlTimer = null;
  let observer = null;
  let lastUrl = location.href;
  let destroyed = false;

  const queuedStrings = new Set();

  function isInFlight(key) {
    const ts = inFlightKeys.get(key);
    if (!ts) return false;
    if (Date.now() - ts > INFLIGHT_TTL_MS) {
      inFlightKeys.delete(key);
      return false;
    }
    return true;
  }

  function sendBridge(payload) {
    try {
      if (typeof window.${BINDING_NAME} === 'function') {
        window.${BINDING_NAME}(JSON.stringify(payload));
      }
    } catch {}
  }

  function norm(s) {
    return String(s || '').replace(/\\s+/g, ' ').trim();
  }

  function isExcludedElement(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName)) return true;
    if (el.closest && el.closest(CHAT_EXCLUDE_SELECTOR)) return true;
    if (el.closest && el.closest(NAV_EXCLUDE_SELECTOR)) return true;
    return false;
  }

  function looksLikeCandidate(raw) {
    const t = norm(raw);
    if (!t || t.length < 2 || t.length > 1500) return false;
    if (ENV_PATH_RE.test(t)) return false;
    const latin = t.match(LATIN_RE);
    if (!latin || latin.length < 2) return false;
    const cjk = t.match(CJK_RE);
    if (cjk) {
      const cjkLen = cjk.length;
      const latinLen = latin.length;
      if (cjkLen >= 1 && (latinLen < 16 || cjkLen / (cjkLen + latinLen) >= 0.15)) return false;
      if (cjkLen / (cjkLen + latinLen) >= 0.3) return false;
    }
    return true;
  }

  function detectPluginsView() {
    const routeHit = ROUTE_RE.test((location.pathname || '') + ' ' + (location.hash || ''));
    if (routeHit) return { active: true, routeHit: true, roots: [document.body] };

    // Explicit search input signal works in both English & Chinese Antigravity UI even without <main>
    const searchInput = document.querySelector('input[placeholder*="搜索插件" i], input[placeholder*="Search plugins" i]');
    if (searchInput && !searchInput.closest?.(CHAT_EXCLUDE_SELECTOR) && !searchInput.closest?.(NAV_EXCLUDE_SELECTOR)) {
      const root = searchInput.closest('[role="dialog"], [role="tabpanel"], main, [role="main"], [data-testid*="plugin" i], [data-testid*="market" i], [data-testid*="custom" i]') || document.body;
      return { active: true, routeHit: false, roots: [root] };
    }

    // Heuristic check strictly outside nav/aside and chat exclusions (no <main> required)
    const headings = document.querySelectorAll('h1, h2, h3, [role="tab"], [role="dialog"] header, [role="tabpanel"] header');
    let score = 0;
    let hasPrimary = false;
    const matchedNodes = [];
    for (let i = 0; i < headings.length; i++) {
      const el = headings[i];
      if (!el || (el.closest && el.closest(CHAT_EXCLUDE_SELECTOR))) continue;
      if (el.closest && el.closest('nav, [role="navigation"], aside')) continue;
      const txt = norm(el.textContent);
      if (!txt || txt.length > 40) continue;
      const lower = txt.toLowerCase();
      for (let j = 0; j < PLUGIN_MARKERS.length; j++) {
        if (lower === PLUGIN_MARKERS[j].toLowerCase()) {
          score++;
          matchedNodes.push(el);
          if (PRIMARY_MARKERS.some((pm) => pm.toLowerCase() === lower)) {
            hasPrimary = true;
          }
          break;
        }
      }
    }

    if (score >= 2 && hasPrimary) {
      const containerSet = new Set();
      for (const el of matchedNodes) {
        const container = el.closest('[role="dialog"], [role="tabpanel"], main, [role="main"], [data-testid*="plugin" i], [data-testid*="market" i], [data-testid*="custom" i]') || document.body;
        if (container && !container.closest?.('#agy-plugin-zh-host')) {
          containerSet.add(container);
        }
      }
      if (containerSet.size > 0) {
        return { active: true, routeHit: false, roots: [...containerSet] };
      }
    }

    return { active: false, routeHit: false, roots: [] };
  }

  // Shadow DOM floating pill (outside React root)
  let hostEl = null;
  let pillBtn = null;

  function ensurePill() {
    if (hostEl && document.body && document.body.contains(hostEl)) return;
    if (!document.body) return;
    hostEl = document.createElement('div');
    hostEl.id = 'agy-plugin-zh-host';
    hostEl.setAttribute('data-agy-zh-ignore', '1');
    const shadow = hostEl.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = \`
      :host {
        position: fixed;
        right: 18px;
        bottom: 18px;
        z-index: 2147483000;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
        pointer-events: auto;
      }
      button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 11px;
        border-radius: 999px;
        border: 1px solid rgba(148, 163, 184, 0.35);
        background: rgba(17, 24, 39, 0.86);
        color: #f8fafc;
        font-size: 12px;
        font-weight: 600;
        line-height: 1;
        cursor: pointer;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.28);
        backdrop-filter: blur(10px);
        transition: transform 0.12s ease, opacity 0.15s ease, background 0.15s ease;
      }
      button:hover {
        transform: translateY(-1px);
        background: rgba(79, 70, 229, 0.92);
      }
      button.off {
        background: rgba(51, 65, 85, 0.8);
        color: #cbd5e1;
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #34d399;
      }
      button.off .dot {
        background: #94a3b8;
      }
    \`;
    pillBtn = document.createElement('button');
    pillBtn.type = 'button';
    pillBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      sendBridge({ type: 'setPrefs', patch: { enabled: !prefs.enabled } });
    });
    shadow.appendChild(style);
    shadow.appendChild(pillBtn);
    document.body.appendChild(hostEl);
  }

  function updatePill() {
    if (!pageActive || !prefs.showFloatingPill) {
      if (hostEl) hostEl.style.display = 'none';
      return;
    }
    ensurePill();
    if (!hostEl || !pillBtn) return;
    hostEl.style.display = 'block';
    pillBtn.className = prefs.enabled ? 'on' : 'off';
    pillBtn.title = prefs.enabled
      ? '插件页汉化已开启（已替换 ' + translatedCount + ' 处）— 点击切回英文原文'
      : '插件页汉化已暂停 — 点击恢复中文';
    pillBtn.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = 'dot';
    const label = document.createElement('span');
    label.textContent = prefs.enabled ? '中' : 'EN';
    pillBtn.appendChild(dot);
    pillBtn.appendChild(label);
  }

  function restoreAll() {
    for (const node of trackedTexts) {
      if (!node || !node.isConnected) {
        trackedTexts.delete(node);
        continue;
      }
      const rec = textRecords.get(node);
      if (rec && node.nodeValue === rec.zh) {
        node.nodeValue = rec.orig;
      }
    }
    for (const input of trackedInputs) {
      if (!input || !input.isConnected) {
        trackedInputs.delete(input);
        continue;
      }
      const rec = placeholderRecords.get(input);
      if (rec && input.placeholder === rec.zh) {
        input.placeholder = rec.orig;
      }
    }
    translatedCount = 0;
  }

  function applyTextNode(node, zh) {
    const rec = textRecords.get(node);
    if (!rec) return false;
    const match = rec.orig.match(/^(\\s*)([\\s\\S]*?)(\\s*)$/);
    const formatted = match ? (match[1] + zh + match[3]) : zh;
    if (node.nodeValue !== formatted) {
      node.nodeValue = formatted;
    }
    rec.zh = formatted;
    return true;
  }

  function scheduleFlush() {
    if (flushTimer || destroyed) return;
    flushTimer = setTimeout(() => {
      flushTimer = null;
      if (destroyed || !prefs.enabled || !pageActive) return;
      if (queuedStrings.size === 0) return;
      const batch = [];
      for (const s of queuedStrings) {
        queuedStrings.delete(s);
        if (dict.has(s) || isInFlight(s)) continue;
        inFlightKeys.set(s, Date.now());
        batch.push(s);
        if (batch.length >= 40) break;
      }
      if (batch.length > 0) {
        sendBridge({ type: 'translate', items: batch });
      }
      if (queuedStrings.size > 0) scheduleFlush();
    }, 150);
  }

  function scheduleReport() {
    if (reportTimer || destroyed) return;
    reportTimer = setTimeout(() => {
      reportTimer = null;
      sendBridge({ type: 'report', pageActive, translatedCount, url: location.pathname });
    }, 250);
  }

  function walkRoot(root) {
    if (!root || !root.isConnected) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || isExcludedElement(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });

    let node;
    while ((node = walker.nextNode())) {
      const current = node.nodeValue || '';
      let rec = textRecords.get(node);
      if (rec) {
        // Detect React replacing the text node's content in-place.
        if (current !== rec.zh && current !== rec.orig) {
          rec.orig = current;
          rec.zh = null;
        }
      } else {
        rec = { orig: current, zh: null };
        textRecords.set(node, rec);
        trackedTexts.add(node);
      }

      const key = norm(rec.orig);
      if (!key) continue;

      if (dict.has(key)) {
        const zh = dict.get(key);
        if (zh && zh !== key) {
          applyTextNode(node, zh);
          translatedCount++;
        }
      } else if (looksLikeCandidate(rec.orig) && !isInFlight(key)) {
        queuedStrings.add(key);
      }
    }

    const inputs = root.querySelectorAll ? root.querySelectorAll('input[placeholder]') : [];
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i];
      if (!input || (input.closest && input.closest(CHAT_EXCLUDE_SELECTOR))) continue;
      if (input.closest && input.closest(NAV_EXCLUDE_SELECTOR)) continue;
      const curPh = input.placeholder || '';
      let rec = placeholderRecords.get(input);
      if (rec) {
        if (curPh !== rec.zh && curPh !== rec.orig) {
          rec.orig = curPh;
          rec.zh = null;
        }
      } else {
        rec = { orig: curPh, zh: null };
        placeholderRecords.set(input, rec);
        trackedInputs.add(input);
      }
      const key = norm(rec.orig);
      if (!key) continue;
      if (dict.has(key)) {
        const zh = dict.get(key);
        if (zh && zh !== key) {
          if (input.placeholder !== zh) input.placeholder = zh;
          rec.zh = zh;
          translatedCount++;
        }
      } else if (looksLikeCandidate(rec.orig) && !isInFlight(key)) {
        queuedStrings.add(key);
      }
    }
  }

  function scan() {
    if (destroyed) return;
    if (location.href !== lastUrl) {
      lastUrl = location.href;
    }

    const detection = prefs.scopeMode === 'all-ui'
      ? { active: true, routeHit: false, roots: [document.body] }
      : detectPluginsView();

    const wasActive = pageActive;
    pageActive = detection.active;

    if (!pageActive || !prefs.enabled) {
      if (wasActive || translatedCount > 0) restoreAll();
      updatePill();
      scheduleReport();
      return;
    }

    translatedCount = 0;
    for (const root of detection.roots) {
      walkRoot(root);
    }
    updatePill();
    scheduleFlush();
    scheduleReport();
  }

  function scheduleScan(delay = 120) {
    if (scanTimer || destroyed) return;
    scanTimer = setTimeout(() => {
      scanTimer = null;
      scan();
    }, delay);
  }

  function applyTranslations(map) {
    if (destroyed || !map || typeof map !== 'object') return;
    for (const [rawKey, zh] of Object.entries(map)) {
      const key = norm(rawKey);
      inFlightKeys.delete(key);
      if (typeof zh === 'string' && zh.trim()) {
        dict.set(key, zh.trim());
      }
    }
    if (prefs.enabled && pageActive) {
      scheduleScan(16);
    }
  }

  function clearInFlight(keys = []) {
    for (const k of keys) inFlightKeys.delete(norm(k));
  }

  function syncConfig(nextPrefs, nextStamp, nextSessionId) {
    const prevEnabled = prefs.enabled;
    const prevScope = prefs.scopeMode;
    const prevPreserve = prefs.preserveBrandNames;
    prefs = { ...prefs, ...(nextPrefs || {}) };

    const sessionChanged = typeof nextSessionId === 'string' && nextSessionId && nextSessionId !== currentSessionId;
    if (sessionChanged) {
      currentSessionId = nextSessionId;
      inFlightKeys.clear();
      queuedStrings.clear();
    }

    if (typeof nextStamp === 'number' && nextStamp !== stamp) {
      stamp = nextStamp;
      dict.clear();
      inFlightKeys.clear();
      queuedStrings.clear();
      restoreAll();
    } else if (prevPreserve !== prefs.preserveBrandNames) {
      dict.clear();
      inFlightKeys.clear();
      queuedStrings.clear();
      restoreAll();
    } else if (prevEnabled && !prefs.enabled) {
      restoreAll();
    } else if (prevScope !== prefs.scopeMode) {
      restoreAll();
    }
    updatePill();
    scheduleScan(20);
  }

  function startObserver() {
    if (observer || !document.documentElement) return;
    observer = new MutationObserver((mutations) => {
      if (destroyed) return;
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.target && hostEl && (m.target === hostEl || hostEl.contains(m.target))) continue;
        scheduleScan(120);
        return;
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  const origPushState = history.pushState;
  const origReplaceState = history.replaceState;
  history.pushState = function (...args) {
    const r = origPushState.apply(this, args);
    scheduleScan(80);
    return r;
  };
  history.replaceState = function (...args) {
    const r = origReplaceState.apply(this, args);
    scheduleScan(80);
    return r;
  };
  const onNav = () => scheduleScan(80);
  window.addEventListener('popstate', onNav);
  window.addEventListener('hashchange', onNav);
  try { window.navigation?.addEventListener?.('navigate', onNav); } catch {}
  urlTimer = setInterval(() => {
    if (!destroyed && location.href !== lastUrl) {
      lastUrl = location.href;
      scheduleScan(60);
    }
  }, 500);

  window.__AGY_PLUGIN_ZH_VERSION__ = INIT.version;
  window.__AGY_PLUGIN_ZH__ = {
    applyTranslations,
    clearInFlight,
    syncConfig,
    scanNow: () => scan(),
    destroy() {
      destroyed = true;
      if (scanTimer) clearTimeout(scanTimer);
      if (flushTimer) clearTimeout(flushTimer);
      if (reportTimer) clearTimeout(reportTimer);
      if (urlTimer) clearInterval(urlTimer);
      if (observer) observer.disconnect();
      window.removeEventListener('popstate', onNav);
      window.removeEventListener('hashchange', onNav);
      try { window.navigation?.removeEventListener?.('navigate', onNav); } catch {}
      history.pushState = origPushState;
      history.replaceState = origReplaceState;
      restoreAll();
      if (hostEl && hostEl.parentNode) hostEl.parentNode.removeChild(hostEl);
      delete window.__AGY_PLUGIN_ZH__;
    },
  };

  startObserver();
  scan();
  return 'installed';
})()`;
}

export function startCdpInjector({ store, translator, ownPort = 0, onPrefsChange } = {}) {
  const sockets = new Map();
  const sessionId = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  let stopped = false;
  let state = 'unknown';
  let lastError = '';
  let configStamp = 1;
  let pollTimer = null;

  const isIgnoredUrl = (urlStr) => {
    try {
      const u = new URL(urlStr);
      if (u.protocol === 'devtools:' || u.protocol === 'chrome-extension:' || u.protocol === 'about:' || u.protocol === 'data:') return true;
      if (ownPort && u.hostname === '127.0.0.1' && String(u.port) === String(ownPort)) return true;
      return false;
    } catch {
      return true;
    }
  };

  const retire = (id, entry) => {
    if (entry.closed) return;
    entry.closed = true;
    for (const cb of entry.pending.values()) cb(undefined);
    entry.pending.clear();
    try {
      entry.ws.close();
    } catch {
      // ignore
    }
    if (sockets.get(id) === entry) sockets.delete(id);
  };

  const sendCommand = (entry, method, params = {}) =>
    new Promise((resolve) => {
      if (entry.closed || entry.ws.readyState !== 1) return resolve(undefined);
      const id = entry.nextId++;
      const timer = setTimeout(() => {
        entry.pending.delete(id);
        resolve(undefined);
      }, 4000);
      entry.pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg?.result);
      });
      try {
        entry.ws.send(JSON.stringify({ id, method, params }));
      } catch {
        clearTimeout(timer);
        entry.pending.delete(id);
        resolve(undefined);
      }
    });

  const evaluate = (entry, expression) =>
    sendCommand(entry, 'Runtime.evaluate', { expression, returnByValue: true });

  const handleBridgeMessage = async (entry, rawPayload) => {
    let msg;
    try {
      msg = JSON.parse(rawPayload);
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'translate' && Array.isArray(msg.items)) {
      const items = msg.items.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 1500).slice(0, 60);
      if (items.length === 0) return;
      try {
        const { map } = await translator.translateBatch(items);
        if (stopped || entry.closed) return;
        const unresolved = items.filter((item) => !Object.prototype.hasOwnProperty.call(map, item));
        if (Object.keys(map).length > 0) {
          await evaluate(entry, `window.__AGY_PLUGIN_ZH__?.applyTranslations(${JSON.stringify(map)})`);
        }
        if (unresolved.length > 0) {
          await evaluate(entry, `window.__AGY_PLUGIN_ZH__?.clearInFlight(${JSON.stringify(unresolved)})`);
        }
      } catch {
        if (!stopped && !entry.closed) {
          await evaluate(entry, `window.__AGY_PLUGIN_ZH__?.clearInFlight(${JSON.stringify(items)})`);
        }
      }
      return;
    }

    if (msg.type === 'setPrefs' && msg.patch && typeof msg.patch === 'object') {
      const next = store.updatePrefs(msg.patch);
      if (typeof onPrefsChange === 'function') onPrefsChange(next);
      broadcastConfig(false);
      return;
    }

    if (msg.type === 'report') {
      entry.pageActive = Boolean(msg.pageActive);
      entry.translatedCount = Number(msg.translatedCount) || 0;
      entry.lastPath = typeof msg.url === 'string' ? msg.url : '';
      entry.lastReportAt = Date.now();
    }
  };

  const injectRuntime = async (entry) => {
    const code = buildBrowserRuntime(RUNTIME_VERSION, store.getPrefs(), configStamp, sessionId);
    await evaluate(entry, code);
  };

  const connectTarget = async (target) => {
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    const entry = {
      id: target.id,
      url: target.url,
      debuggerUrl: target.webSocketDebuggerUrl,
      ws,
      nextId: 1,
      pending: new Map(),
      closed: false,
      pageActive: false,
      translatedCount: 0,
      lastPath: '',
      lastReportAt: 0,
    };

    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        retire(target.id, entry);
        reject(new Error('ws connect timeout'));
      }, 3000);
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error('ws connect error'));
      };
    });

    if (stopped) {
      retire(target.id, entry);
      return;
    }

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.method === 'Runtime.bindingCalled' && msg.params?.name === BINDING_NAME) {
          void handleBridgeMessage(entry, msg.params.payload);
          return;
        }
        if (msg.method === 'Runtime.executionContextsCleared') {
          void injectRuntime(entry);
          return;
        }
        const cb = entry.pending.get(msg.id);
        if (cb) {
          entry.pending.delete(msg.id);
          cb(msg);
        }
      } catch {
        // ignore malformed CDP event
      }
    };
    ws.onclose = ws.onerror = () => retire(target.id, entry);

    sockets.set(target.id, entry);
    await sendCommand(entry, 'Runtime.enable', {});
    await sendCommand(entry, 'Runtime.addBinding', { name: BINDING_NAME });
    await injectRuntime(entry);
  };

  const tick = async () => {
    if (stopped) return;
    const portFiles = getCandidatePortFiles();
    const { ports, foundFile } = readCdpPorts(portFiles);
    if (ports.length === 0) {
      state = foundFile ? 'unreachable' : 'missing';
      lastError = foundFile ? 'DevToolsActivePort 端口无效' : '未找到 DevToolsActivePort 文件';
      return;
    }

    let targets = null;
    for (const port of ports) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json/list`, {
          signal: AbortSignal.timeout(2500),
          redirect: 'error',
        });
        if (!res.ok) continue;
        const list = await res.json();
        if (Array.isArray(list)) {
          targets = list;
          break;
        }
      } catch (err) {
        lastError = err?.message || String(err);
      }
    }

    if (!targets) {
      state = 'unreachable';
      return;
    }

    const pages = targets.filter(
      (t) =>
        t &&
        t.type === 'page' &&
        typeof t.id === 'string' &&
        typeof t.url === 'string' &&
        typeof t.webSocketDebuggerUrl === 'string' &&
        !isIgnoredUrl(t.url),
    );

    const aliveIds = new Set(pages.map((p) => p.id));
    for (const [id, entry] of sockets) {
      if (!aliveIds.has(id)) retire(id, entry);
    }

    for (const target of pages) {
      const existing = sockets.get(target.id);
      if (existing && !existing.closed && existing.debuggerUrl === target.webSocketDebuggerUrl) {
        await injectRuntime(existing);
        continue;
      }
      if (existing) retire(target.id, existing);
      try {
        await connectTarget(target);
      } catch (err) {
        lastError = err?.message || String(err);
      }
    }

    state = sockets.size > 0 ? 'connected' : 'waiting';
    if (sockets.size > 0) lastError = '';
  };

  const broadcastConfig = (bumpStamp = false) => {
    if (bumpStamp) configStamp++;
    const expr = `window.__AGY_PLUGIN_ZH__?.syncConfig(${JSON.stringify(store.getPrefs())}, ${configStamp}, ${JSON.stringify(sessionId)})`;
    for (const entry of sockets.values()) {
      if (!entry.closed) void evaluate(entry, expr);
    }
  };

  void tick();
  pollTimer = setInterval(() => {
    void tick();
  }, POLL_INTERVAL_MS);
  pollTimer.unref?.();

  return {
    tick,
    broadcastConfig,
    status() {
      const entries = [...sockets.values()].filter((e) => !e.closed);
      const activePages = entries.filter((e) => e.pageActive);
      return {
        state,
        error: lastError,
        connectedPages: entries.length,
        pluginsPageActive: activePages.length > 0,
        translatedCount: activePages.reduce((sum, e) => sum + (e.translatedCount || 0), 0),
        portFile: getCandidatePortFiles()[0] || '',
        candidatePortFiles: getCandidatePortFiles(),
      };
    },
    stop() {
      stopped = true;
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
      for (const [id, entry] of sockets) retire(id, entry);
    },
  };
}
