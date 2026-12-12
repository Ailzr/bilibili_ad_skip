// B站跳广告插件 content.js v10.0
(function () {
  'use strict';

  if (window.__biliSkip) return;
  window.__biliSkip = true;

  var P  = '[B站跳广告]';
  // 控制台默认只保留结果类日志；排查问题时把 DEBUG 改成 true 可看到完整过程
  var DEBUG = false;
  function dbg(m)   { if (DEBUG) console.log(P + ' ' + m); }
  function log(m)   { console.log(P + ' ' + m); }
  function warn(m)  { console.warn(P + ' ⚠️ ' + m); }
  function error(m) { console.error(P + ' ❌ ' + m); }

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
            warn('本地缓存写入失败: ' + chrome.runtime.lastError.message);
          }
          resolve();
        });
      } catch (e) {
        warn('本地缓存写入失败: ' + e.message);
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

    card.innerHTML =
      '<div class="bsk-title">' + opts.title + '</div>' +
      '<div class="bsk-body">' + opts.body + '</div>' +
      '<div class="bsk-btns">' + priBtn + ghostBtn + '</div>';

    var priEl = document.getElementById('_bsk_btn_pri');
    var ghostEl = document.getElementById('_bsk_btn_ghost');
    if (priEl && opts.btnPrimary) priEl.onclick = function () { dismissCard(); opts.btnPrimary.cb(); };
    if (ghostEl && opts.btnGhost) ghostEl.onclick = function () { dismissCard(); opts.btnGhost.cb(); };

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

  // ── 广告监控（核心修复：定时轮询 video 元素）───────────
  var mon = null;
  var monitorTimer = null;
  var monitorCleanups = [];

  function startMonitor(s, e, autoSkip) {
    stopMonitor();
    mon = { start: s, end: e, autoSkip: autoSkip, notified: false, undone: false };
    dbg('📡 广告监控 ' + fmtT(s) + ' → ' + fmtT(e) + ' [' + (autoSkip ? '自动' : '手动') + ']');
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
            dbg('🔄 检测到手动拖动，重置广告监控');
          }

          if (localMon.notified) return;
          if (ct >= localMon.start && ct < localMon.end) {
            localMon.notified = true;
            if (localMon.autoSkip) {
              doSkip(v, localMon.start, localMon.end);
            } else {
              doAsk(v, localMon.start, localMon.end);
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

  function doSkip(v, s, e) {
    log('🚀 自动跳过 ' + fmtT(s) + ' → ' + fmtT(e));
    v.currentTime = e;
    showCard({
      title: '⏭ 已自动跳过广告',
      body:  '广告片段：' + fmtT(s) + ' ~ ' + fmtT(e),
      btnPrimary: { text: '↩ 撤回', cb: function () {
        var vv = document.querySelector('video');
        if (vv) { vv.currentTime = s; dbg('撤回跳过，回到 ' + fmtT(s)); }
        if (mon) mon.undone = true;
      }},
      btnGhost: { text: '知道了', cb: function () {} },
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

  function doAsk(v, s, e) {
    dbg('❓ 检测到广告段，弹出询问 ' + fmtT(s) + ' → ' + fmtT(e));
    showCard({
      title: '📢 检测到疑似广告',
      body:  '广告片段：' + fmtT(s) + ' ~ ' + fmtT(e) + '<br>是否跳过？',
      btnPrimary: { text: '⏭ 跳过广告', cb: function () {
        var vv = document.querySelector('video');
        if (vv) { vv.currentTime = e; safePlay(vv); dbg('手动确认跳过 → ' + fmtT(e)); }
      }},
      btnGhost: { text: '继续观看', cb: function () {
        var vv = document.querySelector('video');
        if (vv) safePlay(vv);
        dbg('用户选择继续观看广告');
      }},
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
    dbg('字幕列表: ' + list.length + ' 条 → ' + list.map(function (s) { return s.lan_doc; }).join(', '));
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
      duration: page.duration || (info && info.duration) || 0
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

          var info = await getInfo(vid);
          var page = resolvePageInfo(info);
          var bundle = await loadSubtitleBundle(info.aid, page.cid, msg.lan);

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

  function applyParsedResult(p, autoSkip, quiet) {
    var norm = normalizeAdResult(p);
    if (!norm) {
      if (!quiet) warn('广告结果无效，跳过应用');
      hideStatus();
      return;
    }
    if (!quiet) dbg('📊 has_ad=' + norm.has_ad + ' start=' + norm.start_time + ' end=' + norm.end_time);
    if (norm.has_ad) {
      startMonitor(norm.start_time, norm.end_time, autoSkip);
    } else if (!quiet) {
      log('✅ 未检测到广告');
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

  function saveResultCache(k, result) {
    return setCache(k, { ts: Date.now(), result: result });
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
      return { content: String(aOut).trim(), finishReason: reason };
    }

    var choice = d.choices && d.choices[0];
    var out = (choice && choice.message && choice.message.content) || '';
    if (Array.isArray(out)) {
      out = out.map(function (part) { return (part && part.text) ? part.text : ''; }).join('');
    }
    if (choice && choice.message && Array.isArray(choice.message.reasoning_content)) {
      out = out || choice.message.reasoning_content.join('');
    }
    return { content: String(out).trim(), finishReason: choice && choice.finish_reason };
  }

  async function requestLLMResult(cfg, content, title, vidKey, mode, statusSuffix, runCtx) {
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
    var isDanmaku = mode.indexOf('弹幕') >= 0;
    var timeoutMs = isDanmaku ? 120000 : 90000;
    var maxAttempts = 3;
    var suffix = statusSuffix || '';

    dbg('🤖 ' + name + ' (' + model + ') [' + mode + suffix + '] chars=' + content.length + ' timeout=' + (timeoutMs / 1000) + 's');
    if (!runCtx || !runCtx.isStale()) showStatus('🤖 ' + name + ' 分析中' + suffix + '...');

    // 思考模式：DeepSeek / 火山引擎用 thinking.type，阿里云百炼用顶层 enable_thinking，Anthropic 用 thinking.budget_tokens
    var thinking = cfg.thinkingEnabled === true;

    var systemPrompt = resolveSystemPrompt(cfg);
    var userMsg = '视频标题：《' + title + '》\n视频ID：' + vidKey + '\n\n' + content;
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
    dbg('思考模式: ' + (thinking ? '开启' : '关闭'));

    var lastErr = null;
    for (var attempt = 1; attempt <= maxAttempts; attempt++) {
      if (runCtx && runCtx.isStale()) throw makeCancelledError();
      if (attempt > 1) {
        if (!runCtx || !runCtx.isStale()) {
          showStatus('🤖 ' + name + ' 重试中' + suffix + ' (' + attempt + '/' + maxAttempts + ')...');
        }
        await sleep(2000 * attempt);
        if (runCtx && runCtx.isStale()) throw makeCancelledError();
      }
      try {
        var resp = await fetchLLMOnce(endpoint, apiKey, body, timeoutMs, apiFormat, runCtx && runCtx.signal, isCustom);
        if (runCtx && runCtx.isStale()) throw makeCancelledError();
        if (resp.content) {
          var parsed = parseLLMOutput(resp.content);
          if (parsed) return parsed;
          if (resp.finishReason === 'length') {
            body.max_tokens = Math.min((body.max_tokens || 512) * 2, 8192);
            lastErr = new Error('LLM 输出被截断且 JSON 不完整（finish_reason=length），max_tokens 已提升到 ' + body.max_tokens);
            warn(lastErr.message + (attempt < maxAttempts ? '，准备重试' : ''));
          } else {
            warn('JSON解析失败: ' + String(resp.content).trim().slice(0, 500));
            lastErr = new Error('返回内容无法解析为 JSON');
          }
        } else if (resp.finishReason === 'length') {
          // 输出被 max_tokens 截断——重试加大上限突破截断，别用相同参数白重试
          body.max_tokens = Math.min((body.max_tokens || 512) * 2, 8192);
          lastErr = new Error('LLM 输出被截断（finish_reason=length），max_tokens 已提升到 ' + body.max_tokens);
          warn(lastErr.message + (attempt < maxAttempts ? '，准备重试' : ''));
        } else {
          lastErr = new Error('LLM 返回空内容' + (resp.finishReason ? '（finish_reason=' + resp.finishReason + '）' : ''));
          warn(lastErr.message + (attempt < maxAttempts ? '，准备重试' : ''));
        }
      } catch (e) {
        if (e && e.cancelled) throw e;
        lastErr = e;
        warn('LLM 请求失败: ' + e.message + (attempt < maxAttempts ? '，准备重试' : ''));
        // 个别模型不支持思考开关参数，去掉再试，避免连续 400
        if (/thinking/i.test(e.message) && (body.thinking || body.enable_thinking !== undefined)) {
          delete body.thinking;
          delete body.enable_thinking;
          dbg('模型不支持思考开关参数，后续请求已移除该参数');
        }
      }
    }
    throw lastErr || new Error(name + ' 分析失败');
  }

  async function callLLM(cfg, content, title, vidKey, cacheKey, mode, runCtx) {
    var autoSkip = cfg.autoSkip === true;
    var parsed = await requestLLMResult(cfg, content, title, vidKey, mode, '', runCtx);
    if (runCtx && runCtx.isStale()) return;
    if (cacheKey) await saveResultCache(cacheKey, parsed);
    if (runCtx && runCtx.isStale()) return;
    applyParsedResult(parsed, autoSkip);
  }

  async function callLLMChunked(cfg, chunks, title, vidKey, cacheKey, mode, runCtx) {
    var autoSkip = cfg.autoSkip === true;
    var hits = [];
    var okCount = 0;
    var lastErr = null;
    for (var i = 0; i < chunks.length; i++) {
      if (runCtx && runCtx.isStale()) return;
      var suffix = ' (分段 ' + (i + 1) + '/' + chunks.length + ')';
      try {
        var p = await requestLLMResult(cfg, chunks[i], title, vidKey, mode, suffix, runCtx);
        okCount++;
        if (p && p.has_ad && p.end_time > p.start_time) {
          hits.push({ start_time: p.start_time, end_time: p.end_time });
        }
      } catch (e) {
        if (e && e.cancelled) return;
        lastErr = e;
        warn('分段 ' + (i + 1) + '/' + chunks.length + ' 分析失败: ' + e.message);
      }
    }
    if (runCtx && runCtx.isStale()) return;
    if (okCount === 0) throw lastErr || new Error('所有分段分析均失败');
    var finalResult = mergeAdSegments(hits) || { has_ad: false, start_time: 0, end_time: 0 };
    if (cacheKey) {
      if (okCount === chunks.length) {
        await saveResultCache(cacheKey, finalResult);
      } else {
        warn('仅 ' + okCount + '/' + chunks.length + ' 段分析成功，本次结果不写入长期缓存');
      }
    }
    if (runCtx && runCtx.isStale()) return;
    applyParsedResult(finalResult, autoSkip);
  }

  // ── 主工作流 ──────────────────────────────────────────
  async function run(vid, cacheKey, aid, cid, duration, title, runCtx) {
    var cfg = await loadSyncConfig([
      'workflowEnabled', 'autoSkip', 'danmakuFallback', 'thinkingEnabled', 'llmProvider', 'llmApiKey', 'llmModel',
      'qwenApiKey', 'qwenTextModel', 'doubaoApiKey', 'doubaoModel', 'doubaoEndpoint',
      'customApiFormat', 'customEndpoint', 'customApiKey', 'customModel',
      'llmPromptSubtitle', 'llmPromptDanmaku', 'danmakuSampleSize'
    ]);
    if (runCtx && runCtx.isStale()) return;

    if (!cfg.workflowEnabled) { dbg('工作流未启用'); return; }
    if (cfg.llmProvider === 'custom') {
      if (!cfg.customEndpoint || !cfg.customModel) { warn('请在设置页填写自定义接口的 Endpoint 和模型名'); return; }
      if (!isValidHttpUrl(cfg.customEndpoint)) { warn('自定义 API Endpoint 必须以 http:// 或 https:// 开头'); return; }
    } else {
      if (cfg.llmProvider === 'doubao' && cfg.doubaoEndpoint && !isValidHttpUrl(cfg.doubaoEndpoint)) {
        warn('火山引擎 API Endpoint 必须以 http:// 或 https:// 开头');
        return;
      }
      var apiKey = cfg.llmProvider === 'qwen' ? cfg.qwenApiKey : (cfg.llmProvider === 'doubao' ? cfg.doubaoApiKey : cfg.llmApiKey);
      if (!apiKey) { warn('请在设置页填写 API Key'); return; }
    }

    var sampleSize = Math.max(3, Math.min(15, parseInt(cfg.danmakuSampleSize) || 3));

    // Step 1: 字幕
    showStatus('🔍 查找字幕...');
    var subBundle = null;
    try {
      subBundle = await loadSubtitleBundle(aid, cid, null);
      dbg('字幕 ' + subBundle.source + '，共 ' + subBundle.count + ' 条，' + subBundle.timed.length + ' 字');
    } catch (e) {
      dbg('字幕不可用: ' + e.message);
    }
    if (runCtx && runCtx.isStale()) return;

    if (subBundle && subBundle.timed) {
      var subText = subBundle.timed;
      var subMode = '字幕/' + subBundle.source;
      if (subText.length <= SUB_CHUNK_THRESHOLD) {
        await callLLM(cfg, subText, title, vid.key, cacheKey, subMode, runCtx);
      } else {
        var chunks = splitTimedLines(subText, SUB_CHUNK_SIZE, SUB_CHUNK_OVERLAP_SEC);
        dbg('超长字幕分段检测：' + subText.length + ' 字，共 ' + chunks.length + ' 段');
        await callLLMChunked(cfg, chunks, title, vid.key, cacheKey, subMode + '/分段', runCtx);
      }
      return;
    }

    // Step 2: 弹幕
    if (cfg.danmakuFallback) {
      showStatus('📥 获取弹幕...');
      var items = await getDanmaku(cid);
      if (runCtx && runCtx.isStale()) return;
      if (!items.length) { warn('无弹幕'); hideStatus(); return; }

      var danText = danmakuToText(items, duration, sampleSize);
      if (!danText) { warn('弹幕格式化失败'); hideStatus(); return; }
      dbg('弹幕 ' + items.length + ' 条，sampleSize=' + sampleSize);

      await callLLM(cfg, danText, title, vid.key, cacheKey, '弹幕', runCtx);
    } else {
      log('无字幕，且未开启弹幕兜底模式，跳过');
      showStatus('无字幕，且未开启弹幕兜底模式，跳过');
      setTimeout(function () { if (!runCtx || !runCtx.isStale()) hideStatus(); }, 4000);
    }
  }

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
      dbg(cacheKey + ' 本页分析进行中，跳过重复请求');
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
      var cfg = await loadSyncConfig(['workflowEnabled', 'autoSkip']);
      if (runCtx.isStale()) return;
      if (!cfg.workflowEnabled) { dbg('工作流未启用'); return; }

      var autoSkip = cfg.autoSkip === true;
      var cache = await getCache(cacheKey);
      if (runCtx.isStale()) return;

      if (isFreshCache(cache) && cache.result) {
        var alreadyApplied = shouldSkipDuplicateCacheApply(cacheKey);
        if (!alreadyApplied) {
          markCacheApplied(cacheKey);
          var ageMin = Math.round((Date.now() - cache.ts) / 60000);
          dbg(cacheKey + ' 3天内已分析，沿用本地缓存（' + ageMin + ' 分钟前）');
        }
        stopMonitor();
        applyParsedResult(cache.result, autoSkip, alreadyApplied);
        return;
      }

      inflight[cacheKey] = runId;
      stopMonitor();

      var info = await getInfo(vid);
      if (runCtx.isStale()) return;
      var page = resolvePageInfo(info);
      dbg('《' + info.title + '》 时长 ' + fmtT(page.duration));
      await run(vid, cacheKey, info.aid, page.cid, page.duration, info.title, runCtx);
    } catch (e) {
      if ((e && e.cancelled) || runCtx.isStale()) {
        dbg('已中止过期分析: ' + cacheKey);
        return;
      }
      error('视频处理失败: ' + e.message);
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
