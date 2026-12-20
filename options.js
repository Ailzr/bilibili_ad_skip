// options.js v12.1 — 侧边栏分标签设置页 + 播放意图/短视频/SponsorBlock/置顶评论/ASR(本地&云端)/图表与费用统计/开发者选项
var _tt = null;

// ── 设置页统一日志控制（与 content.js / background.js / popup.js 共享 logLevel）──
var OPT_LOG_LEVELS = { off: 0, error: 1, info: 2, debug: 3 };
var optCurrentLogLevel = OPT_LOG_LEVELS.info;
function setOptLogLevel(lv) {
  optCurrentLogLevel = Object.prototype.hasOwnProperty.call(OPT_LOG_LEVELS, lv) ? OPT_LOG_LEVELS[lv] : OPT_LOG_LEVELS.info;
}
function optDbg(scope, msg) {
  if (optCurrentLogLevel < OPT_LOG_LEVELS.debug) return;
  console.log('[B站跳广告][OPT][DEBUG][' + scope + '] ' + msg);
}
function optLog(scope, msg) {
  if (optCurrentLogLevel < OPT_LOG_LEVELS.info) return;
  console.log('[B站跳广告][OPT][INFO][' + scope + '] ' + msg);
}
function optWarn(scope, msg) {
  if (optCurrentLogLevel < OPT_LOG_LEVELS.error) return;
  console.warn('[B站跳广告][OPT][WARN][' + scope + '] ' + msg);
}
function optErr(scope, msg) {
  if (optCurrentLogLevel < OPT_LOG_LEVELS.error) return;
  console.error('[B站跳广告][OPT][ERROR][' + scope + '] ' + msg);
}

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
  dailyCostLimitRmb:    -1,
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
  asrFreeOnly:          false,
  asrDailyFreeMin:      120,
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

// ── LLM 与 ASR 费用统计、单价管理与单日额度监控（依赖 stats_shared.js，最久保留 30 天）──
var BSK              = window.BSKStats;
var LLM_STATS_KEY    = BSK.LLM_STATS_KEY;
var LLM_PRICING_KEY  = BSK.LLM_PRICING_KEY;
var ASR_STATS_KEY    = BSK.ASR_STATS_KEY;
var ASR_PRICING_KEY  = BSK.ASR_PRICING_KEY;
var PROVIDER_LABELS  = BSK.LLM_PROVIDER_LABELS;
var ASR_PROV_LABELS  = BSK.ASR_PROVIDER_LABELS;

var llmStatsStore    = { version: 1, days: {} };
var llmCustomPricing = {};
var asrStatsStore    = { version: 1, days: {} };
var asrCustomPricing = {};
var statsRangeDays        = 7;
var statsChartMode        = 'cost_skips';
var llmBarMetric          = 'cost';
var lastTrendSeries       = null;
var statsDailyType        = 'llm';
var statsDailyFilter      = '';
var priceEditorType       = 'llm';
var priceEditorManualOpen = null;
var _lastAutoFilledKey    = '';

function getCloudAsrFreeMin() {
  return BSK.normalizeAsrDailyFreeMin(val('asrDailyFreeMin'), DEFAULTS.asrDailyFreeMin);
}

function aggregateLlmStats(store, rangeDays, customPricing, baseDate) {
  var daysNum = (rangeDays === 15 || rangeDays === 30) ? rangeDays : 7;
  var endKey = BSK.getLocalDateKey(baseDate);
  var startKey = BSK.getDateKeyDaysAgo(daysNum - 1, baseDate);
  var daysMap = (store && store.days) || {};

  var byModel = {};
  var dailyRows = [];
  var activeDaySet = {};

  Object.keys(daysMap).forEach(function (dk) {
    if (dk < startKey || dk > endKey) return;
    var dayBucket = daysMap[dk];
    if (!dayBucket || typeof dayBucket !== 'object') return;

    Object.keys(dayBucket).forEach(function (mk) {
      var it = dayBucket[mk];
      if (!it) return;
      activeDaySet[dk] = true;

      var price = BSK.resolveLlmPrice(it.provider, it.model, it.isLocal, customPricing);
      var cost = BSK.calcLlmCost(it, price);
      dailyRows.push({
        dateKey: dk,
        modelKey: mk,
        provider: it.provider,
        model: it.model,
        isLocal: !!it.isLocal,
        calls: it.calls,
        skips: it.skips,
        inputTokens: it.inputTokens,
        cachedTokens: it.cachedTokens,
        outputTokens: it.outputTokens,
        estimatedCalls: it.estimatedCalls || 0,
        price: price,
        cost: cost
      });

      if (!byModel[mk]) {
        byModel[mk] = {
          modelKey: mk,
          provider: it.provider,
          model: it.model,
          isLocal: !!it.isLocal,
          calls: 0,
          skips: 0,
          inputTokens: 0,
          cachedTokens: 0,
          outputTokens: 0,
          estimatedCalls: 0
        };
      }
      var acc = byModel[mk];
      acc.calls += it.calls;
      acc.skips += it.skips;
      acc.inputTokens += it.inputTokens;
      acc.cachedTokens += it.cachedTokens;
      acc.outputTokens += it.outputTokens;
      acc.estimatedCalls += (it.estimatedCalls || 0);
      if (it.isLocal) acc.isLocal = true;
    });
  });

  var modelRows = Object.keys(byModel).map(function (mk) {
    var row = byModel[mk];
    row.price = BSK.resolveLlmPrice(row.provider, row.model, row.isLocal, customPricing);
    row.cost = BSK.calcLlmCost(row, row.price);
    row.costPerSkip = (row.cost !== null && row.skips > 0) ? (row.cost / row.skips) : null;
    return row;
  });

  modelRows.sort(function (a, b) {
    var ca = a.cost === null ? -1 : a.cost;
    var cb = b.cost === null ? -1 : b.cost;
    if (cb !== ca) return cb - ca;
    if (b.skips !== a.skips) return b.skips - a.skips;
    if (b.calls !== a.calls) return b.calls - a.calls;
    return String(a.model).localeCompare(String(b.model));
  });

  dailyRows.sort(function (a, b) {
    if (b.dateKey !== a.dateKey) return b.dateKey > a.dateKey ? 1 : -1;
    var ca = a.cost === null ? -1 : a.cost;
    var cb = b.cost === null ? -1 : b.cost;
    if (cb !== ca) return cb - ca;
    return b.calls - a.calls;
  });

  var totals = {
    rangeDays: daysNum,
    startKey: startKey,
    endKey: endKey,
    activeDaySet: activeDaySet,
    activeDays: Object.keys(activeDaySet).length,
    skips: 0,
    calls: 0,
    inputTokens: 0,
    cachedTokens: 0,
    outputTokens: 0,
    estimatedCalls: 0,
    totalCost: 0,
    knownCostModels: 0,
    unpricedModels: 0,
    dailyAvg: 0,
    activeDailyAvg: 0,
    costPerSkip: null
  };

  modelRows.forEach(function (r) {
    totals.skips += r.skips;
    totals.calls += r.calls;
    totals.inputTokens += r.inputTokens;
    totals.cachedTokens += r.cachedTokens;
    totals.outputTokens += r.outputTokens;
    totals.estimatedCalls += r.estimatedCalls;
    if (r.cost === null) {
      totals.unpricedModels++;
    } else {
      totals.knownCostModels++;
      totals.totalCost += r.cost;
    }
  });

  totals.dailyAvg = totals.totalCost / daysNum;
  totals.activeDailyAvg = totals.activeDays > 0 ? (totals.totalCost / totals.activeDays) : 0;
  totals.costPerSkip = (totals.skips > 0 && totals.unpricedModels === 0)
    ? (totals.totalCost / totals.skips)
    : null;

  return { modelRows: modelRows, dailyRows: dailyRows, totals: totals };
}

function aggregateAsrStats(store, rangeDays, customPricing, cloudFreeMin, baseDate) {
  if (cloudFreeMin instanceof Date) {
    baseDate = cloudFreeMin;
    cloudFreeMin = undefined;
  }
  var daysNum = (rangeDays === 15 || rangeDays === 30) ? rangeDays : 7;
  var endKey = BSK.getLocalDateKey(baseDate);
  var startKey = BSK.getDateKeyDaysAgo(daysNum - 1, baseDate);
  var daysMap = (store && store.days) || {};

  var byModel = {};
  var dailyRows = [];
  var activeDaySet = {};

  Object.keys(daysMap).forEach(function (dk) {
    if (dk < startKey || dk > endKey) return;
    var dayBucket = BSK.resolveAsrDayEntries(daysMap[dk], cloudFreeMin);

    Object.keys(dayBucket).forEach(function (mk) {
      var it = dayBucket[mk];
      if (!it) return;
      activeDaySet[dk] = true;

      var price = BSK.resolveAsrPrice(it.provider, it.model, it.isLocal, customPricing);
      var cost = BSK.calcAsrCost(it, price);
      dailyRows.push({
        dateKey: dk,
        modelKey: mk,
        provider: it.provider,
        model: it.model,
        isLocal: !!it.isLocal || it.provider === 'local',
        calls: it.calls,
        totalSec: it.totalSec,
        freeSec: it.freeSec,
        paidSec: it.paidSec,
        bytes: it.bytes || 0,
        price: price,
        cost: cost
      });

      if (!byModel[mk]) {
        byModel[mk] = {
          modelKey: mk,
          provider: it.provider,
          model: it.model,
          isLocal: !!it.isLocal || it.provider === 'local',
          calls: 0,
          totalSec: 0,
          freeSec: 0,
          paidSec: 0,
          bytes: 0
        };
      }
      var acc = byModel[mk];
      acc.calls += it.calls;
      acc.totalSec += it.totalSec;
      acc.freeSec += it.freeSec;
      acc.paidSec += it.paidSec;
      acc.bytes += (it.bytes || 0);
      if (it.isLocal || it.provider === 'local') acc.isLocal = true;
    });
  });

  var modelRows = Object.keys(byModel).map(function (mk) {
    var row = byModel[mk];
    row.price = BSK.resolveAsrPrice(row.provider, row.model, row.isLocal, customPricing);
    row.cost = BSK.calcAsrCost(row, row.price);
    return row;
  });

  modelRows.sort(function (a, b) {
    var ca = a.cost === null ? -1 : a.cost;
    var cb = b.cost === null ? -1 : b.cost;
    if (cb !== ca) return cb - ca;
    if (b.totalSec !== a.totalSec) return b.totalSec - a.totalSec;
    if (b.calls !== a.calls) return b.calls - a.calls;
    return String(a.model).localeCompare(String(b.model));
  });

  dailyRows.sort(function (a, b) {
    if (b.dateKey !== a.dateKey) return b.dateKey > a.dateKey ? 1 : -1;
    var ca = a.cost === null ? -1 : a.cost;
    var cb = b.cost === null ? -1 : b.cost;
    if (cb !== ca) return cb - ca;
    return b.totalSec - a.totalSec;
  });

  var totals = {
    rangeDays: daysNum,
    startKey: startKey,
    endKey: endKey,
    activeDaySet: activeDaySet,
    activeDays: Object.keys(activeDaySet).length,
    calls: 0,
    totalSec: 0,
    freeSec: 0,
    paidSec: 0,
    bytes: 0,
    totalCost: 0,
    knownCostModels: 0,
    unpricedModels: 0
  };

  modelRows.forEach(function (r) {
    totals.calls += r.calls;
    totals.totalSec += r.totalSec;
    totals.freeSec += r.freeSec;
    totals.paidSec += r.paidSec;
    totals.bytes += r.bytes;
    if (r.cost === null) {
      totals.unpricedModels++;
    } else {
      totals.knownCostModels++;
      totals.totalCost += r.cost;
    }
  });

  return { modelRows: modelRows, dailyRows: dailyRows, totals: totals };
}

function formatTokens(n) {
  n = Math.max(0, Math.round(Number(n) || 0));
  if (n < 1000) return String(n);
  if (n < 1000000) return (n / 1000).toFixed(n >= 100000 ? 0 : 1) + 'K';
  return (n / 1000000).toFixed(2) + 'M';
}

function formatDurationSec(sec) {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  if (sec === 0) return '0 分钟';
  if (sec < 60) return sec + ' 秒';
  if (sec < 3600) return (sec / 60).toFixed(1) + ' 分钟';
  return (sec / 3600).toFixed(2) + ' 小时';
}

function formatRmb(val) {
  if (val === null || val === undefined || !isFinite(val)) return '未定价';
  if (val <= 0) return '¥0.00';
  if (val < 1) return '¥' + val.toFixed(4);
  return '¥' + val.toFixed(2);
}

function formatUnitPrice(n) {
  if (n === null || n === undefined || !isFinite(n)) return '—';
  if (n === 0) return '0';
  var s = n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  var dot = s.indexOf('.');
  if (dot < 0) return s + '.00';
  if (s.length - dot - 1 < 2) return s + '0';
  return s;
}

function renderPriceBadge(price) {
  if (!price || !price.known) return '<span class="tag warn">未定价</span>';
  if (price.source === 'custom') return '<span class="tag ac">自定义单价</span>';
  if (price.source === 'local') return '<span class="tag grn">本地免费</span>';
  return '<span class="tag grn">自动参考价</span>';
}

