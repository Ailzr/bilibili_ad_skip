// B站跳广告 background.js v2.2
// 作用：在 Service Worker 中代理受 CORS 约束的请求，并按设置页 logLevel 统一控制日志输出：
// 1. 自定义 LLM / SponsorBlock 提交接口（POST JSON）
// 2. 通用 GET 请求（如 SponsorBlock 查询）
// 3. ASR 音频 multipart 上传（通过 Port 分片传输二进制，避免大文件消息限制并支持随时取消）
(function () {
  'use strict';

  var P = '[B站跳广告][BG]';
  var LOG_LEVELS = { off: 0, error: 1, info: 2, debug: 3 };
  var currentLogLevel = LOG_LEVELS.info;
  var logLevelLoaded = false;

  function setLogLevel(level) {
    currentLogLevel = Object.prototype.hasOwnProperty.call(LOG_LEVELS, level)
      ? LOG_LEVELS[level]
      : LOG_LEVELS.info;
  }

  var logLevelReady = new Promise(function (resolve) {
    try {
      chrome.storage.sync.get(['logLevel'], function (res) {
        if (!chrome.runtime.lastError && res && res.logLevel) setLogLevel(res.logLevel);
        logLevelLoaded = true;
        resolve();
      });
    } catch (e) {
      logLevelLoaded = true;
      resolve();
    }
  });

  function emitLog(minLevel, method, levelTag, scope, msg) {
    var output = function () {
      if (currentLogLevel < minLevel) return;
      console[method](P + '[' + levelTag + '][' + scope + '] ' + msg);
    };
    if (logLevelLoaded) output();
    else logLevelReady.then(output);
  }

  function dbg(scope, msg)   { emitLog(LOG_LEVELS.debug, 'log',   'DEBUG', scope, msg); }
  function log(scope, msg)   { emitLog(LOG_LEVELS.info,  'log',   'INFO',  scope, msg); }
  function warn(scope, msg)  { emitLog(LOG_LEVELS.error, 'warn',  'WARN',  scope, msg); }
  function error(scope, msg) { emitLog(LOG_LEVELS.error, 'error', 'ERROR', scope, msg); }

  try {
    if (chrome.storage && chrome.storage.onChanged) {
      chrome.storage.onChanged.addListener(function (changes, areaName) {
        if (areaName === 'sync' && changes && changes.logLevel) {
          var nv = changes.logLevel.newValue;
          setLogLevel(nv);
          dbg('日志', '后台日志级别已切换为 ' + nv);
        }
      });
    }
  } catch (e) {}

  // requestId -> AbortController，用于内容脚本取消 / 超时时中止后台请求
  var inflight = {};

  function abortRequest(requestId) {
    var c = inflight[requestId];
    if (!c) return;
    delete inflight[requestId];
    dbg('代理', '中止请求 ' + requestId);
    try { c.abort(); } catch (e) {}
  }

  function base64ToUint8Array(b64) {
    var bin = atob(b64);
    var len = bin.length;
    var out = new Uint8Array(len);
    for (var i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // ── 短消息代理（POST JSON / 通用 GET / 中止）────────────
  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'BSK_LLM_ABORT' || msg.type === 'BSK_FETCH_ABORT') {
      abortRequest(msg.requestId);
      return;
    }

    if (msg.type !== 'BSK_LLM_FETCH' && msg.type !== 'BSK_GET_FETCH') return;

    var requestId = msg.requestId;
    var method = msg.type === 'BSK_GET_FETCH' ? 'GET' : 'POST';
    var controller = new AbortController();
    inflight[requestId] = controller;

    var defaultTimeout = method === 'GET' ? 10000 : 90000;
    var timeoutMs = Math.max(1000, parseInt(msg.timeoutMs, 10) || defaultTimeout);
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
    var t0 = Date.now();

    dbg('代理', method + ' ' + msg.endpoint + ' (timeout=' + Math.round(timeoutMs / 1000) + 's)');

    var done = function (payload) {
      clearTimeout(timer);
      if (inflight[requestId] === controller) delete inflight[requestId];
      try { sendResponse(payload); } catch (e) {}
    };

    var fetchOpts = {
      method: method,
      headers: msg.headers || (method === 'GET' ? {} : { 'Content-Type': 'application/json' }),
      signal: controller.signal
    };
    if (method === 'POST') fetchOpts.body = msg.body;

    fetch(msg.endpoint, fetchOpts).then(function (r) {
      return r.text().then(function (text) {
        return { status: r.status, ok: r.ok, text: text };
      });
    }).then(function (res) {
      dbg('代理', method + ' ' + msg.endpoint + ' -> HTTP ' + res.status + ' (' + (Date.now() - t0) + 'ms)');
      done({ success: true, status: res.status, okStatus: res.ok, text: res.text });
    }).catch(function (e) {
      var aborted = !!(e && e.name === 'AbortError');
      if (!aborted) warn('代理', method + ' ' + msg.endpoint + ' 失败: ' + ((e && e.message) || e));
      done({ success: false, aborted: aborted, error: (e && e.message) || String(e) });
    });

    return true;   // 异步响应
  });

  // ── 长连接端口代理：ASR 音频 multipart 上传 ─────────────
  chrome.runtime.onConnect.addListener(function (port) {
    if (!port || port.name !== 'bsk_asr_upload') return;

    var meta = null;
    var chunks = [];
    var controller = null;
    var timer = null;
    var disconnected = false;

    function cleanup() {
      if (timer) { clearTimeout(timer); timer = null; }
      chunks = [];
    }

    function safePost(payload) {
      if (disconnected) return;
      try { port.postMessage(payload); } catch (e) {}
    }

    port.onDisconnect.addListener(function () {
      disconnected = true;
      if (controller) {
        dbg('ASR上传', '通道断开，中止上传请求');
        try { controller.abort(); } catch (e) {}
      }
      cleanup();
    });

    port.onMessage.addListener(function (msg) {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'meta') {
        meta = msg;
        chunks = [];
        dbg('ASR上传', '收到上传元数据 endpoint=' + (meta.endpoint || '') + ' filename=' + (meta.filename || 'audio.m4a'));
        return;
      }

      if (msg.type === 'chunk') {
        if (typeof msg.data === 'string' && msg.data.length) {
          try {
            chunks.push(base64ToUint8Array(msg.data));
          } catch (e) {
            warn('ASR上传', '音频分片解码失败: ' + e.message);
            cleanup();
            safePost({ type: 'result', success: false, error: '音频分片解码失败: ' + e.message });
          }
        }
        return;
      }

      if (msg.type === 'abort') {
        if (controller) {
          dbg('ASR上传', '收到中止指令');
          try { controller.abort(); } catch (e) {}
        }
        cleanup();
        return;
      }

      if (msg.type === 'eof') {
        if (!meta || !meta.endpoint) {
          cleanup();
          safePost({ type: 'result', success: false, error: 'ASR 上传参数缺失' });
          return;
        }

        var blob;
        try {
          blob = new Blob(chunks, { type: meta.mimeType || 'audio/mp4' });
        } catch (e) {
          warn('ASR上传', '音频重组失败: ' + e.message);
          cleanup();
          safePost({ type: 'result', success: false, error: '音频重组失败: ' + e.message });
          return;
        }
        var chunkCount = chunks.length;
        chunks = [];

        var form = new FormData();
        form.append('file', blob, meta.filename || 'audio.m4a');
        var fields = Array.isArray(meta.fields) ? meta.fields : [];
        for (var i = 0; i < fields.length; i++) {
          var f = fields[i];
          if (f && f.name && f.value !== undefined && f.value !== null && f.value !== '') {
            form.append(f.name, String(f.value));
          }
        }

        var headers = {};
        if (meta.headers && typeof meta.headers === 'object') {
          Object.keys(meta.headers).forEach(function (k) {
            if (k.toLowerCase() !== 'content-type' && meta.headers[k]) {
              headers[k] = meta.headers[k];
            }
          });
        }

        controller = new AbortController();
        var timeoutMs = Math.max(5000, parseInt(meta.timeoutMs, 10) || 180000);
        var timedOut = false;
        var t0 = Date.now();
        timer = setTimeout(function () {
          timedOut = true;
          controller.abort();
        }, timeoutMs);

        dbg('ASR上传', 'POST ' + meta.endpoint + ' chunks=' + chunkCount + ' size=' + (blob.size / 1048576).toFixed(2) + 'MB');

        fetch(meta.endpoint, {
          method: 'POST',
          headers: headers,
          body: form,
          signal: controller.signal
        }).then(function (r) {
          return r.text().then(function (text) {
            return { status: r.status, ok: r.ok, text: text };
          });
        }).then(function (res) {
          dbg('ASR上传', meta.endpoint + ' -> HTTP ' + res.status + ' (' + (Date.now() - t0) + 'ms)');
          cleanup();
          safePost({ type: 'result', success: true, status: res.status, okStatus: res.ok, text: res.text });
        }).catch(function (e) {
          var aborted = !!(e && e.name === 'AbortError');
          if (!aborted || timedOut) {
            warn('ASR上传', meta.endpoint + ' 失败: ' + (timedOut ? '超时' : ((e && e.message) || e)));
          }
          cleanup();
          safePost({
            type: 'result',
            success: false,
            aborted: aborted,
            timedOut: timedOut,
            error: timedOut
              ? ('ASR 请求超时（' + Math.round(timeoutMs / 1000) + 's）')
              : ((e && e.message) || String(e))
          });
        });
      }
    });
  });
})();
