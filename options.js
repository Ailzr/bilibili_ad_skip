// options.js v11.0 — 侧边栏分标签设置页 + 播放意图/短视频/SponsorBlock/置顶评论/ASR(本地&云端)
var _tt = null;

var DEFAULT_PROMPT_SUBTITLE = '你是B站视频商单广告检测助手。我会提供视频标题和带时间轴的字幕（每行格式为 [mm:ss] 内容 或 [hh:mm:ss] 内容），请判断视频中是否存在UP主口播的商业广告/恰饭/赞助推广片段。\n\n【识别标准】\n1. 属于广告：UP主在正片中插入或片头/片尾口播的第三方商业推广，常见特征包括：生硬或丝滑转场引入产品、集中介绍卖点/参数/价格优惠、引导点击评论区置顶链接/小黄车/领券/下单/搜口令等（如转转、妙界、拼多多、各类数码/按摩仪/零食/游戏/APP推广等，不限于此）。\n2. 不属于广告：结合视频标题判断，若视频主题本身就是评测/介绍/讨论某产品或品牌，其正文内容不算广告；仅顺口提及品牌、无导购意图的片段不算广告；单纯的“一键三连/点赞关注/充电”等互动不算广告。\n3. 拿不准时宁可判定无广告，避免误跳正片。\n\n【时间范围确定】\n- start_time：广告转场或口播推广开始的那句字幕时间，转换为整数秒（如 03:25 -> 205）。\n- end_time：推广结束、正片恢复的那句字幕时间（或最后一句导购/领券字幕结束后的时间），转换为整数秒，且必须大于 start_time。\n- 若存在多段广告，返回最主要/最长的一段。\n\n【输出格式】\n严格只返回一行合法 JSON，不要任何解释、不要 Markdown 代码块。has_ad 必须为布尔值 true 或 false；start_time、end_time 为整数秒。\n有广告示例：{"has_ad":true,"start_time":120,"end_time":180}\n无广告示例：{"has_ad":false,"start_time":0,"end_time":0}';

var DEFAULT_PROMPT_DANMAKU = '你是B站视频商单广告检测助手。我会提供视频标题，以及带时间轴的字幕（格式 [mm:ss] 内容）或无字幕时的弹幕时间轴数据，请判断视频中是否存在UP主口播的商业广告/恰饭/赞助推广片段。\n\n【识别标准】\n1. 属于广告：UP主在正片中插入或片头/片尾口播的第三方商业推广，常见特征包括：转场引入产品、集中介绍卖点/参数/优惠、引导点击评论区置顶链接/小黄车/领券/下单/搜口令等（如转转、妙界、拼多多、各类数码/按摩仪/零食/游戏/APP推广等，不限于此）。\n2. 不属于广告：结合视频标题判断，若视频主题本身就是评测/介绍/讨论某产品或品牌，其正文内容不算广告；仅顺口提及品牌、无导购意图的不算广告；单纯的“一键三连/点赞关注/充电”等互动不算广告。\n3. 拿不准时宁可判定无广告，避免误跳正片。\n\n【字幕定位规则】（输入为字幕时）\n- start_time：广告转场或口播推广开始的那句字幕时间（整数秒，如 03:25 -> 205）。\n- end_time：推广结束、正片恢复的那句字幕时间（整数秒，且大于 start_time）。\n\n【弹幕数据说明与定位规则】（输入为弹幕时间轴时）\n- 格式：[时间] (弹幕数) 弹幕内容，末尾可能附带【空降弹幕汇总】。\n- ⭐空降 标记（强信号）：发出空降弹幕的时间点通常是广告起始点（start_time）；弹幕中指向的目标时间（如“空降5:35”中的 5:35）通常是广告结束点（end_time）。请结合【空降弹幕汇总】取多数观众共识，忽略个别玩梗或明显异常的空降。\n- ⭐感谢 标记（辅助信号）：如“谢谢xxx”“感谢赞助/指路”等，常出现在正片恢复处，可用于佐证 end_time。\n- 结合周围普通弹幕（如“恰饭”“转转”“妙界”“丝滑”“猝不及防”等）交叉验证，排除非广告片段的空降（如跳过片头/高能预警）。\n\n【输出格式】\n若存在多段广告，返回最主要/最长的一段。严格只返回一行合法 JSON，不要任何解释、不要 Markdown 代码块。has_ad 必须为布尔值 true 或 false；start_time、end_time 为整数秒。\n有广告示例：{"has_ad":true,"start_time":120,"end_time":180}\n无广告示例：{"has_ad":false,"start_time":0,"end_time":0}';

var promptDrafts = {
  subtitle: DEFAULT_PROMPT_SUBTITLE,
  danmaku:  DEFAULT_PROMPT_DANMAKU
};
var currentPromptMode = 'subtitle';

var DEFAULTS = {
  workflowEnabled:      false,
  autoSkip:             false,
  llmEnabled:           true,
  playIntentDelaySec:   6,
  skipShortVideo:       false,
  shortVideoMaxSec:     90,
  sponsorBlockEnabled:  false,
  sponsorBlockServer:   '',
  pinnedCommentEnabled: true,
  danmakuFallback:      false,
  danmakuSampleSize:    3,

  asrEnabled:           false,
  asrProvider:          'local',
  asrPrecheckEnabled:   true,
  asrMaxDurationMin:    45,
  asrLanguage:          'zh',
  asrLocalEndpoint:     'http://127.0.0.1:8000/v1/audio/transcriptions',
  asrLocalApiKey:       '',
  asrLocalModel:        'SenseVoiceSmall',
  asrGroqApiKey:        '',
  asrGroqModel:         'whisper-large-v3-turbo',
  asrCustomEndpoint:    '',
  asrCustomApiKey:      '',
  asrCustomModel:       'whisper-1',

  thinkingEnabled:      false,
  logLevel:             'info',
  llmProvider:          'deepseek',
  llmApiKey:            '',
  llmModel:             'deepseek-flash',
  qwenApiKey:           '',
  qwenTextModel:        'qwen3.8-flash',
  doubaoApiKey:         '',
  doubaoModel:          'doubao-seed-2-0-pro-260215',
  doubaoEndpoint:       'https://ark.cn-beijing.volces.com/api/v3/chat/completions',
  customApiFormat:      'openai',
  customEndpoint:       '',
  customApiKey:         '',
  customModel:          '',
  llmPromptSubtitle:    DEFAULT_PROMPT_SUBTITLE,
  llmPromptDanmaku:     DEFAULT_PROMPT_DANMAKU
};

