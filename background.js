// B站跳广告 background.js v1.0
// 作用：仅代理「自定义接口」的 LLM 请求。
// 内容脚本运行在 https://www.bilibili.com 来源下，其 fetch 受 CORS 约束；
// Service Worker 享有 host_permissions 豁免，因此把自定义接口请求放到这里转发。
(function () {
  'use strict';

  // requestId -> AbortController，用于内容脚本取消 / 超时时中止后台请求
  var inflight = {};

  function abortRequest(requestId) {
    var c = inflight[requestId];
    if (!c) return;
    delete inflight[requestId];
    try { c.abort(); } catch (e) {}
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'BSK_LLM_ABORT') {
      abortRequest(msg.requestId);
      return;
    }

    if (msg.type !== 'BSK_LLM_FETCH') return;

    var requestId = msg.requestId;
    var controller = new AbortController();
    inflight[requestId] = controller;

    var timeoutMs = Math.max(1000, parseInt(msg.timeoutMs, 10) || 90000);
    var timer = setTimeout(function () { controller.abort(); }, timeoutMs);

    var done = function (payload) {
      clearTimeout(timer);
      if (inflight[requestId] === controller) delete inflight[requestId];
      try { sendResponse(payload); } catch (e) {}
    };

    fetch(msg.endpoint, {
      method: 'POST',
      headers: msg.headers || { 'Content-Type': 'application/json' },
      body: msg.body,
      signal: controller.signal
    }).then(function (r) {
      return r.text().then(function (text) {
        return { status: r.status, ok: r.ok, text: text };
      });
    }).then(function (res) {
      done({ success: true, status: res.status, okStatus: res.ok, text: res.text });
    }).catch(function (e) {
      var aborted = !!(e && e.name === 'AbortError');
      done({ success: false, aborted: aborted, error: (e && e.message) || String(e) });
    });

    return true;   // 异步响应
  });
})();