function renderCustomPriceTags() {
  var lKeys = Object.keys(llmCustomPricing || {});
  var aKeys = Object.keys(asrCustomPricing || {});
  var strip = $('customOverrideStrip');
  if (strip) strip.style.display = (lKeys.length || aKeys.length) ? 'block' : 'none';

  var wrap = $('customPriceList');
  if (wrap) {
    if (!lKeys.length) {
      wrap.innerHTML = '';
      wrap.style.display = 'none';
    } else {
      wrap.style.display = 'flex';
      lKeys.sort();
      wrap.innerHTML = lKeys.map(function (mk) {
        var cp = llmCustomPricing[mk];
        var parts = mk.split('::');
        var prov = PROVIDER_LABELS[parts[0]] || parts[0];
        var model = parts.slice(1).join('::');
        var cacheStr = (cp.cachePerM !== null && cp.cachePerM !== undefined && cp.cachePerM !== '')
          ? (' / 缓 ' + formatUnitPrice(Number(cp.cachePerM)))
          : '';
        return '<span class="price-pill">' +
          '<span class="tag">LLM · ' + esc(prov) + '</span>' +
          '<span class="pm">' + esc(model) + '</span>' +
          '<span>入 ' + esc(formatUnitPrice(Number(cp.inputPerM))) + esc(cacheStr) + ' / 出 ' + esc(formatUnitPrice(Number(cp.outputPerM))) + '</span>' +
          '<button type="button" class="px" data-del-price="' + esc(mk) + '" title="删除手动覆盖，恢复自动识别">×</button>' +
          '</span>';
      }).join('');
    }
  }

  var asrWrap = $('customAsrPriceList');
  if (asrWrap) {
    if (!aKeys.length) {
      asrWrap.innerHTML = '';
      asrWrap.style.display = 'none';
    } else {
      asrWrap.style.display = 'flex';
      aKeys.sort();
      asrWrap.innerHTML = aKeys.map(function (mk) {
        var cp = asrCustomPricing[mk];
        var parts = mk.split('::');
        var prov = ASR_PROV_LABELS[parts[0]] || parts[0];
        var model = parts.slice(1).join('::');
        return '<span class="price-pill">' +
          '<span class="tag">ASR · ' + esc(prov) + '</span>' +
          '<span class="pm">' + esc(model) + '</span>' +
          '<span>¥' + esc(formatUnitPrice(Number(cp.pricePerHour))) + ' / 小时</span>' +
          '<button type="button" class="px" data-del-asr-price="' + esc(mk) + '" title="删除手动覆盖，恢复自动识别">×</button>' +
          '</span>';
      }).join('');
    }
  }
}

// ── 趋势折线图 / 柱状图与分模型对比图（纯 SVG，无外链依赖）──
function buildDailyChartSeries(llmStore, llmPricing, asrStore, asrPricing, rangeDays, cloudFreeMin, baseDate) {
  var daysNum = (rangeDays === 15 || rangeDays === 30) ? rangeDays : 7;
  var llmDaysMap = (llmStore && llmStore.days) || {};
  var asrDaysMap = (asrStore && asrStore.days) || {};
  var days = [];
  var cumCost = 0;
  var totalSkips = 0;
  var totalAsrSec = 0;
  var hasAnyData = false;

  for (var i = daysNum - 1; i >= 0; i--) {
    var dk = BSK.getDateKeyDaysAgo(i, baseDate);
    var llmCost = 0;
    var llmSkips = 0;
    var llmCalls = 0;
    var llmTokens = 0;
    var llmUnpriced = 0;
    var llmDay = llmDaysMap[dk];
    if (llmDay && typeof llmDay === 'object') {
      Object.keys(llmDay).forEach(function (mk) {
        var it = llmDay[mk];
        if (!it) return;
        llmCalls += (it.calls || 0);
        llmSkips += (it.skips || 0);
        llmTokens += (it.inputTokens || 0) + (it.outputTokens || 0);
        var price = BSK.resolveLlmPrice(it.provider, it.model, it.isLocal, llmPricing);
        var c = BSK.calcLlmCost(it, price);
        if (c === null) llmUnpriced++;
        else llmCost += c;
      });
    }

    var asrCost = 0;
    var asrCalls = 0;
    var asrTotalSec = 0;
    var asrFreeSec = 0;
    var asrPaidSec = 0;
    var asrUnpriced = 0;
    var asrDay = BSK.resolveAsrDayEntries(asrDaysMap[dk], cloudFreeMin);
    Object.keys(asrDay).forEach(function (mk) {
      var it = asrDay[mk];
      if (!it) return;
      asrCalls += (it.calls || 0);
      asrTotalSec += (it.totalSec || 0);
      asrFreeSec += (it.freeSec || 0);
      asrPaidSec += (it.paidSec || 0);
      var price = BSK.resolveAsrPrice(it.provider, it.model, it.isLocal, asrPricing);
      var c = BSK.calcAsrCost(it, price);
      if (c === null) asrUnpriced++;
      else asrCost += c;
    });

    var dayCost = llmCost + asrCost;
    cumCost += dayCost;
    totalSkips += llmSkips;
    totalAsrSec += asrTotalSec;
    if (llmCalls > 0 || llmSkips > 0 || asrCalls > 0 || asrTotalSec > 0) hasAnyData = true;

    days.push({
      dateKey: dk,
      shortLabel: dk.slice(5),
      llmCost: llmCost,
      asrCost: asrCost,
      totalCost: dayCost,
      cumCost: cumCost,
      llmSkips: llmSkips,
      llmCalls: llmCalls,
      llmTokens: llmTokens,
      llmUnpriced: llmUnpriced,
      asrCalls: asrCalls,
      asrTotalSec: asrTotalSec,
      asrFreeSec: asrFreeSec,
      asrPaidSec: asrPaidSec,
      asrUnpriced: asrUnpriced
    });
  }

  return {
    days: days,
    startKey: days.length ? days[0].dateKey : BSK.getDateKeyDaysAgo(daysNum - 1, baseDate),
    endKey: days.length ? days[days.length - 1].dateKey : BSK.getLocalDateKey(baseDate),
    totalCost: cumCost,
    totalSkips: totalSkips,
    totalAsrSec: totalAsrSec,
    hasAnyData: hasAnyData
  };
}

function computeNiceAxis(rawMax, tickCount, isInt, minFloor) {
  var cnt = Math.max(2, tickCount || 4);
  var floor = (typeof minFloor === 'number' && minFloor > 0) ? minFloor : (isInt ? cnt : 0.04);
  var maxV = Math.max(0, Number(rawMax) || 0);
  if (maxV <= 0) {
    var defStep = isInt ? Math.max(1, Math.ceil(floor / cnt)) : (floor / cnt);
    var defTicks = [];
    for (var k = 0; k <= cnt; k++) defTicks.push(Math.round(defStep * k * 1e9) / 1e9);
    return { max: defTicks[cnt], step: defStep, ticks: defTicks };
  }
  var rawStep = maxV / cnt;
  var step;
  if (isInt) {
    var magI = Math.pow(10, Math.floor(Math.log10(Math.max(1, rawStep))));
    var normI = rawStep / magI;
    var niceI = normI <= 1 ? 1 : (normI <= 2 ? 2 : (normI <= 5 ? 5 : 10));
    step = Math.max(1, Math.ceil(niceI * magI));
  } else {
    var mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
    var norm = rawStep / mag;
    var mults = [1, 1.5, 2, 2.5, 3, 4, 5, 8, 10];
    var pick = 10;
    for (var i = 0; i < mults.length; i++) {
      if (mults[i] >= norm - 1e-9) { pick = mults[i]; break; }
    }
    step = pick * mag;
  }
  var ticks = [];
  for (var j = 0; j <= cnt; j++) ticks.push(Math.round(step * j * 1e9) / 1e9);
  return { max: ticks[cnt], step: step, ticks: ticks };
}

function formatAxisRmb(v, maxV) {
  if (!v || v <= 0) return '¥0';
  if (maxV < 0.01) return '¥' + v.toFixed(4);
  if (maxV < 0.08) return '¥' + v.toFixed(3);
  if (maxV < 2) return '¥' + v.toFixed(2);
  return '¥' + (v >= 10 ? v.toFixed(0) : v.toFixed(1));
}

function formatAxisMin(v, maxV) {
  if (!v || v <= 0) return '0分';
  if (maxV < 4) return v.toFixed(1) + '分';
  return Math.round(v) + '分';
}

