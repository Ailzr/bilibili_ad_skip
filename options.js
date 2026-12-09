// options.js v10.0 — 模型列表由各家 /models 动态获取
var _tt = null;

var DEFAULT_PROMPT_SUBTITLE = '你是B站视频商单广告检测助手。我会提供视频标题和带时间轴的字幕（每行格式为 [mm:ss] 内容 或 [hh:mm:ss] 内容），请判断视频中是否存在UP主口播的商业广告/恰饭/赞助推广片段。\n\n【识别标准】\n1. 属于广告：UP主在正片中插入或片头/片尾口播的第三方商业推广，常见特征包括：生硬或丝滑转场引入产品、集中介绍卖点/参数/价格优惠、引导点击评论区置顶链接/小黄车/领券/下单/搜口令等（如转转、妙界、拼多多、各类数码/按摩仪/零食/游戏/APP推广等，不限于此）。\n2. 不属于广告：结合视频标题判断，若视频主题本身就是评测/介绍/讨论某产品或品牌，其正文内容不算广告；仅顺口提及品牌、无导购意图的片段不算广告；单纯的“一键三连/点赞关注/充电”等互动不算广告。\n3. 拿不准时宁可判定无广告，避免误跳正片。\n\n【时间范围确定】\n- start_time：广告转场或口播推广开始的那句字幕时间，转换为整数秒（如 03:25 -> 205）。\n- end_time：推广结束、正片恢复的那句字幕时间（或最后一句导购/领券字幕结束后的时间），转换为整数秒，且必须大于 start_time。\n- 若存在多段广告，返回最主要/最长的一段。\n\n【输出格式】\n严格只返回一行合法 JSON，不要任何解释、不要 Markdown 代码块。has_ad 必须为布尔值 true 或 false；start_time、end_time 为整数秒。\n有广告示例：{"has_ad":true,"start_time":120,"end_time":180}\n无广告示例：{"has_ad":false,"start_time":0,"end_time":0}';

var DEFAULT_PROMPT_DANMAKU = '你是B站视频商单广告检测助手。我会提供视频标题，以及带时间轴的字幕（格式 [mm:ss] 内容）或无字幕时的弹幕时间轴数据，请判断视频中是否存在UP主口播的商业广告/恰饭/赞助推广片段。\n\n【识别标准】\n1. 属于广告：UP主在正片中插入或片头/片尾口播的第三方商业推广，常见特征包括：转场引入产品、集中介绍卖点/参数/优惠、引导点击评论区置顶链接/小黄车/领券/下单/搜口令等（如转转、妙界、拼多多、各类数码/按摩仪/零食/游戏/APP推广等，不限于此）。\n2. 不属于广告：结合视频标题判断，若视频主题本身就是评测/介绍/讨论某产品或品牌，其正文内容不算广告；仅顺口提及品牌、无导购意图的不算广告；单纯的“一键三连/点赞关注/充电”等互动不算广告。\n3. 拿不准时宁可判定无广告，避免误跳正片。\n\n【字幕定位规则】（输入为字幕时）\n- start_time：广告转场或口播推广开始的那句字幕时间（整数秒，如 03:25 -> 205）。\n- end_time：推广结束、正片恢复的那句字幕时间（整数秒，且大于 start_time）。\n\n【弹幕数据说明与定位规则】（输入为弹幕时间轴时）\n- 格式：[时间] (弹幕数) 弹幕内容，末尾可能附带【空降弹幕汇总】。\n- ⭐空降 标记（强信号）：发出空降弹幕的时间点通常是广告起始点（start_time）；弹幕中指向的目标时间（如“空降5:35”中的 5:35）通常是广告结束点（end_time）。请结合【空降弹幕汇总】取多数观众共识，忽略个别玩梗或明显异常的空降。\n- ⭐感谢 标记（辅助信号）：如“谢谢xxx”“感谢赞助/指路”等，常出现在正片恢复处，可用于佐证 end_time。\n- 结合周围普通弹幕（如“恰饭”“转转”“妙界”“丝滑”“猝不及防”等）交叉验证，排除非广告片段的空降（如跳过片头/高能预警）。\n\n【输出格式】\n若存在多段广告，返回最主要/最长的一段。严格只返回一行合法 JSON，不要任何解释、不要 Markdown 代码块。has_ad 必须为布尔值 true 或 false；start_time、end_time 为整数秒。\n有广告示例：{"has_ad":true,"start_time":120,"end_time":180}\n无广告示例：{"has_ad":false,"start_time":0,"end_time":0}';

