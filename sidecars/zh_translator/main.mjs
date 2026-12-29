#!/usr/bin/env node
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCdpInjector } from './cdp_injector.mjs';
import { renderPanelHtml } from './panel_html.mjs';
import { createStore } from './store.mjs';
import { createTranslator } from './translator.mjs';

const VERSION = '1.0.4';
const MAX_BODY_BYTES = 256 * 1024;

function installEpipeGuard() {
  for (const stream of [process.stdout, process.stderr]) {
    stream?.on?.('error', (err) => {
      if (err?.code === 'EPIPE') return;
    });
  }
}

function tokensEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function readJsonBody(req) {
  return new Promise((resolveBody, rejectBody) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        rejectBody(new Error('Body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolveBody({});
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        rejectBody(new Error('Invalid JSON'));
      }
    });
    req.on('error', rejectBody);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export async function createAppServer(options = {}) {
  const store = options.store || createStore({ dataDir: options.dataDir });
  const translator = options.translator || createTranslator({ store, fetchImpl: options.fetchImpl });

  const generatedToken = options.sideToken || randomBytes(24).toString('hex');
  const envToken = String(
    process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN ||
      process.env.ANTIGRAVITY_SIDECAR_AUTH_TOKEN ||
      process.env.ANTIGRAVITY_SIDECAR_WEB_TOKEN ||
      '',
  ).trim();
  const validTokens = [generatedToken, envToken].filter(Boolean);

  const envPort = parseInt(
    process.env.ANTIGRAVITY_SIDECAR_WEB_PORT ||
      process.env.ANTIGRAVITY_SIDECAR_PORT ||
      process.env.PORT ||
      '',
    10,
  );
  const listenPort = options.port !== undefined ? Number(options.port) : Number.isFinite(envPort) ? envPort : 0;
  const enableCdp = options.enableCdp !== undefined ? Boolean(options.enableCdp) : process.env.AGY_PLUGIN_ZH_NO_CDP !== '1';

  let cdp = null;

  const isAuthorized = (req) => {
    const provided = String(req.headers['x-sidecar-token'] || '').trim();
    return validTokens.some((tok) => tokensEqual(provided, tok));
  };

  const buildStatus = () => ({
    ok: true,
    version: VERSION,
    prefs: store.getPrefs(),
    stats: store.getStats(),
    overrides: store.getOverrides(),
    cdp: cdp
      ? cdp.status()
      : { state: 'disabled', error: '', connectedPages: 0, pluginsPageActive: false, translatedCount: 0 },
  });

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = url.pathname;

      if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        const html = renderPanelHtml({ token: generatedToken });
        res.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        res.end(html);
        return;
      }

      if (req.method === 'GET' && pathname === '/api/status') {
        sendJson(res, 200, buildStatus());
        return;
      }

      if (req.method === 'POST') {
        if (!isAuthorized(req)) {
          sendJson(res, 403, { ok: false, error: 'Unauthorized: missing or invalid X-Sidecar-Token' });
          return;
        }

        const body = await readJsonBody(req);

        if (pathname === '/api/prefs') {
          store.updatePrefs(body);
          cdp?.broadcastConfig(false);
          sendJson(res, 200, buildStatus());
          return;
        }

        if (pathname === '/api/override') {
          if (body?.action === 'delete') {
            store.deleteOverride(String(body.en || ''));
          } else {
            store.setOverride(String(body.en || ''), String(body.zh || ''));
          }
          cdp?.broadcastConfig(true);
          sendJson(res, 200, buildStatus());
          return;
        }

        if (pathname === '/api/cache/clear') {
          const cleared = store.clearCache();
          cdp?.broadcastConfig(true);
          sendJson(res, 200, { ...buildStatus(), cleared });
          return;
        }

        if (pathname === '/api/test-translate') {
          const text = String(body?.text || '');
          const result = await translator.translateOne(text);
          sendJson(res, 200, { ok: true, ...result });
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: `Not found: ${req.method} ${pathname}` });
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message || String(err) });
    }
  });

  await new Promise((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(listenPort, '127.0.0.1', () => resolveListen());
  });

  const addr = server.address();
  const port = addr && typeof addr === 'object' ? addr.port : listenPort;
  const origin = `http://127.0.0.1:${port}`;

  if (enableCdp) {
    cdp = startCdpInjector({
      store,
      translator,
      ownPort: port,
    });
  }

  const close = async () => {
    cdp?.stop();
    server.closeAllConnections?.();
    await new Promise((resolveClose) => server.close(() => resolveClose()));
  };

  return { server, port, origin, token: generatedToken, store, translator, get cdp() { return cdp; }, close };
}

const isMain = (() => {
  try {
    return Boolean(process.argv[1]) && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isMain) {
  installEpipeGuard();
  const app = await createAppServer();
  console.log(`[agy-plugin-zh] v${VERSION} listening on ${app.origin} (pid=${process.pid})`);
  const selfDir = dirname(fileURLToPath(import.meta.url));
  const watchFiles = [
    join(selfDir, '..', '..', 'plugin.json'),
    join(selfDir, 'cdp_injector.mjs'),
  ];
  const mtimeOf = (p) => { try { return statSync(p).mtimeMs; } catch { return 0; } };
  const bootMtimes = watchFiles.map(mtimeOf);
  let closing = false;
  const shutdown = (code = 0) => {
    if (closing) return;
    closing = true;
    clearInterval(watchTimer);
    void app.close().finally(() => process.exit(code));
  };
  const watchTimer = setInterval(() => {
    for (let i = 0; i < watchFiles.length; i++) {
      const cur = mtimeOf(watchFiles[i]);
      if (bootMtimes[i] > 0 && cur > 0 && cur !== bootMtimes[i]) {
        console.log(`[agy-plugin-zh] detected update on ${watchFiles[i]}; exiting for host restart`);
        shutdown(1);
        return;
      }
    }
  }, 3000);
  watchTimer.unref?.();
  process.once('SIGINT', () => shutdown(0));
  process.once('SIGTERM', () => shutdown(0));
}