function renderTrendChart(series, dailyLimit, cloudFreeMin) {
  lastTrendSeries = series;
  var wrap = $('trendChartWrap');
  var legEl = $('trendChartLegend');
  var tipEl = $('trendChartTip');
  if (tipEl) tipEl.classList.remove('show');
  if (!wrap) return;

  var mode = statsChartMode;
  if (legEl) {
    if (mode === 'cum_cost') {
      legEl.innerHTML =
        '<span class="leg-item"><span class="leg-sw" style="background:rgba(0,161,214,.55)"></span>当日费用（柱）</span>' +
        '<span class="leg-item"><span class="leg-sw line" style="background:#3fb950"></span>区间累计费用（折线）</span>';
    } else if (mode === 'asr_dur') {
      legEl.innerHTML =
        '<span class="leg-item"><span class="leg-sw" style="background:#3fb950"></span>免费时长（柱）</span>' +
        '<span class="leg-item"><span class="leg-sw" style="background:#d29922"></span>计费时长（柱）</span>' +
        '<span class="leg-item"><span class="leg-sw line" style="background:#00a1d6"></span>转写次数（折线）</span>' +
        (cloudFreeMin > 0 ? '<span class="leg-item"><span class="leg-sw dash" style="border-top-color:#3fb950"></span>免费额度</span>' : '');
    } else {
      legEl.innerHTML =
        '<span class="leg-item"><span class="leg-sw" style="background:#00a1d6"></span>LLM 费用（柱）</span>' +
        '<span class="leg-item"><span class="leg-sw" style="background:#a371f7"></span>ASR 费用（柱）</span>' +
        '<span class="leg-item"><span class="leg-sw line" style="background:#3fb950"></span>LLM 跳过次数（折线）</span>' +
        (dailyLimit >= 0 ? '<span class="leg-item"><span class="leg-sw dash" style="border-top-color:#f85149"></span>单日上限</span>' : '');
    }
  }

  var days = (series && series.days) || [];
  if (!days.length) {
    wrap.innerHTML = '<div class="chart-empty">暂无日期数据</div>';
    return;
  }

  var W = 720;
  var H = 248;
  var pad = { top: 20, right: 50, bottom: 30, left: 58 };
  var plotW = W - pad.left - pad.right;
  var plotH = H - pad.top - pad.bottom;
  var n = days.length;
  var slotW = plotW / n;
  var barW = Math.max(5, Math.min(28, slotW * 0.54));
  var dotR = n <= 15 ? 3.2 : 2.3;
  var labelStride = n <= 7 ? 1 : (n <= 15 ? 2 : 5);

  var leftAxis, rightAxis = null;
  var refLine = null;

  if (mode === 'cum_cost') {
    var maxCum = 0;
    var maxDaily = 0;
    days.forEach(function (d) {
      if (d.cumCost > maxCum) maxCum = d.cumCost;
      if (d.totalCost > maxDaily) maxDaily = d.totalCost;
    });
    leftAxis = computeNiceAxis(Math.max(maxCum, maxDaily), 4, false, 0.04);
  } else if (mode === 'asr_dur') {
    var maxMin = 0;
    var maxAsrCalls = 0;
    days.forEach(function (d) {
      var m = d.asrTotalSec / 60;
      if (m > maxMin) maxMin = m;
      if (d.asrCalls > maxAsrCalls) maxAsrCalls = d.asrCalls;
    });
    var minAxisRaw = maxMin;
    if (cloudFreeMin > 0 && maxMin > 0 && cloudFreeMin <= maxMin * 2.5) {
      minAxisRaw = Math.max(minAxisRaw, cloudFreeMin * 1.05);
    }
    leftAxis = computeNiceAxis(minAxisRaw, 4, false, 20);
    rightAxis = computeNiceAxis(maxAsrCalls, 4, true, 4);
    if (cloudFreeMin > 0 && cloudFreeMin <= leftAxis.max) {
      refLine = { val: cloudFreeMin, color: '#3fb950', label: '免费额度 ' + cloudFreeMin + '分' };
    }
  } else {
    var maxDayCost = 0;
    var maxSkips = 0;
    days.forEach(function (d) {
      if (d.totalCost > maxDayCost) maxDayCost = d.totalCost;
      if (d.llmSkips > maxSkips) maxSkips = d.llmSkips;
    });
    var costAxisRaw = maxDayCost;
    if (dailyLimit > 0 && maxDayCost > 0 && dailyLimit <= maxDayCost * 3) {
      costAxisRaw = Math.max(costAxisRaw, dailyLimit * 1.1);
    }
    leftAxis = computeNiceAxis(costAxisRaw, 4, false, (dailyLimit > 0 && dailyLimit <= 0.5) ? dailyLimit : 0.04);
    rightAxis = computeNiceAxis(maxSkips, 4, true, 4);
    if (dailyLimit >= 0 && dailyLimit <= leftAxis.max) {
      refLine = { val: dailyLimit, color: '#f85149', label: '上限 ' + formatRmb(dailyLimit) };
    }
  }

  var yLeft = function (v) {
    var ratio = leftAxis.max > 0 ? Math.min(1, Math.max(0, v / leftAxis.max)) : 0;
    return pad.top + plotH * (1 - ratio);
  };
  var yRight = function (v) {
    if (!rightAxis) return yLeft(v);
    var ratio = rightAxis.max > 0 ? Math.min(1, Math.max(0, v / rightAxis.max)) : 0;
    return pad.top + plotH * (1 - ratio);
  };

  var parts = [];
  parts.push('<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="每日费用与用量柱状折线趋势图">');
  parts.push('<defs><linearGradient id="bskCumAreaGrad" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0%" stop-color="#3fb950" stop-opacity="0.28"/>' +
    '<stop offset="100%" stop-color="#3fb950" stop-opacity="0.01"/>' +
    '</linearGradient></defs>');

  // 水平网格线与左右 Y 轴刻度
  leftAxis.ticks.forEach(function (tv, idx) {
    var y = yLeft(tv);
    var isBase = idx === 0;
    parts.push('<line x1="' + pad.left + '" y1="' + y.toFixed(1) + '" x2="' + (W - pad.right) + '" y2="' + y.toFixed(1) +
      '" stroke="' + (isBase ? '#30363d' : 'rgba(139,148,158,0.16)') + '" stroke-width="1"' +
      (isBase ? '' : ' stroke-dasharray="3,3"') + '/>');
    var lTxt = mode === 'asr_dur' ? formatAxisMin(tv, leftAxis.max) : formatAxisRmb(tv, leftAxis.max);
    parts.push('<text x="' + (pad.left - 8) + '" y="' + (y + 3.5).toFixed(1) +
      '" text-anchor="end" fill="#8b949e" font-size="10.5" font-family="ui-monospace,Consolas,monospace">' + esc(lTxt) + '</text>');

    if (rightAxis && rightAxis.ticks[idx] !== undefined) {
      var rv = rightAxis.ticks[idx];
      parts.push('<text x="' + (W - pad.right + 8) + '" y="' + (y + 3.5).toFixed(1) +
        '" text-anchor="start" fill="#8b949e" font-size="10.5" font-family="ui-monospace,Consolas,monospace">' + rv + '次</text>');
    }
  });

  // 悬停背景光柱层
  days.forEach(function (d, i) {
    var sx = pad.left + i * slotW;
    parts.push('<rect class="chart-band" data-band-idx="' + i + '" x="' + sx.toFixed(1) + '" y="' + pad.top +
      '" width="' + slotW.toFixed(1) + '" height="' + plotH + '" rx="4"/>');
  });

  // 柱状图
  var baseY = pad.top + plotH;
  days.forEach(function (d, i) {
    var cx = pad.left + (i + 0.5) * slotW;
    var bx = cx - barW / 2;
    if (mode === 'cum_cost') {
      if (d.totalCost > 0) {
        var hDay = Math.max(2, baseY - yLeft(d.totalCost));
        parts.push('<rect x="' + bx.toFixed(1) + '" y="' + (baseY - hDay).toFixed(1) +
          '" width="' + barW.toFixed(1) + '" height="' + hDay.toFixed(1) +
          '" rx="3" fill="rgba(0,161,214,0.48)"/>');
      }
    } else if (mode === 'asr_dur') {
      var freeMinD = d.asrFreeSec / 60;
      var paidMinD = d.asrPaidSec / 60;
      var curY = baseY;
      if (freeMinD > 0) {
        var hFree = Math.max(2, baseY - yLeft(freeMinD));
        curY = baseY - hFree;
        parts.push('<rect x="' + bx.toFixed(1) + '" y="' + curY.toFixed(1) +
          '" width="' + barW.toFixed(1) + '" height="' + hFree.toFixed(1) +
          '" rx="' + (paidMinD > 0 ? '0' : '3') + '" fill="#3fb950"/>');
      }
      if (paidMinD > 0) {
        var topPaidY = yLeft(freeMinD + paidMinD);
        var hPaid = Math.max(2, curY - topPaidY);
        parts.push('<rect x="' + bx.toFixed(1) + '" y="' + (curY - hPaid).toFixed(1) +
          '" width="' + barW.toFixed(1) + '" height="' + hPaid.toFixed(1) +
          '" rx="3" fill="#d29922"/>');
      }
    } else {
      var curCostY = baseY;
      if (d.llmCost > 0) {
        var hLlm = Math.max(2, baseY - yLeft(d.llmCost));
        curCostY = baseY - hLlm;
        parts.push('<rect x="' + bx.toFixed(1) + '" y="' + curCostY.toFixed(1) +
          '" width="' + barW.toFixed(1) + '" height="' + hLlm.toFixed(1) +
          '" rx="' + (d.asrCost > 0 ? '0' : '3') + '" fill="#00a1d6"/>');
      }
      if (d.asrCost > 0) {
        var topAsrY = yLeft(d.llmCost + d.asrCost);
        var hAsr = Math.max(2, curCostY - topAsrY);
        parts.push('<rect x="' + bx.toFixed(1) + '" y="' + (curCostY - hAsr).toFixed(1) +
          '" width="' + barW.toFixed(1) + '" height="' + hAsr.toFixed(1) +
          '" rx="3" fill="#a371f7"/>');
      }
    }
  });

  // 参考虚线（单日预算上限 / 免费额度线）
  if (refLine) {
    var ry = yLeft(refLine.val);
    parts.push('<line x1="' + pad.left + '" y1="' + ry.toFixed(1) + '" x2="' + (W - pad.right) + '" y2="' + ry.toFixed(1) +
      '" stroke="' + refLine.color + '" stroke-width="1.3" stroke-dasharray="5,4" opacity="0.85"/>');
    parts.push('<text x="' + (W - pad.right - 4) + '" y="' + Math.max(pad.top + 10, ry - 5).toFixed(1) +
      '" text-anchor="end" fill="' + refLine.color + '" font-size="10" font-weight="600">' + esc(refLine.label) + '</text>');
  }

  // 折线图（累计费用 / LLM 跳过次数 / ASR 转写次数）
  var linePts = [];
  var lineColor = mode === 'asr_dur' ? '#00a1d6' : '#3fb950';
  days.forEach(function (d, i) {
    var cx = pad.left + (i + 0.5) * slotW;
    var py;
    if (mode === 'cum_cost') py = yLeft(d.cumCost);
    else if (mode === 'asr_dur') py = yRight(d.asrCalls);
    else py = yRight(d.llmSkips);
    linePts.push({ x: cx, y: py, d: d });
  });

  if (series.hasAnyData && linePts.length) {
    var polyCoords = linePts.map(function (p) { return p.x.toFixed(1) + ',' + p.y.toFixed(1); }).join(' ');
    if (mode === 'cum_cost' && linePts.length >= 2) {
      var areaD = 'M ' + linePts[0].x.toFixed(1) + ' ' + baseY.toFixed(1) + ' ' +
        linePts.map(function (p) { return 'L ' + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ') +
        ' L ' + linePts[linePts.length - 1].x.toFixed(1) + ' ' + baseY.toFixed(1) + ' Z';
      parts.push('<path d="' + areaD + '" fill="url(#bskCumAreaGrad)"/>');
    }
    parts.push('<polyline fill="none" stroke="' + lineColor + '" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" points="' + polyCoords + '"/>');
    linePts.forEach(function (p) {
      parts.push('<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + dotR +
        '" fill="' + lineColor + '" stroke="#0d1117" stroke-width="1.5"/>');
    });
  }

  // X 轴日期刻度
  days.forEach(function (d, i) {
    var showTick = (i === 0) || (i === n - 1) || (i % labelStride === 0 && (n - 1 - i) >= Math.ceil(labelStride / 2));
    if (!showTick) return;
    var cx = pad.left + (i + 0.5) * slotW;
    parts.push('<text x="' + cx.toFixed(1) + '" y="' + (H - 9) +
      '" text-anchor="middle" fill="#8b949e" font-size="10.5" font-family="ui-monospace,Consolas,monospace">' + esc(d.shortLabel) + '</text>');
  });

  // 空数据提示浮层
  if (!series.hasAnyData) {
    parts.push('<rect x="' + (pad.left + plotW / 2 - 150) + '" y="' + (pad.top + plotH / 2 - 18) +
      '" width="300" height="36" rx="8" fill="rgba(22,27,34,0.88)" stroke="#30363d"/>');
    parts.push('<text x="' + (pad.left + plotW / 2) + '" y="' + (pad.top + plotH / 2 + 4) +
      '" text-anchor="middle" fill="#8b949e" font-size="12">近 ' + n + ' 天暂无记录，开启工作流后自动绘制趋势</text>');
  }

  // 透明悬停命中区
  days.forEach(function (d, i) {
    var sx = pad.left + i * slotW;
    parts.push('<rect class="chart-hit" data-day-idx="' + i + '" x="' + sx.toFixed(1) + '" y="' + pad.top +
      '" width="' + slotW.toFixed(1) + '" height="' + plotH + '"/>');
  });

  parts.push('</svg>');
  wrap.innerHTML = parts.join('');
}

function updateTrendTooltip(idx, clientX, clientY) {
  var stage = $('trendChartStage');
  var tip = $('trendChartTip');
  if (!stage || !tip || !lastTrendSeries || !lastTrendSeries.days[idx]) return;

  var d = lastTrendSeries.days[idx];
  stage.querySelectorAll('.chart-band.active').forEach(function (el) { el.classList.remove('active'); });
  var band = stage.querySelector('.chart-band[data-band-idx="' + idx + '"]');
  if (band) band.classList.add('active');

  var html = '<div class="tip-hd">' + esc(d.dateKey) + '</div>' +
    '<div class="tip-row"><span>当日合计费用</span><b>' + esc(formatRmb(d.totalCost)) + '</b></div>' +
    '<div class="tip-row"><span>LLM 费用 / 跳过</span><b>' + esc(formatRmb(d.llmCost)) + ' · ' + d.llmSkips + ' 次</b></div>' +
    '<div class="tip-row"><span>LLM 分析调用</span><b>' + d.llmCalls + ' 次（' + formatTokens(d.llmTokens) + '）</b></div>' +
    '<div class="tip-row"><span>ASR 转写 / 费用</span><b>' + d.asrCalls + ' 次 · ' + esc(formatRmb(d.asrCost)) + '</b></div>' +
    '<div class="tip-row"><span>ASR 免费 / 计费</span><b>' + esc(formatDurationSec(d.asrFreeSec)) + ' / ' + esc(formatDurationSec(d.asrPaidSec)) + '</b></div>';
  if (statsChartMode === 'cum_cost') {
    html += '<div class="tip-row"><span>区间累计费用</span><b style="color:var(--grn)">' + esc(formatRmb(d.cumCost)) + '</b></div>';
  }
  tip.innerHTML = html;
  tip.classList.add('show');

  var rect = stage.getBoundingClientRect();
  var relX = clientX - rect.left;
  var relY = clientY - rect.top;
  var tipW = tip.offsetWidth || 200;
  var tipH = tip.offsetHeight || 120;
  var left = (relX + 14 + tipW > rect.width - 8) ? Math.max(8, relX - tipW - 14) : (relX + 14);
  var top = Math.max(8, Math.min(rect.height - tipH - 8, relY - 24));
  tip.style.left = left.toFixed(0) + 'px';
  tip.style.top = top.toFixed(0) + 'px';
}

function hideTrendTooltip() {
  var stage = $('trendChartStage');
  var tip = $('trendChartTip');
  if (stage) stage.querySelectorAll('.chart-band.active').forEach(function (el) { el.classList.remove('active'); });
  if (tip) tip.classList.remove('show');
}

var MODEL_BAR_COLORS = ['#00a1d6', '#3fb950', '#a371f7', '#d29922', '#58a6ff', '#f778ba', '#79c0ff', '#ffa657'];

function renderModelBarCharts(llmAgg, asrAgg) {
  var llmWrap = $('llmModelChartWrap');
  if (llmWrap) {
    var rows = (llmAgg && llmAgg.modelRows || []).slice();
    var metric = llmBarMetric;
    var getVal = function (r) {
      if (metric === 'skips') return r.skips || 0;
      if (metric === 'tokens') return (r.inputTokens || 0) + (r.outputTokens || 0);
      return r.cost === null ? 0 : r.cost;
    };
    rows.sort(function (a, b) {
      var diff = getVal(b) - getVal(a);
      if (diff !== 0) return diff;
      return (b.calls || 0) - (a.calls || 0);
    });
    var shown = rows.slice(0, 8);
    if (!shown.length) {
      llmWrap.innerHTML = '<div class="chart-empty" style="padding:24px 10px">近 ' + statsRangeDays + ' 天暂无 LLM 模型记录</div>';
    } else {
      var maxV = 0;
      shown.forEach(function (r) { var v = getVal(r); if (v > maxV) maxV = v; });
      llmWrap.innerHTML = '<div class="hbar-list">' + shown.map(function (r, idx) {
        var v = getVal(r);
        var pct = maxV > 0 ? Math.max(v > 0 ? 3 : 0, (v / maxV) * 100) : 0;
        var color = MODEL_BAR_COLORS[idx % MODEL_BAR_COLORS.length];
        var provName = PROVIDER_LABELS[r.provider] || r.provider;
        var mainTxt = metric === 'skips'
          ? (r.skips + ' 次')
          : (metric === 'tokens' ? (formatTokens(v) + ' Tok') : formatRmb(r.cost));
        var subL = '跳过 ' + r.skips + ' 次 · 调用 ' + r.calls + ' 次';
        var subR = metric === 'cost'
          ? ('Token ' + formatTokens(r.inputTokens + r.outputTokens))
          : ('费用 ' + formatRmb(r.cost));
        return '<div class="hbar-item" title="' + esc(r.model + '（' + provName + '）') + '">' +
          '<div class="hbar-top">' +
            '<span class="hbar-name"><span class="model-id">' + esc(r.model) + '</span><span class="tag">' + esc(provName) + '</span></span>' +
            '<span class="hbar-val">' + esc(mainTxt) + '</span>' +
          '</div>' +
          '<div class="hbar-track"><div class="hbar-fill" style="width:' + pct.toFixed(1) + '%;background:' + color + '"></div></div>' +
          '<div class="hbar-sub"><span>' + esc(subL) + '</span><span>' + esc(subR) + '</span></div>' +
        '</div>';
      }).join('') + '</div>';
    }
  }

  var asrWrap = $('asrModelChartWrap');
  if (asrWrap) {
    var aRows = (asrAgg && asrAgg.modelRows || []).slice();
    aRows.sort(function (a, b) {
      if ((b.totalSec || 0) !== (a.totalSec || 0)) return (b.totalSec || 0) - (a.totalSec || 0);
      return (b.calls || 0) - (a.calls || 0);
    });
    var aShown = aRows.slice(0, 8);
    if (!aShown.length) {
      asrWrap.innerHTML = '<div class="chart-empty" style="padding:24px 10px">近 ' + statsRangeDays + ' 天暂无 ASR 转写记录</div>';
    } else {
      var maxSec = 0;
      aShown.forEach(function (r) { if (r.totalSec > maxSec) maxSec = r.totalSec; });
      asrWrap.innerHTML = '<div class="hbar-list">' + aShown.map(function (r) {
        var freePct = maxSec > 0 ? ((r.freeSec / maxSec) * 100) : 0;
        var paidPct = maxSec > 0 ? ((r.paidSec / maxSec) * 100) : 0;
        if (r.freeSec > 0 && freePct < 3) freePct = 3;
        if (r.paidSec > 0 && paidPct < 3) paidPct = 3;
        if (freePct + paidPct > 100) {
          var scale = 100 / (freePct + paidPct);
          freePct *= scale;
          paidPct *= scale;
        }
        var provName = ASR_PROV_LABELS[r.provider] || r.provider;
        var rightTxt = formatDurationSec(r.totalSec) + ' · ' + formatRmb(r.cost);
        return '<div class="hbar-item" title="' + esc(r.model + '（' + provName + '）') + '">' +
          '<div class="hbar-top">' +
            '<span class="hbar-name"><span class="model-id">' + esc(r.model) + '</span><span class="tag">' + esc(provName) + '</span></span>' +
            '<span class="hbar-val">' + esc(rightTxt) + '</span>' +
          '</div>' +
          '<div class="hbar-track">' +
            (freePct > 0 ? '<div class="hbar-fill" style="width:' + freePct.toFixed(1) + '%;background:#3fb950"></div>' : '') +
            (paidPct > 0 ? '<div class="hbar-fill" style="width:' + paidPct.toFixed(1) + '%;background:#d29922"></div>' : '') +
          '</div>' +
          '<div class="hbar-sub"><span>转写 ' + r.calls + ' 次</span><span>免费 ' + esc(formatDurationSec(r.freeSec)) + ' / 计费 ' + esc(formatDurationSec(r.paidSec)) + '</span></div>' +
        '</div>';
      }).join('') + '</div>';
    }
  }
}

// ── 当前配置模型自动计价视图（默认自动匹配，仅未识别或自定义配置时展开手动填写）──
function getCurrentConfiguredModels() {
  var llmOn = checked('llmEnabled');
  var lp = val('llmProvider') || 'deepseek';
  var lm = lp === 'qwen'
    ? (val('modelQwen') || DEFAULTS.qwenTextModel)
    : (lp === 'doubao'
      ? (val('modelDoubao') || DEFAULTS.doubaoModel)
      : (lp === 'custom'
        ? val('modelCustom')
        : (val('modelDeepseek') || DEFAULTS.llmModel)));
  var llmLocal = (lp === 'custom' && BSK.isLocalEndpointUrl(val('customEndpoint')))
    || (lp === 'doubao' && BSK.isLocalEndpointUrl(val('doubaoEndpoint')));
  var llmPrice = lm ? BSK.resolveLlmPrice(lp, lm, llmLocal, llmCustomPricing) : { known: false, source: 'unknown' };

  var asrOn = llmOn && checked('asrEnabled');
  var ap = val('asrProvider') || 'local';
  var am = ap === 'groq'
    ? (val('asrGroqModel') || DEFAULTS.asrGroqModel)
    : (ap === 'custom'
      ? (val('asrCustomModel') || DEFAULTS.asrCustomModel)
      : (val('asrLocalModel') || '默认模型'));
  var asrLocal = ap === 'local' || (ap === 'custom' && BSK.isLocalEndpointUrl(val('asrCustomEndpoint')));
  var asrPrice = BSK.resolveAsrPrice(ap, am, asrLocal, asrCustomPricing);

  return {
    llm: {
      enabled: llmOn,
      provider: lp,
      model: lm,
      isLocal: llmLocal,
      modelKey: BSK.buildModelKey(lp, lm, '未记录模型'),
      price: llmPrice
    },
    asr: {
      enabled: asrOn,
      provider: ap,
      model: am,
      isLocal: asrLocal,
      modelKey: BSK.buildModelKey(ap, am, '默认模型'),
      price: asrPrice
    }
  };
}

function renderAutoPricingCard(llmAgg, asrAgg) {
  var cur = getCurrentConfiguredModels();
  var freeMin = getCloudAsrFreeMin();
  var sumWrap = $('currentPricingSummary');
  var badge = $('autoPriceBadge');
  var body = $('priceEditorBody');
  var reasonEl = $('priceEditorReason');
  var toggleBtn = $('togglePriceEditorBtn');

  if (sumWrap) {
    // LLM 当前计价卡片
    var llmProvName = PROVIDER_LABELS[cur.llm.provider] || cur.llm.provider;
    var llmNeedWarn = cur.llm.enabled && cur.llm.model && !cur.llm.price.known;
    var llmRateHtml;
    if (!cur.llm.enabled) {
      llmRateHtml = '<span>已在「工作流与过滤」关闭 LLM（仅 SponsorBlock 模式）</span>';
    } else if (!cur.llm.model) {
      llmRateHtml = '<span style="color:var(--warn)">尚未填写模型名</span>';
    } else if (cur.llm.price.source === 'local') {
      llmRateHtml = '<span>本地接口自动计 ¥0.00 / 百万 Tokens</span>';
    } else if (cur.llm.price.known) {
      var cachePart = (cur.llm.price.cachePerM !== null && cur.llm.price.cachePerM !== undefined)
        ? (' · 缓 ¥' + formatUnitPrice(cur.llm.price.cachePerM))
        : '';
      var resetLlmLink = cur.llm.price.source === 'custom'
        ? '<button type="button" class="btn-link" data-del-price="' + esc(cur.llm.modelKey) + '">恢复自动</button>'
        : '';
      llmRateHtml = '<span>入 ¥' + esc(formatUnitPrice(cur.llm.price.inputPerM)) + esc(cachePart) + ' · 出 ¥' + esc(formatUnitPrice(cur.llm.price.outputPerM)) + ' / 1M</span>' + resetLlmLink;
    } else {
      llmRateHtml = '<span style="color:var(--warn)">未匹配到内置单价，请在下方手动补充</span>';
    }

    // ASR 当前计价卡片
    var asrProvName = ASR_PROV_LABELS[cur.asr.provider] || cur.asr.provider;
    var asrNeedWarn = cur.asr.enabled && !cur.asr.isLocal && !cur.asr.price.known;
    var asrRateHtml;
    if (!cur.asr.enabled) {
      asrRateHtml = '<span>未启用 ASR 语音转写</span>';
    } else if (cur.asr.isLocal || cur.asr.price.source === 'local') {
      asrRateHtml = '<span>本地 ASR 自动计 ¥0.00（免费不限额）</span>';
    } else if (cur.asr.price.known) {
      var freeTxt = freeMin > 0 ? ('每日免费 ' + freeMin + ' 分钟 · 超额 ') : '无免费额度 · ';
      var resetAsrLink = cur.asr.price.source === 'custom'
        ? '<button type="button" class="btn-link" data-del-asr-price="' + esc(cur.asr.modelKey) + '">恢复自动</button>'
        : '';
      asrRateHtml = '<span>' + esc(freeTxt) + '¥' + esc(formatUnitPrice(cur.asr.price.pricePerHour)) + ' / 小时</span>' + resetAsrLink;
    } else {
      asrRateHtml = '<span style="color:var(--warn)">' + (freeMin > 0 ? ('每日免费 ' + freeMin + ' 分钟；超额部分未识别单价，请在下方补充') : '未匹配到内置单价，请在下方手动补充') + '</span>';
    }

    var llmBadgeHtml = !cur.llm.enabled ? '<span class="tag">已关闭</span>' : renderPriceBadge(cur.llm.price);
    var asrBadgeHtml = !cur.asr.enabled ? '<span class="tag">已关闭</span>' : renderPriceBadge(cur.asr.price);

    sumWrap.innerHTML =
      '<div class="auto-price-item' + (llmNeedWarn ? ' warn' : '') + '">' +
        '<div class="auto-price-top">' +
          '<span class="auto-price-role">🤖 当前 LLM · ' + esc(llmProvName) + '</span>' +
          llmBadgeHtml +
        '</div>' +
        '<div class="auto-price-model">' + esc(cur.llm.model || '未配置') + '</div>' +
        '<div class="auto-price-rate">' + llmRateHtml + '</div>' +
      '</div>' +
      '<div class="auto-price-item' + (asrNeedWarn ? ' warn' : '') + '">' +
        '<div class="auto-price-top">' +
          '<span class="auto-price-role">🎙️ 当前 ASR · ' + esc(asrProvName) + '</span>' +
          asrBadgeHtml +
        '</div>' +
        '<div class="auto-price-model">' + esc(cur.asr.model || '默认模型') + '</div>' +
        '<div class="auto-price-rate">' + asrRateHtml + '</div>' +
      '</div>';
  }

  // 判断是否需要自动展开手动填价：仅在「识别不到单价」或「使用远端自定义接口」时展开
  var autoReason = null;
  if (cur.llm.enabled && cur.llm.model && !cur.llm.price.known) {
    autoReason = {
      type: 'llm', provider: cur.llm.provider, model: cur.llm.model, isLocal: cur.llm.isLocal,
      level: 'warn',
      text: '⚠️ 未识别到当前 LLM 模型「' + cur.llm.model + '」的内置参考价，请填写每百万 Tokens 单价后保存。'
    };
  } else if (cur.asr.enabled && !cur.asr.isLocal && !cur.asr.price.known) {
    autoReason = {
      type: 'asr', provider: cur.asr.provider, model: cur.asr.model, isLocal: false,
      level: 'warn',
      text: '⚠️ 未识别到当前云端 ASR 模型「' + cur.asr.model + '」的内置参考价，请填写每小时单价后保存。'
    };
  } else if (llmAgg && llmAgg.totals && llmAgg.totals.unpricedModels > 0) {
    var firstUnpLlm = llmAgg.modelRows.filter(function (r) { return !r.price.known; })[0];
    if (firstUnpLlm) {
      autoReason = {
        type: 'llm', provider: firstUnpLlm.provider, model: firstUnpLlm.model, isLocal: firstUnpLlm.isLocal,
        level: 'warn',
        text: '⚠️ 历史记录中存在未识别单价的 LLM 模型「' + firstUnpLlm.model + '」，请补充单价以计入合计费用。'
      };
    }
  } else if (asrAgg && asrAgg.totals && asrAgg.totals.unpricedModels > 0) {
    var firstUnpAsr = asrAgg.modelRows.filter(function (r) { return r.cost === null; })[0];
    if (firstUnpAsr) {
      autoReason = {
        type: 'asr', provider: firstUnpAsr.provider, model: firstUnpAsr.model, isLocal: firstUnpAsr.isLocal,
        level: 'warn',
        text: '⚠️ 历史记录中存在未识别单价的计费 ASR 模型「' + firstUnpAsr.model + '」，请补充每小时单价。'
      };
    }
  } else if (cur.llm.enabled && cur.llm.provider === 'custom' && !cur.llm.isLocal && cur.llm.model && cur.llm.price.source !== 'custom') {
    autoReason = {
      type: 'llm', provider: 'custom', model: cur.llm.model, isLocal: false,
      level: 'info',
      text: '🔧 当前 LLM 使用自定义远端接口（' + cur.llm.model + '），已按同名模型匹配参考价；若中转站实际单价不同，可在此覆盖保存。'
    };
  } else if (cur.asr.enabled && cur.asr.provider === 'custom' && !cur.asr.isLocal && cur.asr.price.source !== 'custom') {
    autoReason = {
      type: 'asr', provider: 'custom', model: cur.asr.model, isLocal: false,
      level: 'info',
      text: '🔧 当前 ASR 使用自定义云端接口（' + cur.asr.model + '），如接口单价与参考价不同，可在此覆盖保存。'
    };
  }

  var hasCustomOverrides = Object.keys(llmCustomPricing || {}).length > 0 || Object.keys(asrCustomPricing || {}).length > 0;
  if (badge) {
    if (autoReason && autoReason.level === 'warn') {
      badge.textContent = '需补充单价';
      badge.className = 'tag warn';
    } else if (autoReason && autoReason.level === 'info') {
      badge.textContent = '自定义配置';
      badge.className = 'tag ac';
    } else if (hasCustomOverrides) {
      badge.textContent = '自动配置 · 含覆盖';
      badge.className = 'tag ac';
    } else {
      badge.textContent = '自动配置';
      badge.className = 'tag grn';
    }
  }

  var shouldShow = (priceEditorManualOpen === true) || (priceEditorManualOpen === null && !!autoReason);
  if (body) body.classList.toggle('hide', !shouldShow);
  if (toggleBtn) toggleBtn.textContent = shouldShow ? '收起单价编辑 ▴' : '手动覆盖单价 ▾';

  if (reasonEl) {
    if (shouldShow && autoReason) {
      reasonEl.style.display = 'block';
      reasonEl.textContent = autoReason.text;
      if (autoReason.level === 'warn') {
        reasonEl.style.borderColor = 'rgba(210,153,34,.45)';
        reasonEl.style.background = 'rgba(210,153,34,.1)';
        reasonEl.style.color = '#e3b341';
      } else {
        reasonEl.style.borderColor = 'rgba(0,161,214,.28)';
        reasonEl.style.background = 'rgba(0,161,214,.08)';
        reasonEl.style.color = '#8ad4ec';
      }
    } else {
      reasonEl.style.display = 'none';
    }
  }

  if (shouldShow && autoReason && priceEditorManualOpen === null) {
    var autoKey = autoReason.type + '::' + autoReason.provider + '::' + autoReason.model;
    if (_lastAutoFilledKey !== autoKey) {
      _lastAutoFilledKey = autoKey;
      if (autoReason.type === 'asr') fillAsrPriceEditor(autoReason.provider, autoReason.model, autoReason.isLocal);
      else fillPriceEditor(autoReason.provider, autoReason.model, autoReason.isLocal);
    }
  }
}

function renderBudgetAndQuotaHints() {
  var todayKey = BSK.getLocalDateKey();
  var freeMin = getCloudAsrFreeMin();
  var todaySum = BSK.computeDayCostSummary(llmStatsStore, llmCustomPricing, asrStatsStore, asrCustomPricing, todayKey, freeMin);
  var limit = BSK.normalizeDailyCostLimit(val('dailyCostLimitRmb'));

  var wfBudget = $('workflowBudgetStatus');
  if (wfBudget) {
    if (limit >= 0) {
      var reached = todaySum.totalCost >= limit - 1e-9;
      wfBudget.textContent = '今日已用 ' + formatRmb(todaySum.totalCost) + ' / 上限 ' + formatRmb(limit) + (reached ? '（已达上限）' : '');
      wfBudget.style.color = reached ? 'var(--red)' : 'var(--ac)';
    } else {
      wfBudget.textContent = '今日已用 ' + formatRmb(todaySum.totalCost) + '（无上限）';
      wfBudget.style.color = 'var(--mu)';
    }
  }

  var curAsrProv = val('asrProvider') || 'local';
  var isCurAsrLocal = curAsrProv === 'local' || (curAsrProv === 'custom' && BSK.isLocalEndpointUrl(val('asrCustomEndpoint')));
  var asrQuotaEl = $('asrFreeQuotaStatus');
  if (asrQuotaEl) {
    if (isCurAsrLocal) {
      asrQuotaEl.textContent = '当前为本地 ASR（免费不限额）';
    } else {
      var usedCurSec = BSK.getDayCloudAsrUsedSec(asrStatsStore, curAsrProv, todayKey);
      var usedCurMin = (usedCurSec / 60).toFixed(1);
      if (freeMin <= 0) {
        asrQuotaEl.textContent = '今日 ' + (ASR_PROV_LABELS[curAsrProv] || curAsrProv) + ' 已用 ' + usedCurMin + ' 分钟（无每日免费额度）';
      } else {
        var remMin = Math.max(0, freeMin - usedCurSec / 60).toFixed(1);
        asrQuotaEl.textContent = '今日 ' + (ASR_PROV_LABELS[curAsrProv] || curAsrProv) + ' 已用 ' + usedCurMin + ' / ' + freeMin + ' 分钟（剩余 ' + remMin + ' 分钟）';
      }
    }
  }

  var budgetText = $('todayBudgetText');
  var barWrap = $('todayBudgetBarWrap');
  var barFill = $('todayBudgetBar');
  if (budgetText) {
    var detail = '（LLM ' + formatRmb(todaySum.llmCost) + ' + ASR ' + formatRmb(todaySum.asrCost) + '）';
    if (limit >= 0) {
      var pct = limit > 0 ? Math.min(100, (todaySum.totalCost / limit) * 100) : 100;
      var isOver = todaySum.totalCost >= limit - 1e-9;
      budgetText.textContent = '今日合计费用：' + formatRmb(todaySum.totalCost) + ' / 单日上限 ' + formatRmb(limit)
        + (limit > 0 ? ('（' + pct.toFixed(0) + '%）') : '') + detail + (isOver ? ' · 已达上限' : '');
      if (barWrap) barWrap.style.display = 'block';
      if (barFill) {
        barFill.style.width = (limit > 0 ? pct : 100).toFixed(1) + '%';
        barFill.className = 'budget-fill' + (isOver ? ' over' : (pct >= 80 ? ' warn' : ''));
      }
    } else {
      budgetText.textContent = '今日合计费用：' + formatRmb(todaySum.totalCost) + detail + ' · 单日上限：无上限（-1）';
      if (barWrap) barWrap.style.display = 'none';
    }
  }

  var freeAsrText = $('todayFreeAsrText');
  if (freeAsrText) {
    var totalCloudSecToday = BSK.getDayCloudAsrUsedSec(asrStatsStore, '', todayKey);
    if (!isCurAsrLocal && freeMin > 0) {
      var provSecToday = BSK.getDayCloudAsrUsedSec(asrStatsStore, curAsrProv, todayKey);
      freeAsrText.textContent = '云端免费 ASR 今日已用：' + (provSecToday / 60).toFixed(1) + ' / ' + freeMin + ' 分钟' + (checked('asrFreeOnly') ? '（超额即停）' : '');
    } else {
      var todayAsrAllSec = 0;
      var asrTodayObj = asrStatsStore && asrStatsStore.days && asrStatsStore.days[todayKey];
      if (asrTodayObj) {
        Object.keys(asrTodayObj).forEach(function (mk) { todayAsrAllSec += (asrTodayObj[mk].totalSec || 0); });
      }
      freeAsrText.textContent = '今日 ASR 时长：' + (todayAsrAllSec / 60).toFixed(1) + ' 分钟'
        + (totalCloudSecToday > 0 ? ('（云端 ' + (totalCloudSecToday / 60).toFixed(1) + ' 分钟）') : '');
    }
  }
}

function renderAllStats() {
  var freeMin = getCloudAsrFreeMin();
  var dailyLimit = BSK.normalizeDailyCostLimit(val('dailyCostLimitRmb'));
  var llmAgg = aggregateLlmStats(llmStatsStore, statsRangeDays, llmCustomPricing);
  var asrAgg = aggregateAsrStats(asrStatsStore, statsRangeDays, asrCustomPricing, freeMin);
  var lt = llmAgg.totals;
  var at = asrAgg.totals;

  renderBudgetAndQuotaHints();

  // 渲染柱状图 + 折线图趋势及分模型横向柱状图
  var chartSeries = buildDailyChartSeries(llmStatsStore, llmCustomPricing, asrStatsStore, asrCustomPricing, statsRangeDays, freeMin);
  renderTrendChart(chartSeries, dailyLimit, freeMin);
  renderModelBarCharts(llmAgg, asrAgg);

  var bs = $('badgeStats');
  if (bs) {
    bs.textContent = lt.skips + ' 次';
    bs.className = 'badge' + (lt.skips > 0 ? ' ac' : '');
  }

  var spanEl = $('statsRangeSpan');
  if (spanEl) spanEl.textContent = lt.startKey + ' ~ ' + lt.endKey + '（近 ' + lt.rangeDays + ' 天）';

  var hasAnyData = Object.keys((llmStatsStore && llmStatsStore.days) || {}).length > 0
    || Object.keys((asrStatsStore && asrStatsStore.days) || {}).length > 0;
  var clearBtn = $('clearLlmStatsBtn');
  if (clearBtn) clearBtn.disabled = !hasAnyData;

  var combinedCost = lt.totalCost + at.totalCost;
  var totalUnpriced = lt.unpricedModels + at.unpricedModels;
  var totalKnown = lt.knownCostModels + at.knownCostModels;
  var allUnpricedOnly = totalKnown === 0 && totalUnpriced > 0;

  var unionDays = {};
  Object.keys(lt.activeDaySet).forEach(function (d) { unionDays[d] = true; });
  Object.keys(at.activeDaySet).forEach(function (d) { unionDays[d] = true; });
  var unionActiveDays = Object.keys(unionDays).length;

  var kSkips = $('kpiLlmSkips');
  var kCalls = $('kpiLlmCallsSub');
  var kAsrCalls = $('kpiAsrCalls');
  var kAsrDur = $('kpiAsrDurSub');
  var kCost = $('kpiTotalCost');
  var kCostSub = $('kpiCostSub');
  var kAvg = $('kpiDailyAvg');
  var kAvgSub = $('kpiDailyAvgSub');
  var kTokInline = $('kpiTokensInline');

  if (kSkips) kSkips.textContent = lt.skips + ' 次';
  if (kCalls) kCalls.textContent = '分析调用 ' + lt.calls + ' 次' + (lt.estimatedCalls > 0 ? ('（含 ' + lt.estimatedCalls + ' 次估算）') : '');
  if (kAsrCalls) kAsrCalls.textContent = at.calls + ' 次';
  if (kAsrDur) kAsrDur.textContent = '共 ' + formatDurationSec(at.totalSec) + '（免费 ' + formatDurationSec(at.freeSec) + '）';
  if (kCost) kCost.textContent = allUnpricedOnly ? '未定价' : formatRmb(combinedCost);
  if (kCostSub) {
    var llmPart = (lt.knownCostModels === 0 && lt.unpricedModels > 0) ? '未定价' : formatRmb(lt.totalCost);
    var asrPart = (at.knownCostModels === 0 && at.unpricedModels > 0) ? '未定价' : formatRmb(at.totalCost);
    var baseBreak = 'LLM ' + llmPart + ' · ASR ' + asrPart;
    kCostSub.textContent = totalUnpriced > 0 ? (baseBreak + '（不含 ' + totalUnpriced + ' 个未定价）') : baseBreak;
  }
  if (kAvg) kAvg.textContent = allUnpricedOnly ? '未定价' : (formatRmb(combinedCost / lt.rangeDays) + ' / 天');
  if (kAvgSub) {
    if (unionActiveDays > 0 && unionActiveDays < lt.rangeDays && !allUnpricedOnly) {
      kAvgSub.textContent = '活跃 ' + unionActiveDays + ' 天均 ' + formatRmb(combinedCost / unionActiveDays);
    } else {
      kAvgSub.textContent = '按近 ' + lt.rangeDays + ' 天均值';
    }
  }
  if (kTokInline) {
    var totTok = lt.inputTokens + lt.outputTokens;
    kTokInline.textContent = totTok > 0
      ? ('· 累计 ' + formatTokens(totTok) + ' Tokens（入 ' + formatTokens(lt.inputTokens) + ' / 出 ' + formatTokens(lt.outputTokens) + (lt.cachedTokens > 0 ? ('，缓存 ' + formatTokens(lt.cachedTokens)) : '') + '）')
      : '';
  }

  // 1. LLM 分模型汇总表
  var tbody = $('statsModelTableBody');
  var tfoot = $('statsModelTableFoot');
  var unpricedNote = $('statsUnpricedNote');

  if (tbody) {
    if (!llmAgg.modelRows.length) {
      tbody.innerHTML = '<tr><td colspan="8" class="tbl-empty">近 ' + lt.rangeDays + ' 天暂无 LLM 分析或跳过记录。<br>在 B 站开启广告检测工作流并启用 LLM 后，系统会自动按模型累计用量、跳过次数与费用。</td></tr>';
      if (tfoot) tfoot.innerHTML = '';
    } else {
      tbody.innerHTML = llmAgg.modelRows.map(function (r) {
        var provName = PROVIDER_LABELS[r.provider] || r.provider;
        var priceText = r.price.known
          ? (formatUnitPrice(r.price.inputPerM) + ' / ' + formatUnitPrice(r.price.outputPerM))
          : '未设置';
        var priceTitle = r.price.known && r.price.cachePerM !== null && r.price.cachePerM !== undefined
          ? ('输入 ¥' + formatUnitPrice(r.price.inputPerM) + ' / 缓存命中 ¥' + formatUnitPrice(r.price.cachePerM) + ' / 输出 ¥' + formatUnitPrice(r.price.outputPerM) + '（每百万 Tokens）')
          : '点击右侧「改价」设置每百万 Tokens 单价';
        var tokTitle = '输入 ' + r.inputTokens.toLocaleString()
          + (r.cachedTokens > 0 ? ('（含缓存命中 ' + r.cachedTokens.toLocaleString() + '）') : '')
          + ' / 输出 ' + r.outputTokens.toLocaleString()
          + (r.estimatedCalls > 0 ? (' · 含 ' + r.estimatedCalls + ' 次无 usage 估算') : '');
        return '<tr>' +
          '<td><div class="model-cell"><span class="model-id">' + esc(r.model) + '</span>' +
          '<div class="model-tags"><span class="tag">' + esc(provName) + '</span>' + renderPriceBadge(r.price) + '</div></div></td>' +
          '<td class="num"><span class="skip-val">' + r.skips + ' 次</span></td>' +
          '<td class="num">' + r.calls + ' 次</td>' +
          '<td class="num" title="' + esc(tokTitle) + '">' + formatTokens(r.inputTokens) + ' / ' + formatTokens(r.outputTokens) + '</td>' +
          '<td class="num" title="' + esc(priceTitle) + '">' + esc(priceText) + '</td>' +
          '<td class="num"><span class="cost-val' + (r.cost === null ? ' unpriced' : '') + '">' + esc(formatRmb(r.cost)) + '</span></td>' +
          '<td class="num">' + (r.costPerSkip !== null ? esc(formatRmb(r.costPerSkip)) : '—') + '</td>' +
          '<td class="num"><button type="button" class="btn-link" data-edit-model="' + esc(r.modelKey) + '">' + (r.price.known ? '✎ 改价' : '＋ 定价') + '</button></td>' +
          '</tr>';
      }).join('');

      if (tfoot) {
        var footCostStr = (lt.knownCostModels === 0 && lt.unpricedModels > 0)
          ? '未定价'
          : (formatRmb(lt.totalCost) + (lt.unpricedModels > 0 ? '*' : ''));
        tfoot.innerHTML = '<tr>' +
          '<td>合计（' + llmAgg.modelRows.length + ' 个模型）</td>' +
          '<td class="num">' + lt.skips + ' 次</td>' +
          '<td class="num">' + lt.calls + ' 次</td>' +
          '<td class="num">' + formatTokens(lt.inputTokens) + ' / ' + formatTokens(lt.outputTokens) + '</td>' +
          '<td class="num">—</td>' +
          '<td class="num">' + esc(footCostStr) + '</td>' +
          '<td class="num">' + (lt.costPerSkip !== null ? esc(formatRmb(lt.costPerSkip)) : '—') + '</td>' +
          '<td class="num"></td>' +
          '</tr>';
      }
    }
  }

  if (unpricedNote) {
    if (lt.unpricedModels > 0) {
      unpricedNote.style.display = 'block';
      unpricedNote.textContent = '⚠️ 有 ' + lt.unpricedModels + ' 个 LLM 模型未匹配到内置参考价，未计入合计费用；点击右侧「＋ 定价」填入单价即可立即重算。';
    } else {
      unpricedNote.style.display = 'none';
    }
  }

  // 2. ASR 分模型汇总表
  var asrBody = $('statsAsrTableBody');
  var asrFoot = $('statsAsrTableFoot');
  var asrUnpricedNote = $('statsAsrUnpricedNote');

  if (asrBody) {
    if (!asrAgg.modelRows.length) {
      asrBody.innerHTML = '<tr><td colspan="7" class="tbl-empty">近 ' + at.rangeDays + ' 天暂无 ASR 音频转写记录。<br>无字幕视频触发本地或云端 ASR 转写后，将自动按模型累计时长、免费额度与费用。</td></tr>';
      if (asrFoot) asrFoot.innerHTML = '';
    } else {
      asrBody.innerHTML = asrAgg.modelRows.map(function (r) {
        var provName = ASR_PROV_LABELS[r.provider] || r.provider;
        var priceText = r.price.known ? ('¥' + formatUnitPrice(r.price.pricePerHour) + '/h') : '未设置';
        var durDetail = '免费 ' + formatDurationSec(r.freeSec) + ' / 计费 ' + formatDurationSec(r.paidSec);
        var mbStr = r.bytes > 0 ? ('累计音频体积约 ' + (r.bytes / 1048576).toFixed(1) + ' MB') : '';
        return '<tr>' +
          '<td><div class="model-cell"><span class="model-id">' + esc(r.model) + '</span>' +
          '<div class="model-tags"><span class="tag">' + esc(provName) + '</span>' + renderPriceBadge(r.price) + '</div></div></td>' +
          '<td class="num">' + r.calls + ' 次</td>' +
          '<td class="num" title="' + esc(mbStr) + '">' + esc(formatDurationSec(r.totalSec)) + '</td>' +
          '<td class="num">' + esc(durDetail) + '</td>' +
          '<td class="num">' + esc(priceText) + '</td>' +
          '<td class="num"><span class="cost-val' + (r.cost === null ? ' unpriced' : '') + '">' + esc(formatRmb(r.cost)) + '</span></td>' +
          '<td class="num"><button type="button" class="btn-link" data-edit-asr="' + esc(r.modelKey) + '">' + (r.price.known ? '✎ 改价' : '＋ 定价') + '</button></td>' +
          '</tr>';
      }).join('');

      if (asrFoot) {
        var asrFootCost = (at.knownCostModels === 0 && at.unpricedModels > 0)
          ? '未定价'
          : (formatRmb(at.totalCost) + (at.unpricedModels > 0 ? '*' : ''));
        asrFoot.innerHTML = '<tr>' +
          '<td>合计（' + asrAgg.modelRows.length + ' 个模型）</td>' +
          '<td class="num">' + at.calls + ' 次</td>' +
          '<td class="num">' + esc(formatDurationSec(at.totalSec)) + '</td>' +
          '<td class="num">免费 ' + esc(formatDurationSec(at.freeSec)) + ' / 计费 ' + esc(formatDurationSec(at.paidSec)) + '</td>' +
          '<td class="num">—</td>' +
          '<td class="num">' + esc(asrFootCost) + '</td>' +
          '<td class="num"></td>' +
          '</tr>';
      }
    }
  }

  if (asrUnpricedNote) {
    if (at.unpricedModels > 0) {
      asrUnpricedNote.style.display = 'block';
      asrUnpricedNote.textContent = '⚠️ 有 ' + at.unpricedModels + ' 个云端 ASR 模型存在计费时长且未匹配到内置参考价；点击右侧「＋ 定价」填入每小时单价即可立即重算。';
    } else {
      asrUnpricedNote.style.display = 'none';
    }
  }

  // 3. 按日明细表（LLM / ASR 切换 + 模型筛选）
  var isAsrDaily = statsDailyType === 'asr';
  var curRows = isAsrDaily ? asrAgg.modelRows : llmAgg.modelRows;
  var curDaily = isAsrDaily ? asrAgg.dailyRows : llmAgg.dailyRows;
  var provMap = isAsrDaily ? ASR_PROV_LABELS : PROVIDER_LABELS;

  var filterEl = $('statsDailyModelFilter');
  if (filterEl) {
    var modelKeys = curRows.map(function (r) { return r.modelKey; });
    if (statsDailyFilter && modelKeys.indexOf(statsDailyFilter) < 0) statsDailyFilter = '';
    filterEl.innerHTML = '<option value="">全部模型（' + curRows.length + '）</option>' +
      curRows.map(function (r) {
        var pn = provMap[r.provider] || r.provider;
        return '<option value="' + esc(r.modelKey) + '"' + (statsDailyFilter === r.modelKey ? ' selected' : '') + '>' +
          esc(r.model + ' · ' + pn) + '</option>';
      }).join('');
  }

  var dailyHead = $('statsDailyTableHead');
  if (dailyHead) {
    dailyHead.innerHTML = isAsrDaily
      ? '<tr><th>日期</th><th>ASR 模型</th><th class="num">转写次数</th><th class="num">总时长</th><th class="num">免费 / 计费时长</th><th class="num">当日费用</th></tr>'
      : '<tr><th>日期</th><th>LLM 模型</th><th class="num">跳过次数</th><th class="num">分析调用</th><th class="num">输入 / 输出 Token</th><th class="num">当日费用</th></tr>';
  }

  var dailyBody = $('statsDailyTableBody');
  if (dailyBody) {
    var shownDaily = statsDailyFilter
      ? curDaily.filter(function (r) { return r.modelKey === statsDailyFilter; })
      : curDaily;
    if (!shownDaily.length) {
      dailyBody.innerHTML = '<tr><td colspan="6" class="tbl-empty">近 ' + lt.rangeDays + ' 天暂无 ' + (isAsrDaily ? 'ASR' : 'LLM') + ' 按日记录</td></tr>';
    } else if (isAsrDaily) {
      dailyBody.innerHTML = shownDaily.map(function (r) {
        var pn = ASR_PROV_LABELS[r.provider] || r.provider;
        return '<tr>' +
          '<td style="white-space:nowrap">' + esc(r.dateKey) + '</td>' +
          '<td><span class="model-id">' + esc(r.model) + '</span> <span class="tag">' + esc(pn) + '</span></td>' +
          '<td class="num">' + r.calls + ' 次</td>' +
          '<td class="num">' + esc(formatDurationSec(r.totalSec)) + '</td>' +
          '<td class="num">免费 ' + esc(formatDurationSec(r.freeSec)) + ' / 计费 ' + esc(formatDurationSec(r.paidSec)) + '</td>' +
          '<td class="num"><span class="cost-val' + (r.cost === null ? ' unpriced' : '') + '">' + esc(formatRmb(r.cost)) + '</span></td>' +
          '</tr>';
      }).join('');
    } else {
      dailyBody.innerHTML = shownDaily.map(function (r) {
        var pn = PROVIDER_LABELS[r.provider] || r.provider;
        return '<tr>' +
          '<td style="white-space:nowrap">' + esc(r.dateKey) + '</td>' +
          '<td><span class="model-id">' + esc(r.model) + '</span> <span class="tag">' + esc(pn) + '</span></td>' +
          '<td class="num"><span class="skip-val">' + r.skips + ' 次</span></td>' +
          '<td class="num">' + r.calls + ' 次</td>' +
          '<td class="num">' + formatTokens(r.inputTokens) + ' / ' + formatTokens(r.outputTokens) + '</td>' +
          '<td class="num"><span class="cost-val' + (r.cost === null ? ' unpriced' : '') + '">' + esc(formatRmb(r.cost)) + '</span></td>' +
          '</tr>';
      }).join('');
    }
  }

  renderCustomPriceTags();
  renderAutoPricingCard(llmAgg, asrAgg);
}

function setStatsChartMode(mode) {
  statsChartMode = (mode === 'cum_cost' || mode === 'asr_dur') ? mode : 'cost_skips';
  document.querySelectorAll('#statsChartModeTabs .ftab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.cmode === statsChartMode);
  });
  var freeMin = getCloudAsrFreeMin();
  var dailyLimit = BSK.normalizeDailyCostLimit(val('dailyCostLimitRmb'));
  var series = lastTrendSeries || buildDailyChartSeries(llmStatsStore, llmCustomPricing, asrStatsStore, asrCustomPricing, statsRangeDays, freeMin);
  renderTrendChart(series, dailyLimit, freeMin);
}

function setLlmBarMetric(metric) {
  llmBarMetric = (metric === 'skips' || metric === 'tokens') ? metric : 'cost';
  document.querySelectorAll('#llmBarMetricTabs .mini-tab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.metric === llmBarMetric);
  });
  var freeMin = getCloudAsrFreeMin();
  var llmAgg = aggregateLlmStats(llmStatsStore, statsRangeDays, llmCustomPricing);
  var asrAgg = aggregateAsrStats(asrStatsStore, statsRangeDays, asrCustomPricing, freeMin);
  renderModelBarCharts(llmAgg, asrAgg);
}

