import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { getCandidatePortFiles, readCdpPorts } from './cdp_injector.mjs';
import { lookupBuiltin, shouldTranslateText } from './dict.mjs';
import { createAppServer } from './main.mjs';
import { createStore } from './store.mjs';
import { createTranslator } from './translator.mjs';

function makeTempDir() {
  return mkdtempSync(join(tmpdir(), 'agy-plugin-zh-test-'));
}

describe('dict.mjs', () => {
  it('matches exact and case-insensitive short UI labels', () => {
    assert.equal(lookupBuiltin('Plugins'), '插件');
    assert.equal(lookupBuiltin('installed'), '已安装');
    assert.equal(lookupBuiltin('Search, upload, download, and share files.'), '搜索、上传、下载并共享云端文件。');
    assert.equal(lookupBuiltin('Read, draft, and edit docs.'), '读取、起草并编辑文档。');
    assert.equal(lookupBuiltin('Search, read, draft, and send emails in Gmail.'), '在 Gmail 中搜索、阅读、起草并发送邮件。');
    assert.equal(lookupBuiltin('Check availability, schedule events, and RSVP.'), '查看空闲时间、安排日程活动并回复邀请。');
    assert.equal(lookupBuiltin('Read, edit, and export presentations.'), '读取、编辑并导出演示文稿。');
    assert.equal(
      lookupBuiltin("Prototype, build & run modern apps that users love with Firebase's backend, AI, and operational infrastructure."),
      '借助 Firebase 的后端、AI 与运维基础设施，快速原型开发、构建并运行深受用户喜爱的现代应用。',
    );
  });

  it('skips already-CJK, versions, URLs, paths, kebab IDs, handles, and preserved brands', () => {
    assert.equal(shouldTranslateText('已经是中文内容'), false);
    assert.equal(shouldTranslateText('（106 个 token）'), false);
    assert.equal(shouldTranslateText('已添加的插件会与 Antigravity 远程版同步。'), false);
    assert.equal(shouldTranslateText('v1.2.3-rc.1'), false);
    assert.equal(shouldTranslateText('https://github.com/azwosile/agy-market'), false);
    assert.equal(shouldTranslateText('C:\\Users\\test\\plugin.json'), false);
    assert.equal(shouldTranslateText('%USERPROFILE%\\.gemini\\config'), false);
    assert.equal(shouldTranslateText('agy-capsule'), false);
    assert.equal(shouldTranslateText('qinslake'), false);
    assert.equal(shouldTranslateText('GitHub', { preserveBrandNames: true }), false);
    assert.equal(shouldTranslateText('Firebase', { preserveBrandNames: true }), false);
    assert.equal(shouldTranslateText('Install amazing workflow tools'), true);
  });
});

