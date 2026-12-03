// options.js v10.0 — 模型列表由各家 /models 动态获取
var _tt = null;

var DEFAULT_PROMPT = '你是一个B站视频广告检测助手。我会给你发送视频标题和弹幕时间轴（或字幕）数据，请判断视频中是否存在UP主口播的商业广告/恰饭/赞助推广片段（非B站贴片广告）。\n\n【弹幕数据说明】\n- 格式：[时间] (弹幕数) 弹幕内容\n- ⭐空降 标记：如"空降5:35"表示观众在跳过广告后从该时间点继续看，是广告起始点的强信号\n- ⭐感谢 标记：如"谢谢xxx""感谢赞助"等，通常出现在广告结束后正片恢复时，是广告结束点的信号\n- 末尾的【空降弹幕汇总】列出了所有空降弹幕及其指向的时间点，请重点参考\n\n【判断要点】\n请结合视频标题理解视频内容，区分视频正文和广告段落，不要把视频内容本身的讨论误判为广告。重点判断"妙界"，"转转"这种比较常见的广告。\n\n只返回一行合法 JSON，不要其他文字、不要 Markdown。has_ad 只能是布尔值 true 或 false；start_time、end_time 为整数秒。\n示例（有广告）：{"has_ad":true,"start_time":120,"end_time":180}\n示例（无广告）：{"has_ad":false,"start_time":0,"end_time":0}';

var DEFAULTS = {
  workflowEnabled:   false,
  autoSkip:          true,
  danmakuFallback:   false,
  thinkingEnabled:   false,
  llmProvider:       'deepseek',
  llmApiKey:         '',
  llmModel:          'deepseek-flash',
  qwenApiKey:        '',
  qwenTextModel:     'qwen3.8-flash',
  doubaoApiKey:      '',
  doubaoModel:       'doubao-seed-2-0-pro-260215',
  doubaoEndpoint:    'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
  llmPrompt:         DEFAULT_PROMPT,
  danmakuSampleSize: 3
};

// ── Toast ──────────────────────────────────────────────
function toast(msg, type) {
  type = type || 'success';
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'show ' + type;
  clearTimeout(_tt);
  _tt = setTimeout(function () { el.className = ''; }, 2800);
}

// ── Provider 切换 ──────────────────────────────────────
function setProvider(p) {
  var hidden = document.getElementById('llmProvider');
  if (hidden) hidden.value = p;
  document.querySelectorAll('.ptab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.p === p);
  });
  var ds = document.getElementById('sec-deepseek');
  var qw = document.getElementById('sec-qwen');
  var db = document.getElementById('sec-doubao');
  if (ds) ds.style.display = p === 'deepseek' ? 'block' : 'none';
  if (qw) qw.style.display = p === 'qwen' ? 'block' : 'none';
  if (db) db.style.display = p === 'doubao' ? 'block' : 'none';
}

// ── 模型列表（从各家 /models 拉取）─────────────────────
var PROVIDERS = {
  deepseek: {
    label:    'DeepSeek',
    keyId:    'llmApiKey',
    inputId:  'modelDeepseek',
    menuId:   'menuDeepseek',
    hintId:   'hintDeepseek',
    btnId:    'refreshDeepseek',
    fallback: ['deepseek-flash', 'deepseek-v4-pro'],
    baseHint: '点输入框右侧箭头选择，也可手动填写。当前官方模型：deepseek-flash（V4.1-Flash）、deepseek-v4-pro'
  },
  qwen: {
    label:    '通义千问',
    keyId:    'qwenApiKey',
    inputId:  'modelQwen',
    menuId:   'menuQwen',
    hintId:   'hintQwen',
    btnId:    'refreshQwen',
    fallback: ['qwen3.8-flash', 'qwen3.8-max', 'qwen3.7-plus', 'qwen3.6-flash'],
    baseHint: '点输入框右侧箭头选择，也可手动填写；列表由百炼 OpenAI 兼容接口的 /models 返回'
  },
  doubao: {
    label:    '豆包',
    keyId:    'doubaoApiKey',
    inputId:  'modelDoubao',
    menuId:   'menuDoubao',
    hintId:   'hintDoubao',
    btnId:    'refreshDoubao',
    fallback: ['doubao-seed-2-0-pro-260215', 'doubao-seed-2-0-lite'],
    baseHint: '点输入框右侧箭头选择，也可手动填写；列表由方舟 /models 按账号可见模型返回'
  }
};