function $(id) { return document.getElementById(id); }
function val(id) {
  var el = $(id);
  return el ? String(el.value || '').trim() : '';
}
function checked(id) {
  var el = $(id);
  return !!(el && el.checked);
}
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// ── Toast ──────────────────────────────────────────────
function toast(msg, type) {
  type = type || 'success';
  var el = $('toast');
  if (!el) return;
  el.textContent = msg;
  el.className = 'show ' + type;
  clearTimeout(_tt);
  _tt = setTimeout(function () { el.className = ''; }, 2800);
}

// ── URL 校验与补全 ─────────────────────────────────────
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

function normalizeAsrEndpoint(rawUrl) {
  var u = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!u || !isValidHttpUrl(u)) return '';
  if (/\/(?:audio\/transcriptions|transcriptions|transcribe|inference)$/i.test(u)) return u;
  if (/\/v\d+(?:[a-z0-9_-]*)?$/i.test(u)) return u + '/audio/transcriptions';
  return u + '/v1/audio/transcriptions';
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

// ── 侧边栏导航与状态角标 ───────────────────────────────
function switchSection(name) {
  document.querySelectorAll('#sideNav .nav-btn').forEach(function (btn) {
    btn.classList.toggle('active', btn.dataset.section === name);
  });
  document.querySelectorAll('.main .panel').forEach(function (p) {
    p.classList.toggle('active', p.id === 'panel-' + name);
  });
  closeMenus();
}

function updateBadges() {
  var bw = $('badgeWorkflow');
  if (bw) {
    var wfOn = checked('workflowEnabled');
    bw.textContent = wfOn ? '已启用' : '未启用';
    bw.className = 'badge' + (wfOn ? ' on' : '');
  }

  var ba = $('badgeAsr');
  if (ba) {
    var llmOn = checked('llmEnabled');
    var asrOn = llmOn && checked('asrEnabled');
    var ap = val('asrProvider') || 'local';
    var apNames = { local: '本地', groq: 'Groq', custom: '自定义' };
    ba.textContent = asrOn ? (apNames[ap] || '开启') : '关闭';
    ba.className = 'badge' + (asrOn ? ' ac' : '');
  }

  var bl = $('badgeLlm');
  if (bl) {
    if (!checked('llmEnabled')) {
      bl.textContent = '关闭';
      bl.className = 'badge';
    } else {
      var lp = val('llmProvider') || 'deepseek';
      var lpNames = { deepseek: 'DeepSeek', qwen: '百炼', doubao: '火山', custom: '自定义' };
      bl.textContent = lpNames[lp] || lp;
      bl.className = 'badge ac';
    }
  }

  var bp = $('badgePrompt');
  var activeNote = $('promptActiveNote');
  var isDan = checked('danmakuFallback');
  if (bp) {
    bp.textContent = isDan ? '含弹幕' : '纯字幕';
    bp.className = 'badge' + (isDan ? ' ac' : '');
  }
  if (activeNote) {
    activeNote.textContent = isDan ? '（运行时生效：弹幕兜底版）' : '（运行时生效：纯字幕 / ASR 版）';
  }

  var bd = $('badgeDev');
  if (bd) {
    var lv = val('logLevel') || 'info';
    var lvNames = { off: '关闭', error: '仅错误', info: '常规', debug: '调试' };
    bd.textContent = lvNames[lv] || '常规';
    bd.className = 'badge' + (lv === 'debug' ? ' ac' : '');
  }
}

// ── 开发者选项：日志级别 & 3天缓存管理 ────────────────
var AD_CACHE_KEY = 'bsk_ad_cache';
var AD_CACHE_TTL = 3 * 24 * 60 * 60 * 1000;

var LOG_LEVEL_HINTS = {
  off:   '完全静默：B 站页面与后台 Service Worker 控制台均不打印任何本插件日志。',
  error: '仅输出 WARN / ERROR 级别日志（接口报错、配置缺失、解析或重试异常）。',
  info:  '输出关键工作流结论（跳过/撤回、无广告、空降命中与提交结果）以及警告与错误；格式统一为 <code>[B站跳广告][LEVEL][模块]</code>，保存后立即生效。',
  debug: '输出完整排查链路（播放意图等待、缓存命中、字幕/置顶/音频流/ASR/LLM 请求细节及后台代理耗时），排查问题时推荐开启。'
};

function setLogLevelUI(lv) {
  lv = (lv === 'off' || lv === 'error' || lv === 'debug') ? lv : 'info';
  var hidden = $('logLevel');
  if (hidden) hidden.value = lv;
  document.querySelectorAll('#logLevelTabs .ftab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.lv === lv);
  });
  var hint = $('logLevelHint');
  if (hint) hint.innerHTML = LOG_LEVEL_HINTS[lv];
  updateBadges();
}

function renderAdCacheInfo(map) {
  var countEl = $('adCacheCount');
  var metaEl = $('adCacheMeta');
  var btn = $('clearAdCacheBtn');
  var obj = (map && typeof map === 'object') ? map : {};
  var keys = Object.keys(obj);
  var now = Date.now();
  var validCount = keys.filter(function (k) {
    var it = obj[k];
    return it && it.ts && (now - it.ts <= AD_CACHE_TTL);
  }).length;
  var bytes = keys.length ? new Blob([JSON.stringify(obj)]).size : 0;
  var sizeStr = bytes < 1024 ? (bytes + ' B') : ((bytes / 1024).toFixed(1) + ' KB');

  if (countEl) countEl.textContent = String(validCount);
  if (metaEl) {
    var expired = keys.length - validCount;
    metaEl.textContent = '条有效（' + (expired > 0 ? ('含 ' + expired + ' 条已过期，') : '') + '约 ' + sizeStr + ' · 有效期 3 天 / 上限 200 条）';
  }
  if (btn) btn.disabled = keys.length === 0;
}

