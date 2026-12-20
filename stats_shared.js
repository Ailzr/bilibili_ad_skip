// B站跳广告插件 stats_shared.js — LLM/ASR 共用统计裁剪、单价解析与费用计算（纯本地，最久保留 30 天）
(function (root) {
  'use strict';

  if (root.BSKStats) return;

  var LLM_STATS_KEY   = 'bsk_llm_stats';
  var LLM_PRICING_KEY = 'bsk_llm_pricing';
  var ASR_STATS_KEY   = 'bsk_asr_stats';
  var ASR_PRICING_KEY = 'bsk_asr_pricing';
  var RETENTION_DAYS  = 30;
  var DATE_KEY_RE     = /^\d{4}-\d{2}-\d{2}$/;

  var LLM_PROVIDER_LABELS = {
    deepseek: 'DeepSeek',
    qwen:     '阿里云百炼',
    doubao:   '火山引擎',
    custom:   '自定义',
    unknown:  '未知'
  };

  var ASR_PROVIDER_LABELS = {
    local:   '本地 ASR',
    groq:    'Groq 云端',
    custom:  '自定义云端',
    unknown: '未知'
  };

  // 内置 LLM 参考单价（元 / 百万 Tokens，按平台标准目录原价，由具体到通用匹配）
  var BUILTIN_LLM_PRICES = [
    { re: /deepseek[-_]?flash/i,                           inputPerM: 2.0,   cachePerM: 0.04, outputPerM: 8.0 },
    { re: /deepseek[-_]?v4[-_]?pro/i,                      inputPerM: 9.0,   cachePerM: 0.3,  outputPerM: 27.0 },
    { re: /deepseek[-_]?reasoner|\bdeepseek[-_]?r1\b/i,    inputPerM: 4.0,   cachePerM: 1.0,  outputPerM: 16.0 },
    { re: /deepseek[-_]?chat|\bdeepseek[-_]?v3\b/i,        inputPerM: 2.0,   cachePerM: 0.2,  outputPerM: 8.0 },

    { re: /35b[-_]?a3b/i,                                  inputPerM: 0.4,   cachePerM: 0.08, outputPerM: 3.2 },
    { re: /30b[-_]?a3b/i,                                  inputPerM: 0.75,  cachePerM: 0.15, outputPerM: 3.0 },
    { re: /qwen3\.8[-_]?flash/i,                           inputPerM: 0.8,   cachePerM: 0.16, outputPerM: 2.7 },
    { re: /qwen(?:3(?:\.\d+)?)?[-_]?flash/i,               inputPerM: 0.15,  cachePerM: 0.03, outputPerM: 1.5 },
    { re: /qwen(?:3(?:\.\d+)?)?[-_]?max/i,                 inputPerM: 2.4,   cachePerM: 0.48, outputPerM: 9.6 },
    { re: /qwen(?:3(?:\.\d+)?)?[-_]?plus/i,                inputPerM: 0.8,   cachePerM: 0.16, outputPerM: 2.0 },
    { re: /qwen[-_]?turbo/i,                               inputPerM: 0.3,   cachePerM: 0.06, outputPerM: 0.6 },
    { re: /qwen[-_]?long/i,                                inputPerM: 0.5,   cachePerM: 0.1,  outputPerM: 2.0 },

    { re: /doubao[-_]?seed[-_]?2[-_]?0[-_]?mini/i,         inputPerM: 0.2,   cachePerM: 0.04, outputPerM: 2.0 },
    { re: /doubao[-_]?seed[-_]?2[-_]?0[-_]?lite/i,         inputPerM: 0.6,   cachePerM: 0.12, outputPerM: 3.6 },
    { re: /doubao[-_]?seed[-_]?2[-_]?0[-_]?(?:pro|code)/i, inputPerM: 3.2,   cachePerM: 0.64, outputPerM: 16.0 },
    { re: /doubao[-_]?seed[-_]?2[-_]?1[-_]?pro/i,          inputPerM: 6.0,   cachePerM: 1.2,  outputPerM: 30.0 },
    { re: /doubao[-_]?seed[-_]?2[-_]?[12][-_]?turbo/i,     inputPerM: 3.0,   cachePerM: 0.15, outputPerM: 15.0 },
    { re: /doubao[-_]?1[-_.]?5[-_]?lite|doubao[-_]?lite/i, inputPerM: 0.3,   cachePerM: 0.06, outputPerM: 0.6 },
    { re: /doubao[-_]?1[-_.]?5[-_]?pro|doubao[-_]?pro/i,   inputPerM: 0.8,   cachePerM: 0.16, outputPerM: 2.0 },

    { re: /gpt-4\.1-nano/i,                                inputPerM: 0.72,  cachePerM: 0.18, outputPerM: 2.88 },
    { re: /gpt-4\.1-mini/i,                                inputPerM: 2.88,  cachePerM: 0.72, outputPerM: 11.52 },
    { re: /gpt-4\.1(?!-mini|-nano)/i,                      inputPerM: 14.4,  cachePerM: 3.6,  outputPerM: 57.6 },
    { re: /gpt-4o-mini/i,                                  inputPerM: 1.08,  cachePerM: 0.54, outputPerM: 4.32 },
    { re: /gpt-4o(?!-mini)/i,                              inputPerM: 18.0,  cachePerM: 9.0,  outputPerM: 72.0 },
    { re: /claude.*haiku/i,                                inputPerM: 5.8,   cachePerM: 0.58, outputPerM: 28.8 },
    { re: /claude.*sonnet/i,                               inputPerM: 21.6,  cachePerM: 2.16, outputPerM: 108.0 },
    { re: /claude.*opus/i,                                 inputPerM: 108.0, cachePerM: 10.8, outputPerM: 540.0 },
    { re: /gemini.*(?:flash-lite|2\.0-flash)/i,            inputPerM: 0.72,  cachePerM: 0.18, outputPerM: 2.88 },
    { re: /gemini.*flash/i,                                inputPerM: 2.16,  cachePerM: 0.54, outputPerM: 18.0 }
  ];

  // 内置云端 ASR 参考单价（元 / 小时音频，按约 7.2 汇率折算官方付费价；本地与免费额度内始终 ¥0）
  var BUILTIN_ASR_PRICES = [
    { re: /whisper[-_]?large[-_]?v3[-_]?turbo/i, pricePerHour: 0.29 },
    { re: /whisper[-_]?large[-_]?v3/i,           pricePerHour: 0.80 },
    { re: /distil[-_]?whisper/i,                 pricePerHour: 0.14 },
    { re: /gpt-4o-mini-transcribe/i,             pricePerHour: 1.30 },
    { re: /gpt-4o-transcribe/i,                  pricePerHour: 2.59 },
    { re: /whisper-1/i,                          pricePerHour: 2.59 }
  ];

  function getLocalDateKey(ts) {
    var d = ts instanceof Date ? ts : (ts ? new Date(ts) : new Date());
    var y = d.getFullYear();
    var m = d.getMonth() + 1;
    var day = d.getDate();
    return y + '-' + (m < 10 ? '0' + m : '' + m) + '-' + (day < 10 ? '0' + day : '' + day);
  }

  function getDateKeyDaysAgo(daysAgo, baseDate) {
    var d = baseDate ? new Date(baseDate.getTime()) : new Date();
    d.setHours(12, 0, 0, 0);
    d.setDate(d.getDate() - Math.max(0, parseInt(daysAgo, 10) || 0));
    return getLocalDateKey(d);
  }

  function isLocalEndpointUrl(rawUrl) {
    try {
      var host = new URL(String(rawUrl || '').trim()).hostname.toLowerCase();
      return host === 'localhost' || host === '127.0.0.1' || host === '0.0.0.0' || host === '::1' || host === '[::1]' || /\.local$/i.test(host);
    } catch (e) {
      return false;
    }
  }

  function buildModelKey(provider, model, fallbackModel) {
    var p = String(provider || 'unknown').trim().toLowerCase() || 'unknown';
    var m = String(model || '').trim() || String(fallbackModel || '未记录模型');
    return p + '::' + m;
  }

  function normalizeDailyCostLimit(raw) {
    if (raw === undefined || raw === null || raw === '') return -1;
    var n = Number(raw);
    if (!isFinite(n) || n < 0) return -1;
    return Math.round(n * 10000) / 10000;
  }

  function normalizeAsrDailyFreeMin(raw, defaultMin) {
    var fallback = (typeof defaultMin === 'number' && isFinite(defaultMin) && defaultMin >= 0) ? Math.round(defaultMin) : 120;
    if (raw === undefined || raw === null || raw === '') return fallback;
    var n = parseInt(raw, 10);
    if (!isFinite(n)) return fallback;
    return Math.max(0, Math.min(1440, n));
  }

  // 按每日免费额度（分钟）重算单日 ASR 各模型的免费/计费拆分：
  // 本地 ASR 始终全额免费；云端 ASR 按供应商维度，每日先消耗免费额度，仅超出部分计费。
  // 当 cloudFreeMin 为 null/undefined 时，保留记录中原有的 freeSec/paidSec。
  function resolveAsrDayEntries(dayBucket, cloudFreeMin) {
    var out = {};
    if (!dayBucket || typeof dayBucket !== 'object') return out;
    var hasQuotaParam = cloudFreeMin !== undefined && cloudFreeMin !== null && isFinite(Number(cloudFreeMin)) && Number(cloudFreeMin) >= 0;
    var freeLimitSec = hasQuotaParam ? Math.round(Math.max(0, Math.min(1440, Number(cloudFreeMin))) * 60) : null;
    var provGroups = {};

    Object.keys(dayBucket).forEach(function (mk) {
      var it = dayBucket[mk];
      if (!it || typeof it !== 'object') return;
      var isLoc = !!it.isLocal || it.provider === 'local';
      var totalSec = Math.max(0, Math.round(Number(it.totalSec) || ((Number(it.freeSec) || 0) + (Number(it.paidSec) || 0))));
      var clone = {
        provider: String(it.provider || 'unknown'),
        model: String(it.model || '默认模型'),
        isLocal: isLoc,
        calls: Math.max(0, parseInt(it.calls, 10) || 0),
        totalSec: totalSec,
        freeSec: isLoc ? totalSec : Math.max(0, Math.round(Number(it.freeSec) || 0)),
        paidSec: isLoc ? 0 : Math.max(0, Math.round(Number(it.paidSec) || 0)),
        bytes: Math.max(0, Math.round(Number(it.bytes) || 0))
      };
      out[mk] = clone;
      if (hasQuotaParam && !isLoc) {
        var pKey = clone.provider.toLowerCase();
        if (!provGroups[pKey]) provGroups[pKey] = [];
        provGroups[pKey].push(mk);
      }
    });

    if (hasQuotaParam) {
      Object.keys(provGroups).forEach(function (pKey) {
        var mks = provGroups[pKey].sort();
        var remain = freeLimitSec;
        mks.forEach(function (mk) {
          var item = out[mk];
          var f = Math.min(item.totalSec, remain);
          var p = Math.max(0, item.totalSec - f);
          remain = Math.max(0, remain - f);
          item.freeSec = f;
          item.paidSec = p;
        });
      });
    }

    return out;
  }

  function pruneLlmStatsStore(rawStore, baseDate) {
    var clean = { version: 1, days: {} };
    var srcDays = (rawStore && rawStore.days && typeof rawStore.days === 'object' && !Array.isArray(rawStore.days))
      ? rawStore.days
      : {};
    var cutoffKey = getDateKeyDaysAgo(RETENTION_DAYS - 1, baseDate);
    var changed = false;

    Object.keys(srcDays).forEach(function (dk) {
      if (!DATE_KEY_RE.test(dk) || dk < cutoffKey) { changed = true; return; }
      var dayObj = srcDays[dk];
      if (!dayObj || typeof dayObj !== 'object' || Array.isArray(dayObj)) { changed = true; return; }
      var cleanDay = {};
      var hasAny = false;
      Object.keys(dayObj).forEach(function (mk) {
        var it = dayObj[mk];
        if (!it || typeof it !== 'object') { changed = true; return; }
        var calls = Math.max(0, parseInt(it.calls, 10) || 0);
        var skips = Math.max(0, parseInt(it.skips, 10) || 0);
        var inputTokens = Math.max(0, parseInt(it.inputTokens, 10) || 0);
        var cachedTokens = Math.min(inputTokens, Math.max(0, parseInt(it.cachedTokens, 10) || 0));
        var outputTokens = Math.max(0, parseInt(it.outputTokens, 10) || 0);
        var estimatedCalls = Math.max(0, parseInt(it.estimatedCalls, 10) || 0);
        if (calls === 0 && skips === 0 && inputTokens === 0 && outputTokens === 0) { changed = true; return; }
        cleanDay[mk] = {
          provider: String(it.provider || 'unknown'),
          model: String(it.model || '未记录模型'),
          isLocal: !!it.isLocal,
          calls: calls,
          skips: skips,
          inputTokens: inputTokens,
          cachedTokens: cachedTokens,
          outputTokens: outputTokens,
          estimatedCalls: estimatedCalls
        };
        hasAny = true;
      });
      if (hasAny) clean.days[dk] = cleanDay;
      else changed = true;
    });

    return { store: clean, changed: changed };
  }

  function pruneAsrStatsStore(rawStore, baseDate) {
    var clean = { version: 1, days: {} };
    var srcDays = (rawStore && rawStore.days && typeof rawStore.days === 'object' && !Array.isArray(rawStore.days))
      ? rawStore.days
      : {};
    var cutoffKey = getDateKeyDaysAgo(RETENTION_DAYS - 1, baseDate);
    var changed = false;

    Object.keys(srcDays).forEach(function (dk) {
      if (!DATE_KEY_RE.test(dk) || dk < cutoffKey) { changed = true; return; }
      var dayObj = srcDays[dk];
      if (!dayObj || typeof dayObj !== 'object' || Array.isArray(dayObj)) { changed = true; return; }
      var cleanDay = {};
      var hasAny = false;
      Object.keys(dayObj).forEach(function (mk) {
        var it = dayObj[mk];
        if (!it || typeof it !== 'object') { changed = true; return; }
        var calls = Math.max(0, parseInt(it.calls, 10) || 0);
        var freeSec = Math.max(0, Math.round(Number(it.freeSec) || 0));
        var paidSec = Math.max(0, Math.round(Number(it.paidSec) || 0));
        var totalSec = Math.max(freeSec + paidSec, Math.round(Number(it.totalSec) || 0));
        var bytes = Math.max(0, Math.round(Number(it.bytes) || 0));
        if (calls === 0 && totalSec === 0) { changed = true; return; }
        cleanDay[mk] = {
          provider: String(it.provider || 'unknown'),
          model: String(it.model || '默认模型'),
          isLocal: !!it.isLocal || it.provider === 'local',
          calls: calls,
          totalSec: totalSec,
          freeSec: freeSec,
          paidSec: paidSec,
          bytes: bytes
        };
        hasAny = true;
      });
      if (hasAny) clean.days[dk] = cleanDay;
      else changed = true;
    });

    return { store: clean, changed: changed };
  }

  function resolveLlmPrice(provider, model, isLocal, customPricing) {
    var mk = buildModelKey(provider, model, '未记录模型');
    var cp = customPricing && customPricing[mk];
    if (cp && typeof cp === 'object') {
      var ci = Number(cp.inputPerM);
      var co = Number(cp.outputPerM);
      if (isFinite(ci) && ci >= 0 && isFinite(co) && co >= 0) {
        var cc = (cp.cachePerM !== null && cp.cachePerM !== undefined && cp.cachePerM !== '' && isFinite(Number(cp.cachePerM)) && Number(cp.cachePerM) >= 0)
          ? Number(cp.cachePerM)
          : null;
        return { known: true, source: 'custom', inputPerM: ci, cachePerM: cc, outputPerM: co };
      }
    }
    if (isLocal) {
      return { known: true, source: 'local', inputPerM: 0, cachePerM: 0, outputPerM: 0 };
    }
    var mStr = String(model || '').trim();
    for (var i = 0; i < BUILTIN_LLM_PRICES.length; i++) {
      if (BUILTIN_LLM_PRICES[i].re.test(mStr)) {
        var p = BUILTIN_LLM_PRICES[i];
        return { known: true, source: 'preset', inputPerM: p.inputPerM, cachePerM: p.cachePerM, outputPerM: p.outputPerM };
      }
    }
    return { known: false, source: 'unknown', inputPerM: null, cachePerM: null, outputPerM: null };
  }

  function calcLlmCost(entry, price) {
    if (!price || !price.known) return null;
    var totalIn = Math.max(0, Number(entry.inputTokens) || 0);
    var cached = Math.min(totalIn, Math.max(0, Number(entry.cachedTokens) || 0));
    var missIn = totalIn - cached;
    var out = Math.max(0, Number(entry.outputTokens) || 0);
    var cacheRate = (typeof price.cachePerM === 'number' && isFinite(price.cachePerM))
      ? price.cachePerM
      : price.inputPerM;
    return (missIn * price.inputPerM + cached * cacheRate + out * price.outputPerM) / 1000000;
  }

  function resolveAsrPrice(provider, model, isLocal, customPricing) {
    var mk = buildModelKey(provider, model, '默认模型');
    var cp = customPricing && customPricing[mk];
    if (cp && typeof cp === 'object') {
      var ph = Number(cp.pricePerHour);
      if (isFinite(ph) && ph >= 0) {
        return { known: true, source: 'custom', pricePerHour: ph };
      }
    }
    if (isLocal || provider === 'local') {
      return { known: true, source: 'local', pricePerHour: 0 };
    }
    var mStr = String(model || '').trim();
    for (var i = 0; i < BUILTIN_ASR_PRICES.length; i++) {
      if (BUILTIN_ASR_PRICES[i].re.test(mStr)) {
        return { known: true, source: 'preset', pricePerHour: BUILTIN_ASR_PRICES[i].pricePerHour };
      }
    }
    return { known: false, source: 'unknown', pricePerHour: null };
  }

  function calcAsrCost(entry, price) {
    var paidSec = Math.max(0, Number(entry && entry.paidSec) || 0);
    // 全部在本地或云端每日免费额度内，即使未配付费单价也明确计为 ¥0
    if (paidSec === 0) return 0;
    if (!price || !price.known) return null;
    return (paidSec / 3600) * price.pricePerHour;
  }

  function computeDayCostSummary(llmStore, llmPricing, asrStore, asrPricing, dateKey, cloudFreeMin) {
    var dk = DATE_KEY_RE.test(String(dateKey || '')) ? String(dateKey) : getLocalDateKey();
    var llmCost = 0;
    var asrCost = 0;
    var llmUnpriced = 0;
    var asrUnpriced = 0;

    var llmDay = llmStore && llmStore.days && llmStore.days[dk];
    if (llmDay && typeof llmDay === 'object') {
      Object.keys(llmDay).forEach(function (mk) {
        var it = llmDay[mk];
        if (!it) return;
        var price = resolveLlmPrice(it.provider, it.model, it.isLocal, llmPricing);
        var c = calcLlmCost(it, price);
        if (c === null) llmUnpriced++;
        else llmCost += c;
      });
    }

    var asrDayRaw = asrStore && asrStore.days && asrStore.days[dk];
    var asrDay = resolveAsrDayEntries(asrDayRaw, cloudFreeMin);
    Object.keys(asrDay).forEach(function (mk) {
      var it = asrDay[mk];
      if (!it) return;
      var price = resolveAsrPrice(it.provider, it.model, it.isLocal, asrPricing);
      var c = calcAsrCost(it, price);
      if (c === null) asrUnpriced++;
      else asrCost += c;
    });

    return {
      dateKey: dk,
      llmCost: llmCost,
      asrCost: asrCost,
      totalCost: llmCost + asrCost,
      llmUnpriced: llmUnpriced,
      asrUnpriced: asrUnpriced
    };
  }

  function getDayCloudAsrUsedSec(asrStore, provider, dateKey) {
    var dk = DATE_KEY_RE.test(String(dateKey || '')) ? String(dateKey) : getLocalDateKey();
    var p = String(provider || '').trim().toLowerCase();
    var asrDay = asrStore && asrStore.days && asrStore.days[dk];
    if (!asrDay || typeof asrDay !== 'object') return 0;
    var sum = 0;
    Object.keys(asrDay).forEach(function (mk) {
      var it = asrDay[mk];
      if (!it || it.isLocal || it.provider === 'local') return;
      if (p && String(it.provider || '').toLowerCase() !== p) return;
      sum += Math.max(0, Math.round(Number(it.totalSec) || 0));
    });
    return sum;
  }

  root.BSKStats = {
    LLM_STATS_KEY:        LLM_STATS_KEY,
    LLM_PRICING_KEY:      LLM_PRICING_KEY,
    ASR_STATS_KEY:        ASR_STATS_KEY,
    ASR_PRICING_KEY:      ASR_PRICING_KEY,
    RETENTION_DAYS:       RETENTION_DAYS,
    LLM_PROVIDER_LABELS:  LLM_PROVIDER_LABELS,
    ASR_PROVIDER_LABELS:  ASR_PROVIDER_LABELS,
    BUILTIN_LLM_PRICES:   BUILTIN_LLM_PRICES,
    BUILTIN_ASR_PRICES:   BUILTIN_ASR_PRICES,
    getLocalDateKey:      getLocalDateKey,
    getDateKeyDaysAgo:    getDateKeyDaysAgo,
    isLocalEndpointUrl:   isLocalEndpointUrl,
    buildModelKey:        buildModelKey,
    normalizeDailyCostLimit:  normalizeDailyCostLimit,
    normalizeAsrDailyFreeMin: normalizeAsrDailyFreeMin,
    resolveAsrDayEntries:     resolveAsrDayEntries,
    pruneLlmStatsStore:       pruneLlmStatsStore,
    pruneAsrStatsStore:   pruneAsrStatsStore,
    resolveLlmPrice:      resolveLlmPrice,
    calcLlmCost:          calcLlmCost,
    resolveAsrPrice:      resolveAsrPrice,
    calcAsrCost:          calcAsrCost,
    computeDayCostSummary: computeDayCostSummary,
    getDayCloudAsrUsedSec: getDayCloudAsrUsedSec
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);
