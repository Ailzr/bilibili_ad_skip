// popup.js v11.0 — 字幕提取（带时间轴 / 纯文本）
var state = { tab: 'timed', data: null, lan: '', busy: false };

function $(id) { return document.getElementById(id); }

function fmtT(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  var h = Math.floor(sec / 3600);
  var m = Math.floor((sec % 3600) / 60);
  var s = sec % 60;
  var p = function (n) { return n < 10 ? '0' + n : '' + n; };
  return h > 0 ? p(h) + ':' + p(m) + ':' + p(s) : p(m) + ':' + p(s);
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// ── 工作流状态 ─────────────────────────────────────────
chrome.storage.sync.get(['workflowEnabled'], function (data) {
  if (chrome.runtime && chrome.runtime.lastError) return;
  data = data || {};
  var el = $('workflowStatus');
  if (!el) return;
  if (data.workflowEnabled) {
    el.innerHTML = '<span class="status-dot dot-on"></span>已启用';
    el.style.color = '#3fb950';
  } else {
    el.innerHTML = '<span class="status-dot dot-off"></span>未启用';
    el.style.color = '#8b949e';
  }
});

// ── 与页面通信 ─────────────────────────────────────────
function getActiveTab() {
  return new Promise(function (resolve) {
    chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
      resolve(tabs && tabs[0] ? tabs[0] : null);
    });
  });
}

function sendToTab(tabId, msg) {
  return new Promise(function (resolve) {
    chrome.tabs.sendMessage(tabId, msg, function (resp) {
      if (chrome.runtime.lastError) { resolve({ ok: false, error: 'norecv' }); return; }
      resolve(resp || { ok: false, error: 'norecv' });
    });
  });
}

// ── 提取字幕 ───────────────────────────────────────────
async function extract(lan) {
  if (state.busy) return;

  var btn = $('runBtn');
  state.busy = true;
  btn.disabled = true;
  btn.textContent = '⏳ 提取中...';
  $('tip').textContent = '正在读取字幕...';

  try {
    var tab = await getActiveTab();
    if (!tab || !/^https?:\/\/(?:www\.|m\.)?bilibili\.com\/video\//.test(tab.url || '')) {
      throw new Error('请先打开一个 B 站视频页面');
    }

    var resp = await sendToTab(tab.id, { type: 'BSK_GET_SUBS', lan: lan || '' });

    // content script 尚未注入（刚安装/刚更新扩展）：补注入后重试一次
    if (!resp.ok && resp.error === 'norecv') {
      try {
        await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['stats_shared.js', 'content.js'] });
      } catch (e) { /* 忽略，下面统一提示 */ }
      resp = await sendToTab(tab.id, { type: 'BSK_GET_SUBS', lan: lan || '' });
      if (!resp.ok && resp.error === 'norecv') {
        throw new Error('无法连接页面，请刷新视频页（F5）后重试');
      }
    }

    if (!resp.ok) throw new Error(resp.error || '提取失败');

    state.data = resp;
    state.lan = resp.lan;
    render();
    $('tip').textContent = '切换标签查看两种版本，点复制即可粘贴使用';
  } catch (e) {
    $('tip').textContent = '❌ ' + (e.message || e);
    $('result').classList.add('hide');
  } finally {
    state.busy = false;
    btn.disabled = false;
    btn.textContent = '📝 提取当前视频字幕';
  }
}

// ── 渲染结果 ───────────────────────────────────────────
function render() {
  var d = state.data;
  if (!d) return;

  $('result').classList.remove('hide');
  $('resTitle').textContent = d.title || '（未知标题）';

  var meta = [];
  meta.push((d.source || '字幕') + (d.isAI ? ' · AI 生成' : ' · 人工'));
  meta.push(d.count + ' 条');
  if (d.duration) meta.push('时长 ' + fmtT(d.duration));
  $('resMeta').textContent = meta.join('  |  ');

  var sel = $('langSel');
  if (d.list && d.list.length > 1) {
    sel.classList.remove('hide');
    sel.innerHTML = (d.list || []).map(function (s) {
      return '<option value="' + escapeHtml(s.lan) + '"' +
        (s.lan === d.lan ? ' selected' : '') + '>' +
        escapeHtml(s.label || s.lan) + (s.ai ? ' · AI' : '') + '</option>';
    }).join('');
  } else {
    sel.classList.add('hide');
  }

  document.querySelectorAll('.tab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.tab === state.tab);
  });

  var text = state.tab === 'timed' ? (d.timed || '') : (d.plain || '');
  $('subText').value = text;
  $('charCount').textContent = text.length + ' 字';
  $('copyBtn').textContent = state.tab === 'timed' ? '📋 复制（带时间轴）' : '📋 复制（纯文本）';
}

// ── 复制 ───────────────────────────────────────────────
function legacyCopy(text) {
  var ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.top = '-9999px';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (e) {}
  document.body.removeChild(ta);
}

function flashCopyBtn(msg) {
  var btn = $('copyBtn');
  var original = state.tab === 'timed' ? '📋 复制（带时间轴）' : '📋 复制（纯文本）';
  btn.textContent = msg;
  clearTimeout(btn._t);
  btn._t = setTimeout(function () { btn.textContent = original; }, 1600);
}

function copyCurrent() {
  var text = $('subText').value;
  if (!text) return;

  var done = function () { flashCopyBtn('✅ 已复制 ' + text.length + ' 字'); };

  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () {
      legacyCopy(text);
      done();
    });
  } else {
    legacyCopy(text);
    done();
  }
}

// ── 事件绑定 ───────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function () {
  $('runBtn').addEventListener('click', function () { extract(''); });
  $('copyBtn').addEventListener('click', copyCurrent);

  document.querySelectorAll('.tab').forEach(function (t) {
    t.addEventListener('click', function () {
      state.tab = t.dataset.tab;
      render();
    });
  });

  $('langSel').addEventListener('change', function (e) {
    extract(e.target.value);
  });

  $('optionsBtn').addEventListener('click', function () {
    chrome.runtime.openOptionsPage();
    window.close();
  });
});