function loadAdCacheInfo() {
  chrome.storage.local.get([AD_CACHE_KEY], function (res) {
    if (chrome.runtime && chrome.runtime.lastError) return;
    renderAdCacheInfo(res && res[AD_CACHE_KEY]);
  });
}

function clearAdCache() {
  chrome.storage.local.get([AD_CACHE_KEY], function (res) {
    var prev = (!chrome.runtime.lastError && res && res[AD_CACHE_KEY]) || {};
    var prevCount = Object.keys(prev).length;
    chrome.storage.local.remove([AD_CACHE_KEY], function () {
      if (chrome.runtime && chrome.runtime.lastError) {
        toast('❌ 清理失败: ' + chrome.runtime.lastError.message, 'error');
      } else {
        renderAdCacheInfo({});
        toast(prevCount > 0 ? ('✅ 已清理 ' + prevCount + ' 条 3 天分析缓存') : '本地暂无分析缓存', 'success');
      }
    });
  });
}

// ── 工作流控件联动 ─────────────────────────────────────
function syncLlmAsrCoupling(notifyIfAutoDisabled) {
  var llmOn = checked('llmEnabled');
  var asrEl = $('asrEnabled');
  var asrRow = $('asrEnableRow');
  var asrNotice = $('asrDisabledByLlmNotice');
  var llmNotice = $('llmDisabledNotice');

  if (!llmOn && asrEl) {
    var wasOn = asrEl.checked;
    asrEl.checked = false;
    asrEl.disabled = true;
    if (notifyIfAutoDisabled && wasOn) {
      toast('已关闭 LLM，同时自动关闭 ASR 语音转写以避免无效扣费', 'info');
    }
  } else if (asrEl) {
    asrEl.disabled = false;
  }

  if (asrRow) asrRow.classList.toggle('dimmed', !llmOn);
  if (asrNotice) asrNotice.style.display = llmOn ? 'none' : 'block';
  if (llmNotice) llmNotice.style.display = llmOn ? 'none' : 'block';
}

function syncWorkflowSubUI() {
  syncLlmAsrCoupling(false);

  var wrap = $('shortThresholdWrap');
  if (wrap) wrap.classList.toggle('dimmed', !checked('skipShortVideo'));

  var danBox = $('danmakuDensityBox');
  if (danBox) danBox.classList.toggle('hide', !checked('danmakuFallback'));

  var sbBox = $('sponsorBlockBox');
  if (sbBox) sbBox.classList.toggle('hide', !checked('sponsorBlockEnabled'));

  var curDelay = String(parseInt(val('playIntentDelaySec'), 10));
  document.querySelectorAll('#intentChips .chip').forEach(function (c) {
    c.classList.toggle('active', c.dataset.sec === curDelay);
  });

  updateBadges();
}

function setSampleSize(v) {
  v = Math.max(3, Math.min(15, parseInt(v, 10) || 3));
  var slider = $('danmakuSampleSize');
  var display = $('sampleVal');
  if (slider) slider.value = v;
  if (display) display.textContent = v;
}

// ── ASR Provider 切换 ──────────────────────────────────
function setAsrProvider(ap) {
  ap = (ap === 'groq' || ap === 'custom') ? ap : 'local';
  var hidden = $('asrProvider');
  if (hidden) hidden.value = ap;
  document.querySelectorAll('#asrTabs .ptab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.ap === ap);
  });
  var secL = $('asr-sec-local');
  var secG = $('asr-sec-groq');
  var secC = $('asr-sec-custom');
  if (secL) secL.style.display = ap === 'local' ? 'block' : 'none';
  if (secG) secG.style.display = ap === 'groq' ? 'block' : 'none';
  if (secC) secC.style.display = ap === 'custom' ? 'block' : 'none';
  updateBadges();
}

// ── LLM Provider 切换 ──────────────────────────────────
function setProvider(p) {
  var hidden = $('llmProvider');
  if (hidden) hidden.value = p;
  document.querySelectorAll('#llmTabs .ptab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.p === p);
  });
  var ds = $('sec-deepseek');
  var qw = $('sec-qwen');
  var db = $('sec-doubao');
  var cu = $('sec-custom');
  if (ds) ds.style.display = p === 'deepseek' ? 'block' : 'none';
  if (qw) qw.style.display = p === 'qwen' ? 'block' : 'none';
  if (db) db.style.display = p === 'doubao' ? 'block' : 'none';
  if (cu) cu.style.display = p === 'custom' ? 'block' : 'none';
  updateBadges();
}

function setCustomFormat(fmt) {
  fmt = fmt === 'anthropic' ? 'anthropic' : 'openai';
  var hidden = $('customApiFormat');
  if (hidden) hidden.value = fmt;
  document.querySelectorAll('#sec-custom .ftab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.fmt === fmt);
  });
  var ep = $('customEndpoint');
  var fHint = $('customFormatHint');
  var eHint = $('customEndpointHint');
  var mInput = $('modelCustom');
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

// ── LLM 模型列表（从各家 /models 拉取）────────────────
var PROVIDERS = {
  deepseek: {
    label:    'DeepSeek',
    keyId:    'llmApiKey',
    inputId:  'modelDeepseek',
    menuId:   'menuDeepseek',
    hintId:   'hintDeepseek',
    btnId:    'refreshDeepseek',
    fallback: ['deepseek-flash', 'deepseek-v4-pro'],
    baseHint: '点输入框右侧箭头选择，也可手动填写。当前官方模型：deepseek-flash、deepseek-v4-pro'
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
    baseHint: '列表由方舟 /models 按账号可见模型返回'
  },
  custom: {
    label:    '自定义接口',
    keyId:    'customApiKey',
    inputId:  'modelCustom',
    menuId:   'menuCustom',
    hintId:   'hintCustom',
    btnId:    'refreshCustom',
    fallback: [],
    baseHint: '可直接填写，或点 ↻ 拉取 /models 列表'
  }
};