describe('store.mjs', () => {
  it('persists prefs, cache, and overrides atomically and clears cache', () => {
    const dir = makeTempDir();
    try {
      const store = createStore({ dataDir: dir });
      store.updatePrefs({ autoTranslate: false, preserveBrandNames: false });
      store.setCachedBatch({ 'Hello world': '你好世界' }, 'google_gtx');
      store.setOverride('Plugins', '扩展插件');

      const reloaded = createStore({ dataDir: dir });
      assert.equal(reloaded.getPrefs().autoTranslate, false);
      assert.equal(reloaded.getPrefs().preserveBrandNames, false);
      assert.equal(reloaded.getCached('Hello world')?.zh, '你好世界');
      assert.equal(reloaded.lookupOverride('Plugins'), '扩展插件');

      const cleared = reloaded.clearCache();
      assert.equal(cleared, 1);
      assert.equal(reloaded.getCached('Hello world'), null);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('translator.mjs', () => {
  it('protects and restores brand/tech terms including fullwidth brackets', () => {
    const dir = makeTempDir();
    try {
      const store = createStore({ dataDir: dir });
      const tr = createTranslator({ store });
      const { text, tokens } = tr.protectTerms('Use GitHub and MCP with Google Drive.');
      assert.ok(text.includes('[[T0]]'));
      assert.ok(text.includes('[[T1]]'));
      assert.ok(text.includes('[[T2]]'));
      const restored = tr.restoreTerms('通过【【T0】】和 [[ T1 ]] 使用 [[T2]]。', tokens);
      assert.equal(restored, '通过Google Drive和 GitHub 使用 MCP。');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('respects precedence override > dict > cache > online and falls back to MyMemory', async () => {
    const dir = makeTempDir();
    try {
      const store = createStore({ dataDir: dir });
      store.setOverride('Plugins', '我的插件中心');
      store.setCachedBatch({ 'Cached phrase': '缓存结果' }, 'google_gtx');

      const calls = [];
      const mockFetch = async (url) => {
        calls.push(url);
        if (url.includes('translate.googleapis.com')) {
          return { ok: false, status: 503, json: async () => ({}) };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            responseStatus: 200,
            responseData: { translatedText: '一个用于测试 【【T0】】 的全新工具。' },
          }),
        };
      };

      const tr = createTranslator({ store, fetchImpl: mockFetch });
      const res = await tr.translateBatch([
        'Plugins',
        'Installed',
        'Cached phrase',
        'A brand new tool for testing GitHub.',
      ]);

      assert.equal(res.map['Plugins'], '我的插件中心');
      assert.equal(res.map['Installed'], '已安装');
      assert.equal(res.map['Cached phrase'], '缓存结果');
      assert.equal(res.map['A brand new tool for testing GitHub.'], '一个用于测试 GitHub 的全新工具。');
      assert.equal(res.stats.overrideHits, 1);
      assert.equal(res.stats.dictHits, 1);
      assert.equal(res.stats.cacheHits, 1);
      assert.equal(res.stats.onlineHits, 1);
      assert.equal(calls.length, 2);

      // Verify persistence in a fresh store/translator with zero network calls
      const store2 = createStore({ dataDir: dir });
      const tr2 = createTranslator({
        store: store2,
        fetchImpl: async () => {
          throw new Error('Should hit cache, not network');
        },
      });
      const cachedRes = await tr2.translateOne('A brand new tool for testing GitHub.');
      assert.equal(cachedRes.translated, '一个用于测试 GitHub 的全新工具。');
      assert.equal(cachedRes.source, 'cache:mymemory');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('skips online translation when autoTranslate is false', async () => {
    const dir = makeTempDir();
    try {
      const store = createStore({ dataDir: dir });
      store.updatePrefs({ autoTranslate: false });
      let called = false;
      const tr = createTranslator({
        store,
        fetchImpl: async () => {
          called = true;
          throw new Error('must not be called');
        },
      });
      const out = await tr.translateOne('Brand new description never seen before');
      assert.equal(called, false);
      assert.equal(out.source, 'disabled-online');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('main.mjs HTTP API', () => {
  it('serves UI HTML, enforces CSRF token on POST, and updates prefs/overrides', async () => {
    const dir = makeTempDir();
    const app = await createAppServer({
      dataDir: dir,
      port: 0,
      enableCdp: false,
      sideToken: 'test-secret-token',
      fetchImpl: async () => ({
        ok: true,
        status: 200,
        json: async () => [[['测试翻译成功。']]],
      }),
    });
    try {
      const htmlRes = await fetch(`${app.origin}/`);
      assert.equal(htmlRes.status, 200);
      const html = await htmlRes.text();
      assert.ok(html.includes('插件页汉化'));

      const statusRes = await fetch(`${app.origin}/api/status`);
      const statusData = await statusRes.json();
      assert.equal(statusData.ok, true);
      assert.equal(statusData.prefs.enabled, true);

      // Missing token must be rejected
      const unauthRes = await fetch(`${app.origin}/api/prefs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: false }),
      });
      assert.equal(unauthRes.status, 403);

      // Valid token updates prefs
      const prefRes = await fetch(`${app.origin}/api/prefs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'test-secret-token' },
        body: JSON.stringify({ enabled: false }),
      });
      const prefData = await prefRes.json();
      assert.equal(prefRes.status, 200);
      assert.equal(prefData.prefs.enabled, false);

      // Custom override
      const ovRes = await fetch(`${app.origin}/api/override`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'test-secret-token' },
        body: JSON.stringify({ action: 'set', en: 'Developer Tools', zh: '开发工具箱' }),
      });
      const ovData = await ovRes.json();
      assert.equal(ovData.overrides['Developer Tools'], '开发工具箱');

      // Test translate uses override
      const trRes = await fetch(`${app.origin}/api/test-translate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': 'test-secret-token' },
        body: JSON.stringify({ text: 'Developer Tools' }),
      });
      const trData = await trRes.json();
      assert.equal(trData.translated, '开发工具箱');
      assert.equal(trData.source, 'override');
    } finally {
      await app.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('cdp_injector.mjs cross-platform port discovery', () => {
  it('resolves candidate port files for win32, darwin, and linux', () => {
    const win = getCandidatePortFiles({ APPDATA: 'C:\\Users\\a\\AppData\\Roaming', LOCALAPPDATA: 'C:\\Users\\a\\AppData\\Local' }, 'win32', 'C:\\Users\\a');
    assert.ok(win.some((p) => p.includes('Roaming') && p.endsWith('DevToolsActivePort')));
    assert.ok(win.some((p) => p.includes('Local') && p.endsWith('DevToolsActivePort')));

    const mac = getCandidatePortFiles({}, 'darwin', '/Users/test');
    assert.equal(mac[0], '/Users/test/Library/Application Support/Antigravity/DevToolsActivePort');

    const lin = getCandidatePortFiles({ XDG_CONFIG_HOME: '/tmp/xdg' }, 'linux', '/home/test');
    assert.ok(lin.includes('/tmp/xdg/Antigravity/DevToolsActivePort'));
    assert.ok(lin.includes('/home/test/.config/Antigravity/DevToolsActivePort'));

    const explicit = getCandidatePortFiles({ AGY_CDP_PORT_FILE: '/custom/port' }, 'linux', '/home/test');
    assert.deepEqual(explicit, ['/custom/port']);
  });

  it('supports explicit AGY_CDP_PORT env override', () => {
    const res = readCdpPorts([], { AGY_CDP_PORT: '9222' });
    assert.equal(res.foundFile, true);
    assert.deepEqual(res.ports, ['9222']);

    const bad = readCdpPorts([], { AGY_CDP_PORT: '99999' });
    assert.deepEqual(bad.ports, []);
  });
});