function setStatsRange(days) {
  statsRangeDays = (days === 15 || days === 30) ? days : 7;
  document.querySelectorAll('#statsRangeTabs .ftab').forEach(function (t) {
    t.classList.toggle('active', parseInt(t.dataset.days, 10) === statsRangeDays);
  });
  renderAllStats();
}

function setStatsDailyType(dtype) {
  statsDailyType = dtype === 'asr' ? 'asr' : 'llm';
  statsDailyFilter = '';
  document.querySelectorAll('#statsDailyTypeTabs .ftab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.dtype === statsDailyType);
  });
  renderAllStats();
}

function setPriceEditorType(ptype) {
  priceEditorType = ptype === 'asr' ? 'asr' : 'llm';
  document.querySelectorAll('#priceTypeTabs .ftab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.ptype === priceEditorType);
  });
  var secLlm = $('priceSectionLlm');
  var secAsr = $('priceSectionAsr');
  if (secLlm) secLlm.style.display = priceEditorType === 'llm' ? 'block' : 'none';
  if (secAsr) secAsr.style.display = priceEditorType === 'asr' ? 'block' : 'none';
}

function fillPriceEditor(provider, model, isLocal) {
  setPriceEditorType('llm');
  var provEl = $('priceProvider');
  var modelEl = $('priceModel');
  var inEl = $('priceInputPerM');
  var cacheEl = $('priceCachePerM');
  var outEl = $('priceOutputPerM');
  var p = (provider === 'deepseek' || provider === 'qwen' || provider === 'doubao' || provider === 'custom') ? provider : 'custom';
  if (provEl) provEl.value = p;
  if (modelEl) modelEl.value = String(model || '').trim();

  var resolved = BSK.resolveLlmPrice(p, model, !!isLocal, llmCustomPricing);
  if (inEl) inEl.value = resolved.known ? String(resolved.inputPerM) : '';
  if (cacheEl) cacheEl.value = (resolved.known && resolved.cachePerM !== null && resolved.cachePerM !== undefined) ? String(resolved.cachePerM) : '';
  if (outEl) outEl.value = resolved.known ? String(resolved.outputPerM) : '';
}