var MODEL_CACHE_TTL = 6 * 60 * 60 * 1000;
var CHAT_EXCLUDE = /(embed|tts|asr|ocr|rerank|vector|wanx|wan2|image|video|audio|speech|voice|avatar|lipsync)/i;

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

function isChatModel(m) {
  if (m.domain) return m.domain === 'LLM' || m.domain === 'VLM';
  return !CHAT_EXCLUDE.test(m.id);
}

function fallbackItems(p) {
  return PROVIDERS[p].fallback.map(function (id) { return { id: id, name: '' }; });
}

var MODEL_ITEMS = {};
var menuOpen = null;

function setModelItems(p, items) {
  MODEL_ITEMS[p] = items || [];
  if (menuOpen === p) renderMenu(p, '');
}

function renderMenu(p, filterText) {
  var menu = $(PROVIDERS[p].menuId);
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
  var menu = $(PROVIDERS[p].menuId);
  if (!menu) return;
  renderMenu(p, filterText);
  menu.classList.add('open');
  menu.scrollTop = 0;
  menuOpen = p;
}

var SB_SERVER_PRESETS = [
  { id: 'https://bsb.prts.cc',             name: '社区主节点 · BilibiliSponsorBlock' },
  { id: 'https://bsb.mugendaimewtype.com', name: '社区备用节点' },
  { id: 'http://127.0.0.1:8080',           name: '本地自建服务示例' }
];
var sbMenuOpen = false;

function renderSbServerMenu(filterText) {
  var menu = $('menuSbServer');
  if (!menu) return;
  var q = String(filterText || '').trim().toLowerCase();
  var shown = q ? SB_SERVER_PRESETS.filter(function (it) {
    return (it.id + ' ' + it.name).toLowerCase().indexOf(q) >= 0;
  }) : SB_SERVER_PRESETS;
  if (!shown.length) {
    menu.innerHTML = '<div class="combo-empty">无匹配预设，可直接手动输入地址</div>';
    return;
  }
  var cur = val('sponsorBlockServer');
  menu.innerHTML = shown.map(function (it) {
    return '<div class="combo-item' + (it.id === cur ? ' sel' : '') + '" data-id="' + esc(it.id) + '">' +
      '<span class="id">' + esc(it.id) + '</span>' +
      '<span class="nm">' + esc(it.name) + '</span>' +
      '</div>';
  }).join('');
}

function openSbServerMenu(filterText) {
  closeMenus();
  var menu = $('menuSbServer');
  if (!menu) return;
  renderSbServerMenu(filterText);
  menu.classList.add('open');
  menu.scrollTop = 0;
  sbMenuOpen = true;
}

function selectSbServer(url) {
  var input = $('sponsorBlockServer');
  if (input) input.value = url;
  closeMenus();
}

function moveSbMenuActive(delta) {
  var menu = $('menuSbServer');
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

function bindSbServerCombo() {
  var input = $('sponsorBlockServer');
  var menu = $('menuSbServer');
  var arrow = $('sbServerBtn');

  if (arrow) {
    arrow.addEventListener('mousedown', function (e) {
      e.preventDefault();
      if (sbMenuOpen) closeMenus();
      else openSbServerMenu('');
    });
  }

  if (input) {
    input.addEventListener('input', function () {
      var q = input.value.trim().toLowerCase();
      if (!q) { openSbServerMenu(''); return; }
      var hit = SB_SERVER_PRESETS.some(function (it) {
        return (it.id + ' ' + it.name).toLowerCase().indexOf(q) >= 0;
      });
      if (hit) openSbServerMenu(input.value);
      else closeMenus();
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeMenus(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!sbMenuOpen) { openSbServerMenu(''); return; }
        moveSbMenuActive(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.key === 'Enter' && sbMenuOpen && menu) {
        var pick = menu.querySelector('.combo-item.active') || menu.querySelector('.combo-item');
        if (pick) { e.preventDefault(); selectSbServer(pick.dataset.id); }
      }
    });
    input.addEventListener('blur', function () { setTimeout(closeMenus, 130); });
  }

  if (menu) {
    menu.addEventListener('mousedown', function (e) {
      var item = e.target.closest('.combo-item');
      if (!item) return;
      e.preventDefault();
      selectSbServer(item.dataset.id);
    });
  }
}

function closeMenus() {
  Object.keys(PROVIDERS).forEach(function (p) {
    var m = $(PROVIDERS[p].menuId);
    if (m) m.classList.remove('open');
  });
  var sbMenu = $('menuSbServer');
  if (sbMenu) sbMenu.classList.remove('open');
  menuOpen = null;
  sbMenuOpen = false;
}

function selectModel(p, id) {
  var input = $(PROVIDERS[p].inputId);
  if (input) input.value = id;
  closeMenus();
}

function moveMenuActive(p, delta) {
  var menu = $(PROVIDERS[p].menuId);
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
  var input = $(cfg.inputId);
  var menu = $(cfg.menuId);
  var arrow = document.querySelector('.combo-btn[data-provider="' + p + '"]');
  var refresh = $(cfg.btnId);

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
  var el = $(PROVIDERS[p].hintId);
  if (!el) return;
  el.textContent = text;
  el.className = 'hint' + (cls ? ' ' + cls : '');
}

function resetHint(p) { setHint(p, PROVIDERS[p].baseHint); }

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
        if (chrome.runtime && chrome.runtime.lastError) {}
      });
    }, 60);
  });
}