var MODEL_CACHE_TTL = 6 * 60 * 60 * 1000;
var CHAT_EXCLUDE = /(embed|tts|asr|ocr|rerank|vector|wanx|wan2|image|video|audio|speech|voice|avatar|lipsync)/i;

function val(id) {
  var el = document.getElementById(id);
  return el ? String(el.value || '').trim() : '';
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function modelsUrl(p) {
  if (p === 'deepseek') return 'https://api.deepseek.com/models';
  if (p === 'qwen')     return 'https://dashscope.aliyuncs.com/compatible-mode/v1/models';
  var ep = val('doubaoEndpoint') || DEFAULTS.doubaoEndpoint;
  return ep.replace(/\/chat\/completions\/?$/i, '').replace(/\/+$/, '') + '/models';
}

// 只要对话类模型：方舟返回 domain 字段，百炼/DeepSeek 靠名称过滤
function isChatModel(m) {
  if (m.domain) return m.domain === 'LLM' || m.domain === 'VLM';
  return !CHAT_EXCLUDE.test(m.id);
}

function fallbackItems(p) {
  return PROVIDERS[p].fallback.map(function (id) { return { id: id, name: '' }; });
}

var MODEL_ITEMS = {};          // provider -> [{ id, name }]
var menuOpen = null;

function setModelItems(p, items) {
  MODEL_ITEMS[p] = items || [];
  if (menuOpen === p) renderMenu(p, '');
}

function renderMenu(p, filterText) {
  var menu = document.getElementById(PROVIDERS[p].menuId);
  if (!menu) return;

  var items = MODEL_ITEMS[p] || [];
  var q = String(filterText || '').trim().toLowerCase();
  var shown = q ? items.filter(function (m) {
    return (m.id + ' ' + (m.name || '')).toLowerCase().indexOf(q) >= 0;
  }) : items;

  if (!shown.length) {
    menu.innerHTML = '<div class="combo-empty">' +
      (items.length ? '没有匹配的模型' : '暂无列表，点右侧 ↻ 拉取') + '</div>';
    return;
  }

  var cur = val(PROVIDERS[p].inputId);
  menu.innerHTML = shown.map(function (m) {
    return '<div class="combo-item' + (m.id === cur ? ' sel' : '') + '" data-id="' + esc(m.id) + '">' +
      '<span class="id">' + esc(m.id) + '</span>' +
      (m.name && m.name !== m.id ? '<span class="nm">' + esc(m.name) + '</span>' : '') +
      '</div>';
  }).join('');
}

function openMenu(p, filterText) {
  closeMenus();
  var menu = document.getElementById(PROVIDERS[p].menuId);
  if (!menu) return;
  renderMenu(p, filterText);
  menu.classList.add('open');
  menu.scrollTop = 0;
  menuOpen = p;
}

function closeMenus() {
  Object.keys(PROVIDERS).forEach(function (p) {
    var m = document.getElementById(PROVIDERS[p].menuId);
    if (m) m.classList.remove('open');
  });
  menuOpen = null;
}

function selectModel(p, id) {
  var input = document.getElementById(PROVIDERS[p].inputId);
  if (input) input.value = id;
  closeMenus();
}

function moveMenuActive(p, delta) {
  var menu = document.getElementById(PROVIDERS[p].menuId);
  if (!menu) return;
  var items = Array.prototype.slice.call(menu.querySelectorAll('.combo-item'));
  if (!items.length) return;
  var cur = -1;
  items.forEach(function (el, i) { if (el.classList.contains('active')) cur = i; });
  cur = (cur + delta + items.length) % items.length;
  items.forEach(function (el) { el.classList.remove('active'); });
  items[cur].classList.add('active');
  items[cur].scrollIntoView({ block: 'nearest' });
}

function bindModelCombo(p) {
  var cfg = PROVIDERS[p];
  var input = document.getElementById(cfg.inputId);
  var menu = document.getElementById(cfg.menuId);
  var arrow = document.querySelector('.combo-btn[data-provider="' + p + '"]');
  var refresh = document.getElementById(cfg.btnId);

  if (arrow) {
    arrow.addEventListener('mousedown', function (e) {
      e.preventDefault();
      if (menuOpen === p) closeMenus();
      else openMenu(p, '');
    });
  }

  if (input) {
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      if (!q) { openMenu(p, ''); return; }
      // 手打一个列表里没有的模型名时不要弹空面板
      var hit = (MODEL_ITEMS[p] || []).some(function (m) {
        return (m.id + ' ' + (m.name || '')).toLowerCase().indexOf(q) >= 0;
      });
      if (hit) openMenu(p, input.value);
      else closeMenus();
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeMenus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (menuOpen !== p) { openMenu(p, ''); return; }
        moveMenuActive(p, e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Enter' && menuOpen === p && menu) {
        var pick = menu.querySelector('.combo-item.active') || menu.querySelector('.combo-item');
        if (pick) { e.preventDefault(); selectModel(p, pick.dataset.id); }
      }
    });
    input.addEventListener('blur', function () { setTimeout(closeMenus, 130); });
  }

  if (menu) {
    menu.addEventListener('mousedown', function (e) {
      var item = e.target.closest('.combo-item');
      if (!item) return;
      e.preventDefault();
      selectModel(p, item.dataset.id);
    });
  }

  if (refresh) {
    refresh.addEventListener('click', function () {
      closeMenus();
      refreshModels(p, false);
    });
  }
}