function fillAsrPriceEditor(provider, model, isLocal) {
  setPriceEditorType('asr');
  var provEl = $('asrPriceProvider');
  var modelEl = $('asrPriceModel');
  var hrEl = $('asrPricePerHour');
  var p = (provider === 'groq' || provider === 'custom' || provider === 'local') ? provider : 'custom';
  if (provEl) provEl.value = p;
  if (modelEl) modelEl.value = String(model || '').trim() || '默认模型';

  var resolved = BSK.resolveAsrPrice(p, model, !!isLocal || p === 'local', asrCustomPricing);
  if (hrEl) hrEl.value = resolved.known ? String(resolved.pricePerHour) : '';
}

function fillPriceEditorWithCurrentModel() {
  if (priceEditorType === 'asr') {
    var ap = val('asrProvider') || 'local';
    var am = ap === 'groq'
      ? (val('asrGroqModel') || DEFAULTS.asrGroqModel)
      : (ap === 'custom'
        ? (val('asrCustomModel') || DEFAULTS.asrCustomModel)
        : (val('asrLocalModel') || '默认模型'));
    var asrLocal = ap === 'local' || (ap === 'custom' && BSK.isLocalEndpointUrl(val('asrCustomEndpoint')));
    fillAsrPriceEditor(ap, am, asrLocal);
    var hrEl = $('asrPricePerHour');
    if (hrEl) hrEl.focus();
    return;
  }
  var p = val('llmProvider') || 'deepseek';
  var m = p === 'qwen'
    ? (val('modelQwen') || DEFAULTS.qwenTextModel)
    : (p === 'doubao'
      ? (val('modelDoubao') || DEFAULTS.doubaoModel)
      : (p === 'custom'
        ? val('modelCustom')
        : (val('modelDeepseek') || DEFAULTS.llmModel)));
  var isLocal = (p === 'custom' && BSK.isLocalEndpointUrl(val('customEndpoint')))
    || (p === 'doubao' && BSK.isLocalEndpointUrl(val('doubaoEndpoint')));
  fillPriceEditor(p, m, isLocal);
  var inEl = $('priceInputPerM');
  if (inEl) inEl.focus();
}