async function refreshModels(p, silent) {
  var cfg = PROVIDERS[p];
  var btn = $(cfg.btnId);
  if (btn) { btn.disabled = true; btn.textContent = '…'; }

  try {
    var items = await fetchModels(p);
    setModelItems(p, items);
    saveModelCache(p, items);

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

// ── Prompt 两版独立切换 ────────────────────────────────
function resolvePrompt(raw, fallback) {
  var s = String(raw || '').trim();
  return s || fallback;
}

function syncPromptUI(mode, saveCurrentFirst) {
  var elPrompt = $('llmPrompt');
  var elHint = $('promptHint');
  if (saveCurrentFirst && elPrompt) {
    promptDrafts[currentPromptMode] = elPrompt.value;
  }
  currentPromptMode = mode === 'danmaku' ? 'danmaku' : 'subtitle';
  if (elPrompt) elPrompt.value = promptDrafts[currentPromptMode];

  document.querySelectorAll('#promptTabs .ftab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.pm === currentPromptMode);
  });

  if (elHint) {
    elHint.innerHTML = currentPromptMode === 'danmaku'
      ? '当前编辑「弹幕兜底版」提示词（开启弹幕兜底时使用，兼容字幕、ASR 与弹幕时间轴）。必须要求返回含 <code>has_ad</code> / <code>start_time</code> / <code>end_time</code> 的合法 JSON。'
      : '当前编辑「纯字幕 / ASR 版」提示词（未开启弹幕兜底时使用，不含弹幕说明更省 token）。必须要求返回含 <code>has_ad</code> / <code>start_time</code> / <code>end_time</code> 的合法 JSON。';
  }
}

// ── 读取 / 应用表单配置 ────────────────────────────────
function applyConfigToForm(data) {
  var get = function (k) { return (data[k] !== undefined && data[k] !== null) ? data[k] : DEFAULTS[k]; };

  $('workflowEnabled').checked      = get('workflowEnabled') === true;
  $('autoSkip').checked             = get('autoSkip') === true;
  $('llmEnabled').checked           = get('llmEnabled') !== false;
  $('playIntentDelaySec').value     = Math.max(0, Math.min(120, parseInt(get('playIntentDelaySec'), 10) || 0));
  $('skipShortVideo').checked       = get('skipShortVideo') === true;
  $('shortVideoMaxSec').value       = Math.max(10, Math.min(3600, parseInt(get('shortVideoMaxSec'), 10) || 90));
  $('sponsorBlockEnabled').checked  = get('sponsorBlockEnabled') === true;
  $('sponsorBlockServer').value     = String(get('sponsorBlockServer') || '');
  $('pinnedCommentEnabled').checked = get('pinnedCommentEnabled') !== false;
  $('danmakuFallback').checked      = get('danmakuFallback') === true;
  setSampleSize(get('danmakuSampleSize'));

  $('asrEnabled').checked           = (get('llmEnabled') !== false) && (get('asrEnabled') === true);
  $('asrPrecheckEnabled').checked   = get('asrPrecheckEnabled') !== false;
  $('asrMaxDurationMin').value      = Math.max(0, Math.min(300, parseInt(get('asrMaxDurationMin'), 10) || 0));
  $('asrLanguage').value            = String(get('asrLanguage'));
  $('asrLocalEndpoint').value       = get('asrLocalEndpoint');
  $('asrLocalApiKey').value         = get('asrLocalApiKey');
  $('asrLocalModel').value          = get('asrLocalModel');
  $('asrGroqApiKey').value          = get('asrGroqApiKey');
  $('asrGroqModel').value           = get('asrGroqModel') || DEFAULTS.asrGroqModel;
  $('asrCustomEndpoint').value      = get('asrCustomEndpoint');
  $('asrCustomApiKey').value        = get('asrCustomApiKey');
  $('asrCustomModel').value         = get('asrCustomModel');
  setAsrProvider(get('asrProvider'));

  $('llmApiKey').value              = get('llmApiKey');
  $('qwenApiKey').value             = get('qwenApiKey');
  $('doubaoApiKey').value           = get('doubaoApiKey');
  $('doubaoEndpoint').value         = get('doubaoEndpoint');
  $('customEndpoint').value         = get('customEndpoint');
  $('customApiKey').value           = get('customApiKey');
  $('modelDeepseek').value          = get('llmModel');
  $('modelQwen').value              = get('qwenTextModel');
  $('modelDoubao').value            = get('doubaoModel');
  $('modelCustom').value            = get('customModel');
  $('thinkingEnabled').checked      = get('thinkingEnabled') === true;
  setLogLevelUI(get('logLevel'));

  promptDrafts.subtitle = resolvePrompt(data.llmPromptSubtitle, DEFAULT_PROMPT_SUBTITLE);
  promptDrafts.danmaku  = resolvePrompt(data.llmPromptDanmaku,  DEFAULT_PROMPT_DANMAKU);
  syncPromptUI(get('danmakuFallback') === true ? 'danmaku' : 'subtitle', false);

  setCustomFormat(get('customApiFormat'));
  setProvider(get('llmProvider'));
  syncWorkflowSubUI();
}

var SB_SKIP_COUNT_KEY   = 'bsk_sb_skip_count';
var SB_SUBMIT_COUNT_KEY = 'bsk_sb_submit_count';

function renderSponsorSkipCount(count) {
  var el = $('sbSkipCount');
  if (el) el.textContent = String(Math.max(0, parseInt(count, 10) || 0));
}

function renderSponsorSubmitCount(count) {
  var el = $('sbSubmitCount');
  if (el) el.textContent = String(Math.max(0, parseInt(count, 10) || 0));
}

function loadSponsorStats() {
  chrome.storage.local.get([SB_SKIP_COUNT_KEY, SB_SUBMIT_COUNT_KEY], function (res) {
    if (chrome.runtime && chrome.runtime.lastError) return;
    renderSponsorSkipCount(res && res[SB_SKIP_COUNT_KEY]);
    renderSponsorSubmitCount(res && res[SB_SUBMIT_COUNT_KEY]);
  });
}

function resetSponsorSkipCount() {
  var obj = {};
  obj[SB_SKIP_COUNT_KEY] = 0;
  chrome.storage.local.set(obj, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ 清零失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      renderSponsorSkipCount(0);
      toast('SponsorBlock 有效跳过计数已清零', 'info');
    }
  });
}

function resetSponsorSubmitCount() {
  var obj = {};
  obj[SB_SUBMIT_COUNT_KEY] = 0;
  chrome.storage.local.set(obj, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ 清零失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      renderSponsorSubmitCount(0);
      toast('SponsorBlock 提交次数计数已清零', 'info');
    }
  });
}

function loadConfig() {
  chrome.storage.sync.get(Object.keys(DEFAULTS), function (data) {
    data = (!chrome.runtime.lastError && data) || {};
    applyConfigToForm(data);
    initModelLists();
  });
  loadSponsorStats();
  loadAdCacheInfo();
}