function setHint(p, text, cls) {
  var el = document.getElementById(PROVIDERS[p].hintId);
  if (!el) return;
  el.textContent = text;
  el.className = 'hint' + (cls ? ' ' + cls : '');
}

function resetHint(p) {
  setHint(p, PROVIDERS[p].baseHint);
}

async function fetchModels(p) {
  var cfg = PROVIDERS[p];
  var key = val(cfg.keyId);
  if (!key) throw new Error('请先填写 API Key');

  var url = modelsUrl(p);
  var r;
  try {
    r = await fetch(url, { headers: { Authorization: 'Bearer ' + key } });
  } catch (e) {
    throw new Error('无法访问 ' + url + '，自定义 Endpoint 请手动填写模型名');
  }

  var text = await r.text();
  if (!r.ok) throw new Error('HTTP ' + r.status + (text ? '：' + text.slice(0, 100) : ''));

  var d;
  try { d = JSON.parse(text); } catch (e) { throw new Error('返回内容不是 JSON'); }

  var arr = Array.isArray(d.data) ? d.data : (Array.isArray(d.models) ? d.models : []);
  var seen = {};
  var items = [];
  arr.forEach(function (m) {
    var id = String(m.id || m.model || m.name || '').trim();
    if (!id || seen[id]) return;
    var meta = { id: id, name: m.name || '', domain: m.domain || '' };
    if (!isChatModel(meta)) return;
    seen[id] = true;
    items.push(meta);
  });

  if (!items.length) throw new Error('接口没有返回可用的对话模型');
  return items;
}

// 三个供应商可能并发刷新，统一在内存里合并后再写，避免互相覆盖
var _modelCacheBuf = null;
var _modelCacheTimer = null;

function saveModelCache(p, items) {
  chrome.storage.local.get(['modelCache'], function (res) {
    if (!_modelCacheBuf) _modelCacheBuf = res.modelCache || {};
    _modelCacheBuf[p] = { ts: Date.now(), items: items };
    clearTimeout(_modelCacheTimer);
    _modelCacheTimer = setTimeout(function () {
      chrome.storage.local.set({ modelCache: _modelCacheBuf });
    }, 60);
  });
}