function saveCustomModelPrice() {
  var provider = val('priceProvider') || 'custom';
  var model = val('priceModel');
  if (!model) { toast('请先填写 LLM 模型名', 'error'); return; }

  var inRaw = val('priceInputPerM');
  var outRaw = val('priceOutputPerM');
  var cacheRaw = val('priceCachePerM');
  if (inRaw === '' || outRaw === '') {
    toast('请填写输入单价和输出单价（免费模型可填 0）', 'error');
    return;
  }
  var inputPerM = Number(inRaw);
  var outputPerM = Number(outRaw);
  if (!isFinite(inputPerM) || inputPerM < 0 || !isFinite(outputPerM) || outputPerM < 0) {
    toast('单价必须为不小于 0 的有效数字', 'error');
    return;
  }
  var cachePerM = null;
  if (cacheRaw !== '') {
    var cn = Number(cacheRaw);
    if (!isFinite(cn) || cn < 0) {
      toast('缓存输入单价必须为不小于 0 的有效数字', 'error');
      return;
    }
    cachePerM = cn;
  }

  var mk = BSK.buildModelKey(provider, model, '未记录模型');
  llmCustomPricing = Object.assign({}, llmCustomPricing);
  llmCustomPricing[mk] = { inputPerM: inputPerM, cachePerM: cachePerM, outputPerM: outputPerM };

  var obj = {};
  obj[LLM_PRICING_KEY] = llmCustomPricing;
  chrome.storage.local.set(obj, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ 单价保存失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      renderAllStats();
      toast('✅ 已保存 LLM「' + model + '」单价并重算费用', 'success');
    }
  });
}