// ── 保存 ──────────────────────────────────────────────
function saveConfig() {
  var customEp = val('customEndpoint');
  var doubaoEpRaw = val('doubaoEndpoint');
  var asrLocalEp = val('asrLocalEndpoint');
  var asrCustomEp = val('asrCustomEndpoint');
  var sbEnabled = checked('sponsorBlockEnabled');
  var sbServer = val('sponsorBlockServer');

  if (sbEnabled && !sbServer) {
    toast('开启 SponsorBlock 时请填写兼容服务端地址', 'error');
    return;
  }
  if (sbServer && !isValidHttpUrl(sbServer)) {
    toast('SponsorBlock 服务端地址必须以 http:// 或 https:// 开头', 'error');
    return;
  }
  if (customEp && !isValidHttpUrl(customEp)) {
    toast('自定义 LLM Endpoint 必须以 http:// 或 https:// 开头', 'error');
    return;
  }
  if (doubaoEpRaw && !isValidHttpUrl(doubaoEpRaw)) {
    toast('火山引擎 API Endpoint 必须以 http:// 或 https:// 开头', 'error');
    return;
  }
  if (asrLocalEp && !isValidHttpUrl(asrLocalEp)) {
    toast('本地 ASR 地址必须以 http:// 或 https:// 开头', 'error');
    return;
  }
  if (asrCustomEp && !isValidHttpUrl(asrCustomEp)) {
    toast('自定义云端 ASR 地址必须以 http:// 或 https:// 开头', 'error');
    return;
  }

  var intentRaw = parseInt(val('playIntentDelaySec'), 10);
  var playIntentDelaySec = isFinite(intentRaw) ? Math.max(0, Math.min(120, intentRaw)) : DEFAULTS.playIntentDelaySec;
  var shortRaw = parseInt(val('shortVideoMaxSec'), 10);
  var shortVideoMaxSec = isFinite(shortRaw) ? Math.max(10, Math.min(3600, shortRaw)) : DEFAULTS.shortVideoMaxSec;
  var asrMaxRaw = parseInt(val('asrMaxDurationMin'), 10);
  var asrMaxDurationMin = isFinite(asrMaxRaw) ? Math.max(0, Math.min(300, asrMaxRaw)) : DEFAULTS.asrMaxDurationMin;

  $('playIntentDelaySec').value = playIntentDelaySec;
  $('shortVideoMaxSec').value = shortVideoMaxSec;
  $('asrMaxDurationMin').value = asrMaxDurationMin;

  var elPrompt = $('llmPrompt');
  if (elPrompt) promptDrafts[currentPromptMode] = elPrompt.value;

  var llmOn = checked('llmEnabled');
  var asrOn = llmOn ? checked('asrEnabled') : false;

  var config = {
    workflowEnabled:      checked('workflowEnabled'),
    autoSkip:             checked('autoSkip'),
    llmEnabled:           llmOn,
    playIntentDelaySec:   playIntentDelaySec,
    skipShortVideo:       checked('skipShortVideo'),
    shortVideoMaxSec:     shortVideoMaxSec,
    sponsorBlockEnabled:  sbEnabled,
    sponsorBlockServer:   sbServer,
    pinnedCommentEnabled: checked('pinnedCommentEnabled'),
    danmakuFallback:      checked('danmakuFallback'),
    danmakuSampleSize:    Math.max(3, Math.min(15, parseInt(val('danmakuSampleSize'), 10) || 3)),

    asrEnabled:           asrOn,
    asrProvider:          val('asrProvider') || 'local',
    asrPrecheckEnabled:   checked('asrPrecheckEnabled'),
    asrMaxDurationMin:    asrMaxDurationMin,
    asrLanguage:          val('asrLanguage'),
    asrLocalEndpoint:     asrLocalEp || DEFAULTS.asrLocalEndpoint,
    asrLocalApiKey:       val('asrLocalApiKey'),
    asrLocalModel:        val('asrLocalModel'),
    asrGroqApiKey:        val('asrGroqApiKey'),
    asrGroqModel:         val('asrGroqModel') || DEFAULTS.asrGroqModel,
    asrCustomEndpoint:    asrCustomEp,
    asrCustomApiKey:      val('asrCustomApiKey'),
    asrCustomModel:       val('asrCustomModel') || DEFAULTS.asrCustomModel,

    thinkingEnabled:      checked('thinkingEnabled'),
    logLevel:             val('logLevel') || DEFAULTS.logLevel,
    llmProvider:          val('llmProvider') || 'deepseek',
    llmApiKey:            val('llmApiKey'),
    llmModel:             val('modelDeepseek') || DEFAULTS.llmModel,
    qwenApiKey:           val('qwenApiKey'),
    qwenTextModel:        val('modelQwen') || DEFAULTS.qwenTextModel,
    doubaoApiKey:         val('doubaoApiKey'),
    doubaoModel:          val('modelDoubao') || DEFAULTS.doubaoModel,
    doubaoEndpoint:       doubaoEpRaw || DEFAULTS.doubaoEndpoint,
    customApiFormat:      val('customApiFormat') === 'anthropic' ? 'anthropic' : 'openai',
    customEndpoint:       customEp,
    customApiKey:         val('customApiKey'),
    customModel:          val('modelCustom'),
    llmPromptSubtitle:    String(promptDrafts.subtitle || '').trim() || DEFAULT_PROMPT_SUBTITLE,
    llmPromptDanmaku:     String(promptDrafts.danmaku  || '').trim() || DEFAULT_PROMPT_DANMAKU
  };

  syncWorkflowSubUI();

  chrome.storage.sync.set(config, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ 保存失败: ' + chrome.runtime.lastError.message, 'error');
    } else if (config.workflowEnabled && !llmOn && !sbEnabled) {
      toast('✅ 设置已保存（注意：LLM 与 SponsorBlock 均已关闭）', 'info');
    } else {
      toast('✅ 设置已保存', 'success');
    }
  });
}