async function refreshModels(p, silent) {
  var cfg = PROVIDERS[p];
  var btn = document.getElementById(cfg.btnId);
  if (btn) { btn.disabled = true; btn.textContent = '…'; }

  try {
    var items = await fetchModels(p);
    setModelItems(p, items);
    saveModelCache(p, items);

    // 已填的模型不在接口返回列表里（多半是旧模型名已下线）
    var cur = val(cfg.inputId);
    var missing = cur && !items.some(function (m) { return m.id === cur; });

    if (missing) {
      setHint(p, '⚠️ 当前填写的“' + cur + '”不在接口返回的列表里，可能已下线，建议重新选择', 'warn');
    } else if (!silent) {
      setHint(p, '✅ 已获取 ' + items.length + ' 个模型，点输入框右侧箭头选择', 'ok');
    }
    if (!silent) toast(cfg.label + ' 模型列表已更新', 'success');
  } catch (e) {
    if (!silent) {
      setHint(p, '⚠️ 拉取失败：' + e.message + '（可直接手动输入模型名）', 'err');
      toast(cfg.label + ' 模型列表拉取失败', 'error');
    }
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '↻'; }
  }
}

function initModelLists() {
  chrome.storage.local.get(['modelCache'], function (res) {
    var cache = res.modelCache || {};

    Object.keys(PROVIDERS).forEach(function (p) {
      var hit = cache[p];
      var items = (hit && Array.isArray(hit.items) && hit.items.length) ? hit.items : fallbackItems(p);
      setModelItems(p, items);
    });

    // 有 key 且缓存过期时静默刷新一次
    Object.keys(PROVIDERS).forEach(function (p) {
      if (!val(PROVIDERS[p].keyId)) return;
      var hit = cache[p];
      var fresh = hit && hit.ts && (Date.now() - hit.ts < MODEL_CACHE_TTL);
      if (!fresh) refreshModels(p, true);
    });
  });
}

// ── Slider 同步显示 ────────────────────────────────────
function setSampleSize(val) {
  val = Math.max(3, Math.min(15, parseInt(val) || 3));
  var slider = document.getElementById('danmakuSampleSize');
  var display = document.getElementById('sampleVal');
  if (slider)  slider.value = val;
  if (display) display.textContent = val;
}

// ── 读取配置 ───────────────────────────────────────────
function loadConfig() {
  chrome.storage.sync.get(Object.keys(DEFAULTS), function (data) {
    var get = function (k) { return (data[k] !== undefined && data[k] !== null) ? data[k] : DEFAULTS[k]; };

    var elEnabled  = document.getElementById('workflowEnabled');
    var elAutoSkip = document.getElementById('autoSkip');
    var elFallback = document.getElementById('danmakuFallback');
    var elApiKey   = document.getElementById('llmApiKey');
    var elQwenKey  = document.getElementById('qwenApiKey');
    var elDoubaoKey = document.getElementById('doubaoApiKey');
    var elDoubaoEp  = document.getElementById('doubaoEndpoint');
    var elPrompt   = document.getElementById('llmPrompt');
    var elModelDS  = document.getElementById('modelDeepseek');
    var elModelQW  = document.getElementById('modelQwen');
    var elModelDB  = document.getElementById('modelDoubao');
    var elThinking = document.getElementById('thinkingEnabled');

    if (elEnabled)  elEnabled.checked  = get('workflowEnabled');
    if (elAutoSkip) elAutoSkip.checked = get('autoSkip');
    if (elFallback) elFallback.checked = get('danmakuFallback');
    if (elApiKey)   elApiKey.value     = get('llmApiKey');
    if (elQwenKey)  elQwenKey.value    = get('qwenApiKey');
    if (elDoubaoKey) elDoubaoKey.value = get('doubaoApiKey');
    if (elDoubaoEp)  elDoubaoEp.value  = get('doubaoEndpoint');
    if (elPrompt)   elPrompt.value     = get('llmPrompt');
    if (elModelDS)  elModelDS.value    = get('llmModel');
    if (elModelQW)  elModelQW.value    = get('qwenTextModel');
    if (elModelDB)  elModelDB.value    = get('doubaoModel');
    if (elThinking) elThinking.checked  = get('thinkingEnabled') === true;

    setProvider(get('llmProvider'));
    setSampleSize(get('danmakuSampleSize'));
    initModelLists();
  });
}