function deleteCustomModelPrice(mk) {
  if (!mk || !llmCustomPricing || !llmCustomPricing[mk]) {
    toast('该 LLM 模型当前未使用自定义单价', 'info');
    return;
  }
  llmCustomPricing = Object.assign({}, llmCustomPricing);
  delete llmCustomPricing[mk];
  var obj = {};
  obj[LLM_PRICING_KEY] = llmCustomPricing;
  chrome.storage.local.set(obj, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ 恢复失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      _lastAutoFilledKey = '';
      renderAllStats();
      toast('已恢复该 LLM 模型的自动单价识别', 'info');
    }
  });
}

function saveCustomAsrPrice() {
  var provider = val('asrPriceProvider') || 'custom';
  var model = val('asrPriceModel');
  if (!model) { toast('请先填写 ASR 模型名', 'error'); return; }
  var hrRaw = val('asrPricePerHour');
  if (hrRaw === '') { toast('请填写每小时单价（免费模型可填 0）', 'error'); return; }
  var pricePerHour = Number(hrRaw);
  if (!isFinite(pricePerHour) || pricePerHour < 0) {
    toast('单价必须为不小于 0 的有效数字', 'error');
    return;
  }

  var mk = BSK.buildModelKey(provider, model, '默认模型');
  asrCustomPricing = Object.assign({}, asrCustomPricing);
  asrCustomPricing[mk] = { pricePerHour: pricePerHour };

  var obj = {};
  obj[ASR_PRICING_KEY] = asrCustomPricing;
  chrome.storage.local.set(obj, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ ASR 单价保存失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      renderAllStats();
      toast('✅ 已保存 ASR「' + model + '」单价并重算费用', 'success');
    }
  });
}

function deleteCustomAsrPrice(mk) {
  if (!mk || !asrCustomPricing || !asrCustomPricing[mk]) {
    toast('该 ASR 模型当前未使用自定义单价', 'info');
    return;
  }
  asrCustomPricing = Object.assign({}, asrCustomPricing);
  delete asrCustomPricing[mk];
  var obj = {};
  obj[ASR_PRICING_KEY] = asrCustomPricing;
  chrome.storage.local.set(obj, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ 恢复失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      _lastAutoFilledKey = '';
      renderAllStats();
      toast('已恢复该 ASR 模型的自动单价识别', 'info');
    }
  });
}

function loadAllStatsAndPricing() {
  chrome.storage.local.get([LLM_STATS_KEY, LLM_PRICING_KEY, ASR_STATS_KEY, ASR_PRICING_KEY], function (res) {
    if (chrome.runtime && chrome.runtime.lastError) return;
    res = res || {};
    var prunedLlm = BSK.pruneLlmStatsStore(res[LLM_STATS_KEY]);
    var prunedAsr = BSK.pruneAsrStatsStore(res[ASR_STATS_KEY]);
    llmStatsStore = prunedLlm.store;
    asrStatsStore = prunedAsr.store;

    var rawLlmP = res[LLM_PRICING_KEY];
    var rawAsrP = res[ASR_PRICING_KEY];
    llmCustomPricing = (rawLlmP && typeof rawLlmP === 'object' && !Array.isArray(rawLlmP)) ? rawLlmP : {};
    asrCustomPricing = (rawAsrP && typeof rawAsrP === 'object' && !Array.isArray(rawAsrP)) ? rawAsrP : {};

    var patch = {};
    if (prunedLlm.changed) patch[LLM_STATS_KEY] = llmStatsStore;
    if (prunedAsr.changed) patch[ASR_STATS_KEY] = asrStatsStore;
    if (Object.keys(patch).length) chrome.storage.local.set(patch, function () {});

    renderAllStats();
  });
}

function clearAllStats() {
  if (!confirm('确定清空本地保存的所有 LLM 与 ASR 统计记录？（不会影响自定义单价和插件设置）')) return;
  chrome.storage.local.remove([LLM_STATS_KEY, ASR_STATS_KEY], function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      toast('❌ 清空失败: ' + chrome.runtime.lastError.message, 'error');
    } else {
      llmStatsStore = { version: 1, days: {} };
      asrStatsStore = { version: 1, days: {} };
      statsDailyFilter = '';
      renderAllStats();
      toast('✅ 已清空 LLM 与 ASR 统计记录', 'success');
    }
  });
}

// ── 开发者选项：日志级别 & 3天缓存管理 ────────────────
var AD_CACHE_KEY = 'bsk_ad_cache';
var AD_CACHE_TTL = 3 * 24 * 60 * 60 * 1000;

var LOG_LEVEL_HINTS = {
  off:   '完全静默：B 站视频页、后台 Service Worker、设置页与弹窗页控制台均不打印任何本插件日志。',
  error: '仅输出 WARN / ERROR 级别日志（接口报错、配置缺失、解析或重试异常）。',
  info:  '输出关键工作流结论（跳过/撤回、无广告、空降命中与提交、连通性测试结果）以及警告与错误；格式统一为 <code>[B站跳广告][LEVEL][模块]</code>，保存后全扩展立即生效。',
  debug: '输出完整排查链路（播放意图等待、缓存命中/写入、预算与免费额度拆分、字幕/置顶/音频流/ASR/LLM 请求耗时与后台代理细节），排查问题时推荐开启。'
};