// ── 重置 ──────────────────────────────────────────────
function resetConfig() {
  if (!confirm('确定恢复默认设置？所有 API Key 将被清空。')) return;
  applyConfigToForm(DEFAULTS);
  Object.keys(PROVIDERS).forEach(function (p) {
    setModelItems(p, fallbackItems(p));
    resetHint(p);
  });
  chrome.storage.sync.set(DEFAULTS, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ 重置失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      toast('已恢复默认设置', 'info');
    }
  });
}

// ── LLM 连通性测试 ────────────────────────────────────
async function runTest() {
  var provider = val('llmProvider') || 'deepseek';
  var apiKey, endpoint, model, apiFormat = 'openai';
  if (provider === 'deepseek') {
    apiKey = val('llmApiKey');
    endpoint = 'https://api.deepseek.com/chat/completions';
    model = val('modelDeepseek') || DEFAULTS.llmModel;
  } else if (provider === 'qwen') {
    apiKey = val('qwenApiKey');
    endpoint = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
    model = val('modelQwen') || DEFAULTS.qwenTextModel;
  } else if (provider === 'doubao') {
    apiKey = val('doubaoApiKey');
    endpoint = normalizeEndpoint(val('doubaoEndpoint') || DEFAULTS.doubaoEndpoint, 'openai');
    model = val('modelDoubao') || DEFAULTS.doubaoModel;
  } else {
    apiFormat = val('customApiFormat') === 'anthropic' ? 'anthropic' : 'openai';
    endpoint = normalizeEndpoint(val('customEndpoint'), apiFormat);
    apiKey = val('customApiKey');
    model = val('modelCustom');
  }

  var resultEl = $('testResult');
  var btn = $('testBtn');

  if (provider === 'custom') {
    if (!val('customEndpoint')) { toast('请先填写 API Endpoint', 'error'); return; }
    if (!endpoint) { toast('API Endpoint 必须以 http:// 或 https:// 开头', 'error'); return; }
    if (!model)    { toast('请先填写模型名', 'error'); return; }
  } else {
    if (provider === 'doubao' && !endpoint) { toast('火山引擎 API Endpoint 格式无效', 'error'); return; }
    if (!apiKey) { toast('请先填写 API Key', 'error'); return; }
  }

  btn.textContent = '测试中...';
  btn.disabled = true;
  resultEl.style.display = 'none';

  var thinking = checked('thinkingEnabled');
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

  var t0 = Date.now();
  try {
    var res = await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(payload)
    }, 30000);
    var rawText = await res.text();
    var data;
    try { data = JSON.parse(rawText); } catch (e) {
      throw new Error('HTTP ' + res.status + ' 响应非 JSON\n原始响应: ' + rawText.slice(0, 600));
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
    resultEl.textContent = '✅ 连接成功（' + (Date.now() - t0) + 'ms）\n地址: ' + endpoint + '\n回复: ' + reply + '\nToken: ' + JSON.stringify(data.usage);
    resultEl.className = 'test-out ok';
    resultEl.style.display = 'block';
    toast('LLM 连接正常 ✅', 'success');
  } catch (e) {
    resultEl.textContent = '❌ 失败\n' + e.message;
    resultEl.className = 'test-out err';
    resultEl.style.display = 'block';
    toast('LLM 连接失败，请检查配置', 'error');
  } finally {
    btn.textContent = '🔌 发送测试请求';
    btn.disabled = false;
  }
}

// ── ASR 连通性测试（本地生成 0.6s 16kHz 单声道 WAV）────
function buildTestWavBlob(durationSec) {
  var sampleRate = 16000;
  var numSamples = Math.max(1600, Math.floor(sampleRate * (durationSec || 0.6)));
  var dataBytes = numSamples * 2;
  var buf = new ArrayBuffer(44 + dataBytes);
  var view = new DataView(buf);
  var writeStr = function (off, s) {
    for (var i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);          // PCM
  view.setUint16(22, 1, true);          // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  // 写入极低电平柔和正弦波（避免部分 VAD/服务端拒绝全零静音）
  for (var i = 0; i < numSamples; i++) {
    var sample = Math.round(Math.sin(2 * Math.PI * 440 * i / sampleRate) * 600);
    view.setInt16(44 + i * 2, sample, true);
  }
  return new Blob([buf], { type: 'audio/wav' });
}

async function runAsrTest() {
  var ap = val('asrProvider') || 'local';
  var endpoint, apiKey, model;
  if (ap === 'groq') {
    endpoint = 'https://api.groq.com/openai/v1/audio/transcriptions';
    apiKey = val('asrGroqApiKey');
    model = val('asrGroqModel') || DEFAULTS.asrGroqModel;
    if (!apiKey) { toast('请先填写 Groq API Key', 'error'); return; }
  } else if (ap === 'custom') {
    endpoint = normalizeAsrEndpoint(val('asrCustomEndpoint'));
    apiKey = val('asrCustomApiKey');
    model = val('asrCustomModel');
    if (!val('asrCustomEndpoint')) { toast('请先填写自定义 ASR Endpoint', 'error'); return; }
    if (!endpoint) { toast('ASR Endpoint 必须以 http:// 或 https:// 开头', 'error'); return; }
  } else {
    endpoint = normalizeAsrEndpoint(val('asrLocalEndpoint') || DEFAULTS.asrLocalEndpoint);
    apiKey = val('asrLocalApiKey');
    model = val('asrLocalModel');
    if (!endpoint) { toast('本地 ASR 地址格式无效', 'error'); return; }
  }

  var btn = $('testAsrBtn');
  var resultEl = $('asrTestResult');
  btn.textContent = '测试中...';
  btn.disabled = true;
  resultEl.style.display = 'none';

  var wavBlob = buildTestWavBlob(0.6);
  var headers = {};
  if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;

  var buildForm = function (withGranularity) {
    var fd = new FormData();
    fd.append('file', wavBlob, 'test.wav');
    if (model) fd.append('model', model);
    fd.append('response_format', 'verbose_json');
    var lang = val('asrLanguage');
    if (lang) fd.append('language', lang);
    if (withGranularity) fd.append('timestamp_granularities[]', 'segment');
    return fd;
  };

  var t0 = Date.now();
  try {
    var res = await fetchWithTimeout(endpoint, { method: 'POST', headers: headers, body: buildForm(true) }, 30000);
    var rawText = await res.text();
    if (!res.ok && (res.status === 400 || res.status === 422) && /timestamp_granularit/i.test(rawText)) {
      res = await fetchWithTimeout(endpoint, { method: 'POST', headers: headers, body: buildForm(false) }, 30000);
      rawText = await res.text();
    }
    if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + rawText.slice(0, 400));

    var formatHint = '文本/SRT';
    try {
      var parsed = JSON.parse(rawText);
      if (Array.isArray(parsed.segments) || Array.isArray(parsed.words) || Array.isArray(parsed.body) || Array.isArray(parsed.utterances) || Array.isArray(parsed)) {
        formatHint = '✅ 包含时间戳字段（支持精确定位）';
      } else if (typeof parsed.text === 'string') {
        formatHint = '⚠️ 仅返回纯文本字段（无 segments/words，正式视频请确认服务端支持 verbose_json 时间戳）';
      } else {
        formatHint = 'JSON 响应';
      }
    } catch (e) {
      if (rawText.indexOf('-->') >= 0) formatHint = '✅ SRT/VTT 时间轴格式';
    }

    resultEl.textContent = '✅ ASR 连接成功（' + (Date.now() - t0) + 'ms）\n地址: ' + endpoint + '\n格式检测: ' + formatHint + '\n原始响应: ' + rawText.slice(0, 350);
    resultEl.className = 'test-out ok';
    resultEl.style.display = 'block';
    toast('ASR 接口连通 ✅', 'success');
  } catch (e) {
    resultEl.textContent = '❌ ASR 测试失败\n地址: ' + endpoint + '\n错误: ' + e.message;
    resultEl.className = 'test-out err';
    resultEl.style.display = 'block';
    toast('ASR 连接失败，请检查地址或服务状态', 'error');
  } finally {
    btn.textContent = '🎙️ 发送测试音频';
    btn.disabled = false;
  }
}