var promptDrafts = {
  subtitle: DEFAULT_PROMPT_SUBTITLE,
  danmaku:  DEFAULT_PROMPT_DANMAKU
};
var currentPromptMode = 'subtitle';

var DEFAULTS = {
  workflowEnabled:   false,
  autoSkip:          false,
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
  customApiFormat:   'openai',
  customEndpoint:    '',
  customApiKey:      '',
  customModel:       '',
  llmPromptSubtitle: DEFAULT_PROMPT_SUBTITLE,
  llmPromptDanmaku:  DEFAULT_PROMPT_DANMAKU,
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
  var cu = document.getElementById('sec-custom');
  if (ds) ds.style.display = p === 'deepseek' ? 'block' : 'none';
  if (qw) qw.style.display = p === 'qwen' ? 'block' : 'none';
  if (db) db.style.display = p === 'doubao' ? 'block' : 'none';
  if (cu) cu.style.display = p === 'custom' ? 'block' : 'none';
}

function setCustomFormat(fmt) {
  fmt = fmt === 'anthropic' ? 'anthropic' : 'openai';
  var hidden = document.getElementById('customApiFormat');
  if (hidden) hidden.value = fmt;
  document.querySelectorAll('.ftab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.fmt === fmt);
  });
  var ep = document.getElementById('customEndpoint');
  var fHint = document.getElementById('customFormatHint');
  var eHint = document.getElementById('customEndpointHint');
  var mInput = document.getElementById('modelCustom');
  if (fmt === 'anthropic') {
    if (ep) ep.placeholder = 'https://api.anthropic.com';
    if (mInput) mInput.placeholder = 'claude-sonnet-4-20250514';
    if (fHint) fHint.innerHTML = '使用 Anthropic Messages 格式（<code>x-api-key</code> + <code>anthropic-version</code> + <code>/v1/messages</code>）';
    if (eHint) eHint.innerHTML = '填写 Base URL（如 <code>https://api.anthropic.com</code>）或完整地址（<code>.../v1/messages</code>），会自动补全路径';
  } else {
    if (ep) ep.placeholder = 'https://api.openai.com/v1';
    if (mInput) mInput.placeholder = 'gpt-4o-mini';
    if (fHint) fHint.innerHTML = '使用 OpenAI 兼容格式（<code>Authorization: Bearer</code> + <code>/chat/completions</code>）';
    if (eHint) eHint.innerHTML = '填写 Base URL（如 <code>https://api.openai.com/v1</code>）或完整地址（<code>.../chat/completions</code>），会自动补全路径';
  }
}

