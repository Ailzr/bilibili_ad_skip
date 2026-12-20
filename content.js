// B站跳广告插件 content.js v12.1
(function () {
  'use strict';

  if (window.__biliSkip) return;
  window.__biliSkip = true;

  var P = '[B站跳广告]';
  var LOG_LEVELS = { off: 0, error: 1, info: 2, debug: 3 };
  var currentLogLevel = LOG_LEVELS.info;

  function setLogLevel(level) {
    currentLogLevel = Object.prototype.hasOwnProperty.call(LOG_LEVELS, level)
      ? LOG_LEVELS[level]
      : LOG_LEVELS.info;
  }

  function formatLog(levelTag, scope, msg) {
    if (msg === undefined) {
      return P + '[' + levelTag + '] ' + String(scope || '');
    }
    return P + '[' + levelTag + '][' + scope + '] ' + String(msg || '');
  }

  function dbg(scope, msg) {
    if (currentLogLevel < LOG_LEVELS.debug) return;
    console.log(formatLog('DEBUG', scope, msg));
  }
  function log(scope, msg) {
    if (currentLogLevel < LOG_LEVELS.info) return;
    console.log(formatLog('INFO', scope, msg));
  }
  function warn(scope, msg) {
    if (currentLogLevel < LOG_LEVELS.error) return;
    console.warn(formatLog('WARN', scope, msg));
  }
  function error(scope, msg) {
    if (currentLogLevel < LOG_LEVELS.error) return;
    console.error(formatLog('ERROR', scope, msg));
  }

  // 启动即读取日志级别，并监听设置变更与缓存清理即时生效
  try {
    chrome.storage.sync.get(['logLevel'], function (res) {
      if (!chrome.runtime.lastError && res && res.logLevel) setLogLevel(res.logLevel);
    });
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(function (changes, areaName) {
        if (areaName === 'sync' && changes && changes.logLevel) {
          var nvLog = changes.logLevel.newValue;
          setLogLevel(nvLog);
          dbg('日志', '日志级别已同步为 ' + nvLog);
        }
        if (areaName === 'local' && changes && changes[CACHE_STORAGE_KEY]) {
          var nv = changes[CACHE_STORAGE_KEY].newValue;
          if (!nv || !Object.keys(nv).length) {
            lastApplied = {};
            dbg('缓存', '检测到 3 天分析缓存已清空，已重置本页防抖状态');
          }
        }
      });
    }
  } catch (e) {}

  // ── chrome.storage.local 缓存（3天有效 + 上限200条 + 跨页防抖）──
  var CACHE_STORAGE_KEY = 'bsk_ad_cache';
  var CACHE_TTL = 3 * 24 * 60 * 60 * 1000;
  var CACHE_MAX_ENTRIES = 200;
  var SUB_MEMO_TTL = 5 * 60 * 1000;
  var APPLY_DEDUP_MS = 30 * 1000;
  var inflight = {};
  var lastApplied = {};

  function loadAllCache() {
    return new Promise(function (resolve) {
      try {
        chrome.storage.local.get([CACHE_STORAGE_KEY], function (res) {
          if (chrome.runtime && chrome.runtime.lastError) { resolve({}); return; }
          var m = res && res[CACHE_STORAGE_KEY];
          resolve((m && typeof m === 'object') ? m : {});
        });
      } catch (e) { resolve({}); }
    });
  }

  function saveAllCache(map) {
    return new Promise(function (resolve) {
      try {
        var obj = {};
        obj[CACHE_STORAGE_KEY] = map;
        chrome.storage.local.set(obj, function () {
          if (chrome.runtime && chrome.runtime.lastError) {
            warn('缓存', '本地缓存写入失败: ' + chrome.runtime.lastError.message);
          }
          resolve();
        });
      } catch (e) {
        warn('缓存', '本地缓存写入失败: ' + e.message);
        resolve();
      }
    });
  }

  function loadSyncConfig(keys) {
    return new Promise(function (resolve) {
      try {
        chrome.storage.sync.get(keys, function (res) {
          if (chrome.runtime && chrome.runtime.lastError) { resolve({}); return; }
          resolve((res && typeof res === 'object') ? res : {});
        });
      } catch (e) { resolve({}); }
    });
  }

  function pruneCacheMap(map) {
    var now = Date.now();
    Object.keys(map).forEach(function (k) {
      var it = map[k];
      if (!it || !it.ts || now - it.ts > CACHE_TTL) delete map[k];
    });
    var keys = Object.keys(map);
    if (keys.length > CACHE_MAX_ENTRIES) {
      keys.sort(function (a, b) { return (map[a].ts || 0) - (map[b].ts || 0); });
      var excess = keys.length - CACHE_MAX_ENTRIES;
      for (var i = 0; i < excess; i++) delete map[keys[i]];
    }
    return map;
  }

  async function getCache(k) {
    var map = await loadAllCache();
    var it = map[k];
    if (!it || !it.ts || Date.now() - it.ts > CACHE_TTL) return null;
    return it;
  }

  async function setCache(k, data) {
    var map = await loadAllCache();
    map[k] = data;
    pruneCacheMap(map);
    await saveAllCache(map);
  }

  async function updateCacheFlags(k, patch) {
    if (!k || !patch) return;
    var map = await loadAllCache();
    if (!map[k]) return;
    Object.keys(patch).forEach(function (pk) { map[k][pk] = patch[pk]; });
    await saveAllCache(map);
  }

  function isFreshCache(c) {
    return c && c.ts && Date.now() - c.ts <= CACHE_TTL;
  }
  function shouldSkipDuplicateCacheApply(k) {
    return lastApplied[k] && Date.now() - lastApplied[k] < APPLY_DEDUP_MS;
  }
  function markCacheApplied(k) {
    lastApplied[k] = Date.now();
  }

  function sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, ms); });
  }

  // ── 悬浮通知 UI ───────────────────────────────────────
  var CSS_DONE = false;
  function injectCSS() {
    if (CSS_DONE) return;
    CSS_DONE = true;
    var s = document.createElement('style');
    s.textContent = [
      '#_bsk_anchor{position:absolute;bottom:52px;right:16px;z-index:9999;pointer-events:none;}',
      '#_bsk_card{',
      'background:rgba(10,12,20,.92);',
      'border:1px solid rgba(0,161,214,.6);',
      'border-radius:10px;',
      'padding:11px 14px;',
      'color:#e6edf3;',
      'font-size:12px;',
      "font-family:'PingFang SC','Microsoft YaHei',sans-serif;",
      'min-width:200px;max-width:280px;',
      'box-shadow:0 4px 20px rgba(0,0,0,.7);',
      'pointer-events:auto;',
      'transform:translateY(12px);opacity:0;',
      'transition:transform .28s ease,opacity .28s ease;',
      '}',
      '#_bsk_card.on{transform:translateY(0);opacity:1;}',
      '#_bsk_card .bsk-title{font-weight:600;color:#00a1d6;font-size:12px;margin-bottom:5px;display:flex;align-items:center;gap:5px;}',
      '#_bsk_card .bsk-body{color:#adbac7;font-size:11px;line-height:1.55;margin-bottom:9px;}',
      '#_bsk_card .bsk-btns{display:flex;gap:7px;}',
      '#_bsk_card .bsk-btn{',
      'flex:1;padding:5px 0;border-radius:6px;font-size:11px;font-weight:600;',
      'cursor:pointer;border:none;text-align:center;transition:opacity .15s;',
      '}',
      '#_bsk_card .bsk-btn:hover{opacity:.8;}',
      '#_bsk_card .bsk-btn-primary{background:#00a1d6;color:#fff;}',
      '#_bsk_card .bsk-btn-ghost{background:rgba(255,255,255,.08);color:#adbac7;border:1px solid rgba(255,255,255,.12);}',
      '#_bsk_card .bsk-extra{margin-top:7px;}',
      '#_bsk_card .bsk-btn-submit{width:100%;background:rgba(0,161,214,.14);color:#7ecfe8;border:1px solid rgba(0,161,214,.38);}',
      '#_bsk_card .bsk-btn-submit:hover:enabled{background:rgba(0,161,214,.24);opacity:1;}',
      '#_bsk_card .bsk-btn-submit:disabled{opacity:.75;cursor:default;}',
      '#_bsk_card .bsk-btn-submit.ok{background:rgba(63,185,80,.16);color:#56d364;border-color:rgba(63,185,80,.42);}',
      '#_bsk_card .bsk-btn-submit.err{background:rgba(248,81,73,.15);color:#f87171;border-color:rgba(248,81,73,.42);}',
      '#_bsk_card .bsk-submsg{margin-top:5px;font-size:10.5px;color:#8b949e;line-height:1.45;word-break:break-word;}',
      '#_bsk_status{position:absolute;bottom:52px;right:16px;z-index:9998;',
      'background:rgba(10,12,20,.82);border:1px solid #30363d;border-radius:6px;',
      'padding:5px 10px;color:#8b949e;font-size:11px;',
      "font-family:'PingFang SC','Microsoft YaHei',sans-serif;",
      'transition:opacity .3s;pointer-events:none;white-space:nowrap;}'
    ].join('');
    document.head.appendChild(s);
  }

  function getPlayerEl() {
    return document.querySelector('#bilibili-player')
      || document.querySelector('.bpx-player-container')
      || document.querySelector('.bilibili-player-video-wrap')
      || document.querySelector('video');
  }

  function ensureAnchor() {
    injectCSS();
    var existing = document.getElementById('_bsk_anchor');
    if (existing) return existing;

    var container = document.fullscreenElement || getPlayerEl();
    if (!container) return null;

    var cs = window.getComputedStyle(container);
    if (cs.position === 'static') container.style.position = 'relative';

    var anchor = document.createElement('div');
    anchor.id = '_bsk_anchor';
    container.appendChild(anchor);
    return anchor;
  }

  // ── 通知卡片 ──────────────────────────────────────────
  var cardTimer = null;

  function showCard(opts) {
    var anchor = ensureAnchor();
    if (!anchor) {
      anchor = document.getElementById('_bsk_anchor');
      if (!anchor) {
        injectCSS();
        anchor = document.createElement('div');
        anchor.id = '_bsk_anchor';
        anchor.style.cssText = 'position:fixed;bottom:80px;right:24px;z-index:2147483647;pointer-events:none;';
        document.body.appendChild(anchor);
      }
    }

    var card = document.getElementById('_bsk_card');
    if (!card) {
      card = document.createElement('div');
      card.id = '_bsk_card';
      anchor.appendChild(card);
    }

    var priBtn = opts.btnPrimary
      ? '<button class="bsk-btn bsk-btn-primary" id="_bsk_btn_pri">' + opts.btnPrimary.text + '</button>'
      : '';
    var ghostBtn = opts.btnGhost
      ? '<button class="bsk-btn bsk-btn-ghost" id="_bsk_btn_ghost">' + opts.btnGhost.text + '</button>'
      : '';
    var extraHtml = opts.btnExtra
      ? '<div class="bsk-extra"><button class="bsk-btn bsk-btn-submit' + (opts.btnExtra.cls ? ' ' + opts.btnExtra.cls : '') + '" id="_bsk_btn_extra"' + (opts.btnExtra.disabled ? ' disabled' : '') + '>' + opts.btnExtra.text + '</button><div class="bsk-submsg" id="_bsk_submsg" style="display:none"></div></div>'
      : '';

    card.innerHTML =
      '<div class="bsk-title">' + opts.title + '</div>' +
      '<div class="bsk-body">' + opts.body + '</div>' +
      '<div class="bsk-btns">' + priBtn + ghostBtn + '</div>' +
      extraHtml;

    var priEl = document.getElementById('_bsk_btn_pri');
    var ghostEl = document.getElementById('_bsk_btn_ghost');
    var extraEl = document.getElementById('_bsk_btn_extra');
    var subMsgEl = document.getElementById('_bsk_submsg');
    if (priEl && opts.btnPrimary) {
      priEl.onclick = function () {
        if (!opts.btnPrimary.keepOpen) dismissCard();
        opts.btnPrimary.cb(priEl, subMsgEl);
      };
    }
    if (ghostEl && opts.btnGhost) {
      ghostEl.onclick = function () {
        if (!opts.btnGhost.keepOpen) dismissCard();
        opts.btnGhost.cb(ghostEl, subMsgEl);
      };
    }
    if (extraEl && opts.btnExtra) {
      extraEl.onclick = function () {
        if (!opts.btnExtra.keepOpen) dismissCard();
        opts.btnExtra.cb(extraEl, subMsgEl);
      };
    }

    requestAnimationFrame(function () { card.classList.add('on'); });

    clearTimeout(cardTimer);
    if (opts.duration > 0) {
      cardTimer = setTimeout(dismissCard, opts.duration);
    }
  }

  function dismissCard() {
    clearTimeout(cardTimer);
    var card = document.getElementById('_bsk_card');
    if (card) card.classList.remove('on');
  }

  // ── 状态条 ────────────────────────────────────────────
  var stEl = null;
  function showStatus(msg) {
    injectCSS();
    ensureAnchor();
    if (!stEl) {
      stEl = document.createElement('div');
      stEl.id = '_bsk_status';
      document.body.appendChild(stEl);
    }
    stEl.textContent = msg;
    stEl.style.opacity = '1';
  }
  function hideStatus() { if (stEl) stEl.style.opacity = '0'; }

  // ── 时间工具 ──────────────────────────────────────────
  function fmtT(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    if (h > 0) return pad(h) + ':' + pad(m) + ':' + pad(s);
    return pad(m) + ':' + pad(s);
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  // ── SponsorBlock 计数器（有效跳过 & 提交次数）& 本地私有提交 ID ──
  var SB_SKIP_COUNT_KEY   = 'bsk_sb_skip_count';
  var SB_SUBMIT_COUNT_KEY = 'bsk_sb_submit_count';
  var SB_USER_ID_KEY      = 'bsk_sb_user_id';
  var _sbCountQueue = Promise.resolve();

  function adjustLocalCounter(storageKey, delta) {
    _sbCountQueue = _sbCountQueue.then(function () {
      return new Promise(function (resolve) {
        try {
          chrome.storage.local.get([storageKey], function (res) {
            if (chrome.runtime && chrome.runtime.lastError) { resolve(); return; }
            var cur = Math.max(0, parseInt(res && res[storageKey], 10) || 0);
            var next = Math.max(0, cur + delta);
            var obj = {};
            obj[storageKey] = next;
            chrome.storage.local.set(obj, function () { resolve(); });
          });
        } catch (e) { resolve(); }
      });
    });
    return _sbCountQueue;
  }

  function adjustSponsorSkipCount(delta) {
    dbg('统计', '调整 SponsorBlock 有效跳过计数 delta=' + delta);
    return adjustLocalCounter(SB_SKIP_COUNT_KEY, delta);
  }

  function adjustSponsorSubmitCount(delta) {
    dbg('统计', '调整 SponsorBlock 提交计数 delta=' + delta);
    return adjustLocalCounter(SB_SUBMIT_COUNT_KEY, delta);
  }

  // ── LLM / ASR 统计、免费额度与统一单日费用控制（依赖 stats_shared.js，最久保留 30 天）──
  var BSK = window.BSKStats;
  var LLM_STATS_KEY            = BSK ? BSK.LLM_STATS_KEY : 'bsk_llm_stats';
  var LLM_PRICING_KEY          = BSK ? BSK.LLM_PRICING_KEY : 'bsk_llm_pricing';
  var ASR_STATS_KEY            = BSK ? BSK.ASR_STATS_KEY : 'bsk_asr_stats';
  var ASR_PRICING_KEY          = BSK ? BSK.ASR_PRICING_KEY : 'bsk_asr_pricing';
  var LLM_STATS_RETENTION_DAYS = BSK ? BSK.RETENTION_DAYS : 30;
  var _llmStatsQueue           = Promise.resolve();
  var _asrStatsQueue           = Promise.resolve();

  function getLocalDateKey(ts) {
    return BSK.getLocalDateKey(ts);
  }

  function getDateKeyDaysAgo(daysAgo, baseDate) {
    return BSK.getDateKeyDaysAgo(daysAgo, baseDate);
  }

  function isLocalEndpointUrl(rawUrl) {
    return BSK.isLocalEndpointUrl(rawUrl);
  }

  function buildLlmModelKey(provider, model) {
    return BSK.buildModelKey(provider, model, '未记录模型');
  }

  function resolveLlmMeta(cfg) {
    cfg = cfg || {};
    var provider = cfg.llmProvider || 'deepseek';
    if (provider === 'custom') {
      var apiFormat = cfg.customApiFormat === 'anthropic' ? 'anthropic' : 'openai';
      var ep = normalizeEndpoint(cfg.customEndpoint, apiFormat) || String(cfg.customEndpoint || '');
      return {
        provider: 'custom',
        model: String(cfg.customModel || '').trim() || '自定义模型',
        isLocal: isLocalEndpointUrl(ep)
      };
    }
    if (provider === 'doubao') {
      return {
        provider: 'doubao',
        model: String(cfg.doubaoModel || 'doubao-seed-2-0-pro-260215').trim() || 'doubao-seed-2-0-pro-260215',
        isLocal: isLocalEndpointUrl(cfg.doubaoEndpoint || '')
      };
    }
    if (provider === 'qwen') {
      return {
        provider: 'qwen',
        model: String(cfg.qwenTextModel || 'qwen3.8-flash').trim() || 'qwen3.8-flash',
        isLocal: false
      };
    }
    return {
      provider: 'deepseek',
      model: String(cfg.llmModel || 'deepseek-flash').trim() || 'deepseek-flash',
      isLocal: false
    };
  }

  function updateLlmStatsEntry(dateKey, provider, model, isLocal, allowCreate, mutator) {
    _llmStatsQueue = _llmStatsQueue.then(function () {
      return new Promise(function (resolve) {
        try {
          chrome.storage.local.get([LLM_STATS_KEY], function (res) {
            if (chrome.runtime && chrome.runtime.lastError) { resolve(); return; }
            var nowDate = new Date();
            var store = BSK.pruneLlmStatsStore(res && res[LLM_STATS_KEY], nowDate).store;
            var dk = /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || '')) ? String(dateKey) : getLocalDateKey(nowDate);
            var cutoffKey = getDateKeyDaysAgo(LLM_STATS_RETENTION_DAYS - 1, nowDate);
            if (dk < cutoffKey) { resolve(); return; }

            var mk = buildLlmModelKey(provider, model);
            var dayBucket = store.days[dk];
            var entry = dayBucket && dayBucket[mk];
            if (!entry) {
              if (!allowCreate) { resolve(); return; }
              if (!dayBucket) { dayBucket = {}; store.days[dk] = dayBucket; }
              entry = {
                provider: String(provider || 'unknown'),
                model: String(model || '未记录模型'),
                isLocal: !!isLocal,
                calls: 0,
                skips: 0,
                inputTokens: 0,
                cachedTokens: 0,
                outputTokens: 0,
                estimatedCalls: 0
              };
              dayBucket[mk] = entry;
            } else if (isLocal) {
              entry.isLocal = true;
            }

            mutator(entry);

            entry.calls = Math.max(0, parseInt(entry.calls, 10) || 0);
            entry.skips = Math.max(0, parseInt(entry.skips, 10) || 0);
            entry.inputTokens = Math.max(0, parseInt(entry.inputTokens, 10) || 0);
            entry.cachedTokens = Math.min(entry.inputTokens, Math.max(0, parseInt(entry.cachedTokens, 10) || 0));
            entry.outputTokens = Math.max(0, parseInt(entry.outputTokens, 10) || 0);
            entry.estimatedCalls = Math.max(0, parseInt(entry.estimatedCalls, 10) || 0);

            if (entry.calls === 0 && entry.skips === 0 && entry.inputTokens === 0 && entry.outputTokens === 0) {
              delete dayBucket[mk];
              if (!Object.keys(dayBucket).length) delete store.days[dk];
            }

            var obj = {};
            obj[LLM_STATS_KEY] = store;
            chrome.storage.local.set(obj, function () { resolve(); });
          });
        } catch (e) { resolve(); }
      });
    });
    return _llmStatsQueue;
  }

  function recordAsrUsage(provider, model, isLocal, durationSec, cloudFreeMin, bytes) {
    var dur = Math.max(0, Math.round(Number(durationSec) || 0));
    var bLen = Math.max(0, Math.round(Number(bytes) || 0));
    var mName = String(model || '').trim() || '默认模型';
    var freeLimitSec = BSK.normalizeAsrDailyFreeMin(cloudFreeMin, 120) * 60;
    _asrStatsQueue = _asrStatsQueue.then(function () {
      return new Promise(function (resolve) {
        try {
          chrome.storage.local.get([ASR_STATS_KEY], function (res) {
            if (chrome.runtime && chrome.runtime.lastError) { resolve(); return; }
            var nowDate = new Date();
            var store = BSK.pruneAsrStatsStore(res && res[ASR_STATS_KEY], nowDate).store;
            var dk = getLocalDateKey(nowDate);
            var mk = BSK.buildModelKey(provider, mName, '默认模型');
            var entryIsLocal = !!isLocal || provider === 'local';
            var usedCloudBefore = entryIsLocal ? 0 : BSK.getDayCloudAsrUsedSec(store, provider, dk);
            if (!store.days[dk]) store.days[dk] = {};
            var entry = store.days[dk][mk];
            if (!entry) {
              entry = {
                provider: String(provider || 'unknown'),
                model: mName,
                isLocal: entryIsLocal,
                calls: 0,
                totalSec: 0,
                freeSec: 0,
                paidSec: 0,
                bytes: 0
              };
              store.days[dk][mk] = entry;
            } else if (entryIsLocal) {
              entry.isLocal = true;
            }
            entry.calls += 1;
            var freePart = 0;
            var paidPart = 0;
            if (entry.isLocal) {
              freePart = dur;
            } else {
              var remainFree = Math.max(0, freeLimitSec - usedCloudBefore);
              freePart = Math.min(dur, remainFree);
              paidPart = Math.max(0, dur - freePart);
            }
            entry.freeSec += freePart;
            entry.paidSec += paidPart;
            entry.totalSec = entry.freeSec + entry.paidSec;
            entry.bytes += bLen;

            var obj = {};
            obj[ASR_STATS_KEY] = store;
            chrome.storage.local.set(obj, function () { resolve(); });
          });
        } catch (e) { resolve(); }
      });
    });
    return _asrStatsQueue;
  }

  async function loadBudgetContext(cfg) {
    await _llmStatsQueue;
    await _asrStatsQueue;
    var cloudFreeMin = BSK.normalizeAsrDailyFreeMin(cfg && cfg.asrDailyFreeMin, 120);
    return new Promise(function (resolve) {
      var nowDate = new Date();
      var todayKey = getLocalDateKey(nowDate);
      var emptyCtx = {
        todayKey: todayKey,
        llmStore: { version: 1, days: {} },
        llmPricing: {},
        asrStore: { version: 1, days: {} },
        asrPricing: {},
        todaySummary: { dateKey: todayKey, llmCost: 0, asrCost: 0, totalCost: 0, llmUnpriced: 0, asrUnpriced: 0 }
      };
      try {
        chrome.storage.local.get([LLM_STATS_KEY, LLM_PRICING_KEY, ASR_STATS_KEY, ASR_PRICING_KEY], function (res) {
          if (chrome.runtime && chrome.runtime.lastError) { resolve(emptyCtx); return; }
          res = res || {};
          var llmStore = BSK.pruneLlmStatsStore(res[LLM_STATS_KEY], nowDate).store;
          var asrStore = BSK.pruneAsrStatsStore(res[ASR_STATS_KEY], nowDate).store;
          var llmPricing = (res[LLM_PRICING_KEY] && typeof res[LLM_PRICING_KEY] === 'object') ? res[LLM_PRICING_KEY] : {};
          var asrPricing = (res[ASR_PRICING_KEY] && typeof res[ASR_PRICING_KEY] === 'object') ? res[ASR_PRICING_KEY] : {};
          var todaySummary = BSK.computeDayCostSummary(llmStore, llmPricing, asrStore, asrPricing, todayKey, cloudFreeMin);
          resolve({
            todayKey: todayKey,
            llmStore: llmStore,
            llmPricing: llmPricing,
            asrStore: asrStore,
            asrPricing: asrPricing,
            todaySummary: todaySummary
          });
        });
      } catch (e) {
        resolve(emptyCtx);
      }
    });
  }

  function makeBudgetBlockedError(reason, shortStatus) {
    var err = new Error(reason || '已触发费用或免费额度限制');
    err.budgetBlocked = true;
    err.shortStatus = shortStatus || reason || '已触发额度限制';
    return err;
  }

  async function checkLlmDailyBudget(cfg, provider, model, isLocal, estInputTokens) {
    var limit = BSK.normalizeDailyCostLimit(cfg && cfg.dailyCostLimitRmb);
    if (limit < 0) return { allowed: true };

    var ctx = await loadBudgetContext(cfg);
    var price = BSK.resolveLlmPrice(provider, model, isLocal, ctx.llmPricing);
    // 免费本地或单价设为 0 的模型不受费用上限拦截
    if (price.known && price.inputPerM === 0 && price.outputPerM === 0) {
      return { allowed: true };
    }

    var todayCost = ctx.todaySummary.totalCost;
    if (todayCost >= limit - 1e-9) {
      return {
        allowed: false,
        reason: '今日 LLM+ASR 合计费用已达上限（¥' + todayCost.toFixed(4) + ' / ¥' + limit + '），已暂停付费 LLM 分析',
        shortStatus: '今日费用已达上限（¥' + limit + '），已跳过'
      };
    }

    if (price.known && estInputTokens > 0) {
      var estCost = (estInputTokens * price.inputPerM + 60 * price.outputPerM) / 1000000;
      if (estCost > 0 && todayCost + estCost > limit + 1e-9) {
        return {
          allowed: false,
          reason: '本次 LLM 预估费用 ¥' + estCost.toFixed(4) + ' 将超出单日上限（今日已用 ¥' + todayCost.toFixed(4) + ' / 上限 ¥' + limit + '），已跳过',
          shortStatus: '本次将超单日上限（¥' + limit + '），已跳过'
        };
      }
      dbg('预算', 'LLM 预算通过: ' + provider + '/' + model + ' 今日 ¥' + todayCost.toFixed(4) + ' + 预估 ¥' + estCost.toFixed(4) + ' <= 上限 ¥' + limit);
    } else if (!price.known) {
      dbg('预算', '模型 ' + provider + '/' + model + ' 未配置单价，无法预估本次费用，仅按已记录费用校验单日上限');
    } else {
      dbg('预算', 'LLM 前置预算通过: 今日 ¥' + todayCost.toFixed(4) + ' / 上限 ¥' + limit);
    }

    return { allowed: true };
  }

  async function checkAsrQuotasAndBudget(cfg, asr, durationSec) {
    var needSec = Math.max(0, Math.round(Number(durationSec) || 0));
    if (asr.isLocal) {
      dbg('预算', 'ASR 本地通道放行（免费不限额）dur=' + needSec + 's');
      return { allowed: true, useFreeQuota: true, estFreeSec: needSec, estPaidSec: 0, freeMin: 0 };
    }

    var ctx = await loadBudgetContext(cfg);
    var freeMin = BSK.normalizeAsrDailyFreeMin(cfg && cfg.asrDailyFreeMin, 120);
    var freeLimitSec = freeMin * 60;
    var usedSec = BSK.getDayCloudAsrUsedSec(ctx.asrStore, asr.provider, ctx.todayKey);
    var remainFreeSec = Math.max(0, freeLimitSec - usedSec);
    var estFreeSec = Math.min(needSec, remainFreeSec);
    var estPaidSec = Math.max(0, needSec - estFreeSec);
    dbg('预算', 'ASR 额度评估: provider=' + asr.provider + ' 今日已用=' + (usedSec / 60).toFixed(1) + 'm / 免费额度=' + freeMin + 'm, 本次=' + (needSec / 60).toFixed(1) + 'm (免费' + (estFreeSec / 60).toFixed(1) + 'm + 计费' + (estPaidSec / 60).toFixed(1) + 'm), freeOnly=' + !!(cfg && cfg.asrFreeOnly === true));

    // Gate A：云端 ASR 不额外扣费（开启后超出每日免费额度即停止调用）
    if (cfg && cfg.asrFreeOnly === true) {
      var exceeds = needSec > 0 ? (estPaidSec > 0) : (remainFreeSec <= 0);
      if (exceeds) {
        return {
          allowed: false,
          isFreeQuotaBlock: true,
          reason: asr.label + ' 今日已用 ' + (usedSec / 60).toFixed(1) + ' 分钟，本视频 ' + (needSec / 60).toFixed(1) + ' 分钟将超出每日免费额度 ' + freeMin + ' 分钟（已开启不额外扣费）',
          shortStatus: '今日云端免费 ASR 额度不足，已跳过'
        };
      }
      return { allowed: true, useFreeQuota: true, estFreeSec: estFreeSec, estPaidSec: 0, freeMin: freeMin };
    }

    // 即使未开启「不额外扣费」，只要本次时长完全落在每日免费额度内，也记 ¥0 且不受单日费用上限拦截
    if ((needSec > 0 && estPaidSec === 0) || (needSec === 0 && remainFreeSec > 0)) {
      return { allowed: true, useFreeQuota: true, estFreeSec: estFreeSec, estPaidSec: 0, freeMin: freeMin };
    }

    // Gate B：统一单日总费用上限（仅针对超出每日免费额度的计费部分 estPaidSec）
    var limit = BSK.normalizeDailyCostLimit(cfg && cfg.dailyCostLimitRmb);
    if (limit < 0) return { allowed: true, useFreeQuota: estFreeSec > 0, estFreeSec: estFreeSec, estPaidSec: estPaidSec, freeMin: freeMin };

    var price = BSK.resolveAsrPrice(asr.provider, asr.model || '默认模型', false, ctx.asrPricing);
    if (price.known && price.pricePerHour === 0) {
      return { allowed: true, useFreeQuota: estFreeSec > 0, estFreeSec: estFreeSec, estPaidSec: estPaidSec, freeMin: freeMin };
    }

    var todayCost = ctx.todaySummary.totalCost;
    if (todayCost >= limit - 1e-9) {
      return {
        allowed: false,
        reason: '今日 LLM+ASR 合计费用已达上限（¥' + todayCost.toFixed(4) + ' / ¥' + limit + '），已暂停付费云端 ASR',
        shortStatus: '今日费用已达上限（¥' + limit + '），已跳过 ASR'
      };
    }

    if (price.known && estPaidSec > 0) {
      var estCost = (estPaidSec / 3600) * price.pricePerHour;
      if (estCost > 0 && todayCost + estCost > limit + 1e-9) {
        return {
          allowed: false,
          reason: '本次 ' + asr.label + ' 超出免费额度部分（' + (estPaidSec / 60).toFixed(1) + ' 分钟）预估费用 ¥' + estCost.toFixed(4) + ' 将超出单日上限（今日已用 ¥' + todayCost.toFixed(4) + ' / 上限 ¥' + limit + '），已跳过',
          shortStatus: '本次 ASR 将超单日上限（¥' + limit + '）'
        };
      }
    } else if (!price.known) {
      dbg('预算', 'ASR 模型 ' + asr.provider + '/' + (asr.model || '默认模型') + ' 未配置单价，无法预估本次费用');
    }

    return { allowed: true, useFreeQuota: estFreeSec > 0, estFreeSec: estFreeSec, estPaidSec: estPaidSec, freeMin: freeMin };
  }

  function estimateTokensFromText(text) {
    var s = String(text || '');
    if (!s) return 0;
    var cjkMatches = s.match(/[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/g);
    var cjk = cjkMatches ? cjkMatches.length : 0;
    var other = Math.max(0, s.length - cjk);
    return Math.max(1, Math.ceil(cjk * 0.75 + other * 0.35));
  }

  function extractLLMUsage(rawUsage, apiFormat, estInputText, estOutputText) {
    var inputTokens = 0;
    var cachedTokens = 0;
    var outputTokens = 0;
    var estimated = false;

    if (rawUsage && typeof rawUsage === 'object') {
      if (apiFormat === 'anthropic') {
        var baseIn = Math.max(0, Number(rawUsage.input_tokens) || 0);
        var cacheRead = Math.max(0, Number(rawUsage.cache_read_input_tokens) || 0);
        var cacheCreate = Math.max(0, Number(rawUsage.cache_creation_input_tokens) || 0);
        inputTokens = Math.round(baseIn + cacheRead + cacheCreate);
        cachedTokens = Math.min(inputTokens, Math.round(cacheRead));
        outputTokens = Math.max(0, Math.round(Number(rawUsage.output_tokens) || 0));
      } else {
        var hit = Math.max(0, Number(rawUsage.prompt_cache_hit_tokens)
          || Number(rawUsage.prompt_tokens_details && rawUsage.prompt_tokens_details.cached_tokens)
          || Number(rawUsage.input_tokens_details && rawUsage.input_tokens_details.cached_tokens)
          || 0);
        var miss = Math.max(0, Number(rawUsage.prompt_cache_miss_tokens) || 0);
        var pTok = Math.max(0, Number(rawUsage.prompt_tokens) || Number(rawUsage.input_tokens) || (hit + miss) || 0);
        var cTok = Math.max(0, Number(rawUsage.completion_tokens) || Number(rawUsage.output_tokens) || 0);
        inputTokens = Math.round(pTok);
        cachedTokens = Math.min(inputTokens, Math.round(hit));
        outputTokens = Math.round(cTok);
      }
    }

    if (inputTokens === 0 && outputTokens === 0) {
      inputTokens = estimateTokensFromText(estInputText);
      outputTokens = estimateTokensFromText(estOutputText);
      cachedTokens = 0;
      estimated = true;
    }

    return {
      inputTokens: inputTokens,
      cachedTokens: cachedTokens,
      outputTokens: outputTokens,
      estimated: estimated
    };
  }

  function recordLlmCallUsage(provider, model, isLocal, usage) {
    if (!usage) return Promise.resolve();
    return updateLlmStatsEntry(getLocalDateKey(), provider, model, isLocal, true, function (entry) {
      entry.calls += 1;
      entry.inputTokens += Math.max(0, parseInt(usage.inputTokens, 10) || 0);
      entry.cachedTokens += Math.max(0, parseInt(usage.cachedTokens, 10) || 0);
      entry.outputTokens += Math.max(0, parseInt(usage.outputTokens, 10) || 0);
      if (usage.estimated) entry.estimatedCalls += 1;
    });
  }

  function recordLlmSkipDelta(provider, model, dateKey, delta, isLocal) {
    var d = parseInt(delta, 10) || 0;
    if (!d) return Promise.resolve();
    dbg('统计', '记录 LLM 跳过变更 ' + provider + '/' + model + ' date=' + (dateKey || getLocalDateKey()) + ' delta=' + (d > 0 ? '+' + d : d));
    return updateLlmStatsEntry(dateKey || getLocalDateKey(), provider, model, isLocal, d > 0, function (entry) {
      entry.skips = Math.max(0, entry.skips + d);
    });
  }

  function getOrCreateSponsorUserId() {
    return new Promise(function (resolve) {
      var makeId = function () {
        var bytes = new Uint8Array(18);
        crypto.getRandomValues(bytes);
        return Array.prototype.map.call(bytes, function (b) {
          return (b < 16 ? '0' : '') + b.toString(16);
        }).join('');
      };
      try {
        chrome.storage.local.get([SB_USER_ID_KEY], function (res) {
          var existing = (!chrome.runtime.lastError && res && res[SB_USER_ID_KEY]) ? String(res[SB_USER_ID_KEY]) : '';
          if (existing.length >= 30) { resolve(existing); return; }
          var fresh = makeId();
          var obj = {};
          obj[SB_USER_ID_KEY] = fresh;
          chrome.storage.local.set(obj, function () { resolve(fresh); });
        });
      } catch (e) {
        resolve(makeId());
      }
    });
  }

  // ── 广告监控（核心修复：定时轮询 video 元素）───────────
  var mon = null;
  var monitorTimer = null;
  var monitorCleanups = [];

  function startMonitor(s, e, autoSkip, meta) {
    stopMonitor();
    meta = meta || {};
    mon = {
      start: s,
      end: e,
      autoSkip: autoSkip,
      notified: false,
      undone: false,
      source: meta.source || 'llm',
      cacheKey: meta.cacheKey || '',
      bvid: meta.bvid || '',
      cid: meta.cid || '',
      duration: Number(meta.duration) || 0,
      sbServer: meta.sbServer || '',
      sbCounted: !!meta.sbCounted,
      llmProvider: meta.llmProvider || '',
      llmModel: meta.llmModel || '',
      llmIsLocal: !!meta.llmIsLocal,
      llmCounted: !!meta.llmCounted,
      llmSkipDate: meta.llmSkipDate || '',
      submitted: !!meta.submitted,
      submitting: false
    };
    dbg('监控', '启动广告监控 ' + fmtT(s) + ' → ' + fmtT(e) + ' [模式=' + (autoSkip ? '自动' : '手动') + ', 来源=' + mon.source + ']');
    pollVideo();
  }

  function pollVideo() {
    if (!mon) return;

    var v = document.querySelector('video');
    if (v) {
      // 给当前 video 绑定一次性的 timeupdate
      if (!v._bskBound) {
        v._bskBound = true;
        var localMon = mon;

        function tick() {
          if (!localMon || localMon.undone) return;
          var ct = v.currentTime;

          // 用户手动拖回到广告段之前 → 重置 notified 允许再次触发
          if (localMon.notified && ct < localMon.start) {
            localMon.notified = false;
            dbg('监控', '检测到回拉进度条，重置当前广告段触发状态');
          }

          if (localMon.notified) return;
          if (ct >= localMon.start && ct < localMon.end) {
            localMon.notified = true;
            if (localMon.autoSkip) {
              doSkip(v, localMon);
            } else {
              doAsk(v, localMon);
            }
          }
        }

        v.addEventListener('timeupdate', tick);
        monitorCleanups.push(function () {
          v.removeEventListener('timeupdate', tick);
          v._bskBound = false;
        });
      }
    }

    // 继续轮询（直到 mon 被清掉）
    clearTimeout(monitorTimer);
    monitorTimer = setTimeout(pollVideo, 500);
  }

  function makeSubmitBtnOpt(localMon) {
    if (!localMon || !localMon.sbServer || localMon.source === 'sponsorblock') return null;
    var text = localMon.submitted
      ? '✅ 已提交空降坐标'
      : (localMon.submitting ? '⏳ 提交中...' : '📤 提交空降坐标');
    return {
      text: text,
      cls: localMon.submitted ? 'ok' : '',
      disabled: !!(localMon.submitted || localMon.submitting),
      keepOpen: true,
      cb: function (btnEl, subMsgEl) {
        submitSponsorSegment(localMon, btnEl, subMsgEl);
      }
    };
  }

  function doSkip(v, localMon) {
    var s = localMon.start;
    var e = localMon.end;
    log('监控', '自动跳过 ' + fmtT(s) + ' → ' + fmtT(e) + (localMon.source === 'sponsorblock' ? ' [SponsorBlock]' : ' [AI]'));
    v.currentTime = e;
    if (localMon.source === 'sponsorblock' && !localMon.sbCounted) {
      localMon.sbCounted = true;
      adjustSponsorSkipCount(1);
      updateCacheFlags(localMon.cacheKey, { sbCounted: true });
    } else if (localMon.source === 'llm' && !localMon.llmCounted) {
      localMon.llmCounted = true;
      localMon.llmSkipDate = getLocalDateKey();
      recordLlmSkipDelta(localMon.llmProvider, localMon.llmModel, localMon.llmSkipDate, 1, localMon.llmIsLocal);
      updateCacheFlags(localMon.cacheKey, { llmCounted: true, llmSkipDate: localMon.llmSkipDate });
    }
    showCard({
      title: localMon.source === 'sponsorblock' ? '⚡ SponsorBlock 已自动跳过' : '⏭ 已自动跳过广告',
      body:  '广告片段：' + fmtT(s) + ' ~ ' + fmtT(e),
      btnPrimary: { text: '↩ 撤回', cb: function () {
        var vv = document.querySelector('video');
        if (vv) { vv.currentTime = s; log('监控', '已撤回自动跳过，回到 ' + fmtT(s)); }
        localMon.undone = true;
        if (localMon.source === 'sponsorblock' && localMon.sbCounted) {
          localMon.sbCounted = false;
          adjustSponsorSkipCount(-1);
          updateCacheFlags(localMon.cacheKey, { sbCounted: false });
        } else if (localMon.source === 'llm' && localMon.llmCounted) {
          localMon.llmCounted = false;
          var undoDate = localMon.llmSkipDate || getLocalDateKey();
          localMon.llmSkipDate = '';
          recordLlmSkipDelta(localMon.llmProvider, localMon.llmModel, undoDate, -1, localMon.llmIsLocal);
          updateCacheFlags(localMon.cacheKey, { llmCounted: false, llmSkipDate: '' });
        }
      }},
      btnGhost: { text: '知道了', cb: function () {} },
      btnExtra: makeSubmitBtnOpt(localMon),
      duration: 8000
    });
  }

  function safePlay(v) {
    if (!v || typeof v.play !== 'function') return;
    try {
      var p = v.play();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  }

  function doAsk(v, localMon) {
    var s = localMon.start;
    var e = localMon.end;
    dbg('监控', '命中疑似广告区间，弹出确认卡 ' + fmtT(s) + ' → ' + fmtT(e));
    var submitOpt = makeSubmitBtnOpt(localMon);
    showCard({
      title: localMon.source === 'sponsorblock' ? '⚡ SponsorBlock 商单片段' : '📢 检测到疑似广告',
      body:  '广告片段：' + fmtT(s) + ' ~ ' + fmtT(e) + '<br>是否跳过？',
      btnPrimary: { text: '⏭ 跳过广告', cb: function () {
        var vv = document.querySelector('video');
        if (vv) { vv.currentTime = e; safePlay(vv); log('监控', '手动跳过 ' + fmtT(s) + ' → ' + fmtT(e)); }
        if (localMon.source === 'sponsorblock' && !localMon.sbCounted) {
          localMon.sbCounted = true;
          adjustSponsorSkipCount(1);
          updateCacheFlags(localMon.cacheKey, { sbCounted: true });
        } else if (localMon.source === 'llm' && !localMon.llmCounted) {
          localMon.llmCounted = true;
          localMon.llmSkipDate = getLocalDateKey();
          recordLlmSkipDelta(localMon.llmProvider, localMon.llmModel, localMon.llmSkipDate, 1, localMon.llmIsLocal);
          updateCacheFlags(localMon.cacheKey, { llmCounted: true, llmSkipDate: localMon.llmSkipDate });
        }
        // 开启了 SponsorBlock 且为 AI 识别结果时，跳完再给一次确认提交与撤回窗口
        var postSubmitOpt = makeSubmitBtnOpt(localMon);
        if (postSubmitOpt) {
          showCard({
            title: '⏭ 已跳过广告',
            body:  '广告片段：' + fmtT(s) + ' ~ ' + fmtT(e) + '<br>若定位准确，可点击下方按钮贡献空降坐标',
            btnPrimary: { text: '↩ 撤回', cb: function () {
              var v2 = document.querySelector('video');
              if (v2) { v2.currentTime = s; log('监控', '已撤回手动跳过，回到 ' + fmtT(s)); }
              localMon.undone = true;
              if (localMon.source === 'llm' && localMon.llmCounted) {
                localMon.llmCounted = false;
                var undoDate = localMon.llmSkipDate || getLocalDateKey();
                localMon.llmSkipDate = '';
                recordLlmSkipDelta(localMon.llmProvider, localMon.llmModel, undoDate, -1, localMon.llmIsLocal);
                updateCacheFlags(localMon.cacheKey, { llmCounted: false, llmSkipDate: '' });
              }
            }},
            btnGhost: { text: '知道了', cb: function () {} },
            btnExtra: postSubmitOpt,
            duration: 8000
          });
        }
      }},
      btnGhost: { text: '继续观看', cb: function () {
        var vv = document.querySelector('video');
        if (vv) safePlay(vv);
        dbg('监控', '用户选择继续观看当前片段');
      }},
      btnExtra: submitOpt,
      duration: 0
    });
  }

  function stopMonitor() {
    clearTimeout(monitorTimer);
    monitorTimer = null;
    while (monitorCleanups.length) {
      try { monitorCleanups.pop()(); } catch (e) {}
    }
    if (mon) {
      // 清理所有 video 的绑定标记（下次 poll 会重新绑定）
      document.querySelectorAll('video').forEach(function (v) { v._bskBound = false; });
    }
    mon = null;
    dismissCard();
  }

  // ── B站 API ───────────────────────────────────────────
  function getVid() {
    var u = location.href;
    var bv = u.match(/\/video\/(BV[a-zA-Z0-9]+)/);
    if (bv) return { type: 'bvid', value: bv[1], key: bv[1] };
    var av = u.match(/\/video\/av(\d+)/);
    if (av) return { type: 'aid', value: av[1], key: 'av' + av[1] };
    return null;
  }

  async function getInfo(vid) {
    var p = vid.type === 'bvid' ? 'bvid=' + vid.value : 'aid=' + vid.value;
    var r = await fetch('https://api.bilibili.com/x/web-interface/view?' + p, { credentials: 'include' });
    if (!r.ok) throw new Error('视频信息 HTTP ' + r.status);
    var d = await r.json();
    if (d.code !== 0) throw new Error('视频信息失败: ' + d.message);
    return d.data;
  }

  async function getSubtitles(aid, cid) {
    var r = await fetch('https://api.bilibili.com/x/player/wbi/v2?aid=' + aid + '&cid=' + cid, { credentials: 'include' });
    if (!r.ok) throw new Error('字幕列表 HTTP ' + r.status);
    var d = await r.json();
    var list = (d.data && d.data.subtitle && d.data.subtitle.subtitles) ? d.data.subtitle.subtitles : [];
    dbg('字幕', '可用轨道 ' + list.length + ' 条: ' + list.map(function (s) { return s.lan_doc; }).join(', '));
    return list;
  }

  async function fetchSubContent(url) {
    var u = url.startsWith('//') ? 'https:' + url : url;
    var r = await fetch(u);
    if (!r.ok) throw new Error('字幕下载 HTTP ' + r.status);
    return r.json();
  }

  function isAI(s) {
    var l = (s.lan || '').toLowerCase();
    var d = (s.lan_doc || '').toLowerCase();
    return l.startsWith('ai') || d.includes('ai') || d.includes('自动生成');
  }

  // ── 字幕提取（两种版本：带时间轴 / 纯文本）────────────
  function getPageIndex() {
    var m = location.search.match(/[?&]p=(\d+)/);
    return m ? Math.max(1, parseInt(m[1], 10) || 1) : 1;
  }

  function getCurrentCacheKey() {
    var vid = getVid();
    return vid ? (vid.key + '_p' + getPageIndex()) : null;
  }

  function resolvePageInfo(info) {
    var pages = Array.isArray(info && info.pages) ? info.pages : [];
    var page = pages[getPageIndex() - 1] || pages[0] || {};
    return {
      cid: page.cid || (info && info.cid),
      duration: page.duration || (info && info.duration) || 0,
      pageCount: pages.length || 1
    };
  }

  function pickBestSub(subs) {
    var zhAI = subs.filter(function (s) { return /zh/i.test(s.lan || '') && isAI(s); });
    var zhCC = subs.filter(function (s) { return /zh/i.test(s.lan || '') && !isAI(s); });
    var aiAll = subs.filter(isAI);
    return zhAI[0] || zhCC[0] || aiAll[0] || subs[0];
  }

  // 带时间轴：每行 [mm:ss] 内容
  function buildTimedText(body) {
    return body.map(function (it) {
      var c = String(it.content || '').trim();
      if (!c) return '';
      return '[' + fmtT(it.from) + '] ' + c;
    }).filter(function (l) { return l; }).join('\n');
  }

  // 超长字幕分段：超过 15000 字直接按段切分（带 45 秒重叠）
  var SUB_CHUNK_THRESHOLD   = 15000;
  var SUB_CHUNK_SIZE        = 15000;
  var SUB_CHUNK_OVERLAP_SEC = 45;

  function parseLineTimeSec(line) {
    var m = String(line || '').match(/^\[(\d+):(\d{2})(?::(\d{2}))?\]/);
    if (!m) return null;
    if (m[3] !== undefined) return parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3], 10);
    return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
  }

  function splitTimedLines(text, maxChars, overlapSec) {
    var lines = String(text || '').split('\n').filter(function (l) { return l; });
    if (!lines.length) return [];

    // 预计算每个位置到末尾的字符数，用于均匀分段（避免出现 15000 + 500 这种极短尾段）
    var suffixLen = new Array(lines.length + 1);
    suffixLen[lines.length] = 0;
    for (var i = lines.length - 1; i >= 0; i--) {
      suffixLen[i] = lines[i].length + (i < lines.length - 1 ? 1 + suffixLen[i + 1] : 0);
    }

    var totalLen = suffixLen[0];
    if (totalLen <= maxChars) return [lines.join('\n')];

    var estOverlap = overlapSec > 0 ? Math.min(800, Math.floor(maxChars * 0.05)) : 0;
    var totalChunks = Math.max(2, Math.ceil(Math.max(1, totalLen - estOverlap) / Math.max(1, maxChars - estOverlap)));

    var chunks = [];
    var idx = 0;
    while (idx < lines.length) {
      var startIdx = idx;
      var remainingLen = suffixLen[idx];
      var target = maxChars;
      if (remainingLen > maxChars) {
        var remainingChunks = Math.max(totalChunks - chunks.length, Math.ceil(remainingLen / maxChars));
        target = Math.min(maxChars, Math.ceil(remainingLen / remainingChunks));
      }

      var cur = [];
      var len = 0;
      while (idx < lines.length) {
        var line = lines[idx];
        var add = (cur.length ? 1 : 0) + line.length;
        if (cur.length > 0 && len + add > target) break;
        cur.push(line);
        len += add;
        idx++;
      }
      chunks.push(cur.join('\n'));
      if (idx >= lines.length) break;

      // 段间保留 overlapSec 重叠，避免广告跨在切分边界处被截断
      var lastT = parseLineTimeSec(cur[cur.length - 1]);
      if (cur.length > 1 && lastT !== null && overlapSec > 0) {
        var back = idx;
        var minBack = Math.max(startIdx + 1, idx - Math.max(1, Math.floor(cur.length * 0.3)));
        while (back > minBack) {
          var t = parseLineTimeSec(lines[back - 1]);
          if (t === null || t > lastT || lastT - t > overlapSec) break;
          back--;
        }
        if (back > startIdx && back < idx) idx = back;
      }
    }
    return chunks;
  }

  function mergeAdSegments(segments) {
    if (!segments.length) return null;
    var sorted = segments.slice().sort(function (a, b) { return a.start_time - b.start_time; });
    var merged = [{ start_time: sorted[0].start_time, end_time: sorted[0].end_time }];
    for (var i = 1; i < sorted.length; i++) {
      var prev = merged[merged.length - 1];
      var cur = sorted[i];
      if (cur.start_time <= prev.end_time + 15) {
        if (cur.end_time > prev.end_time) prev.end_time = cur.end_time;
      } else {
        merged.push({ start_time: cur.start_time, end_time: cur.end_time });
      }
    }
    merged.sort(function (a, b) { return (b.end_time - b.start_time) - (a.end_time - a.start_time); });
    return { has_ad: true, start_time: merged[0].start_time, end_time: merged[0].end_time };
  }

  // 纯文本：按语义合并零碎字幕行，停顿处换段
  function buildPlainText(body) {
    var paras = [];
    var buf = '';
    var lastTo = null;

    // 上一行结尾是中文则直接拼接，是拉丁字符则补一个空格
    var isCJK = function (ch) { return /[\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]/.test(ch); };
    var needSpace = function (prev, next) {
      if (!/[A-Za-z0-9]/.test(next.charAt(0))) return false;
      return !isCJK(prev.charAt(prev.length - 1));
    };

    body.forEach(function (it) {
      var c = String(it.content || '').trim();
      if (!c) return;

      var gap = (lastTo === null) ? 0 : (it.from - lastTo);
      if (buf && gap > 2.5) { paras.push(buf); buf = ''; }

      if (buf && needSpace(buf, c)) buf += ' ';
      buf += c;
      lastTo = (typeof it.to === 'number') ? it.to : it.from;

      if (/[。！？!?…；;.]$/.test(c) && buf.length >= 20) { paras.push(buf); buf = ''; }
      else if (buf.length >= 200) { paras.push(buf); buf = ''; }
    });
    if (buf) paras.push(buf);

    return paras.join('\n');
  }

  var subMemo = {};   // cid|lan -> { ts, data }

  async function loadSubtitleBundle(aid, cid, preferLan) {
    var subs = await getSubtitles(aid, cid);
    if (!subs.length) throw new Error('该视频没有可用字幕');

    var target = null;
    if (preferLan) {
      target = subs.filter(function (s) { return s.lan === preferLan; })[0] || null;
    }
    if (!target) target = pickBestSub(subs);

    var memoKey = cid + '|' + target.lan;
    var memo = subMemo[memoKey];
    if (memo && Date.now() - memo.ts < SUB_MEMO_TTL) return memo.data;

    var data = await fetchSubContent(target.subtitle_url);
    if (!data || !Array.isArray(data.body) || !data.body.length) throw new Error('字幕内容为空');

    var bundle = {
      source: target.lan_doc || target.lan,
      lan: target.lan,
      isAI: isAI(target),
      count: data.body.length,
      timed: buildTimedText(data.body),
      plain: buildPlainText(data.body),
      list: subs.map(function (s) {
        return { lan: s.lan, label: s.lan_doc || s.lan, ai: isAI(s) };
      })
    };

    var now = Date.now();
    Object.keys(subMemo).forEach(function (mk) {
      if (now - subMemo[mk].ts >= SUB_MEMO_TTL) delete subMemo[mk];
    });
    subMemo[memoKey] = { ts: now, data: bundle };
    return bundle;
  }

  // ── 弹窗消息：提取字幕 ────────────────────────────────
  try {
    chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
      if (!msg || msg.type !== 'BSK_GET_SUBS') return;

      (async function () {
        try {
          var vid = getVid();
          if (!vid) throw new Error('当前页面不是 B 站视频页');
          dbg('字幕', '收到弹窗字幕提取请求 vid=' + vid.key + ' lan=' + (msg.lan || '默认'));

          var info = await getInfo(vid);
          var page = resolvePageInfo(info);
          var bundle = await loadSubtitleBundle(info.aid, page.cid, msg.lan);
          dbg('字幕', '弹窗字幕返回: ' + bundle.source + ' (' + bundle.count + ' 条)');

          sendResponse({
            ok: true,
            title: info.title,
            duration: page.duration,
            cid: page.cid,
            source: bundle.source,
            lan: bundle.lan,
            isAI: bundle.isAI,
            count: bundle.count,
            timed: bundle.timed,
            plain: bundle.plain,
            list: bundle.list
          });
        } catch (e) {
          dbg('字幕', '弹窗字幕提取失败: ' + ((e && e.message) || e));
          sendResponse({ ok: false, error: e.message || String(e) });
        }
      })();

      return true;   // 异步响应
    });
  } catch (e) {}

  // ── 弹幕 ──────────────────────────────────────────────
  async function getDanmaku(cid) {
    var r = await fetch('https://comment.bilibili.com/' + cid + '.xml');
    if (!r.ok) throw new Error('弹幕 HTTP ' + r.status);
    var text = await r.text();
    var doc = new DOMParser().parseFromString(text, 'text/xml');
    var items = [];
    doc.querySelectorAll('d').forEach(function (node) {
      var p = (node.getAttribute('p') || '').split(',');
      var t = parseFloat(p[0]);
      var s = (node.textContent || '').trim();
      if (!isNaN(t) && s) items.push({ t: t, s: s });
    });
    items.sort(function (a, b) { return a.t - b.t; });
    return items;
  }

  function isAirdrop(text) {
    return /空降\s*\d+[:：分]\d+(?:[:：秒]\d+)?/.test(text) || /^空降\d+$/.test(text.trim());
  }
  function isThanks(text) {
    return /^(谢谢|感谢)/.test(text);
  }
  function extractAirdropTime(text) {
    var mh = text.match(/空降\s*(\d+)[:：](\d{2})[:：](\d{2})/);
    if (mh) return parseInt(mh[1], 10) * 3600 + parseInt(mh[2], 10) * 60 + parseInt(mh[3], 10);
    var m = text.match(/空降\s*(\d+)[:：分](\d+)/);
    if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    var m2 = text.match(/空降\s*(\d+)/);
    if (m2) return parseInt(m2[1], 10);
    return null;
  }

  function danmakuToText(items, duration, sampleSize) {
    if (!items.length) return null;
    sampleSize = Math.max(3, Math.min(15, parseInt(sampleSize) || 3));

    var BUCKET = 5;
    var buckets = {};
    items.forEach(function (item) {
      var k = Math.floor(item.t / BUCKET) * BUCKET;
      if (!buckets[k]) buckets[k] = { normal: [], airdrop: [], thanks: [], total: 0 };
      var b = buckets[k];
      b.total++;
      if (isAirdrop(item.s)) {
        if (b.airdrop.length < 3) b.airdrop.push(item.s);
      } else if (isThanks(item.s)) {
        if (b.thanks.length < 3) b.thanks.push(item.s);
      } else {
        var last = b.normal[b.normal.length - 1];
        if (last !== item.s && b.normal.length < sampleSize) b.normal.push(item.s);
      }
    });

    var lines = [];
    var keys = Object.keys(buckets).map(Number).sort(function (a, b) { return a - b; });
    keys.forEach(function (k) {
      var b = buckets[k];
      var total = b.total;
      if (b.airdrop.length === 0 && b.thanks.length === 0 && b.normal.length < 2) return;
      var parts = [];
      if (b.airdrop.length > 0) parts.push('[⭐空降] ' + b.airdrop.join(' | '));
      if (b.thanks.length > 0)  parts.push('[⭐感谢] ' + b.thanks.join(' | '));
      if (b.normal.length > 0)  parts.push(b.normal.join(' / '));
      lines.push('[' + fmtT(k) + '] (' + total + '条) ' + parts.join(' | '));
    });

    var allAirdrop = items.filter(function (i) { return isAirdrop(i.s); });
    var airdropSummary = '';
    if (allAirdrop.length > 0) {
      airdropSummary = '\n\n【空降弹幕汇总】\n'
        + allAirdrop.slice(0, 20).map(function (i) {
          var ts = extractAirdropTime(i.s);
          return fmtT(i.t) + ' 发: "' + i.s + '"' + (ts !== null ? '（指向 ' + fmtT(ts) + '）' : '');
        }).join('\n');
    }

    var header = '视频时长: ' + fmtT(duration || 0) + '\n'
      + '弹幕时间轴（⭐空降=发弹幕时间通常是广告起点、指向时间通常是广告终点；⭐感谢=通常是广告结束/正片恢复信号）：\n';
    return header + lines.join('\n') + airdropSummary;
  }

  // ── LLM 结果解析 ─────────────────────────────────────
  function stripOuterCodeFence(s) {
    s = String(s || '').trim();
    var re = /^```(?:json)?\s*([\s\S]*?)```$/im;
    var m = s.match(re);
    return m ? m[1].trim() : s;
  }

  function extractBalancedJsonObject(text) {
    var i = text.indexOf('{');
    if (i < 0) return null;
    var depth = 0;
    var inStr = false;
    var esc = false;
    for (var j = i; j < text.length; j++) {
      var c = text[j];
      if (esc) { esc = false; continue; }
      if (inStr) {
        if (c === '\\') { esc = true; continue; }
        if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') { inStr = true; continue; }
      if (c === '{') depth++;
      else if (c === '}') {
        depth--;
        if (depth === 0) return text.slice(i, j + 1);
      }
    }
    return null;
  }

  function parseTimeValue(v) {
    if (typeof v === 'number') return isFinite(v) ? Math.round(v) : NaN;
    if (typeof v === 'string') {
      var s = v.trim();
      if (!s) return NaN;
      var hm = s.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
      if (hm) {
        if (hm[3] !== undefined) return parseInt(hm[1], 10) * 3600 + parseInt(hm[2], 10) * 60 + parseInt(hm[3], 10);
        return parseInt(hm[1], 10) * 60 + parseInt(hm[2], 10);
      }
      var n = Number(s);
      return isFinite(n) ? Math.round(n) : NaN;
    }
    return NaN;
  }

  function normalizeAdResult(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    var hasAd;
    if (typeof obj.has_ad === 'boolean') hasAd = obj.has_ad;
    else if (typeof obj.has_ad === 'string') {
      var low = obj.has_ad.trim().toLowerCase();
      if (low === 'true') hasAd = true;
      else if (low === 'false') hasAd = false;
      else return null;
    } else {
      return null;
    }
    if (!hasAd) return { has_ad: false, start_time: 0, end_time: 0 };
    var st = parseTimeValue(obj.start_time);
    var en = parseTimeValue(obj.end_time);
    if (!isFinite(st) || !isFinite(en) || st < 0 || en <= st) return null;
    return { has_ad: true, start_time: st, end_time: en };
  }

  function parseLenientAdJson(text) {
    var s = String(text || '');
    var hasM = s.match(/"has_ad"\s*:\s*"?(true|false)"?/i);
    if (!hasM) return null;
    var has_ad = hasM[1].toLowerCase() === 'true';
    if (!has_ad) return { has_ad: false, start_time: 0, end_time: 0 };
    var stM = s.match(/"start_time"\s*:\s*"?(\d+(?:\.\d+)?|\d+:\d{2}(?::\d{2})?)"?/);
    var enM = s.match(/"end_time"\s*:\s*"?(\d+(?:\.\d+)?|\d+:\d{2}(?::\d{2})?)"?/);
    if (!stM || !enM) return null;
    return normalizeAdResult({ has_ad: true, start_time: stM[1], end_time: enM[1] });
  }

  function applyParsedResult(p, autoSkip, quiet, meta) {
    var norm = normalizeAdResult(p);
    if (!norm) {
      if (!quiet) warn('结果', '广告结果无效，跳过应用');
      hideStatus();
      return;
    }
    if (!quiet) dbg('结果', 'has_ad=' + norm.has_ad + ' start=' + norm.start_time + ' end=' + norm.end_time);
    if (norm.has_ad) {
      startMonitor(norm.start_time, norm.end_time, autoSkip, meta);
    } else if (!quiet) {
      log('结果', '未检测到商单广告');
    }
    hideStatus();
  }

  function parseLLMOutput(raw) {
    if (raw == null || String(raw).trim() === '') return null;

    var s0 = stripOuterCodeFence(raw);
    var clean = stripOuterCodeFence(s0.split('`json').join('').split('`').join('').trim());

    var tryParse = function (txt) {
      try { return normalizeAdResult(JSON.parse(txt)); } catch (e) { return null; }
    };

    var p = tryParse(clean);
    if (!p) {
      var sub = extractBalancedJsonObject(clean) || extractBalancedJsonObject(String(raw || ''));
      if (sub) p = tryParse(sub);
    }
    if (!p) {
      var m = String(raw || '').match(/\{[^{}]*\}/);
      if (m) p = tryParse(m[0]);
    }
    if (!p) p = parseLenientAdJson(clean) || parseLenientAdJson(String(raw || ''));
    return p;
  }

  function saveResultCache(k, result, meta) {
    meta = meta || {};
    dbg('缓存', '写入 3 天缓存 key=' + k + ' source=' + (meta.source || 'llm') + ' has_ad=' + !!(result && result.has_ad));
    return setCache(k, {
      ts: Date.now(),
      result: result,
      source: meta.source || 'llm',
      bvid: meta.bvid || '',
      cid: meta.cid || '',
      duration: Number(meta.duration) || 0,
      sbCounted: !!meta.sbCounted,
      llmProvider: meta.llmProvider || '',
      llmModel: meta.llmModel || '',
      llmIsLocal: !!meta.llmIsLocal,
      llmCounted: !!meta.llmCounted,
      llmSkipDate: meta.llmSkipDate || '',
      submitted: !!meta.submitted
    });
  }

  var DEFAULT_PROMPT_SUBTITLE = '你是B站视频商单广告检测助手。我会提供视频标题和带时间轴的字幕（每行格式为 [mm:ss] 内容 或 [hh:mm:ss] 内容），请判断视频中是否存在UP主口播的商业广告/恰饭/赞助推广片段。\n\n【识别标准】\n1. 属于广告：UP主在正片中插入或片头/片尾口播的第三方商业推广，常见特征包括：生硬或丝滑转场引入产品、集中介绍卖点/参数/价格优惠、引导点击评论区置顶链接/小黄车/领券/下单/搜口令等（如转转、妙界、拼多多、各类数码/按摩仪/零食/游戏/APP推广等，不限于此）。\n2. 不属于广告：结合视频标题判断，若视频主题本身就是评测/介绍/讨论某产品或品牌，其正文内容不算广告；仅顺口提及品牌、无导购意图的片段不算广告；单纯的“一键三连/点赞关注/充电”等互动不算广告。\n3. 拿不准时宁可判定无广告，避免误跳正片。\n\n【时间范围确定】\n- start_time：广告转场或口播推广开始的那句字幕时间，转换为整数秒（如 03:25 -> 205）。\n- end_time：推广结束、正片恢复的那句字幕时间（或最后一句导购/领券字幕结束后的时间），转换为整数秒，且必须大于 start_time。\n- 若存在多段广告，返回最主要/最长的一段。\n\n【输出格式】\n严格只返回一行合法 JSON，不要任何解释、不要 Markdown 代码块。has_ad 必须为布尔值 true 或 false；start_time、end_time 为整数秒。\n有广告示例：{"has_ad":true,"start_time":120,"end_time":180}\n无广告示例：{"has_ad":false,"start_time":0,"end_time":0}';

  var DEFAULT_PROMPT_DANMAKU = '你是B站视频商单广告检测助手。我会提供视频标题，以及带时间轴的字幕（格式 [mm:ss] 内容）或无字幕时的弹幕时间轴数据，请判断视频中是否存在UP主口播的商业广告/恰饭/赞助推广片段。\n\n【识别标准】\n1. 属于广告：UP主在正片中插入或片头/片尾口播的第三方商业推广，常见特征包括：转场引入产品、集中介绍卖点/参数/优惠、引导点击评论区置顶链接/小黄车/领券/下单/搜口令等（如转转、妙界、拼多多、各类数码/按摩仪/零食/游戏/APP推广等，不限于此）。\n2. 不属于广告：结合视频标题判断，若视频主题本身就是评测/介绍/讨论某产品或品牌，其正文内容不算广告；仅顺口提及品牌、无导购意图的不算广告；单纯的“一键三连/点赞关注/充电”等互动不算广告。\n3. 拿不准时宁可判定无广告，避免误跳正片。\n\n【字幕定位规则】（输入为字幕时）\n- start_time：广告转场或口播推广开始的那句字幕时间（整数秒，如 03:25 -> 205）。\n- end_time：推广结束、正片恢复的那句字幕时间（整数秒，且大于 start_time）。\n\n【弹幕数据说明与定位规则】（输入为弹幕时间轴时）\n- 格式：[时间] (弹幕数) 弹幕内容，末尾可能附带【空降弹幕汇总】。\n- ⭐空降 标记（强信号）：发出空降弹幕的时间点通常是广告起始点（start_time）；弹幕中指向的目标时间（如“空降5:35”中的 5:35）通常是广告结束点（end_time）。请结合【空降弹幕汇总】取多数观众共识，忽略个别玩梗或明显异常的空降。\n- ⭐感谢 标记（辅助信号）：如“谢谢xxx”“感谢赞助/指路”等，常出现在正片恢复处，可用于佐证 end_time。\n- 结合周围普通弹幕（如“恰饭”“转转”“妙界”“丝滑”“猝不及防”等）交叉验证，排除非广告片段的空降（如跳过片头/高能预警）。\n\n【输出格式】\n若存在多段广告，返回最主要/最长的一段。严格只返回一行合法 JSON，不要任何解释、不要 Markdown 代码块。has_ad 必须为布尔值 true 或 false；start_time、end_time 为整数秒。\n有广告示例：{"has_ad":true,"start_time":120,"end_time":180}\n无广告示例：{"has_ad":false,"start_time":0,"end_time":0}';

  function resolveSystemPrompt(cfg) {
    var useDanmakuPrompt = cfg.danmakuFallback === true;
    var raw = String(useDanmakuPrompt ? (cfg.llmPromptDanmaku || '') : (cfg.llmPromptSubtitle || '')).trim();
    return raw || (useDanmakuPrompt ? DEFAULT_PROMPT_DANMAKU : DEFAULT_PROMPT_SUBTITLE);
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

  function makeCancelledError() {
    var ce = new Error('视频已切换，中止当前分析');
    ce.cancelled = true;
    return ce;
  }

  // ── 通用后台代理（GET / ASR 音频分片上传）─────────────
  function getViaBackground(endpoint, headers, timeoutMs, extSignal) {
    if (extSignal && extSignal.aborted) return Promise.reject(makeCancelledError());
    var requestId = 'get_' + Date.now() + '_' + Math.random().toString(36).slice(2);

    return new Promise(function (resolve, reject) {
      var settled = false;

      var cleanup = function () {
        clearTimeout(timer);
        if (extSignal) extSignal.removeEventListener('abort', onExtAbort);
      };

      var abortInBackground = function () {
        try { chrome.runtime.sendMessage({ type: 'BSK_FETCH_ABORT', requestId: requestId }); } catch (e) {}
      };

      var onExtAbort = function () {
        if (settled) return;
        settled = true;
        cleanup();
        abortInBackground();
        reject(makeCancelledError());
      };

      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        if (extSignal) extSignal.removeEventListener('abort', onExtAbort);
        abortInBackground();
        reject(new Error('请求超时（' + Math.round(timeoutMs / 1000) + 's）'));
      }, timeoutMs);

      if (extSignal) extSignal.addEventListener('abort', onExtAbort, { once: true });

      try {
        chrome.runtime.sendMessage({
          type: 'BSK_GET_FETCH',
          requestId: requestId,
          endpoint: endpoint,
          headers: headers || {},
          timeoutMs: timeoutMs
        }, function (resp) {
          if (settled) return;
          settled = true;
          cleanup();
          if (chrome.runtime && chrome.runtime.lastError) {
            reject(new Error('后台代理不可用: ' + chrome.runtime.lastError.message));
            return;
          }
          if (!resp || !resp.success) {
            if (resp && resp.aborted) {
              reject(new Error('请求超时（' + Math.round(timeoutMs / 1000) + 's）'));
              return;
            }
            reject(new Error((resp && resp.error) || '后台 GET 请求失败'));
            return;
          }
          resolve({ status: resp.status, ok: resp.okStatus, text: resp.text });
        });
      } catch (e) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(e);
      }
    });
  }

  function uint8ToBase64(bytes) {
    var parts = [];
    var step = 0x8000;
    for (var i = 0; i < bytes.length; i += step) {
      var sub = bytes.subarray(i, Math.min(i + step, bytes.length));
      parts.push(String.fromCharCode.apply(null, sub));
    }
    return btoa(parts.join(''));
  }

  function uploadAudioViaBackground(endpoint, headers, fields, audioBytes, filename, mimeType, timeoutMs, extSignal) {
    if (extSignal && extSignal.aborted) return Promise.reject(makeCancelledError());

    return new Promise(function (resolve, reject) {
      var settled = false;
      var port = null;

      var cleanup = function () {
        if (extSignal) extSignal.removeEventListener('abort', onExtAbort);
      };

      var closePort = function () {
        if (!port) return;
        try { port.disconnect(); } catch (e) {}
        port = null;
      };

      var onExtAbort = function () {
        if (settled) return;
        settled = true;
        cleanup();
        try { if (port) port.postMessage({ type: 'abort' }); } catch (e) {}
        closePort();
        reject(makeCancelledError());
      };

      if (extSignal) extSignal.addEventListener('abort', onExtAbort, { once: true });

      try {
        port = chrome.runtime.connect({ name: 'bsk_asr_upload' });
      } catch (e) {
        settled = true;
        cleanup();
        reject(new Error('无法连接后台上传通道: ' + ((e && e.message) || e)));
        return;
      }

      port.onMessage.addListener(function (msg) {
        if (settled || !msg || msg.type !== 'result') return;
        settled = true;
        cleanup();
        closePort();
        if (!msg.success) {
          if (msg.aborted && !msg.timedOut) {
            reject(makeCancelledError());
            return;
          }
          reject(new Error(msg.error || 'ASR 后台上传失败'));
          return;
        }
        resolve({ status: msg.status, ok: msg.okStatus, text: msg.text });
      });

      port.onDisconnect.addListener(function () {
        if (settled) return;
        settled = true;
        cleanup();
        var lastErr = chrome.runtime && chrome.runtime.lastError && chrome.runtime.lastError.message;
        reject(new Error(lastErr ? ('ASR 后台通道断开: ' + lastErr) : 'ASR 后台上传通道意外断开'));
      });

      try {
        port.postMessage({
          type: 'meta',
          endpoint: endpoint,
          headers: headers || {},
          fields: fields || [],
          filename: filename || 'audio.m4a',
          mimeType: mimeType || 'audio/mp4',
          timeoutMs: timeoutMs || 180000
        });

        // 1.5MB 分片（3 的倍数，避免单条消息过大并保持 base64 无内联填充）
        var CHUNK_SIZE = 3 * 512 * 1024;
        for (var offset = 0; offset < audioBytes.length; offset += CHUNK_SIZE) {
          if (settled) return;
          var slice = audioBytes.subarray(offset, Math.min(offset + CHUNK_SIZE, audioBytes.length));
          port.postMessage({ type: 'chunk', data: uint8ToBase64(slice) });
        }
        port.postMessage({ type: 'eof' });
      } catch (e) {
        if (!settled) {
          settled = true;
          cleanup();
          closePort();
          reject(new Error('音频传输失败: ' + ((e && e.message) || e)));
        }
      }
    });
  }

  // ── 播放意图等待 ───────────────────────────────────────
  async function waitForPlayIntent(delaySec, runCtx) {
    var targetMs = Math.max(0, Math.min(120, Number(delaySec) || 0)) * 1000;
    if (targetMs <= 0) return true;

    dbg('流程', '等待播放意图确认（需前景实际播放 ' + Math.round(targetMs / 1000) + ' 秒）');
    var watchedMs = 0;
    var lastPlayingTs = null;

    while (watchedMs < targetMs) {
      if (runCtx && runCtx.isStale()) return false;
      var v = document.querySelector('video');
      var playing = !document.hidden && !!(v && !v.paused && !v.ended && v.readyState >= 2);
      var now = Date.now();
      if (playing) {
        if (lastPlayingTs !== null) {
          watchedMs += Math.min(1000, Math.max(0, now - lastPlayingTs));
        }
        lastPlayingTs = now;
      } else {
        lastPlayingTs = null;
      }
      if (watchedMs >= targetMs) break;
      await sleep(400);
    }
    var ok = !(runCtx && runCtx.isStale());
    if (ok) dbg('流程', '播放意图已确认（累计前景播放 ' + (watchedMs / 1000).toFixed(1) + ' 秒）');
    return ok;
  }

  // ── SponsorBlock 兼容服务端（自定义地址 · 查询 & 手动提交）──
  function normalizeSponsorBlockServer(rawUrl) {
    var u = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!u || !isValidHttpUrl(u)) return '';
    u = u.replace(/\/api\/skipSegments$/i, '').replace(/\/api$/i, '').replace(/\/+$/, '');
    return isValidHttpUrl(u) ? u : '';
  }

  async function sha256Hex(str) {
    var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(str || '')));
    return Array.prototype.map.call(new Uint8Array(buf), function (b) {
      return (b < 16 ? '0' : '') + b.toString(16);
    }).join('');
  }

  async function querySponsorBlock(serverBase, bvid, cid, pageCount, runCtx) {
    if (!serverBase || !bvid || !window.crypto || !crypto.subtle) return null;
    try {
      var hash = await sha256Hex(bvid);
      if (runCtx && runCtx.isStale()) return null;
      var prefix = hash.slice(0, 4);
      var url = serverBase + '/api/skipSegments/' + prefix
        + '?categories=' + encodeURIComponent('["sponsor"]')
        + '&actionTypes=' + encodeURIComponent('["skip"]');
      dbg('空降', '查询 SponsorBlock: server=' + serverBase + ' bvid=' + bvid + ' prefix=' + prefix);

      var res = await getViaBackground(url, { Accept: 'application/json' }, 6000, runCtx && runCtx.signal);
      if (runCtx && runCtx.isStale()) return null;
      if (res.status === 404) {
        dbg('空降', 'SponsorBlock 未收录此视频');
        return null;
      }
      if (!res.ok) {
        dbg('空降', 'SponsorBlock 查询返回 HTTP ' + res.status);
        return null;
      }

      var list = JSON.parse(res.text);
      if (!Array.isArray(list) || !list.length) return null;

      var matched = list.filter(function (item) { return item && item.videoID === bvid; });
      if (!matched.length) return null;

      var cidStr = cid ? String(cid) : '';
      var exactCid = matched.filter(function (item) { return item.cid && String(item.cid) === cidStr; });
      var targetEntries = exactCid.length
        ? exactCid
        : (pageCount <= 1 ? matched.filter(function (item) { return !item.cid; }) : []);
      if (!targetEntries.length && pageCount <= 1) targetEntries = matched;

      var hits = [];
      targetEntries.forEach(function (entry) {
        var segs = Array.isArray(entry.segments) ? entry.segments : [];
        segs.forEach(function (seg) {
          if (!seg || seg.category !== 'sponsor') return;
          if (seg.actionType && seg.actionType !== 'skip') return;
          if (!Array.isArray(seg.segment) || seg.segment.length < 2) return;
          var s = Math.floor(Number(seg.segment[0]));
          var e = Math.ceil(Number(seg.segment[1]));
          if (isFinite(s) && isFinite(e) && s >= 0 && e > s) {
            hits.push({ start_time: s, end_time: e });
          }
        });
      });

      if (!hits.length) return null;
      return mergeAdSegments(hits);
    } catch (e) {
      if (e && e.cancelled) throw e;
      dbg('空降', 'SponsorBlock 查询跳过: ' + ((e && e.message) || e));
      return null;
    }
  }

  async function submitSponsorSegment(localMon, btnEl, subMsgEl) {
    if (!localMon || !localMon.sbServer || localMon.submitted || localMon.submitting) return;
    localMon.submitting = true;
    var getLiveBtn = function () {
      return (btnEl && btnEl.isConnected) ? btnEl : (mon === localMon ? document.getElementById('_bsk_btn_extra') : null);
    };
    var getLiveMsg = function () {
      return (subMsgEl && subMsgEl.isConnected) ? subMsgEl : (mon === localMon ? document.getElementById('_bsk_submsg') : null);
    };
    var showMsg = function (txt, color) {
      var m = getLiveMsg();
      if (!m) return;
      m.textContent = txt;
      m.style.color = color || '#8b949e';
      m.style.display = txt ? 'block' : 'none';
    };

    var curBtn = getLiveBtn();
    if (curBtn) {
      curBtn.disabled = true;
      curBtn.classList.remove('ok', 'err');
      curBtn.textContent = '⏳ 提交中...';
    }
    showMsg('', '');

    try {
      var bvid = localMon.bvid;
      var cid = localMon.cid;
      var duration = localMon.duration;
      if (!bvid || !cid) {
        var vid = getVid();
        if (vid) {
          var info = await getInfo(vid);
          var page = resolvePageInfo(info);
          bvid = bvid || info.bvid || (vid.type === 'bvid' ? vid.value : '');
          cid = cid || page.cid;
          duration = duration || page.duration;
          localMon.bvid = bvid;
          localMon.cid = cid;
          localMon.duration = duration;
        }
      }
      if (!bvid) throw new Error('未能获取视频 BV 号');

      var videoEl = document.querySelector('video');
      var liveDuration = (videoEl && isFinite(videoEl.duration) && videoEl.duration > 0)
        ? Math.round(videoEl.duration * 1000) / 1000
        : (Number(duration) || 0);
      var userId = await getOrCreateSponsorUserId();

      var payload = {
        videoID: bvid,
        userID: userId,
        userAgent: 'bilibili_ad_skip/1.7.1',
        videoDuration: liveDuration,
        segments: [{
          segment: [localMon.start, localMon.end],
          category: 'sponsor',
          actionType: 'skip',
          description: ''
        }]
      };
      if (cid) payload.cid = String(cid);

      var endpoint = localMon.sbServer + '/api/skipSegments';
      dbg('空降', '提交空降坐标: ' + endpoint + ' bvid=' + bvid + ' [' + localMon.start + 's ~ ' + localMon.end + 's]');
      var res = await fetchViaBackground(
        endpoint,
        { 'Content-Type': 'application/json', Accept: 'application/json' },
        JSON.stringify(payload),
        15000,
        null
      );

      curBtn = getLiveBtn();
      if (res.ok) {
        localMon.submitted = true;
        adjustSponsorSubmitCount(1);
        updateCacheFlags(localMon.cacheKey, { submitted: true });
        log('空降', '已提交空降坐标: ' + bvid + ' ' + fmtT(localMon.start) + ' ~ ' + fmtT(localMon.end));
        if (curBtn) {
          curBtn.textContent = '✅ 已提交空降坐标';
          curBtn.classList.add('ok');
          curBtn.disabled = true;
        }
        showMsg('感谢贡献！空降坐标已提交至 ' + localMon.sbServer, '#56d364');
      } else if (res.status === 409) {
        localMon.submitted = true;
        updateCacheFlags(localMon.cacheKey, { submitted: true });
        if (curBtn) {
          curBtn.textContent = 'ℹ️ 已有相近坐标';
          curBtn.classList.add('ok');
          curBtn.disabled = true;
        }
        showMsg('服务端已存在相近时间段的标注，无需重复提交', '#8b949e');
      } else {
        var errDetail = String(res.text || '').trim().slice(0, 100);
        throw new Error('HTTP ' + res.status + (errDetail ? '：' + errDetail : ''));
      }
    } catch (e) {
      warn('空降', '提交空降坐标失败: ' + ((e && e.message) || e));
      curBtn = getLiveBtn();
      if (curBtn) {
        curBtn.textContent = '❌ 提交失败（重试）';
        curBtn.classList.add('err');
        curBtn.disabled = false;
      }
      showMsg('提交失败：' + ((e && e.message) || e), '#f87171');
    } finally {
      localMon.submitting = false;
    }
  }

  // ── UP 主置顶评论 & 简介商单线索检测 ────────────────────
  var COMMERCIAL_LINK_RE = /(taobao\.com|tmall\.com|jd\.com|pinduoduo\.com|yangkeduo\.com|b23\.tv|mall\.bilibili\.com|gaoneng|tb\.cn|u\.jd\.com|s\.click|cm\.bilibili\.com|go\.bilibili\.com|bilibili:\/\/mall|shop|item\.|goods)/i;
  var PINNED_PROMO_KW_RE = /(领券|优惠券|满减|立减|下单|同款|拼多多|淘宝|京东|天猫|小黄车|蓝链|购物车|淘口令|口令|折扣|到手价|限时福利|专属福利|粉丝福利|专属链接|点击下方|点击链接|商品链接|官方旗舰店|赞助|商单|恰饭|转转|妙界)/i;
  var DESC_PROMO_KW_RE   = /(领券|优惠券|满减|立减|下单|淘宝|京东|拼多多|b23\.tv|专属链接|粉丝福利|限时福利|到手价|商单|由.+赞助|感谢.+赞助|官方旗舰店)/i;

  function cleanDescForPromoCheck(desc) {
    // 剔除常规“商务合作/联系邮箱”行，避免把每个 UP 主固定签名误判为商单
    return String(desc || '')
      .split(/\r?\n/)
      .filter(function (line) {
        return !/(商务合作|商业合作|商务联系|合作邮箱|联系邮箱|投稿邮箱|商务微信|商务QQ|business|cooperation)/i.test(line);
      })
      .join('\n');
  }

  async function fetchPinnedCommentSignal(aid, ownerMid, desc, runCtx) {
    var result = {
      hasTop: false,
      hasBlueLink: false,
      hasPromoKeyword: false,
      hasDescPromo: false,
      isCommercialSuspect: false,
      reason: '',
      llmHint: ''
    };

    var cleanedDesc = cleanDescForPromoCheck(desc);
    if (DESC_PROMO_KW_RE.test(cleanedDesc)) {
      result.hasDescPromo = true;
    }

    var controller = new AbortController();
    var onExtAbort = function () { controller.abort(); };
    if (runCtx && runCtx.signal) {
      if (runCtx.signal.aborted) controller.abort();
      else runCtx.signal.addEventListener('abort', onExtAbort, { once: true });
    }
    var timer = setTimeout(function () { controller.abort(); }, 8000);

    try {
      var r = await fetch('https://api.bilibili.com/x/v2/reply/main?type=1&oid=' + aid + '&mode=3&next=0', {
        credentials: 'include',
        signal: controller.signal
      });
      if (r.ok) {
        var d = await r.json();
        var top = (d && d.data && d.data.upper && d.data.upper.top) || null;
        if (!top && d && d.data && Array.isArray(d.data.top_replies) && d.data.top_replies.length) {
          top = d.data.top_replies.filter(function (it) {
            return ownerMid && it && String(it.mid) === String(ownerMid);
          })[0] || d.data.top_replies[0];
        }

        if (top && top.content) {
          result.hasTop = true;
          var msg = String(top.content.message || '').trim();
          var jumpMap = (top.content.jump_url && typeof top.content.jump_url === 'object') ? top.content.jump_url : {};
          var linkTitles = [];

          Object.keys(jumpMap).forEach(function (k) {
            var item = jumpMap[k];
            if (!item || typeof item !== 'object') return;
            var extra = item.extra || {};
            if (extra.is_word_search) return;

            var urlStr = String(item.pc_url || item.app_url_schema || k || '');
            var titleStr = String(item.title || '').trim();
            var isGoods = !!(extra.goods_item_id || extra.goods_cm_control || extra.is_commercial);
            var isSearchOnly = /^https?:\/\/search\.bilibili\.com/i.test(urlStr);
            if (isSearchOnly && !isGoods) return;

            var isExternalLink = /^https?:\/\//i.test(urlStr) && !/^https?:\/\/(?:www\.|space\.|t\.)?bilibili\.com\/(?:video|space|opus|read)/i.test(urlStr);
            if (isGoods || COMMERCIAL_LINK_RE.test(urlStr) || isExternalLink) {
              result.hasBlueLink = true;
              if (titleStr && linkTitles.indexOf(titleStr) < 0) linkTitles.push(titleStr);
            }
          });

          if (PINNED_PROMO_KW_RE.test(msg) || PINNED_PROMO_KW_RE.test(linkTitles.join(' '))) {
            result.hasPromoKeyword = true;
          }

          if (result.hasBlueLink || result.hasPromoKeyword) {
            var snippet = msg.replace(/\s+/g, ' ').slice(0, 180);
            var parts = [];
            if (result.hasBlueLink) parts.push('含商品蓝链/外链');
            if (linkTitles.length) parts.push('链接标题：' + linkTitles.slice(0, 3).join(' / ').slice(0, 100));
            if (snippet) parts.push('评论正文：' + snippet);
            result.llmHint = parts.join('；');
          }
        }
      }
    } catch (e) {
      if (runCtx && runCtx.isStale()) throw makeCancelledError();
      dbg('置顶', '置顶评论读取跳过: ' + ((e && e.message) || e));
    } finally {
      clearTimeout(timer);
      if (runCtx && runCtx.signal) runCtx.signal.removeEventListener('abort', onExtAbort);
    }

    var reasons = [];
    if (result.hasBlueLink) reasons.push('置顶评论含蓝链/商品卡');
    if (result.hasPromoKeyword) reasons.push('置顶评论含带货关键词');
    if (result.hasDescPromo) reasons.push('视频简介含推广线索');
    result.isCommercialSuspect = reasons.length > 0;
    result.reason = reasons.join(' + ');

    if (!result.llmHint && result.hasDescPromo) {
      var descSnippet = cleanedDesc.replace(/\s+/g, ' ').trim().slice(0, 160);
      if (descSnippet) result.llmHint = '视频简介含推广信息：' + descSnippet;
    }

    dbg('置顶', '商单预筛 suspect=' + result.isCommercialSuspect + (result.reason ? ' (' + result.reason + ')' : ''));
    return result;
  }

  // ── 纯音频流获取 + OpenAI 兼容 ASR（支持本地/云端）──────
  function normalizeAsrEndpoint(rawUrl) {
    var u = String(rawUrl || '').trim().replace(/\/+$/, '');
    if (!u || !isValidHttpUrl(u)) return '';
    if (/\/(?:audio\/transcriptions|transcriptions|transcribe|inference)$/i.test(u)) return u;
    if (/\/v\d+(?:[a-z0-9_-]*)?$/i.test(u)) return u + '/audio/transcriptions';
    return u + '/v1/audio/transcriptions';
  }

  function resolveAsrConfig(cfg) {
    var provider = cfg.asrProvider || 'local';
    if (provider === 'groq') {
      return {
        provider: 'groq',
        label: 'Groq ASR',
        endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
        apiKey: String(cfg.asrGroqApiKey || '').trim(),
        model: String(cfg.asrGroqModel || 'whisper-large-v3-turbo').trim() || 'whisper-large-v3-turbo',
        maxBytes: 25 * 1024 * 1024,
        requireKey: true,
        isLocal: false
      };
    }
    if (provider === 'custom') {
      var customEp = normalizeAsrEndpoint(cfg.asrCustomEndpoint);
      return {
        provider: 'custom',
        label: '自定义云端 ASR',
        endpoint: customEp,
        apiKey: String(cfg.asrCustomApiKey || '').trim(),
        model: String(cfg.asrCustomModel || 'whisper-1').trim(),
        maxBytes: 50 * 1024 * 1024,
        requireKey: false,
        isLocal: isLocalEndpointUrl(customEp)
      };
    }
    return {
      provider: 'local',
      label: '本地 ASR',
      endpoint: normalizeAsrEndpoint(cfg.asrLocalEndpoint || 'http://127.0.0.1:8000/v1/audio/transcriptions'),
      apiKey: String(cfg.asrLocalApiKey || '').trim(),
      model: String(cfg.asrLocalModel || '').trim(),
      maxBytes: 120 * 1024 * 1024,
      requireKey: false,
      isLocal: true
    };
  }

  async function getAudioStreamInfo(bvid, aid, cid, runCtx) {
    var q = (bvid ? ('bvid=' + encodeURIComponent(bvid)) : ('aid=' + encodeURIComponent(aid)))
      + '&cid=' + encodeURIComponent(cid) + '&fnval=16';
    var r = await fetch('https://api.bilibili.com/x/player/playurl?' + q, {
      credentials: 'include',
      signal: runCtx && runCtx.signal
    });
    if (!r.ok) throw new Error('音频流接口 HTTP ' + r.status);
    var d = await r.json();
    if (d.code !== 0) throw new Error('音频流接口失败: ' + (d.message || d.code));

    var audios = (d.data && d.data.dash && Array.isArray(d.data.dash.audio)) ? d.data.dash.audio : [];
    if (!audios.length) throw new Error('该视频未提供 DASH 纯音频流');

    var picked = audios.filter(function (a) { return a && Number(a.id) === 30216; })[0];
    if (!picked) {
      picked = audios.slice().sort(function (a, b) {
        return (Number(a.bandwidth) || Infinity) - (Number(b.bandwidth) || Infinity);
      })[0];
    }

    var urls = [];
    var primary = picked.baseUrl || picked.base_url;
    if (primary) urls.push(primary);
    var backups = picked.backupUrl || picked.backup_url || [];
    if (Array.isArray(backups)) {
      backups.forEach(function (u) { if (u && urls.indexOf(u) < 0) urls.push(u); });
    }
    if (!urls.length) throw new Error('未找到可用音频流地址');

    return {
      urls: urls,
      id: picked.id,
      bandwidth: Number(picked.bandwidth) || 0,
      mimeType: picked.mimeType || picked.mime_type || 'audio/mp4'
    };
  }

  async function downloadAudioOnly(urls, maxBytes, runCtx) {
    var lastErr = null;
    for (var i = 0; i < urls.length; i++) {
      if (runCtx && runCtx.isStale()) throw makeCancelledError();
      try {
        // CDN 鉴权在 URL 参数中，用 credentials:'omit' 兼容 Access-Control-Allow-Origin:*
        var r = await fetch(urls[i], {
          credentials: 'omit',
          signal: runCtx && runCtx.signal
        });
        if (!r.ok) {
          lastErr = new Error('音频下载 HTTP ' + r.status);
          continue;
        }
        var contentLen = parseInt(r.headers.get('content-length') || '0', 10);
        if (maxBytes > 0 && contentLen > maxBytes) {
          throw new Error('音频体积 ' + (contentLen / 1048576).toFixed(1) + 'MB 超过上限 ' + Math.round(maxBytes / 1048576) + 'MB');
        }
        var buf = await r.arrayBuffer();
        if (runCtx && runCtx.isStale()) throw makeCancelledError();
        if (maxBytes > 0 && buf.byteLength > maxBytes) {
          throw new Error('音频体积 ' + (buf.byteLength / 1048576).toFixed(1) + 'MB 超过上限 ' + Math.round(maxBytes / 1048576) + 'MB');
        }
        if (!buf.byteLength) {
          lastErr = new Error('音频流为空');
          continue;
        }
        return new Uint8Array(buf);
      } catch (e) {
        if (e && (e.cancelled || e.name === 'AbortError')) throw makeCancelledError();
        if (/超过上限/.test((e && e.message) || '')) throw e;
        lastErr = e;
      }
    }
    throw lastErr || new Error('纯音频流下载失败');
  }

  function parseSrtOrVttTimestamp(ts) {
    var m = String(ts || '').trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?$/);
    if (!m) return NaN;
    var h = m[1] ? parseInt(m[1], 10) : 0;
    var min = parseInt(m[2], 10);
    var sec = parseInt(m[3], 10);
    var ms = m[4] ? parseInt((m[4] + '00').slice(0, 3), 10) : 0;
    return h * 3600 + min * 60 + sec + ms / 1000;
  }

  function parseSrtOrVtt(rawText) {
    var text = String(rawText || '').replace(/\r\n?/g, '\n');
    var blocks = text.split(/\n{2,}/);
    var body = [];
    blocks.forEach(function (blk) {
      var lines = blk.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
      if (!lines.length) return;
      var timeIdx = -1;
      for (var i = 0; i < Math.min(2, lines.length); i++) {
        if (lines[i].indexOf('-->') >= 0) { timeIdx = i; break; }
      }
      if (timeIdx < 0) return;
      var parts = lines[timeIdx].split('-->');
      var from = parseSrtOrVttTimestamp(parts[0]);
      var to = parseSrtOrVttTimestamp((parts[1] || '').trim().split(/\s+/)[0]);
      var content = lines.slice(timeIdx + 1).join(' ').replace(/<[^>]+>/g, '').trim();
      if (isFinite(from) && content) {
        body.push({ from: from, to: isFinite(to) ? to : from, content: content });
      }
    });
    return body;
  }

  function normalizeAsrEntries(entries, duration) {
    var body = [];
    entries.forEach(function (it) {
      if (!it || typeof it !== 'object') return;
      var content = String(it.text !== undefined ? it.text : (it.content !== undefined ? it.content : '')).trim();
      if (!content) return;
      var from = Number(it.start !== undefined ? it.start : (it.from !== undefined ? it.from : it.start_time));
      var to = Number(it.end !== undefined ? it.end : (it.to !== undefined ? it.to : it.end_time));
      if (!isFinite(from)) return;
      body.push({ from: from, to: isFinite(to) ? to : from, content: content });
    });
    if (!body.length) return [];

    // 兼容部分本地接口返回毫秒级时间戳
    var maxT = body[body.length - 1].to || body[body.length - 1].from;
    if (duration > 0 && maxT > Math.max(duration * 10, 10000)) {
      body = body.map(function (b) {
        return { from: b.from / 1000, to: b.to / 1000, content: b.content };
      });
    }
    return body;
  }

  function groupWordsToBody(words) {
    var body = [];
    var buf = '';
    var start = null;
    var end = 0;
    words.forEach(function (w) {
      if (!w || typeof w !== 'object') return;
      var txt = String(w.word !== undefined ? w.word : (w.text || '')).trim();
      if (!txt) return;
      var s = Number(w.start);
      var e = Number(w.end);
      if (!isFinite(s)) return;
      if (start === null) start = s;
      if (buf && /[A-Za-z0-9]$/.test(buf) && /^[A-Za-z0-9]/.test(txt)) buf += ' ';
      buf += txt;
      end = isFinite(e) ? e : s;
      if (/[。！？!?；;,.]$/.test(txt) || (end - start >= 6 && buf.length >= 16)) {
        body.push({ from: start, to: end, content: buf });
        buf = '';
        start = null;
      }
    });
    if (buf && start !== null) body.push({ from: start, to: end, content: buf });
    return body;
  }

  function parseAsrResponseToBody(rawText, duration) {
    var trimmed = String(rawText || '').trim();
    if (!trimmed) throw new Error('ASR 返回空响应');

    var data = null;
    try { data = JSON.parse(trimmed); } catch (e) { data = null; }

    if (data && typeof data === 'object') {
      if (Array.isArray(data)) {
        var arrBody = normalizeAsrEntries(data, duration);
        if (arrBody.length) return arrBody;
      }
      if (Array.isArray(data.segments) && data.segments.length) {
        var segBody = normalizeAsrEntries(data.segments, duration);
        if (segBody.length) return segBody;
      }
      if (Array.isArray(data.body) && data.body.length) {
        var bBody = normalizeAsrEntries(data.body, duration);
        if (bBody.length) return bBody;
      }
      if (Array.isArray(data.utterances) && data.utterances.length) {
        var uBody = normalizeAsrEntries(data.utterances, duration);
        if (uBody.length) return uBody;
      }
      if (Array.isArray(data.words) && data.words.length) {
        var wBody = groupWordsToBody(data.words);
        if (wBody.length) return wBody;
      }
      if (typeof data.srt === 'string') {
        var srtFromJson = parseSrtOrVtt(data.srt);
        if (srtFromJson.length) return srtFromJson;
      }
      if (typeof data.text === 'string' && data.text.trim()) {
        throw new Error('ASR 仅返回纯文本且不含时间戳，无法定位广告时间（请确认服务端支持 verbose_json 分段时间戳）');
      }
      throw new Error('ASR 响应中未找到有效分段时间戳');
    }

    var srtBody = parseSrtOrVtt(trimmed);
    if (srtBody.length) return srtBody;
    throw new Error('ASR 响应格式无法解析: ' + trimmed.slice(0, 160));
  }

  async function transcribeAudioWithASR(cfg, bvid, aid, cid, duration, runCtx) {
    var asr = resolveAsrConfig(cfg);
    if (!asr.endpoint) throw new Error('ASR 接口地址无效，请在设置页填写正确的 Endpoint');
    if (asr.requireKey && !asr.apiKey) throw new Error('请在设置页填写 ' + asr.label + ' API Key');

    var maxMin = (cfg.asrMaxDurationMin !== undefined && cfg.asrMaxDurationMin !== null && cfg.asrMaxDurationMin !== '')
      ? Math.max(0, parseInt(cfg.asrMaxDurationMin, 10) || 0)
      : 45;
    if (maxMin > 0 && duration > maxMin * 60) {
      throw new Error('视频时长 ' + fmtT(duration) + ' 超过 ASR 上限（' + maxMin + ' 分钟），已跳过');
    }

    // 校验云端免费额度与单日总费用上限（在下载音频前拦截，零浪费）
    var asrGate = await checkAsrQuotasAndBudget(cfg, asr, duration);
    if (runCtx && runCtx.isStale()) throw makeCancelledError();
    if (!asrGate.allowed) {
      throw makeBudgetBlockedError(asrGate.reason, asrGate.shortStatus);
    }
    dbg('ASR', '开始音频转写: provider=' + asr.provider + ' model=' + (asr.model || '默认') + ' duration=' + duration + 's');

    showStatus('🎵 获取纯音频流...');
    var streamInfo = await getAudioStreamInfo(bvid, aid, cid, runCtx);
    if (runCtx && runCtx.isStale()) throw makeCancelledError();
    dbg('ASR', '选中纯音频流 id=' + streamInfo.id + ' bandwidth=' + streamInfo.bandwidth + ' mime=' + streamInfo.mimeType);

    var audioBytes = await downloadAudioOnly(streamInfo.urls, asr.maxBytes, runCtx);
    if (runCtx && runCtx.isStale()) throw makeCancelledError();
    dbg('ASR', '纯音频下载完成: ' + (audioBytes.byteLength / 1048576).toFixed(2) + ' MB');

    showStatus('🎙️ ' + asr.label + ' 转写中...');
    var headers = {};
    if (asr.apiKey) headers['Authorization'] = 'Bearer ' + asr.apiKey;

    var baseFields = [];
    if (asr.model) baseFields.push({ name: 'model', value: asr.model });
    baseFields.push({ name: 'response_format', value: 'verbose_json' });
    var lang = (cfg.asrLanguage !== undefined && cfg.asrLanguage !== null)
      ? String(cfg.asrLanguage).trim()
      : 'zh';
    if (lang) baseFields.push({ name: 'language', value: lang });

    var fieldsWithGranularity = baseFields.concat([{ name: 'timestamp_granularities[]', value: 'segment' }]);
    var timeoutMs = asr.provider === 'local' ? 240000 : 120000;

    var res = await uploadAudioViaBackground(
      asr.endpoint, headers, fieldsWithGranularity, audioBytes, 'audio.m4a', 'audio/mp4', timeoutMs, runCtx && runCtx.signal
    );

    // 部分本地 OpenAI 兼容服务端不识别 timestamp_granularities[]，遇到 400/422 时去掉该字段重试一次
    if (!res.ok && (res.status === 400 || res.status === 422) && /timestamp_granularit/i.test(res.text || '')) {
      dbg('ASR', '接口不支持 timestamp_granularities[]，移除该参数重试');
      res = await uploadAudioViaBackground(
        asr.endpoint, headers, baseFields, audioBytes, 'audio.m4a', 'audio/mp4', timeoutMs, runCtx && runCtx.signal
      );
    }

    if (!res.ok) {
      throw new Error(asr.label + ' HTTP ' + res.status + ': ' + String(res.text || '').slice(0, 260));
    }

    var body = parseAsrResponseToBody(res.text, duration);
    var timed = buildTimedText(body);
    if (!timed) throw new Error(asr.label + ' 转写结果为空');

    var reportedDur = 0;
    try {
      var parsedJson = JSON.parse(String(res.text || ''));
      if (parsedJson && typeof parsedJson.duration === 'number' && isFinite(parsedJson.duration) && parsedJson.duration > 0) {
        reportedDur = Math.round(parsedJson.duration);
      }
    } catch (e) {}
    var lastSegEnd = body.length ? Math.ceil(Number(body[body.length - 1].to || body[body.length - 1].from) || 0) : 0;
    var actualSec = reportedDur || Math.round(Number(duration) || 0) || lastSegEnd;
    recordAsrUsage(asr.provider, asr.model || '默认模型', asr.isLocal, actualSec, cfg.asrDailyFreeMin, audioBytes.byteLength);
    var asrTag = asr.isLocal ? '[本地免费]' : (asrGate.estPaidSec === 0 ? '[免费额度]' : (asrGate.estFreeSec > 0 ? '[部分免费/超额计费]' : '[计费]'));
    dbg('统计', '记录 ASR 用量 ' + asr.provider + '/' + (asr.model || '默认模型') + ' dur=' + actualSec + 's ' + asrTag);
    dbg('ASR', asr.label + ' 转写完成: ' + body.length + ' 段，' + timed.length + ' 字');
    return { source: asr.label, count: body.length, timed: timed };
  }

  // ── LLM 调用 ─────────────────────────────────────────
  // 自定义接口走 background 代理：内容脚本的 fetch 受页面来源的 CORS 约束，
  // Service Worker 享有 host_permissions 豁免，可直连本地/内网接口。
  function fetchViaBackground(endpoint, headers, bodyStr, timeoutMs, extSignal) {
    if (extSignal && extSignal.aborted) return Promise.reject(makeCancelledError());
    var requestId = 'req_' + Date.now() + '_' + Math.random().toString(36).slice(2);

    return new Promise(function (resolve, reject) {
      var settled = false;

      var cleanup = function () {
        clearTimeout(timer);
        if (extSignal) extSignal.removeEventListener('abort', onExtAbort);
      };

      var abortInBackground = function () {
        try { chrome.runtime.sendMessage({ type: 'BSK_LLM_ABORT', requestId: requestId }); } catch (e) {}
      };

      var onExtAbort = function () {
        if (settled) return;
        settled = true;
        cleanup();
        abortInBackground();
        reject(makeCancelledError());
      };

      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        if (extSignal) extSignal.removeEventListener('abort', onExtAbort);
        abortInBackground();
        reject(new Error('请求超时（' + Math.round(timeoutMs / 1000) + 's）'));
      }, timeoutMs);

      if (extSignal) extSignal.addEventListener('abort', onExtAbort, { once: true });

      try {
        chrome.runtime.sendMessage({
          type: 'BSK_LLM_FETCH',
          requestId: requestId,
          endpoint: endpoint,
          headers: headers,
          body: bodyStr,
          timeoutMs: timeoutMs
        }, function (resp) {
          if (settled) return;
          settled = true;
          cleanup();
          if (chrome.runtime && chrome.runtime.lastError) {
            reject(new Error('后台代理不可用: ' + chrome.runtime.lastError.message));
            return;
          }
          if (!resp || !resp.success) {
            if (resp && resp.aborted) {
              reject(new Error('请求超时（' + Math.round(timeoutMs / 1000) + 's）'));
              return;
            }
            reject(new Error((resp && resp.error) || '后台代理请求失败'));
            return;
          }
          resolve({ status: resp.status, ok: resp.okStatus, text: resp.text });
        });
      } catch (e) {
        if (settled) return;
        settled = true;
        cleanup();
        reject(e);
      }
    });
  }

  async function fetchLLMOnce(endpoint, apiKey, body, timeoutMs, apiFormat, extSignal, useBackground) {
    var headers = { 'Content-Type': 'application/json' };
    if (apiFormat === 'anthropic') {
      if (apiKey) headers['x-api-key'] = apiKey;
      headers['anthropic-version'] = '2023-06-01';
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
    } else if (apiKey) {
      headers['Authorization'] = 'Bearer ' + apiKey;
    }

    var status, ok, text;

    if (useBackground) {
      var bg = await fetchViaBackground(endpoint, headers, JSON.stringify(body), timeoutMs, extSignal);
      status = bg.status;
      ok = bg.ok;
      text = bg.text;
    } else {
      var controller = new AbortController();
      var abortedByExt = false;
      var onExtAbort = function () { abortedByExt = true; controller.abort(); };
      if (extSignal) {
        if (extSignal.aborted) { abortedByExt = true; controller.abort(); }
        else extSignal.addEventListener('abort', onExtAbort, { once: true });
      }
      var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
      try {
        var r = await fetch(endpoint, {
          method: 'POST',
          headers: headers,
          body: JSON.stringify(body),
          signal: controller.signal
        });
        status = r.status;
        ok = r.ok;
        text = await r.text();
      } catch (e) {
        if (abortedByExt) throw makeCancelledError();
        if (e.name === 'AbortError') throw new Error('请求超时（' + Math.round(timeoutMs / 1000) + 's）');
        throw e;
      } finally {
        clearTimeout(timer);
        if (extSignal) extSignal.removeEventListener('abort', onExtAbort);
      }
    }

    if (!ok) throw new Error('HTTP ' + status + ': ' + String(text).slice(0, 300));
    var d;
    try { d = JSON.parse(text); } catch (e) { throw new Error('响应非 JSON: ' + String(text).slice(0, 200)); }

    if (apiFormat === 'anthropic') {
      var blocks = Array.isArray(d.content) ? d.content : [];
      var aOut = blocks
        .filter(function (b) { return b && b.type === 'text'; })
        .map(function (b) { return b.text || ''; })
        .join('');
      var reason = d.stop_reason === 'max_tokens' ? 'length' : d.stop_reason;
      return { content: String(aOut).trim(), finishReason: reason, rawUsage: d.usage || null };
    }

    var choice = d.choices && d.choices[0];
    var out = (choice && choice.message && choice.message.content) || '';
    if (Array.isArray(out)) {
      out = out.map(function (part) { return (part && part.text) ? part.text : ''; }).join('');
    }
    if (choice && choice.message && Array.isArray(choice.message.reasoning_content)) {
      out = out || choice.message.reasoning_content.join('');
    }
    return { content: String(out).trim(), finishReason: choice && choice.finish_reason, rawUsage: d.usage || null };
  }

  async function requestLLMResult(cfg, content, title, vidKey, mode, statusSuffix, runCtx, extraHint) {
    if (runCtx && runCtx.isStale()) throw makeCancelledError();
    var provider = cfg.llmProvider || 'deepseek';
    var isQwen = provider === 'qwen';
    var isDoubao = provider === 'doubao';
    var isCustom = provider === 'custom';
    var apiFormat = 'openai';
    var endpoint, apiKey, model, name;
    if (isCustom) {
      apiFormat = cfg.customApiFormat === 'anthropic' ? 'anthropic' : 'openai';
      endpoint = normalizeEndpoint(cfg.customEndpoint, apiFormat);
      apiKey = cfg.customApiKey || '';
      model = cfg.customModel || '';
      name = '自定义(' + (apiFormat === 'anthropic' ? 'Anthropic' : 'OpenAI') + ')';
    } else if (isDoubao) {
      endpoint = normalizeEndpoint(cfg.doubaoEndpoint || 'https://ark.cn-beijing.volces.com/api/v3/chat/completions', 'openai');
      apiKey = cfg.doubaoApiKey;
      model = cfg.doubaoModel || 'doubao-seed-2-0-pro-260215';
      name = '火山引擎';
    } else if (isQwen) {
      endpoint = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
      apiKey = cfg.qwenApiKey;
      model = cfg.qwenTextModel || 'qwen3.8-flash';
      name = '阿里云百炼';
    } else {
      endpoint = 'https://api.deepseek.com/chat/completions';
      apiKey = cfg.llmApiKey;
      model = cfg.llmModel || 'deepseek-flash';
      name = 'DeepSeek';
    }
    if (!endpoint) throw new Error('API Endpoint 格式无效，请以 http:// 或 https:// 开头');
    var isLocalLlm = isLocalEndpointUrl(endpoint);
    var isDanmaku = mode.indexOf('弹幕') >= 0;
    var timeoutMs = isDanmaku ? 120000 : 90000;
    var maxAttempts = 3;
    var suffix = statusSuffix || '';

    dbg('LLM', name + ' (' + model + ') [' + mode + suffix + '] chars=' + content.length + ' timeout=' + (timeoutMs / 1000) + 's');
    if (!runCtx || !runCtx.isStale()) showStatus('🤖 ' + name + ' 分析中' + suffix + '...');

    // 思考模式：DeepSeek / 火山引擎用 thinking.type，阿里云百炼用顶层 enable_thinking，Anthropic 用 thinking.budget_tokens
    var thinking = cfg.thinkingEnabled === true;

    var systemPrompt = resolveSystemPrompt(cfg);
    var hintLine = extraHint ? ('\n补充线索（UP主置顶评论/简介）：' + extraHint) : '';
    var userMsg = '视频标题：《' + title + '》\n视频ID：' + vidKey + hintLine + '\n\n' + content;
    var body;
    if (apiFormat === 'anthropic') {
      body = {
        model: model,
        max_tokens: thinking ? 4096 : 1024,
        system: systemPrompt,
        messages: [{ role: 'user', content: userMsg }]
      };
      if (thinking) body.thinking = { type: 'enabled', budget_tokens: 1024 };
      else body.temperature = 0.1;
    } else {
      body = {
        model: model, temperature: 0.1, stream: false,
        // 思考内容也计入 max_tokens，开启思考时给更宽的上限，少走一轮截断重试
        max_tokens: thinking ? 2048 : 1024,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user',   content: userMsg }
        ]
      };
      if (isQwen) body.enable_thinking = thinking;
      else if (!isCustom) body.thinking = { type: thinking ? 'enabled' : 'disabled' };
    }
    dbg('LLM', '思考模式: ' + (thinking ? '开启' : '关闭'));

    var lastErr = null;
    var estInputTokens = estimateTokensFromText(systemPrompt + '\n' + userMsg);
    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      if (runCtx && runCtx.isStale()) throw makeCancelledError();
      var llmGate = await checkLlmDailyBudget(cfg, provider, model, isLocalLlm, estInputTokens);
      if (runCtx && runCtx.isStale()) throw makeCancelledError();
      if (!llmGate.allowed) {
        throw makeBudgetBlockedError(llmGate.reason, llmGate.shortStatus);
      }
      if (attempt > 1) {
        if (!runCtx || !runCtx.isStale()) {
          showStatus('🤖 ' + name + ' 重试中' + suffix + ' (' + attempt + '/' + maxAttempts + ')...');
        }
        await sleep(2000 * attempt);
        if (runCtx && runCtx.isStale()) throw makeCancelledError();
      }
      try {
        var tReq = Date.now();
        var resp = await fetchLLMOnce(endpoint, apiKey, body, timeoutMs, apiFormat, runCtx && runCtx.signal, isCustom);
        var usage = extractLLMUsage(resp.rawUsage, apiFormat, systemPrompt + '\n' + userMsg, resp.content);
        recordLlmCallUsage(provider, model, isLocalLlm, usage);
        dbg('统计', '记录 LLM 用量 ' + provider + '/' + model + ' in=' + usage.inputTokens + (usage.cachedTokens ? '(缓存' + usage.cachedTokens + ')' : '') + ' out=' + usage.outputTokens + (usage.estimated ? ' [估算]' : ''));
        if (runCtx && runCtx.isStale()) throw makeCancelledError();
        if (resp.content) {
          var parsed = parseLLMOutput(resp.content);
          if (parsed) {
            dbg('LLM', '响应解析成功 (' + (Date.now() - tReq) + 'ms, finish=' + (resp.finishReason || 'ok') + ') -> ' + JSON.stringify(parsed));
            return parsed;
          }
          if (resp.finishReason === 'length') {
            body.max_tokens = Math.min((body.max_tokens || 512) * 2, 8192);
            lastErr = new Error('LLM 输出被截断且 JSON 不完整（finish_reason=length），max_tokens 已提升到 ' + body.max_tokens);
            warn('LLM', lastErr.message + (attempt < maxAttempts ? '，准备重试' : ''));
          } else {
            warn('LLM', 'JSON解析失败: ' + String(resp.content).trim().slice(0, 500));
            lastErr = new Error('返回内容无法解析为 JSON');
          }
        } else if (resp.finishReason === 'length') {
          // 输出被 max_tokens 截断——重试加大上限突破截断，别用相同参数白重试
          body.max_tokens = Math.min((body.max_tokens || 512) * 2, 8192);
          lastErr = new Error('LLM 输出被截断（finish_reason=length），max_tokens 已提升到 ' + body.max_tokens);
          warn('LLM', lastErr.message + (attempt < maxAttempts ? '，准备重试' : ''));
        } else {
          lastErr = new Error('LLM 返回空内容' + (resp.finishReason ? '（finish_reason=' + resp.finishReason + '）' : ''));
          warn('LLM', lastErr.message + (attempt < maxAttempts ? '，准备重试' : ''));
        }
      } catch (e) {
        if (e && (e.cancelled || e.budgetBlocked)) throw e;
        lastErr = e;
        warn('LLM', '请求失败: ' + e.message + (attempt < maxAttempts ? '，准备重试' : ''));
        // 个别模型不支持思考开关参数，去掉再试，避免连续 400
        if (/thinking/i.test(e.message) && (body.thinking || body.enable_thinking !== undefined)) {
          delete body.thinking;
          delete body.enable_thinking;
          dbg('LLM', '模型不支持思考开关参数，后续请求已移除该参数');
        }
      }
    }
    throw lastErr || new Error(name + ' 分析失败');
  }

  async function callLLM(cfg, content, title, vidKey, cacheKey, mode, runCtx, extraHint, adMeta) {
    var autoSkip = cfg.autoSkip === true;
    var parsed = await requestLLMResult(cfg, content, title, vidKey, mode, '', runCtx, extraHint);
    if (runCtx && runCtx.isStale()) return;
    if (cacheKey) await saveResultCache(cacheKey, parsed, adMeta);
    if (runCtx && runCtx.isStale()) return;
    applyParsedResult(parsed, autoSkip, false, adMeta);
  }

  async function callLLMChunked(cfg, chunks, title, vidKey, cacheKey, mode, runCtx, extraHint, adMeta) {
    var autoSkip = cfg.autoSkip === true;
    var hits = [];
    var okCount = 0;
    var lastErr = null;
    for (var i = 0; i < chunks.length; i++) {
      if (runCtx && runCtx.isStale()) return;
      var suffix = ' (分段 ' + (i + 1) + '/' + chunks.length + ')';
      try {
        var p = await requestLLMResult(cfg, chunks[i], title, vidKey, mode, suffix, runCtx, extraHint);
        okCount++;
        if (p && p.has_ad && p.end_time > p.start_time) {
          hits.push({ start_time: p.start_time, end_time: p.end_time });
        }
      } catch (e) {
        if (e && e.cancelled) return;
        lastErr = e;
        if (e && e.budgetBlocked) {
          log('预算', '分段 ' + (i + 1) + '/' + chunks.length + ' 触发费用上限，停止后续分段: ' + e.message);
          break;
        }
        warn('LLM', '分段 ' + (i + 1) + '/' + chunks.length + ' 分析失败: ' + e.message);
      }
    }
    if (runCtx && runCtx.isStale()) return;
    if (okCount === 0) throw lastErr || new Error('所有分段分析均失败');
    var finalResult = mergeAdSegments(hits) || { has_ad: false, start_time: 0, end_time: 0 };
    if (cacheKey) {
      if (okCount === chunks.length) {
        await saveResultCache(cacheKey, finalResult, adMeta);
      } else {
        warn('缓存', '仅 ' + okCount + '/' + chunks.length + ' 段分析成功，本次结果不写入长期缓存');
      }
    }
    if (runCtx && runCtx.isStale()) return;
    applyParsedResult(finalResult, autoSkip, false, adMeta);
  }

  function hasValidLLMConfig(cfg) {
    if (cfg.llmProvider === 'custom') {
      if (!cfg.customEndpoint || !cfg.customModel) { warn('配置', '请在设置页填写自定义接口的 Endpoint 和模型名'); return false; }
      if (!isValidHttpUrl(cfg.customEndpoint)) { warn('配置', '自定义 API Endpoint 必须以 http:// 或 https:// 开头'); return false; }
      return true;
    }
    if (cfg.llmProvider === 'doubao' && cfg.doubaoEndpoint && !isValidHttpUrl(cfg.doubaoEndpoint)) {
      warn('配置', '火山引擎 API Endpoint 必须以 http:// 或 https:// 开头');
      return false;
    }
    var apiKey = cfg.llmProvider === 'qwen' ? cfg.qwenApiKey : (cfg.llmProvider === 'doubao' ? cfg.doubaoApiKey : cfg.llmApiKey);
    if (!apiKey) { warn('配置', '请在设置页填写 API Key'); return false; }
    return true;
  }

  async function analyzeTimedTranscript(cfg, timedText, title, vidKey, cacheKey, mode, runCtx, extraHint, adMeta) {
    if (timedText.length <= SUB_CHUNK_THRESHOLD) {
      await callLLM(cfg, timedText, title, vidKey, cacheKey, mode, runCtx, extraHint, adMeta);
    } else {
      var chunks = splitTimedLines(timedText, SUB_CHUNK_SIZE, SUB_CHUNK_OVERLAP_SEC);
      dbg('字幕', '超长字幕分段检测: ' + timedText.length + ' 字，共 ' + chunks.length + ' 段');
      await callLLMChunked(cfg, chunks, title, vidKey, cacheKey, mode + '/分段', runCtx, extraHint, adMeta);
    }
  }

  // ── 主工作流 ──────────────────────────────────────────
  async function run(vid, cacheKey, info, page, cfg, runCtx) {
    var aid = info.aid;
    var bvid = info.bvid || (vid.type === 'bvid' ? vid.value : '');
    var cid = page.cid;
    var duration = page.duration;
    var title = info.title;
    var ownerMid = info.owner && info.owner.mid;
    var autoSkip = cfg.autoSkip === true;
    var llmEnabled = cfg.llmEnabled !== false;
    var sampleSize = Math.max(3, Math.min(15, parseInt(cfg.danmakuSampleSize, 10) || 3));
    var sbServer = (cfg.sponsorBlockEnabled === true) ? normalizeSponsorBlockServer(cfg.sponsorBlockServer) : '';

    var llmInfo = resolveLlmMeta(cfg);
    var llmMeta = {
      source: 'llm',
      cacheKey: cacheKey,
      bvid: bvid,
      cid: cid,
      duration: duration,
      sbServer: sbServer,
      llmProvider: llmInfo.provider,
      llmModel: llmInfo.model,
      llmIsLocal: llmInfo.isLocal
    };

    // Step 0: SponsorBlock 兼容服务端（默认关闭，用户配置自定义/社区节点后生效，0元且不限有无字幕）
    if (sbServer && bvid) {
      showStatus('⚡ 查询 SponsorBlock 空降库...');
      var sbResult = await querySponsorBlock(sbServer, bvid, cid, page.pageCount, runCtx);
      if (runCtx && runCtx.isStale()) return;
      if (sbResult && sbResult.has_ad) {
        var sbMeta = { source: 'sponsorblock', cacheKey: cacheKey, bvid: bvid, cid: cid, duration: duration, sbServer: sbServer };
        log('空降', 'SponsorBlock 命中商单: ' + fmtT(sbResult.start_time) + ' ~ ' + fmtT(sbResult.end_time));
        if (cacheKey) await saveResultCache(cacheKey, sbResult, sbMeta);
        if (runCtx && runCtx.isStale()) return;
        applyParsedResult(sbResult, autoSkip, false, sbMeta);
        return;
      }
    }

    // 仅 SponsorBlock 模式：关闭 LLM 时同时跳过字幕、置顶、ASR 与弹幕分析，防止任何无效扣费
    if (!llmEnabled) {
      log('流程', sbServer ? 'SponsorBlock 未收录此视频，已关闭 LLM（ASR 已自动禁用）' : '已关闭 LLM 且未启用 SponsorBlock，跳过分析');
      hideStatus();
      return;
    }

    if (!hasValidLLMConfig(cfg)) { hideStatus(); return; }

    // 统一单日费用前置守卫：若今日已达上限且当前 LLM 为付费模型，直接跳过字幕/ASR/LLM（SponsorBlock 仍正常工作）
    var preBudget = await checkLlmDailyBudget(cfg, llmInfo.provider, llmInfo.model, llmInfo.isLocal, 0);
    if (runCtx && runCtx.isStale()) return;
    if (!preBudget.allowed) {
      log('预算', preBudget.reason);
      showStatus('💰 ' + preBudget.shortStatus);
      setTimeout(function () { if (!runCtx || !runCtx.isStale()) hideStatus(); }, 4000);
      return;
    }

    var asrEnabled = llmEnabled && cfg.asrEnabled === true;
    var needPinnedForLLM = cfg.pinnedCommentEnabled !== false;
    var needPinnedForAsrPrecheck = asrEnabled && cfg.asrPrecheckEnabled !== false;
    var pinnedPromise = (needPinnedForLLM || needPinnedForAsrPrecheck)
      ? fetchPinnedCommentSignal(aid, ownerMid, info.desc, runCtx)
      : Promise.resolve(null);

    // Step 1: 字幕（与置顶评论并发拉取）
    showStatus('🔍 查找字幕...');
    var subBundle = null;
    try {
      subBundle = await loadSubtitleBundle(aid, cid, null);
      dbg('字幕', '已加载 ' + subBundle.source + '，共 ' + subBundle.count + ' 条，' + subBundle.timed.length + ' 字');
    } catch (e) {
      dbg('字幕', '字幕不可用: ' + e.message);
    }
    if (runCtx && runCtx.isStale()) return;

    var pinnedSignal = await pinnedPromise;
    if (runCtx && runCtx.isStale()) return;
    var llmExtraHint = (needPinnedForLLM && pinnedSignal && pinnedSignal.llmHint) ? pinnedSignal.llmHint : '';
    if (llmExtraHint) dbg('置顶', '已附带 UP 主置顶评论/简介线索给 LLM（' + llmExtraHint.length + ' 字）');

    if (subBundle && subBundle.timed) {
      await analyzeTimedTranscript(cfg, subBundle.timed, title, vid.key, cacheKey, '字幕/' + subBundle.source, runCtx, llmExtraHint, llmMeta);
      return;
    }

    // Step 2: 无字幕 → 纯音频流 ASR 转写（支持本地伴侣服务 / 云端 OpenAI 兼容接口）
    if (asrEnabled) {
      var allowAsr = true;
      if (needPinnedForAsrPrecheck && pinnedSignal && !pinnedSignal.isCommercialSuspect) {
        allowAsr = false;
        log('ASR', '无字幕且置顶评论/简介未发现商单线索，跳过音频转写');
        showStatus('无字幕且无商单线索，跳过转写');
        setTimeout(function () { if (!runCtx || !runCtx.isStale()) hideStatus(); }, 3500);
      }
      if (allowAsr) {
        try {
          var asrBundle = await transcribeAudioWithASR(cfg, bvid, aid, cid, duration, runCtx);
          if (runCtx && runCtx.isStale()) return;
          await analyzeTimedTranscript(cfg, asrBundle.timed, title, vid.key, cacheKey, '音频ASR/' + asrBundle.source, runCtx, llmExtraHint, llmMeta);
          return;
        } catch (e) {
          if ((e && e.cancelled) || (runCtx && runCtx.isStale())) throw e;
          if (e && e.budgetBlocked) {
            log('预算', e.message);
            if (!cfg.danmakuFallback) {
              showStatus('💰 ' + (e.shortStatus || e.message));
              setTimeout(function () { if (!runCtx || !runCtx.isStale()) hideStatus(); }, 4000);
              return;
            }
          } else {
            warn('ASR', '音频转写失败: ' + e.message);
            if (!cfg.danmakuFallback) {
              showStatus('⚠️ ASR 失败: ' + String(e.message || e).slice(0, 40));
              setTimeout(function () { if (!runCtx || !runCtx.isStale()) hideStatus(); }, 4500);
              return;
            }
          }
        }
      } else if (!cfg.danmakuFallback) {
        return;
      }
    }

    // Step 3: 弹幕兜底（默认关闭）
    if (cfg.danmakuFallback) {
      showStatus('📥 获取弹幕...');
      var items = await getDanmaku(cid);
      if (runCtx && runCtx.isStale()) return;
      if (!items.length) { warn('弹幕', '当前视频无弹幕'); hideStatus(); return; }

      var danText = danmakuToText(items, duration, sampleSize);
      if (!danText) { warn('弹幕', '弹幕格式化失败'); hideStatus(); return; }
      dbg('弹幕', '已获取 ' + items.length + ' 条，sampleSize=' + sampleSize);

      await callLLM(cfg, danText, title, vid.key, cacheKey, '弹幕', runCtx, llmExtraHint, llmMeta);
    } else {
      log('流程', '无字幕，且未开启音频转写/弹幕兜底，跳过');
      showStatus('无字幕，已跳过');
      setTimeout(function () { if (!runCtx || !runCtx.isStale()) hideStatus(); }, 3500);
    }
  }

  var ALL_SYNC_KEYS = [
    'workflowEnabled', 'autoSkip', 'llmEnabled', 'danmakuFallback', 'thinkingEnabled', 'logLevel',
    'playIntentDelaySec', 'skipShortVideo', 'shortVideoMaxSec', 'dailyCostLimitRmb',
    'sponsorBlockEnabled', 'sponsorBlockServer', 'pinnedCommentEnabled',
    'asrEnabled', 'asrProvider', 'asrPrecheckEnabled', 'asrMaxDurationMin', 'asrLanguage',
    'asrFreeOnly', 'asrDailyFreeMin',
    'asrLocalEndpoint', 'asrLocalApiKey', 'asrLocalModel',
    'asrGroqApiKey', 'asrGroqModel',
    'asrCustomEndpoint', 'asrCustomApiKey', 'asrCustomModel',
    'llmProvider', 'llmApiKey', 'llmModel',
    'qwenApiKey', 'qwenTextModel', 'doubaoApiKey', 'doubaoModel', 'doubaoEndpoint',
    'customApiFormat', 'customEndpoint', 'customApiKey', 'customModel',
    'llmPromptSubtitle', 'llmPromptDanmaku', 'danmakuSampleSize'
  ];

  // ── 主入口与运行态隔离 ────────────────────────────────
  var activeRunId = 0;
  var activeAbort = null;
  var activeVideoKey = null;

  function cancelActiveRun() {
    activeRunId++;
    if (activeAbort) {
      try { activeAbort.abort(); } catch (e) {}
      activeAbort = null;
    }
  }

  async function main(trigger) {
    var vid = getVid();
    if (!vid) return;
    var cacheKey = vid.key + '_p' + getPageIndex();

    if (inflight[cacheKey] && activeVideoKey === cacheKey) {
      dbg('流程', cacheKey + ' 本页分析进行中，跳过重复请求');
      return;
    }

    cancelActiveRun();
    var runId = activeRunId;
    var controller = new AbortController();
    activeAbort = controller;
    activeVideoKey = cacheKey;
    var runCtx = {
      signal: controller.signal,
      isStale: function () { return runId !== activeRunId; }
    };

    try {
      var cfg = await loadSyncConfig(ALL_SYNC_KEYS);
      if (runCtx.isStale()) return;
      if (cfg.logLevel) setLogLevel(cfg.logLevel);
      dbg('流程', '触发分析 trigger=' + (trigger || '未知') + ' key=' + cacheKey + ' logLevel=' + (cfg.logLevel || 'info'));
      if (!cfg.workflowEnabled) { dbg('流程', '工作流未启用'); return; }

      var autoSkip = cfg.autoSkip === true;
      var cache = await getCache(cacheKey);
      if (runCtx.isStale()) return;

      if (isFreshCache(cache) && cache.result) {
        var alreadyApplied = shouldSkipDuplicateCacheApply(cacheKey);
        if (!alreadyApplied) {
          markCacheApplied(cacheKey);
          var ageMin = Math.round((Date.now() - cache.ts) / 60000);
          dbg('缓存', cacheKey + ' 3天内已分析，沿用本地缓存（' + ageMin + ' 分钟前）');
        }
        var cachedSbServer = (cfg.sponsorBlockEnabled === true) ? normalizeSponsorBlockServer(cfg.sponsorBlockServer) : '';
        var fallbackLlmInfo = (!cache.llmModel && (cache.source || 'llm') === 'llm')
          ? resolveLlmMeta(cfg)
          : { provider: cache.llmProvider || '', model: cache.llmModel || '', isLocal: !!cache.llmIsLocal };
        var cachedMeta = {
          source: cache.source || 'llm',
          cacheKey: cacheKey,
          bvid: cache.bvid || (vid.type === 'bvid' ? vid.value : ''),
          cid: cache.cid || '',
          duration: Number(cache.duration) || 0,
          sbServer: cachedSbServer,
          sbCounted: !!cache.sbCounted,
          llmProvider: cache.llmProvider || fallbackLlmInfo.provider,
          llmModel: cache.llmModel || fallbackLlmInfo.model,
          llmIsLocal: cache.llmModel ? !!cache.llmIsLocal : !!fallbackLlmInfo.isLocal,
          llmCounted: !!cache.llmCounted,
          llmSkipDate: cache.llmSkipDate || '',
          submitted: !!cache.submitted
        };
        stopMonitor();
        applyParsedResult(cache.result, autoSkip, alreadyApplied, cachedMeta);
        return;
      }

      inflight[cacheKey] = runId;
      stopMonitor();

      var info = await getInfo(vid);
      if (runCtx.isStale()) return;
      var page = resolvePageInfo(info);
      dbg('流程', '《' + info.title + '》 时长 ' + fmtT(page.duration));

      // 短视频过滤（默认关闭，用户开启后按自定义时长阈值跳过）
      var skipShort = cfg.skipShortVideo === true;
      var shortMaxSec = Math.max(10, Math.min(3600, parseInt(cfg.shortVideoMaxSec, 10) || 90));
      if (skipShort && page.duration > 0 && page.duration <= shortMaxSec) {
        log('流程', '短视频（' + page.duration + 's ≤ ' + shortMaxSec + 's），跳过广告分析');
        return;
      }

      // 播放意图确认（默认 6 秒，可配置为 0 立即触发；仅前景且视频实际播放时累计）
      var intentDelay = (cfg.playIntentDelaySec !== undefined && cfg.playIntentDelaySec !== null)
        ? Math.max(0, Math.min(120, Number(cfg.playIntentDelaySec)))
        : 6;
      var confirmed = await waitForPlayIntent(intentDelay, runCtx);
      if (!confirmed || runCtx.isStale()) return;

      await run(vid, cacheKey, info, page, cfg, runCtx);
    } catch (e) {
      if ((e && e.cancelled) || runCtx.isStale()) {
        dbg('流程', '已中止过期分析: ' + cacheKey);
        return;
      }
      if (e && e.budgetBlocked) {
        log('预算', e.message);
        showStatus('💰 ' + (e.shortStatus || e.message));
        setTimeout(function () { if (!runCtx.isStale()) hideStatus(); }, 4000);
        return;
      }
      error('流程', '视频处理失败: ' + e.message);
      hideStatus();
    } finally {
      if (inflight[cacheKey] === runId) delete inflight[cacheKey];
      if (activeAbort === controller) activeAbort = null;
    }
  }

  // ── 全屏变化：重建弹窗容器 ────────────────────────────
  document.addEventListener('fullscreenchange', function () {
    var old = document.getElementById('_bsk_anchor');
    if (old) old.remove();
    setTimeout(function () { ensureAnchor(); }, 400);
  });

  // ── SPA 路由 ──────────────────────────────────────────
  var lastHref = location.href;
  var lastVideoKey = getCurrentCacheKey();
  var mainTimer = null;
  function scheduleMain(reason) {
    clearTimeout(mainTimer);
    mainTimer = setTimeout(function () { main(reason); }, 2000);
  }

  new MutationObserver(function () {
    if (location.href === lastHref) return;
    lastHref = location.href;
    var curKey = getCurrentCacheKey();
    if (curKey !== lastVideoKey) {
      lastVideoKey = curKey;
      clearTimeout(mainTimer);
      cancelActiveRun();
      stopMonitor();
      hideStatus();
      if (curKey) {
        scheduleMain('路由变化');
      }
    }
  }).observe(document.body, { childList: true, subtree: true });

  // 清理：页面离开时停止监控
  window.addEventListener('beforeunload', function () {
    cancelActiveRun();
    stopMonitor();
  });

  scheduleMain('页面加载');
})();
