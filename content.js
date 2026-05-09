// B站跳广告插件 content.js v9.0
(function () {
  'use strict';

  if (window.__biliSkip) return;
  window.__biliSkip = true;

  var LS = 'color:#00a1d6;font-weight:bold;font-size:13px;';
  var P  = '%c[B站跳广告]';
  function log(m)   { console.log(P + ' ' + m, LS); }
  function warn(m)  { console.warn(P + ' ⚠️ ' + m, LS); }
  function error(m) { console.error(P + ' ❌ ' + m, LS); }

  // ── 防抖 ──────────────────────────────────────────────
  var fetched  = {};
  var DEBOUNCE = 5 * 60 * 1000;
  function ok2fetch(k) { return !fetched[k] || Date.now() - fetched[k] > DEBOUNCE; }
  function mark(k) { fetched[k] = Date.now(); }

  // ── 悬浮通知 UI ───────────────────────────────────────
  // 定位到视频播放器右下角（绝对定位相对于播放器容器）
  var CSS_DONE = false;
  function injectCSS() {
    if (CSS_DONE) return;
    CSS_DONE = true;
    var s = document.createElement('style');
    s.textContent = [
      // 挂载点：相对于播放器定位
      '#_bsk_anchor{position:absolute;bottom:52px;right:16px;z-index:9999;pointer-events:none;}',
      // 通知卡片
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
      // 状态小条
      '#_bsk_status{position:absolute;bottom:52px;right:16px;z-index:9998;',
      'background:rgba(10,12,20,.82);border:1px solid #30363d;border-radius:6px;',
      'padding:5px 10px;color:#8b949e;font-size:11px;',
      "font-family:'PingFang SC','Microsoft YaHei',sans-serif;",
      'transition:opacity .3s;pointer-events:none;white-space:nowrap;}'
    ].join('');
    document.head.appendChild(s);
  }

  // 找到视频播放器容器（B站播放器 wrapper）
  function getPlayerEl() {
    // 尝试多个选择器，B站不同页面结构略有不同
    return document.querySelector('#bilibili-player')
      || document.querySelector('.bpx-player-container')
      || document.querySelector('.bilibili-player-video-wrap')
      || document.querySelector('video');
  }

  function ensureAnchor() {
    injectCSS();
  
    var existing = document.getElementById('_bsk_anchor');
    if (existing) return existing;
  
    // 🔥 优先挂在 fullscreen 容器
    var container = document.fullscreenElement;
  
    if (!container) {
      container = getPlayerEl();
    }
  
    if (!container) {
      return null;
    }
  
    var cs = window.getComputedStyle(container);
    if (cs.position === 'static') {
      container.style.position = 'relative';
    }
  
    var anchor = document.createElement('div');
    anchor.id = '_bsk_anchor';
    container.appendChild(anchor);
  
    return anchor;
  }

  // ── 通知卡片 ──────────────────────────────────────────
  var cardTimer = null;

  function showCard(opts) {
    // opts: { title, body, btnPrimary:{text,cb}, btnGhost:{text,cb}, duration }
    var anchor = ensureAnchor();
    if (!anchor) {
      // 播放器找不到，fallback：body 右下角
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

    // 绑定按钮（用 onclick 避免多次 addEventListener 堆叠）
    var priEl = document.getElementById('_bsk_btn_pri');
    var ghostEl = document.getElementById('_bsk_btn_ghost');
    if (priEl && opts.btnPrimary) priEl.onclick = function () { dismissCard(); opts.btnPrimary.cb(); };
    if (ghostEl && opts.btnGhost) ghostEl.onclick = function () { dismissCard(); opts.btnGhost.cb(); };

    // 下一帧触发动画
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
    var anchor = ensureAnchor();
    if (!stEl) {
      stEl = document.createElement('div');
      stEl.id = '_bsk_status';
      // 状态条挂在 body（不影响播放器布局）
      document.body.appendChild(stEl);
    }
    stEl.textContent = msg;
    stEl.style.opacity = '1';
  }
  function hideStatus() { if (stEl) stEl.style.opacity = '0'; }

  // ── 时间工具 ──────────────────────────────────────────
  function fmtT(sec) {
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = Math.floor(sec % 60);
    if (h > 0) return pad(h) + ':' + pad(m) + ':' + pad(s);
    return pad(m) + ':' + pad(s);
  }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }

  function parseT(t) {
    if (t == null) return null;
    if (typeof t === 'number') return t;
    var s = String(t).trim();
    if (/^\d+(\.\d+)?$/.test(s)) return parseFloat(s);
    var p = s.split(':').map(Number);
    if (p.length === 3) return p[0] * 3600 + p[1] * 60 + p[2];
    if (p.length === 2) return p[0] * 60 + p[1];
    return null;
  }

  // ── 广告监控 ──────────────────────────────────────────
  var mon = null;

  // autoSkip: true=到广告自动跳 false=到广告弹询问
  function startMonitor(s, e, autoSkip) {
    stopMonitor();
    mon = { start: s, end: e, autoSkip: autoSkip, notified: false, off: null };
    log('📡 广告监控 ' + fmtT(s) + ' → ' + fmtT(e) + ' [' + (autoSkip ? '自动' : '手动') + ']');
    tryAttach(14);
  }

  var attachedVideo = null;

  function tryAttach(retry) {
    if (!mon) return;  // 🔥 防止已被 stopMonitor 清空
  
    var v = document.querySelector('video');
    if (!v) {
      if (retry > 0) setTimeout(function () { tryAttach(retry - 1); }, 600);
      else warn('找不到 video 元素');
      return;
    }
  
    // 如果 video 换了
    if (attachedVideo !== v) {
  
      if (attachedVideo && mon && mon.off) {
        mon.off();
      }
  
      attachedVideo = v;
  
      var localMon = mon;  // 🔥 捕获当前监控对象
  
      function tick() {
        if (!localMon || localMon.notified) return;
  
        var ct = v.currentTime;
  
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
  
      // 🔥 再次确认 mon 还存在
      if (mon === localMon) {
        mon.off = function () {
          v.removeEventListener('timeupdate', tick);
        };
      }
    }
  }

  function doSkip(v, s, e) {
    log('🚀 自动跳过 ' + fmtT(s) + ' → ' + fmtT(e));
    v.currentTime = e;
    // 跳完后显示"已跳过，是否撤回"
    showCard({
      title: '⏭ 已自动跳过广告',
      body:  '广告片段：' + fmtT(s) + ' ~ ' + fmtT(e),
      btnPrimary: { text: '↩ 撤回', cb: function () {
        var vv = document.querySelector('video');
        if (vv) { vv.currentTime = s; log('撤回跳过，回到 ' + fmtT(s)); }
      }},
      btnGhost: { text: '知道了', cb: function () {} },
      duration: 8000
    });
  }

  function doAsk(v, s, e) {
    log('❓ 检测到广告段，弹出询问 ' + fmtT(s) + ' → ' + fmtT(e));
    showCard({
      title: '📢 检测到疑似广告',
      body:  '广告片段：' + fmtT(s) + ' ~ ' + fmtT(e) + '<br>是否跳过？',
      btnPrimary: { text: '⏭ 跳过广告', cb: function () {
        var vv = document.querySelector('video');
        if (vv) { vv.currentTime = e; vv.play(); log('手动确认跳过 → ' + fmtT(e)); }
      }},
      btnGhost: { text: '继续观看', cb: function () {
        var vv = document.querySelector('video');
        if (vv) vv.play();
        log('用户选择继续观看广告');
      }},
      duration: 0  // 手动询问不自动消失，等用户点击
    });
  }

  function stopMonitor() {
    if (mon && mon.off) mon.off();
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
    var d = await r.json();
    if (d.code !== 0) throw new Error('视频信息失败: ' + d.message);
    return d.data;
  }

  async function getSubtitles(aid, cid) {
    var r = await fetch('https://api.bilibili.com/x/player/wbi/v2?aid=' + aid + '&cid=' + cid, { credentials: 'include' });
    var d = await r.json();
    var list = (d.data && d.data.subtitle && d.data.subtitle.subtitles) ? d.data.subtitle.subtitles : [];
    log('字幕列表: ' + list.length + ' 条 → ' + list.map(function (s) { return s.lan_doc; }).join(', '));
    return list;
  }

  async function fetchSubContent(url) {
    var u = url.startsWith('//') ? 'https:' + url : url;
    return (await fetch(u)).json();
  }

  function isAI(s) {
    var l = (s.lan || '').toLowerCase();
    var d = (s.lan_doc || '').toLowerCase();
    return l.startsWith('ai') || d.includes('ai') || d.includes('自动生成');
  }

  function subToText(data) {
    if (!data.body || !data.body.length) return null;
    return data.body.map(function (i) { return '[' + fmtT(i.from) + '] ' + i.content; }).join('\n');
  }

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
    return /空降\s*\d+[:：分]\d+/.test(text) || /^空降\d+$/.test(text.trim());
  }
  function isThanks(text) {
    return /^(谢谢|感谢)/.test(text);
  }
  function extractAirdropTime(text) {
    var m = text.match(/空降\s*(\d+)[:：分](\d+)/);
    if (m) return parseInt(m[1]) * 60 + parseInt(m[2]);
    var m2 = text.match(/空降\s*(\d+)/);
    if (m2) return parseInt(m2[1]);
    return null;
  }

  function danmakuToText(items, duration, sampleSize) {
    if (!items.length) return null;
    sampleSize = Math.max(3, Math.min(15, parseInt(sampleSize) || 3));

    var BUCKET = 5;
    var buckets = {};
    items.forEach(function (item) {
      var k = Math.floor(item.t / BUCKET) * BUCKET;
      if (!buckets[k]) buckets[k] = { normal: [], airdrop: [], thanks: [] };
      var b = buckets[k];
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
      var total = items.filter(function (i) { return i.t >= k && i.t < k + BUCKET; }).length;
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
      + '弹幕时间轴（⭐空降=有概率是观众跳过广告的落点，通常是广告起点；⭐感谢=有概率是广告结束信号）：\n';
    return header + lines.join('\n') + airdropSummary;
  }

  // ── LLM 结果解析 ─────────────────────────────────────
  function stripOuterCodeFence(s) {
    s = String(s || '').trim();
    var re = /^```(?:json)?\s*([\s\S]*?)```$/im;
    var m = s.match(re);
    return m ? m[1].trim() : s;
  }

  /** 从文本中截取第一个花括号配平的 JSON 对象（忽略字符串内的括号） */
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

  function handleResult(raw, src, autoSkip) {
    console.group('%c[B站跳广告] 🤖 ' + src + ' 返回', LS);
    console.log('原始:', raw);
    console.groupEnd();

    var bt = String.fromCharCode(96);
    var s0 = stripOuterCodeFence(raw);
    var clean = stripOuterCodeFence(s0.split(bt + 'json').join('').split(bt).join('').trim());

    var p;
    var tryParse = function (txt) {
      try { return JSON.parse(txt); } catch (e) { return null; }
    };

    p = tryParse(clean);
    if (!p) {
      var sub = extractBalancedJsonObject(clean) || extractBalancedJsonObject(String(raw || ''));
      if (sub) p = tryParse(sub);
    }
    if (!p) {
      var m = String(raw || '').match(/\{[^{}]*\}/);
      if (m) p = tryParse(m[0]);
    }
    if (!p) {
      warn('JSON解析失败: ' + String(raw || '').slice(0, 500));
      hideStatus();
      return;
    }

    log('📊 has_ad=' + p.has_ad + ' start=' + p.start_time + ' end=' + p.end_time);

    if (p.has_ad) {
      var s = parseT(p.start_time), e = parseT(p.end_time);
      if (s !== null && e !== null && e > s) {
        startMonitor(s, e, autoSkip);
      } else {
        warn('时间解析失败 start=' + p.start_time + ' end=' + p.end_time);
      }
    } else {
      log('✅ 未检测到广告');
    }
    hideStatus();
  }

  // ── LLM 调用 ─────────────────────────────────────────
  async function callLLM(cfg, content, title, key, mode) {
    var isQwen = cfg.llmProvider === 'qwen';
    var endpoint = isQwen
      ? 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions'
      : 'https://api.deepseek.com/chat/completions';
    var apiKey = isQwen ? cfg.qwenApiKey : cfg.llmApiKey;
    var model  = isQwen ? (cfg.qwenTextModel || 'qwen-turbo') : (cfg.llmModel || 'deepseek-v4-flash');
    var name   = isQwen ? '通义千问' : 'DeepSeek';
    var autoSkip = cfg.autoSkip !== false;

    log('🤖 ' + name + ' (' + model + ') [' + mode + '] autoSkip=' + autoSkip);
    showStatus('🤖 ' + name + ' 分析中...');

    var userMsg = '视频标题：《' + title + '》\n视频ID：' + key + '\n\n' + content;

    var r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
      body: JSON.stringify({
        model: model, temperature: 0.1, max_tokens: 256, stream: false,
        messages: [
          { role: 'system', content: cfg.llmPrompt },
          { role: 'user',   content: userMsg }
        ]
      })
    });

    if (!r.ok) throw new Error(name + ' HTTP ' + r.status + ': ' + (await r.text()));
    var d = await r.json();
    console.log('[B站跳广告] token usage:', d.usage);
    var out = (d.choices && d.choices[0] && d.choices[0].message && d.choices[0].message.content) || '';
    handleResult(out, name + '/' + mode, autoSkip);
  }

  // ── 主工作流 ──────────────────────────────────────────
  async function run(vid, aid, cid, duration, title) {
    var cfg = await new Promise(function (resolve) {
      chrome.storage.sync.get([
        'workflowEnabled', 'autoSkip', 'llmProvider', 'llmApiKey', 'llmModel',
        'qwenApiKey', 'qwenTextModel', 'llmPrompt', 'danmakuSampleSize'
      ], resolve);
    });

    if (!cfg.workflowEnabled) { log('工作流未启用'); return; }
    var apiKey = cfg.llmProvider === 'qwen' ? cfg.qwenApiKey : cfg.llmApiKey;
    if (!apiKey) { warn('请在设置页填写 API Key'); return; }

    var sampleSize = Math.max(3, Math.min(15, parseInt(cfg.danmakuSampleSize) || 3));

    // Step 1: 字幕
    showStatus('🔍 查找字幕...');
    var subText = null, subSource = '';
    try {
      var subs = await getSubtitles(aid, cid);
      if (subs.length) {
        var aiZh  = subs.filter(function (s) { return isAI(s) && (s.lan || '').includes('zh'); });
        var aiAny = subs.filter(function (s) { return isAI(s); });
        var target = aiZh[0] || aiAny[0] || subs[0];
        log('命中字幕: ' + target.lan_doc);
        var data = await fetchSubContent(target.subtitle_url);
        subText = subToText(data);
        subSource = target.lan_doc;
        if (subText) {
          log('✅ 字幕 ' + subSource + '，共 ' + (data.body ? data.body.length : 0) + ' 条');
          console.group('%c[B站跳广告] 字幕', LS);
          console.log(subText.slice(0, 3000) + (subText.length > 3000 ? '\n...' : ''));
          console.groupEnd();
        }
      } else {
        log('无字幕，使用弹幕');
      }
    } catch (e) { warn('字幕出错: ' + e.message); }

    if (subText) {
      try { await callLLM(cfg, subText, title, vid.key, '字幕/' + subSource); }
      catch (e) { error('LLM失败: ' + e.message); hideStatus(); }
      return;
    }

    // Step 2: 弹幕
    log('无字幕，使用弹幕 sampleSize=' + sampleSize);
    showStatus('📥 获取弹幕...');
    try {
      var items = await getDanmaku(cid);
      if (!items.length) { warn('无弹幕'); hideStatus(); return; }
      log('弹幕 ' + items.length + ' 条');

      var danText = danmakuToText(items, duration, sampleSize);
      if (!danText) { warn('弹幕格式化失败'); hideStatus(); return; }

      console.group('%c[B站跳广告] 弹幕分析数据', LS);
      console.log('条数:', items.length, '| sampleSize:', sampleSize);
      console.log('发送给LLM的内容:\n' + danText);
      console.groupEnd();

      await callLLM(cfg, danText, title, vid.key, '弹幕');
    } catch (e) { error('弹幕分析失败: ' + e.message); hideStatus(); }
  }

  // ── 主入口 ────────────────────────────────────────────
  async function main() {
    var vid = getVid();
    if (!vid) return;
    if (!ok2fetch(vid.key)) { log(vid.key + ' 5min内已处理'); return; }
    log('开始处理 ' + vid.key);
    mark(vid.key);
    stopMonitor();

    var info;
    try { info = await getInfo(vid); }
    catch (e) { error('视频信息: ' + e.message); delete fetched[vid.key]; return; }

    log('《' + info.title + '》 时长 ' + fmtT(info.duration || 0));
    await run(vid, info.aid, info.pages[0].cid, info.duration, info.title);
  }

  document.addEventListener('fullscreenchange', function () {
    log('🔄 fullscreenchange，重建弹窗容器');
  
    // 删除旧 anchor（防止挂在 body）
    var old = document.getElementById('_bsk_anchor');
    if (old) old.remove();
  
    setTimeout(function () {
      ensureAnchor();
      tryAttach(5);
    }, 400);
  });

  // ── SPA 路由 ──────────────────────────────────────────
  var lastUrl = location.href, rtimer = null;
  new MutationObserver(function () {
    if (location.href !== lastUrl) {
      lastUrl = location.href;
      if (/\/video\//.test(location.href)) {
        clearTimeout(rtimer);
        rtimer = setTimeout(main, 2000);
      }
    }
  }).observe(document.body, { childList: true, subtree: true });

  setTimeout(main, 2000);
})();