// ── 保存 ──────────────────────────────────────────────
function saveConfig() {
  var sampleEl = document.getElementById('danmakuSampleSize');
  var config = {
    workflowEnabled:   document.getElementById('workflowEnabled').checked,
    autoSkip:          document.getElementById('autoSkip').checked,
    danmakuFallback:   document.getElementById('danmakuFallback').checked,
    thinkingEnabled:   document.getElementById('thinkingEnabled').checked,
    llmProvider:       document.getElementById('llmProvider').value,
    llmApiKey:         document.getElementById('llmApiKey').value.trim(),
    llmModel:          val('modelDeepseek') || DEFAULTS.llmModel,
    qwenApiKey:        document.getElementById('qwenApiKey').value.trim(),
    qwenTextModel:     val('modelQwen') || DEFAULTS.qwenTextModel,
    doubaoApiKey:      document.getElementById('doubaoApiKey').value.trim(),
    doubaoModel:       val('modelDoubao') || DEFAULTS.doubaoModel,
    doubaoEndpoint:    document.getElementById('doubaoEndpoint').value.trim() || DEFAULTS.doubaoEndpoint,
    llmPrompt:         document.getElementById('llmPrompt').value.trim() || DEFAULT_PROMPT,
    danmakuSampleSize: sampleEl ? (parseInt(sampleEl.value) || 3) : 3
  };
  chrome.storage.sync.set(config, function () {
    if (chrome.runtime.lastError) {
      toast('❌ 保存失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      toast('✅ 设置已保存', 'success');
    }
  });
}

// ── 重置 ──────────────────────────────────────────────
function resetConfig() {
  if (!confirm('确定恢复默认设置？API Key 将被清空。')) return;
  var elEnabled   = document.getElementById('workflowEnabled');
  var elAutoSkip  = document.getElementById('autoSkip');
  var elFallback  = document.getElementById('danmakuFallback');
  var elApiKey    = document.getElementById('llmApiKey');
  var elQwenKey   = document.getElementById('qwenApiKey');
  var elDoubaoKey = document.getElementById('doubaoApiKey');
  var elDoubaoEp  = document.getElementById('doubaoEndpoint');
  var elPrompt    = document.getElementById('llmPrompt');
  if (elEnabled)  elEnabled.checked  = DEFAULTS.workflowEnabled;
  if (elAutoSkip) elAutoSkip.checked = DEFAULTS.autoSkip;
  if (elFallback) elFallback.checked = DEFAULTS.danmakuFallback;
  var elThinkingReset = document.getElementById('thinkingEnabled');
  if (elThinkingReset) elThinkingReset.checked = DEFAULTS.thinkingEnabled;
  if (elApiKey)   elApiKey.value     = '';
  if (elQwenKey)  elQwenKey.value    = '';
  if (elDoubaoKey) elDoubaoKey.value = '';
  if (elDoubaoEp)  elDoubaoEp.value  = DEFAULTS.doubaoEndpoint;
  if (elPrompt)   elPrompt.value     = DEFAULTS.llmPrompt;
  var mds = document.getElementById('modelDeepseek');
  var mqw = document.getElementById('modelQwen');
  var mdb = document.getElementById('modelDoubao');
  if (mds) mds.value = DEFAULTS.llmModel;
  if (mqw) mqw.value = DEFAULTS.qwenTextModel;
  if (mdb) mdb.value = DEFAULTS.doubaoModel;
  setProvider(DEFAULTS.llmProvider);
  Object.keys(PROVIDERS).forEach(function (p) {
    setModelItems(p, fallbackItems(p));
    resetHint(p);
  });
  setSampleSize(DEFAULTS.danmakuSampleSize);
  chrome.storage.sync.set(DEFAULTS, function () { toast('已恢复默认', 'info'); });
}

// ── 连通性测试 ────────────────────────────────────────
async function runTest() {
  var provider = document.getElementById('llmProvider').value;
  var apiKey, endpoint, model;
  if (provider === 'deepseek') {
    apiKey = document.getElementById('llmApiKey').value.trim();
    endpoint = 'https://api.deepseek.com/chat/completions';
    model = val('modelDeepseek') || DEFAULTS.llmModel;
  } else if (provider === 'qwen') {
    apiKey = document.getElementById('qwenApiKey').value.trim();
    endpoint = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
    model = val('modelQwen') || DEFAULTS.qwenTextModel;
  } else {
    apiKey = document.getElementById('doubaoApiKey').value.trim();
    endpoint = document.getElementById('doubaoEndpoint').value.trim() || 'https://ark.cn-beijing.volces.com/api/v3/chat/completions';
    model = val('modelDoubao') || DEFAULTS.doubaoModel;
  }

  var resultEl = document.getElementById('testResult');
  var btn      = document.getElementById('testBtn');

  if (!apiKey) { toast('请先填写 API Key', 'error'); return; }

  btn.textContent = '测试中...';
  btn.disabled = true;
  resultEl.style.display = 'none';

  var thinking = document.getElementById('thinkingEnabled').checked === true;
  var payload = {
    model: model,
    max_tokens: thinking ? 300 : 32,
    stream: false,
    messages: [{ role: 'user', content: '请回复"连接成功"四个字。' }]
  };
  if (provider === 'qwen') payload.enable_thinking = thinking;
  else payload.thinking = { type: thinking ? 'enabled' : 'disabled' };

  try {
    var res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
      body: JSON.stringify(payload)
    });
    var rawText = await res.text();
    var data;
    try { data = JSON.parse(rawText); } catch (e) {
      throw new Error('HTTP ' + res.status + ' 响应非 JSON\n原始响应: ' + rawText.slice(0, 1000));
    }
    if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + (data.error && data.error.message ? data.error.message : JSON.stringify(data)));

    var reply = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '（空响应）';
    resultEl.textContent = '✅ 连接成功！\n回复: ' + reply + '\nToken: ' + JSON.stringify(data.usage);
    resultEl.className = 'ok';
    resultEl.style.display = 'block';
    toast('连接正常 ✅', 'success');
  } catch (e) {
    resultEl.textContent = '❌ 失败\n' + e.message;
    resultEl.className = 'err';
    resultEl.style.display = 'block';
    toast('连接失败，检查 API Key', 'error');
  } finally {
    btn.textContent = '发送测试请求';
    btn.disabled = false;
  }
}

// ── DOM 就绪 ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function () {
  loadConfig();

  var slider = document.getElementById('danmakuSampleSize');
  if (slider) {
    slider.addEventListener('input', function () {
      var display = document.getElementById('sampleVal');
      if (display) display.textContent = slider.value;
    });
  }

  document.querySelectorAll('.ptab').forEach(function (t) {
    t.addEventListener('click', function () { setProvider(t.dataset.p); });
  });
  Object.keys(PROVIDERS).forEach(function (p) {
    bindModelCombo(p);
  });

  // 点空白处收起模型下拉
  document.addEventListener('mousedown', function (e) {
    if (!e.target.closest || !e.target.closest('.combo')) closeMenus();
  });

  var saveBtn  = document.getElementById('saveBtn');
  var resetBtn = document.getElementById('resetBtn');
  var testBtn  = document.getElementById('testBtn');
  if (saveBtn)  saveBtn.addEventListener('click', saveConfig);
  if (resetBtn) resetBtn.addEventListener('click', resetConfig);
  if (testBtn)  testBtn.addEventListener('click', runTest);
});
