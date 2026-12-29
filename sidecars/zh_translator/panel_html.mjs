export function renderPanelHtml({ token }) {
  const safeToken = JSON.stringify(String(token || ''));
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>插件页汉化 · Plugin ZH</title>
<style>
  :root {
    --bg: #f8fafc;
    --card: #ffffff;
    --border: #e2e8f0;
    --text: #0f172a;
    --muted: #64748b;
    --accent: #4f46e5;
    --accent-hover: #4338ca;
    --ok: #10b981;
    --warn: #f59e0b;
    --err: #ef4444;
    --chip: #f1f5f9;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #0f172a;
      --card: #1e293b;
      --border: #334155;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --accent: #6366f1;
      --accent-hover: #818cf8;
      --chip: #0f172a;
    }
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 14px;
    background: var(--bg);
    color: var(--text);
    font: 13px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  }
  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
  }
  .title {
    font-size: 15px;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--chip);
    border: 1px solid var(--border);
    color: var(--muted);
  }
  .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--muted);
  }
  .dot.ok { background: var(--ok); }
  .dot.warn { background: var(--warn); }
  .dot.err { background: var(--err); }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 12px;
    margin-bottom: 10px;
  }
  .card h2 {
    margin: 0 0 8px;
    font-size: 12px;
    font-weight: 700;
    color: var(--muted);
    letter-spacing: 0.02em;
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }
  .stat {
    background: var(--chip);
    border-radius: 8px;
    padding: 8px;
    text-align: center;
  }
  .stat .num { font-size: 16px; font-weight: 700; }
  .stat .lbl { font-size: 11px; color: var(--muted); }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 0;
    border-bottom: 1px solid var(--border);
  }
  .row:last-child { border-bottom: none; padding-bottom: 0; }
  .row .desc { font-size: 11px; color: var(--muted); }
  input[type="checkbox"].switch {
    appearance: none;
    width: 34px;
    height: 19px;
    border-radius: 999px;
    background: var(--border);
    position: relative;
    cursor: pointer;
    flex-shrink: 0;
    transition: background 0.15s;
  }
  input[type="checkbox"].switch::after {
    content: "";
    position: absolute;
    top: 2px;
    left: 2px;
    width: 15px;
    height: 15px;
    border-radius: 50%;
    background: #fff;
    transition: transform 0.15s;
  }
  input[type="checkbox"].switch:checked { background: var(--accent); }
  input[type="checkbox"].switch:checked::after { transform: translateX(15px); }
  input[type="text"], textarea {
    width: 100%;
    padding: 7px 9px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text);
    font: inherit;
    margin-bottom: 6px;
  }
  button.btn {
    border: none;
    border-radius: 7px;
    padding: 6px 11px;
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    background: var(--accent);
    color: #fff;
  }
  button.btn:hover { background: var(--accent-hover); }
  button.btn.secondary {
    background: var(--chip);
    color: var(--text);
    border: 1px solid var(--border);
  }
  button.btn.danger {
    background: rgba(239, 68, 68, 0.14);
    color: #ef4444;
    border: 1px solid rgba(239, 68, 68, 0.35);
  }
  .btn-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  .result {
    margin-top: 6px;
    padding: 8px;
    border-radius: 7px;
    background: var(--chip);
    font-size: 12px;
    word-break: break-word;
  }
  .ov-list { max-height: 220px; overflow-y: auto; margin-top: 8px; }
  .ov-item {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 0;
    border-bottom: 1px solid var(--border);
    font-size: 12px;
  }
  .ov-item:last-child { border-bottom: none; }
  .ov-en { color: var(--muted); word-break: break-word; }
  .ov-zh { font-weight: 600; word-break: break-word; }
  .toast {
    position: fixed;
    bottom: 12px;
    left: 50%;
    transform: translateX(-50%);
    background: #111827;
    color: #f8fafc;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 12px;
    display: none;
  }
</style>
</head>
<body>
  <div class="header">
    <div class="title">插件页汉化 · Plugin ZH</div>
    <span class="badge" id="cdpBadge"><span class="dot" id="cdpDot"></span><span id="cdpText">连接中…</span></span>
  </div>

  <div class="card">
    <h2>运行状态</h2>
    <div class="stats">
      <div class="stat"><div class="num" id="statPages">0</div><div class="lbl">已挂载窗口</div></div>
      <div class="stat"><div class="num" id="statCache">0</div><div class="lbl">缓存词条</div></div>
      <div class="stat"><div class="num" id="statOverrides">0</div><div class="lbl">自定义词条</div></div>
    </div>
    <div class="result" id="pageHint">等待检测插件页面…</div>
  </div>

  <div class="card">
    <h2>开关设置</h2>
    <div class="row">
      <div><div>启用插件页汉化</div><div class="desc">关闭后立即无损还原英文原文</div></div>
      <input type="checkbox" class="switch" id="prefEnabled" />
    </div>
    <div class="row">
      <div><div>自动联网翻译新插件</div><div class="desc">Google Translate（gtx）优先，失败回退 MyMemory</div></div>
      <input type="checkbox" class="switch" id="prefAuto" />
    </div>
    <div class="row">
      <div><div>保留品牌英文名</div><div class="desc">如 GitHub、Figma、Supabase 等短名称</div></div>
      <input type="checkbox" class="switch" id="prefBrand" />
    </div>
    <div class="row">
      <div><div>显示页面悬浮切换按钮</div><div class="desc">插件页右下角「中 / EN」小胶囊</div></div>
      <input type="checkbox" class="switch" id="prefPill" />
    </div>
  </div>

  <div class="card">
    <h2>即时翻译测试</h2>
    <input type="text" id="testInput" placeholder="输入英文插件简介试试看，例如 Search, upload, download, and share files." />
    <div class="btn-row">
      <button class="btn" id="testBtn">测试翻译</button>
      <button class="btn danger" id="clearCacheBtn">清空翻译缓存</button>
    </div>
    <div class="result" id="testResult" style="display:none"></div>
  </div>

  <div class="card">
    <h2>自定义词条覆盖</h2>
    <input type="text" id="ovEn" placeholder="英文原文（需与页面一致）" />
    <input type="text" id="ovZh" placeholder="自定义中文译文" />
    <button class="btn" id="ovAddBtn">保存覆盖词条</button>
    <div class="ov-list" id="ovList"></div>
  </div>

  <div class="toast" id="toast"></div>