// ── DOM 就绪与事件绑定 ────────────────────────────────
document.addEventListener('DOMContentLoaded', function () {
  loadConfig();

  // 侧边栏切换
  document.querySelectorAll('#sideNav .nav-btn').forEach(function (btn) {
    btn.addEventListener('click', function () { switchSection(btn.dataset.section); });
  });

  // 播放意图快捷芯片
  document.querySelectorAll('#intentChips .chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      $('playIntentDelaySec').value = chip.dataset.sec;
      syncWorkflowSubUI();
    });
  });

  $('playIntentDelaySec').addEventListener('input', syncWorkflowSubUI);
  $('workflowEnabled').addEventListener('change', updateBadges);
  $('llmEnabled').addEventListener('change', function () {
    syncLlmAsrCoupling(true);
    updateBadges();
  });
  $('asrEnabled').addEventListener('change', updateBadges);
  $('skipShortVideo').addEventListener('change', syncWorkflowSubUI);
  $('sponsorBlockEnabled').addEventListener('change', syncWorkflowSubUI);
  $('danmakuFallback').addEventListener('change', function () {
    syncWorkflowSubUI();
  });
  $('resetSbCountBtn').addEventListener('click', resetSponsorSkipCount);
  $('resetSbSubmitCountBtn').addEventListener('click', resetSponsorSubmitCount);

  // 开发者选项：日志级别切换 & 清理 3 天缓存
  document.querySelectorAll('#logLevelTabs .ftab').forEach(function (t) {
    t.addEventListener('click', function () { setLogLevelUI(t.dataset.lv); });
  });
  $('clearAdCacheBtn').addEventListener('click', clearAdCache);

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, areaName) {
      if (areaName !== 'local' || !changes) return;
      if (changes[SB_SKIP_COUNT_KEY]) renderSponsorSkipCount(changes[SB_SKIP_COUNT_KEY].newValue);
      if (changes[SB_SUBMIT_COUNT_KEY]) renderSponsorSubmitCount(changes[SB_SUBMIT_COUNT_KEY].newValue);
      if (changes[AD_CACHE_KEY]) renderAdCacheInfo(changes[AD_CACHE_KEY].newValue);
    });
  }

  // 弹幕密度滑块
  $('danmakuSampleSize').addEventListener('input', function () {
    var display = $('sampleVal');
    if (display) display.textContent = this.value;
  });

  // ASR Provider 切换
  document.querySelectorAll('#asrTabs .ptab').forEach(function (t) {
    t.addEventListener('click', function () { setAsrProvider(t.dataset.ap); });
  });

  // LLM Provider & 自定义格式切换
  document.querySelectorAll('#llmTabs .ptab').forEach(function (t) {
    t.addEventListener('click', function () { setProvider(t.dataset.p); });
  });
  document.querySelectorAll('#sec-custom .ftab').forEach(function (t) {
    t.addEventListener('click', function () { setCustomFormat(t.dataset.fmt); });
  });

  // Prompt 版本切换 & 重置
  document.querySelectorAll('#promptTabs .ftab').forEach(function (t) {
    t.addEventListener('click', function () { syncPromptUI(t.dataset.pm, true); });
  });
  $('resetPromptBtn').addEventListener('click', function () {
    if (currentPromptMode === 'danmaku') {
      promptDrafts.danmaku = DEFAULT_PROMPT_DANMAKU;
    } else {
      promptDrafts.subtitle = DEFAULT_PROMPT_SUBTITLE;
    }
    syncPromptUI(currentPromptMode, false);
    toast('已恢复当前版本默认提示词（点击保存生效）', 'info');
  });

  Object.keys(PROVIDERS).forEach(bindModelCombo);
  bindSbServerCombo();

  // 点击空白处收起下拉
  document.addEventListener('mousedown', function (e) {
    if (!e.target.closest || !e.target.closest('.combo')) closeMenus();
  });

  $('saveBtn').addEventListener('click', saveConfig);
  $('resetBtn').addEventListener('click', resetConfig);
  $('testBtn').addEventListener('click', runTest);
  $('testAsrBtn').addEventListener('click', runAsrTest);
});