function setLogLevelUI(lv) {
  lv = (lv === 'off' || lv === 'error' || lv === 'debug') ? lv : 'info';
  setOptLogLevel(lv);
  var hidden = $('logLevel');
  if (hidden) hidden.value = lv;
  document.querySelectorAll('#logLevelTabs .ftab').forEach(function (t) {
    t.classList.toggle('active', t.dataset.lv === lv);
  });
  var hint = $('logLevelHint');
  if (hint) hint.innerHTML = LOG_LEVEL_HINTS[lv];
  optDbg('日志', '设置页日志级别预览已切换为 ' + lv);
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
        optLog('缓存', '已清理 ' + prevCount + ' 条 3 天分析缓存');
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

  var curLimit = BSK.normalizeDailyCostLimit(val('dailyCostLimitRmb'));
  document.querySelectorAll('#budgetChips .chip').forEach(function (c) {
    var chipLim = BSK.normalizeDailyCostLimit(c.dataset.limit);
    c.classList.toggle('active', chipLim === curLimit);
  });

  var curFreeMin = String(getCloudAsrFreeMin());
  document.querySelectorAll('#asrFreeChips .chip').forEach(function (c) {
    c.classList.toggle('active', c.dataset.min === curFreeMin);
  });

  renderBudgetAndQuotaHints();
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
  priceEditorManualOpen = null;
  renderAllStats();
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
  priceEditorManualOpen = null;
  renderAllStats();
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
  priceEditorManualOpen = null;
  renderAllStats();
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

  var t0 = Date.now();
  try {
    optDbg('模型列表', '开始拉取 ' + cfg.label + ' 模型列表 silent=' + !!silent);
    var items = await fetchModels(p);
    optDbg('模型列表', cfg.label + ' 返回 ' + items.length + ' 个对话模型 (' + (Date.now() - t0) + 'ms)');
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
    optWarn('模型列表', cfg.label + ' 拉取失败: ' + ((e && e.message) || e));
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
  $('dailyCostLimitRmb').value      = BSK.normalizeDailyCostLimit(get('dailyCostLimitRmb'));
  $('sponsorBlockEnabled').checked  = get('sponsorBlockEnabled') === true;
  $('sponsorBlockServer').value     = String(get('sponsorBlockServer') || '');
  $('pinnedCommentEnabled').checked = get('pinnedCommentEnabled') !== false;
  $('danmakuFallback').checked      = get('danmakuFallback') === true;
  setSampleSize(get('danmakuSampleSize'));

  $('asrEnabled').checked           = (get('llmEnabled') !== false) && (get('asrEnabled') === true);
  $('asrPrecheckEnabled').checked   = get('asrPrecheckEnabled') !== false;
  $('asrFreeOnly').checked          = get('asrFreeOnly') === true;
  $('asrDailyFreeMin').value        = BSK.normalizeAsrDailyFreeMin(get('asrDailyFreeMin'), DEFAULTS.asrDailyFreeMin);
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
  renderAllStats();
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
  loadAllStatsAndPricing();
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

  var limitStr = val('dailyCostLimitRmb');
  var dailyCostLimitRmb = -1;
  if (limitStr !== '') {
    var limitNum = Number(limitStr);
    if (!isFinite(limitNum)) {
      toast('单日总费用上限必须为数字（-1 表示无上限）', 'error');
      return;
    }
    dailyCostLimitRmb = BSK.normalizeDailyCostLimit(limitNum);
  }

  var intentRaw = parseInt(val('playIntentDelaySec'), 10);
  var playIntentDelaySec = isFinite(intentRaw) ? Math.max(0, Math.min(120, intentRaw)) : DEFAULTS.playIntentDelaySec;
  var shortRaw = parseInt(val('shortVideoMaxSec'), 10);
  var shortVideoMaxSec = isFinite(shortRaw) ? Math.max(10, Math.min(3600, shortRaw)) : DEFAULTS.shortVideoMaxSec;
  var asrMaxRaw = parseInt(val('asrMaxDurationMin'), 10);
  var asrMaxDurationMin = isFinite(asrMaxRaw) ? Math.max(0, Math.min(300, asrMaxRaw)) : DEFAULTS.asrMaxDurationMin;
  var asrDailyFreeMin = BSK.normalizeAsrDailyFreeMin(val('asrDailyFreeMin'), DEFAULTS.asrDailyFreeMin);

  $('playIntentDelaySec').value = playIntentDelaySec;
  $('shortVideoMaxSec').value = shortVideoMaxSec;
  $('dailyCostLimitRmb').value = dailyCostLimitRmb;
  $('asrMaxDurationMin').value = asrMaxDurationMin;
  $('asrDailyFreeMin').value = asrDailyFreeMin;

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
    dailyCostLimitRmb:    dailyCostLimitRmb,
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
    asrFreeOnly:          checked('asrFreeOnly'),
    asrDailyFreeMin:      asrDailyFreeMin,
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
  renderAllStats();

  chrome.storage.sync.set(config, function () {
    if (chrome.runtime && chrome.runtime.lastError) {
      optErr('配置', '保存设置失败: ' + chrome.runtime.lastError.message);
      toast('❌ 保存失败: ' + chrome.runtime.lastError.message, 'error');
    } else if (config.workflowEnabled && !llmOn && !sbEnabled) {
      optLog('配置', '已保存设置（LLM 与 SponsorBlock 均已关闭）logLevel=' + config.logLevel);
      toast('✅ 设置已保存（注意：LLM 与 SponsorBlock 均已关闭）', 'info');
    } else {
      optDbg('配置', '已保存设置 workflow=' + config.workflowEnabled + ' llm=' + llmOn + '(' + config.llmProvider + ') asr=' + asrOn + '(' + config.asrProvider + ', freeMin=' + config.asrDailyFreeMin + ', freeOnly=' + config.asrFreeOnly + ') limit=' + config.dailyCostLimitRmb + ' logLevel=' + config.logLevel);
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
  optDbg('LLM测试', 'POST ' + endpoint + ' model=' + model + ' format=' + apiFormat + ' thinking=' + thinking);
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
    var ms = Date.now() - t0;
    optLog('LLM测试', '连接成功 (' + ms + 'ms) model=' + model + ' usage=' + JSON.stringify(data.usage || null));
    resultEl.textContent = '✅ 连接成功（' + ms + 'ms）\n地址: ' + endpoint + '\n回复: ' + reply + '\nToken: ' + JSON.stringify(data.usage);
    resultEl.className = 'test-out ok';
    resultEl.style.display = 'block';
    toast('LLM 连接正常 ✅', 'success');
  } catch (e) {
    optWarn('LLM测试', '连接失败: ' + ((e && e.message) || e));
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
  optDbg('ASR测试', 'POST ' + endpoint + ' provider=' + ap + ' model=' + (model || '默认'));
  try {
    var res = await fetchWithTimeout(endpoint, { method: 'POST', headers: headers, body: buildForm(true) }, 30000);
    var rawText = await res.text();
    if (!res.ok && (res.status === 400 || res.status === 422) && /timestamp_granularit/i.test(rawText)) {
      optDbg('ASR测试', '接口不支持 timestamp_granularities[]，移除该参数重试');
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

    var asrMs = Date.now() - t0;
    optLog('ASR测试', '连接成功 (' + asrMs + 'ms) ' + endpoint + ' ' + formatHint);
    resultEl.textContent = '✅ ASR 连接成功（' + asrMs + 'ms）\n地址: ' + endpoint + '\n格式检测: ' + formatHint + '\n原始响应: ' + rawText.slice(0, 350);
    resultEl.className = 'test-out ok';
    resultEl.style.display = 'block';
    toast('ASR 接口连通 ✅', 'success');
  } catch (e) {
    optWarn('ASR测试', '连接失败: ' + ((e && e.message) || e));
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

  // 播放意图、单日费用上限、ASR 免费额度快捷芯片
  document.querySelectorAll('#intentChips .chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      $('playIntentDelaySec').value = chip.dataset.sec;
      syncWorkflowSubUI();
    });
  });
  document.querySelectorAll('#budgetChips .chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      $('dailyCostLimitRmb').value = chip.dataset.limit;
      syncWorkflowSubUI();
      renderAllStats();
    });
  });
  document.querySelectorAll('#asrFreeChips .chip').forEach(function (chip) {
    chip.addEventListener('click', function () {
      $('asrDailyFreeMin').value = chip.dataset.min;
      syncWorkflowSubUI();
      renderAllStats();
    });
  });

  $('playIntentDelaySec').addEventListener('input', syncWorkflowSubUI);
  $('dailyCostLimitRmb').addEventListener('input', function () {
    syncWorkflowSubUI();
    renderAllStats();
  });
  $('asrFreeOnly').addEventListener('change', function () {
    syncWorkflowSubUI();
    renderAllStats();
  });
  $('asrDailyFreeMin').addEventListener('input', function () {
    syncWorkflowSubUI();
    renderAllStats();
  });
  $('workflowEnabled').addEventListener('change', updateBadges);
  $('llmEnabled').addEventListener('change', function () {
    syncLlmAsrCoupling(true);
    priceEditorManualOpen = null;
    renderAllStats();
    updateBadges();
  });
  $('asrEnabled').addEventListener('change', function () {
    priceEditorManualOpen = null;
    renderAllStats();
    updateBadges();
  });
  ['modelDeepseek', 'modelQwen', 'modelDoubao', 'modelCustom', 'customEndpoint', 'doubaoEndpoint', 'asrGroqModel', 'asrCustomModel', 'asrCustomEndpoint', 'asrLocalModel'].forEach(function (id) {
    var el = $(id);
    if (!el) return;
    var evt = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(evt, function () {
      priceEditorManualOpen = null;
      renderAllStats();
    });
  });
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

  // LLM & ASR 费用与统计：7/15/30 天切换、图表切换与悬停、明细切换、自动/手动单价与清空
  document.querySelectorAll('#statsRangeTabs .ftab').forEach(function (t) {
    t.addEventListener('click', function () { setStatsRange(parseInt(t.dataset.days, 10)); });
  });
  document.querySelectorAll('#statsChartModeTabs .ftab').forEach(function (t) {
    t.addEventListener('click', function () { setStatsChartMode(t.dataset.cmode); });
  });
  document.querySelectorAll('#llmBarMetricTabs .mini-tab').forEach(function (t) {
    t.addEventListener('click', function () { setLlmBarMetric(t.dataset.metric); });
  });
  var trendStage = $('trendChartStage');
  if (trendStage) {
    trendStage.addEventListener('mousemove', function (e) {
      var hit = e.target && e.target.closest ? e.target.closest('.chart-hit[data-day-idx]') : null;
      if (!hit) { hideTrendTooltip(); return; }
      var idx = parseInt(hit.dataset.dayIdx, 10);
      if (isFinite(idx)) updateTrendTooltip(idx, e.clientX, e.clientY);
    });
    trendStage.addEventListener('mouseleave', hideTrendTooltip);
  }
  document.querySelectorAll('#statsDailyTypeTabs .ftab').forEach(function (t) {
    t.addEventListener('click', function () { setStatsDailyType(t.dataset.dtype); });
  });
  document.querySelectorAll('#priceTypeTabs .ftab').forEach(function (t) {
    t.addEventListener('click', function () { setPriceEditorType(t.dataset.ptype); });
  });
  $('togglePriceEditorBtn').addEventListener('click', function () {
    var body = $('priceEditorBody');
    var isHidden = body && body.classList.contains('hide');
    priceEditorManualOpen = !!isHidden;
    if (priceEditorManualOpen) fillPriceEditorWithCurrentModel();
    renderAllStats();
  });
  $('currentPricingSummary').addEventListener('click', function (e) {
    var delLlm = e.target.closest && e.target.closest('button[data-del-price]');
    if (delLlm) { deleteCustomModelPrice(delLlm.dataset.delPrice || ''); return; }
    var delAsr = e.target.closest && e.target.closest('button[data-del-asr-price]');
    if (delAsr) { deleteCustomAsrPrice(delAsr.dataset.delAsrPrice || ''); }
  });
  $('clearLlmStatsBtn').addEventListener('click', clearAllStats);
  $('statsDailyModelFilter').addEventListener('change', function () {
    statsDailyFilter = this.value || '';
    renderAllStats();
  });
  $('statsModelTableBody').addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('button[data-edit-model]');
    if (!btn) return;
    var mk = btn.dataset.editModel || '';
    var parts = mk.split('::');
    var provider = parts[0] || 'custom';
    var model = parts.slice(1).join('::');
    var agg = aggregateLlmStats(llmStatsStore, statsRangeDays, llmCustomPricing);
    var matched = agg.modelRows.filter(function (r) { return r.modelKey === mk; })[0];
    priceEditorManualOpen = true;
    fillPriceEditor(provider, model, matched ? matched.isLocal : false);
    renderAllStats();
    var card = $('priceEditorCard');
    if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    var inEl = $('priceInputPerM');
    if (inEl) inEl.focus();
  });
  $('statsAsrTableBody').addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('button[data-edit-asr]');
    if (!btn) return;
    var mk = btn.dataset.editAsr || '';
    var parts = mk.split('::');
    var provider = parts[0] || 'custom';
    var model = parts.slice(1).join('::');
    var agg = aggregateAsrStats(asrStatsStore, statsRangeDays, asrCustomPricing, getCloudAsrFreeMin());
    var matched = agg.modelRows.filter(function (r) { return r.modelKey === mk; })[0];
    priceEditorManualOpen = true;
    fillAsrPriceEditor(provider, model, matched ? matched.isLocal : false);
    renderAllStats();
    var card = $('priceEditorCard');
    if (card && card.scrollIntoView) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    var hrEl = $('asrPricePerHour');
    if (hrEl) hrEl.focus();
  });
  $('priceFillCurrentBtn').addEventListener('click', fillPriceEditorWithCurrentModel);
  $('savePriceBtn').addEventListener('click', saveCustomModelPrice);
  $('resetOnePriceBtn').addEventListener('click', function () {
    var model = val('priceModel');
    if (!model) { toast('请先选择或填写 LLM 模型名', 'error'); return; }
    var provider = val('priceProvider') || 'custom';
    var mk = BSK.buildModelKey(provider, model, '未记录模型');
    var agg = aggregateLlmStats(llmStatsStore, 30, llmCustomPricing);
    var matched = agg.modelRows.filter(function (r) { return r.modelKey === mk; })[0];
    var isLoc = (matched && matched.isLocal) || (provider === 'custom' && BSK.isLocalEndpointUrl(val('customEndpoint')));
    deleteCustomModelPrice(mk);
    fillPriceEditor(provider, model, isLoc);
  });
  $('customPriceList').addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('button[data-del-price]');
    if (!btn) return;
    deleteCustomModelPrice(btn.dataset.delPrice || '');
  });
  $('saveAsrPriceBtn').addEventListener('click', saveCustomAsrPrice);
  $('resetOneAsrPriceBtn').addEventListener('click', function () {
    var model = val('asrPriceModel');
    if (!model) { toast('请先选择或填写 ASR 模型名', 'error'); return; }
    var provider = val('asrPriceProvider') || 'custom';
    var mk = BSK.buildModelKey(provider, model, '默认模型');
    var agg = aggregateAsrStats(asrStatsStore, 30, asrCustomPricing, getCloudAsrFreeMin());
    var matched = agg.modelRows.filter(function (r) { return r.modelKey === mk; })[0];
    var isLoc = provider === 'local' || (matched && matched.isLocal) || (provider === 'custom' && BSK.isLocalEndpointUrl(val('asrCustomEndpoint')));
    deleteCustomAsrPrice(mk);
    fillAsrPriceEditor(provider, model, isLoc);
  });
  $('customAsrPriceList').addEventListener('click', function (e) {
    var btn = e.target.closest && e.target.closest('button[data-del-asr-price]');
    if (!btn) return;
    deleteCustomAsrPrice(btn.dataset.delAsrPrice || '');
  });

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, areaName) {
      if (!changes) return;
      if (areaName === 'sync') {
        if (changes.logLevel) setOptLogLevel(changes.logLevel.newValue);
        return;
      }
      if (areaName !== 'local') return;
      if (changes[SB_SKIP_COUNT_KEY]) renderSponsorSkipCount(changes[SB_SKIP_COUNT_KEY].newValue);
      if (changes[SB_SUBMIT_COUNT_KEY]) renderSponsorSubmitCount(changes[SB_SUBMIT_COUNT_KEY].newValue);
      if (changes[AD_CACHE_KEY]) renderAdCacheInfo(changes[AD_CACHE_KEY].newValue);
      var statsChanged = false;
      if (changes[LLM_STATS_KEY]) {
        llmStatsStore = BSK.pruneLlmStatsStore(changes[LLM_STATS_KEY].newValue).store;
        statsChanged = true;
      }
      if (changes[LLM_PRICING_KEY]) {
        var np = changes[LLM_PRICING_KEY].newValue;
        llmCustomPricing = (np && typeof np === 'object' && !Array.isArray(np)) ? np : {};
        statsChanged = true;
      }
      if (changes[ASR_STATS_KEY]) {
        asrStatsStore = BSK.pruneAsrStatsStore(changes[ASR_STATS_KEY].newValue).store;
        statsChanged = true;
      }
      if (changes[ASR_PRICING_KEY]) {
        var ap = changes[ASR_PRICING_KEY].newValue;
        asrCustomPricing = (ap && typeof ap === 'object' && !Array.isArray(ap)) ? ap : {};
        statsChanged = true;
      }
      if (statsChanged) renderAllStats();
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