function isValidHttpUrl(rawUrl) {
  try {
    var parsed = new URL(String(rawUrl || '').trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch (e) {
    return false;
  }
}

function normalizeEndpoint(rawUrl, apiFormat) {
  var u = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!u || !isValidHttpUrl(u)) return '';
  if (apiFormat === 'anthropic') {
    if (/\/messages$/i.test(u)) return u;
    if (/\/v\d+(?:[a-z0-9_-]*)?$/i.test(u)) return u + '/messages';
    return u + '/v1/messages';
  }
  if (/\/chat\/completions$/i.test(u)) return u;
  if (/\/v\d+(?:[a-z0-9_-]*)?$/i.test(u)) return u + '/chat/completions';
  return u + '/v1/chat/completions';
}

async function fetchWithTimeout(url, opts, timeoutMs) {
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
  var reqOpts = Object.assign({}, opts || {}, { signal: controller.signal });
  try {
    return await fetch(url, reqOpts);
  } catch (e) {
    if (e && e.name === 'AbortError') throw new Error('请求超时（' + Math.round(timeoutMs / 1000) + 's）');
    throw e;
  } finally {
    clearTimeout(timer);
  }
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
    label:    '阿里云百炼',
    keyId:    'qwenApiKey',
    inputId:  'modelQwen',
    menuId:   'menuQwen',
    hintId:   'hintQwen',
    btnId:    'refreshQwen',
    fallback: ['qwen3.8-flash', 'qwen3.8-max', 'qwen3.7-plus', 'qwen3.6-flash'],
    baseHint: '点输入框右侧箭头选择，也可手动填写；列表由百炼 OpenAI 兼容接口的 /models 返回'
  },
  doubao: {
    label:    '火山引擎',
    keyId:    'doubaoApiKey',
    inputId:  'modelDoubao',
    menuId:   'menuDoubao',
    hintId:   'hintDoubao',
    btnId:    'refreshDoubao',
    fallback: ['doubao-seed-2-0-pro-260215', 'doubao-seed-2-0-lite'],
    baseHint: '点输入框右侧箭头选择，也可手动填写；列表由方舟 /models 按账号可见模型返回'
  },
  custom: {
    label:    '自定义接口',
    keyId:    'customApiKey',
    inputId:  'modelCustom',
    menuId:   'menuCustom',
    hintId:   'hintCustom',
    btnId:    'refreshCustom',
    fallback: [],
    baseHint: '可直接手动填写模型名，也可点右侧 ↻ 尝试从 /models 拉取列表'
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
  if (p === 'custom') {
    var cep = val('customEndpoint').replace(/\/+$/, '');
    if (!cep || !isValidHttpUrl(cep)) return '';
    var base = cep.replace(/\/(?:chat\/completions|messages)$/i, '').replace(/\/+$/, '');
    if (/\/v\d+(?:[a-z0-9_-]*)?$/i.test(base)) return base + '/models';
    return base + '/v1/models';
  }
  var ep = (val('doubaoEndpoint') || DEFAULTS.doubaoEndpoint).replace(/\/+$/, '');
  if (!isValidHttpUrl(ep)) return '';
  return ep.replace(/\/chat\/completions$/i, '').replace(/\/+$/, '') + '/models';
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
  if (p !== 'custom' && !key) throw new Error('请先填写 API Key');

  var url = modelsUrl(p);
  if (!url) {
    if (p === 'custom' && !val('customEndpoint')) throw new Error('请先填写 API Endpoint');
    throw new Error('API Endpoint 必须以 http:// 或 https:// 开头');
  }

  var headers = {};
  if (p === 'custom' && val('customApiFormat') === 'anthropic') {
    if (key) headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
  } else if (key) {
    headers['Authorization'] = 'Bearer ' + key;
  }

  var r;
  try {
    r = await fetchWithTimeout(url, { headers: headers }, 15000);
  } catch (e) {
    if (/请求超时/.test(e.message)) throw e;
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
    var meta = { id: id, name: m.display_name || m.name || '', domain: m.domain || '' };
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
    if (chrome.runtime && chrome.runtime.lastError) return;
    if (!_modelCacheBuf) _modelCacheBuf = (res && res.modelCache) || {};
    _modelCacheBuf[p] = { ts: Date.now(), items: items };
    clearTimeout(_modelCacheTimer);
    _modelCacheTimer = setTimeout(function () {
      chrome.storage.local.set({ modelCache: _modelCacheBuf }, function () {
        if (chrome.runtime && chrome.runtime.lastError) { /* ignore quota errors */ }
      });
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
    var cache = (!chrome.runtime.lastError && res && res.modelCache) || {};

    Object.keys(PROVIDERS).forEach(function (p) {
      var hit = cache[p];
      var items = (hit && Array.isArray(hit.items) && hit.items.length) ? hit.items : fallbackItems(p);
      setModelItems(p, items);
    });

    // 有 key 且缓存过期时静默刷新一次（自定义接口需已填 Endpoint）
    Object.keys(PROVIDERS).forEach(function (p) {
      if (p === 'custom') {
        if (!val('customEndpoint')) return;
      } else if (!val(PROVIDERS[p].keyId)) {
        return;
      }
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

// ── Prompt 两版切换 ────────────────────────────────────
function resolvePrompt(raw, fallback) {
  var s = String(raw || '').trim();
  return s || fallback;
}

function syncPromptUI(isDanmaku, saveCurrentFirst) {
  var elPrompt = document.getElementById('llmPrompt');
  var elTag    = document.getElementById('promptModeTag');
  var elHint   = document.getElementById('promptHint');
  if (saveCurrentFirst && elPrompt) {
    promptDrafts[currentPromptMode] = elPrompt.value;
  }
  currentPromptMode = isDanmaku ? 'danmaku' : 'subtitle';
  if (elPrompt) elPrompt.value = promptDrafts[currentPromptMode];
  if (elTag)    elTag.textContent = isDanmaku ? '（弹幕兜底版）' : '（纯字幕版）';
  if (elHint) {
    elHint.textContent = isDanmaku
      ? '当前编辑「弹幕兜底版」提示词（开启弹幕兜底时使用，兼容字幕与弹幕时间轴）。切换上方开关可分别查看与编辑两版提示词；必须要求返回 JSON 含 has_ad / start_time / end_time。'
      : '当前编辑「纯字幕版」提示词（未开启弹幕兜底时使用，不含弹幕数据说明）。切换上方开关可分别查看与编辑两版提示词；必须要求返回 JSON 含 has_ad / start_time / end_time。';
  }
}

// ── 读取配置 ───────────────────────────────────────────
function loadConfig() {
  chrome.storage.sync.get(Object.keys(DEFAULTS), function (data) {
    data = (!chrome.runtime.lastError && data) || {};
    var get = function (k) { return (data[k] !== undefined && data[k] !== null) ? data[k] : DEFAULTS[k]; };

    var elEnabled  = document.getElementById('workflowEnabled');
    var elAutoSkip = document.getElementById('autoSkip');
    var elFallback = document.getElementById('danmakuFallback');
    var elApiKey   = document.getElementById('llmApiKey');
    var elQwenKey  = document.getElementById('qwenApiKey');
    var elDoubaoKey = document.getElementById('doubaoApiKey');
    var elDoubaoEp  = document.getElementById('doubaoEndpoint');
    var elCustomEp  = document.getElementById('customEndpoint');
    var elCustomKey = document.getElementById('customApiKey');
    var elModelDS  = document.getElementById('modelDeepseek');
    var elModelQW  = document.getElementById('modelQwen');
    var elModelDB  = document.getElementById('modelDoubao');
    var elModelCU  = document.getElementById('modelCustom');
    var elThinking = document.getElementById('thinkingEnabled');

    var isDanmaku = get('danmakuFallback') === true;
    promptDrafts.subtitle = resolvePrompt(data.llmPromptSubtitle, DEFAULT_PROMPT_SUBTITLE);
    promptDrafts.danmaku  = resolvePrompt(data.llmPromptDanmaku,  DEFAULT_PROMPT_DANMAKU);

    if (elEnabled)  elEnabled.checked  = get('workflowEnabled');
    if (elAutoSkip) elAutoSkip.checked = get('autoSkip');
    if (elFallback) elFallback.checked = isDanmaku;
    if (elApiKey)   elApiKey.value     = get('llmApiKey');
    if (elQwenKey)  elQwenKey.value    = get('qwenApiKey');
    if (elDoubaoKey) elDoubaoKey.value = get('doubaoApiKey');
    if (elDoubaoEp)  elDoubaoEp.value  = get('doubaoEndpoint');
    if (elCustomEp)  elCustomEp.value  = get('customEndpoint');
    if (elCustomKey) elCustomKey.value = get('customApiKey');
    if (elModelDS)  elModelDS.value    = get('llmModel');
    if (elModelQW)  elModelQW.value    = get('qwenTextModel');
    if (elModelDB)  elModelDB.value    = get('doubaoModel');
    if (elModelCU)  elModelCU.value    = get('customModel');
    if (elThinking) elThinking.checked  = get('thinkingEnabled') === true;

    syncPromptUI(isDanmaku, false);
    setCustomFormat(get('customApiFormat'));
    setProvider(get('llmProvider'));
    setSampleSize(get('danmakuSampleSize'));
    initModelLists();
  });
}

// ── 保存 ──────────────────────────────────────────────
function saveConfig() {
  var provider = document.getElementById('llmProvider').value;
  var customEp = val('customEndpoint');
  var doubaoEpRaw = document.getElementById('doubaoEndpoint').value.trim();
  if (customEp && !isValidHttpUrl(customEp)) {
    toast('自定义 API Endpoint 必须以 http:// 或 https:// 开头', 'error');
    return;
  }
  if (doubaoEpRaw && !isValidHttpUrl(doubaoEpRaw)) {
    toast('火山引擎 API Endpoint 必须以 http:// 或 https:// 开头', 'error');
    return;
  }
  var sampleEl = document.getElementById('danmakuSampleSize');
  var elPrompt = document.getElementById('llmPrompt');
  if (elPrompt) promptDrafts[currentPromptMode] = elPrompt.value;
  var config = {
    workflowEnabled:   document.getElementById('workflowEnabled').checked,
    autoSkip:          document.getElementById('autoSkip').checked,
    danmakuFallback:   document.getElementById('danmakuFallback').checked,
    thinkingEnabled:   document.getElementById('thinkingEnabled').checked,
    llmProvider:       provider,
    llmApiKey:         document.getElementById('llmApiKey').value.trim(),
    llmModel:          val('modelDeepseek') || DEFAULTS.llmModel,
    qwenApiKey:        document.getElementById('qwenApiKey').value.trim(),
    qwenTextModel:     val('modelQwen') || DEFAULTS.qwenTextModel,
    doubaoApiKey:      document.getElementById('doubaoApiKey').value.trim(),
    doubaoModel:       val('modelDoubao') || DEFAULTS.doubaoModel,
    doubaoEndpoint:    doubaoEpRaw || DEFAULTS.doubaoEndpoint,
    customApiFormat:   val('customApiFormat') === 'anthropic' ? 'anthropic' : 'openai',
    customEndpoint:    customEp,
    customApiKey:      val('customApiKey'),
    customModel:       val('modelCustom'),
    llmPromptSubtitle: String(promptDrafts.subtitle || '').trim() || DEFAULT_PROMPT_SUBTITLE,
    llmPromptDanmaku:  String(promptDrafts.danmaku  || '').trim() || DEFAULT_PROMPT_DANMAKU,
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
  var elCustomEp  = document.getElementById('customEndpoint');
  var elCustomKey = document.getElementById('customApiKey');
  if (elEnabled)  elEnabled.checked  = DEFAULTS.workflowEnabled;
  if (elAutoSkip) elAutoSkip.checked = DEFAULTS.autoSkip;
  if (elFallback) elFallback.checked = DEFAULTS.danmakuFallback;
  var elThinkingReset = document.getElementById('thinkingEnabled');
  if (elThinkingReset) elThinkingReset.checked = DEFAULTS.thinkingEnabled;
  if (elApiKey)   elApiKey.value     = '';
  if (elQwenKey)  elQwenKey.value    = '';
  if (elDoubaoKey) elDoubaoKey.value = '';
  if (elDoubaoEp)  elDoubaoEp.value  = DEFAULTS.doubaoEndpoint;
  if (elCustomEp)  elCustomEp.value  = '';
  if (elCustomKey) elCustomKey.value = '';
  promptDrafts.subtitle = DEFAULT_PROMPT_SUBTITLE;
  promptDrafts.danmaku  = DEFAULT_PROMPT_DANMAKU;
  syncPromptUI(DEFAULTS.danmakuFallback, false);
  var mds = document.getElementById('modelDeepseek');
  var mqw = document.getElementById('modelQwen');
  var mdb = document.getElementById('modelDoubao');
  var mcu = document.getElementById('modelCustom');
  if (mds) mds.value = DEFAULTS.llmModel;
  if (mqw) mqw.value = DEFAULTS.qwenTextModel;
  if (mdb) mdb.value = DEFAULTS.doubaoModel;
  if (mcu) mcu.value = '';
  setCustomFormat(DEFAULTS.customApiFormat);
  setProvider(DEFAULTS.llmProvider);
  Object.keys(PROVIDERS).forEach(function (p) {
    setModelItems(p, fallbackItems(p));
    resetHint(p);
  });
  setSampleSize(DEFAULTS.danmakuSampleSize);
  chrome.storage.sync.set(DEFAULTS, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ 重置失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      toast('已恢复默认', 'info');
    }
  });
}

// ── 连通性测试 ────────────────────────────────────────
async function runTest() {
  var provider = document.getElementById('llmProvider').value;
  var apiKey, endpoint, model, apiFormat = 'openai';
  if (provider === 'deepseek') {
    apiKey = document.getElementById('llmApiKey').value.trim();
    endpoint = 'https://api.deepseek.com/chat/completions';
    model = val('modelDeepseek') || DEFAULTS.llmModel;
  } else if (provider === 'qwen') {
    apiKey = document.getElementById('qwenApiKey').value.trim();
    endpoint = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
    model = val('modelQwen') || DEFAULTS.qwenTextModel;
  } else if (provider === 'doubao') {
    apiKey = document.getElementById('doubaoApiKey').value.trim();
    endpoint = normalizeEndpoint(document.getElementById('doubaoEndpoint').value.trim() || 'https://ark.cn-beijing.volces.com/api/v3/chat/completions', 'openai');
    model = val('modelDoubao') || DEFAULTS.doubaoModel;
  } else {
    apiFormat = val('customApiFormat') === 'anthropic' ? 'anthropic' : 'openai';
    endpoint = normalizeEndpoint(val('customEndpoint'), apiFormat);
    apiKey = val('customApiKey');
    model = val('modelCustom');
  }

  var resultEl = document.getElementById('testResult');
  var btn      = document.getElementById('testBtn');

  if (provider === 'custom') {
    if (!val('customEndpoint')) { toast('请先填写 API Endpoint', 'error'); return; }
    if (!endpoint) { toast('API Endpoint 必须以 http:// 或 https:// 开头', 'error'); return; }
    if (!model)    { toast('请先填写模型名', 'error'); return; }
  } else {
    if (provider === 'doubao' && !endpoint) { toast('火山引擎 API Endpoint 必须以 http:// 或 https:// 开头', 'error'); return; }
    if (!apiKey) {
      toast('请先填写 API Key', 'error');
      return;
    }
  }

  btn.textContent = '测试中...';
  btn.disabled = true;
  resultEl.style.display = 'none';

  var thinking = document.getElementById('thinkingEnabled').checked === true;
  var headers = { 'Content-Type': 'application/json' };
  var payload;

  if (apiFormat === 'anthropic') {
    if (apiKey) headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
    headers['anthropic-dangerous-direct-browser-access'] = 'true';
    payload = {
      model: model,
      max_tokens: thinking ? 1500 : 64,
      messages: [{ role: 'user', content: '请回复"连接成功"四个字。' }]
    };
    if (thinking) payload.thinking = { type: 'enabled', budget_tokens: 1024 };
  } else {
    if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;
    payload = {
      model: model,
      max_tokens: thinking ? 300 : 32,
      stream: false,
      messages: [{ role: 'user', content: '请回复"连接成功"四个字。' }]
    };
    if (provider === 'qwen') payload.enable_thinking = thinking;
    else if (provider === 'deepseek' || provider === 'doubao') payload.thinking = { type: thinking ? 'enabled' : 'disabled' };
  }

  try {
    var res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload)
    }, 30000);
    var rawText = await res.text();
    var data;
    try { data = JSON.parse(rawText); } catch (e) {
      throw new Error('HTTP ' + res.status + ' 响应非 JSON\n原始响应: ' + rawText.slice(0, 1000));
    }
    if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + (data.error && data.error.message ? data.error.message : JSON.stringify(data)));

    var reply;
    if (apiFormat === 'anthropic') {
      reply = Array.isArray(data.content)
        ? data.content.filter(function (b) { return b && b.type === 'text'; }).map(function (b) { return b.text || ''; }).join('').trim()
        : '';
      reply = reply || '（空响应）';
    } else {
      reply = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '（空响应）';
    }
    resultEl.textContent = '✅ 连接成功！\n地址: ' + endpoint + '\n回复: ' + reply + '\nToken: ' + JSON.stringify(data.usage);
    resultEl.className = 'ok';
    resultEl.style.display = 'block';
    toast('连接正常 ✅', 'success');
  } catch (e) {
    resultEl.textContent = '❌ 失败\n' + e.message;
    resultEl.className = 'err';
    resultEl.style.display = 'block';
    toast('连接失败，请检查接口配置', 'error');
  } finally {
    btn.textContent = '发送测试请求';
    btn.disabled = false;
  }
}

// ── DOM 就绪 ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', function () {
  loadConfig();

  var elFallback = document.getElementById('danmakuFallback');
  if (elFallback) {
    elFallback.addEventListener('change', function () {
      syncPromptUI(elFallback.checked, true);
    });
  }

  var resetPromptBtn = document.getElementById('resetPromptBtn');
  if (resetPromptBtn) {
    resetPromptBtn.addEventListener('click', function () {
      if (currentPromptMode === 'danmaku') {
        promptDrafts.danmaku = DEFAULT_PROMPT_DANMAKU;
      } else {
        promptDrafts.subtitle = DEFAULT_PROMPT_SUBTITLE;
      }
      syncPromptUI(currentPromptMode === 'danmaku', false);
      toast('已恢复当前版本默认提示词（点击保存生效）', 'info');
    });
  }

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
  document.querySelectorAll('.ftab').forEach(function (t) {
    t.addEventListener('click', function () { setCustomFormat(t.dataset.fmt); });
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