<script>
const TOKEN = ${safeToken};
const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.style.display = 'none'; }, 1800);
}

async function apiPost(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Sidecar-Token': TOKEN,
    },
    body: JSON.stringify(body || {}),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

function renderOverrides(overrides) {
  const list = $('ovList');
  list.innerHTML = '';
  const entries = Object.entries(overrides || {});
  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ov-en';
    empty.textContent = '暂无自定义覆盖词条';
    list.appendChild(empty);
    return;
  }
  for (const [en, zh] of entries) {
    const item = document.createElement('div');
    item.className = 'ov-item';
    const left = document.createElement('div');
    const zhEl = document.createElement('div');
    zhEl.className = 'ov-zh';
    zhEl.textContent = zh;
    const enEl = document.createElement('div');
    enEl.className = 'ov-en';
    enEl.textContent = en;
    left.appendChild(zhEl);
    left.appendChild(enEl);
    const del = document.createElement('button');
    del.className = 'btn secondary';
    del.textContent = '删除';
    del.onclick = async () => {
      try {
        await apiPost('/api/override', { action: 'delete', en });
        showToast('已删除');
        loadStatus();
      } catch (e) { showToast(e.message); }
    };
    item.appendChild(left);
    item.appendChild(del);
    list.appendChild(item);
  }
}

function applyState(data) {
  const cdp = data.cdp || {};
  const dot = $('cdpDot');
  const txt = $('cdpText');
  if (cdp.state === 'connected') {
    dot.className = 'dot ok';
    txt.textContent = 'CDP 已连接';
  } else if (cdp.state === 'missing') {
    dot.className = 'dot err';
    txt.textContent = '缺少调试端口';
  } else if (cdp.state === 'unreachable') {
    dot.className = 'dot warn';
    txt.textContent = 'CDP 暂不可达';
  } else {
    dot.className = 'dot warn';
    txt.textContent = '等待连接';
  }

  $('statPages').textContent = String(cdp.connectedPages || 0);
  $('statCache').textContent = String(data.stats?.cacheCount || 0);
  $('statOverrides').textContent = String(data.stats?.overrideCount || 0);

  if (cdp.pluginsPageActive) {
    $('pageHint').textContent = '当前检测到插件页面（已翻译 ' + (cdp.translatedCount || 0) + ' 处文本）';
  } else if (cdp.state === 'connected') {
    $('pageHint').textContent = '已挂载到窗口；打开 Plugins / 插件市场页面后会自动开始汉化。';
  } else {
    $('pageHint').textContent = cdp.error || '请确认 Antigravity 以 --remote-debugging-port=0 启动。';
  }

  const p = data.prefs || {};
  $('prefEnabled').checked = Boolean(p.enabled);
  $('prefAuto').checked = Boolean(p.autoTranslate);
  $('prefBrand').checked = Boolean(p.preserveBrandNames);
  $('prefPill').checked = Boolean(p.showFloatingPill);

  renderOverrides(data.overrides || {});
}

async function loadStatus() {
  try {
    const res = await fetch('/api/status');
    const data = await res.json();
    if (data.ok) applyState(data);
  } catch (e) {
    $('cdpText').textContent = '状态读取失败';
  }
}

for (const [id, key] of [
  ['prefEnabled', 'enabled'],
  ['prefAuto', 'autoTranslate'],
  ['prefBrand', 'preserveBrandNames'],
  ['prefPill', 'showFloatingPill'],
]) {
  $(id).addEventListener('change', async (e) => {
    try {
      const data = await apiPost('/api/prefs', { [key]: e.target.checked });
      applyState(data);
      showToast('已保存');
    } catch (err) { showToast(err.message); }
  });
}

$('testBtn').addEventListener('click', async () => {
  const text = $('testInput').value.trim();
  if (!text) return;
  const out = $('testResult');
  out.style.display = 'block';
  out.textContent = '翻译中…';
  try {
    const data = await apiPost('/api/test-translate', { text });
    out.textContent = data.translated + '  [' + data.source + ']';
    loadStatus();
  } catch (e) {
    out.textContent = '翻译失败: ' + e.message;
  }
});

$('clearCacheBtn').addEventListener('click', async () => {
  try {
    const data = await apiPost('/api/cache/clear', {});
    showToast('已清空 ' + data.cleared + ' 条缓存');
    loadStatus();
  } catch (e) { showToast(e.message); }
});

$('ovAddBtn').addEventListener('click', async () => {
  const en = $('ovEn').value.trim();
  const zh = $('ovZh').value.trim();
  if (!en || !zh) { showToast('请填写英文原文和中文译文'); return; }
  try {
    await apiPost('/api/override', { action: 'set', en, zh });
    $('ovEn').value = '';
    $('ovZh').value = '';
    showToast('覆盖词条已生效');
    loadStatus();
  } catch (e) { showToast(e.message); }
});

loadStatus();
setInterval(loadStatus, 3000);
</script>
</body>
</html>`;
}
