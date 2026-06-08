// options.js v9.0
var _tt = null;

var DEFAULT_PROMPT = '你是一个B站视频广告检测助手。我会给你发送视频标题和弹幕时间轴（或字幕）数据，请判断视频中是否存在UP主口播的商业广告/恰饭/赞助推广片段（非B站贴片广告）。\n\n【弹幕数据说明】\n- 格式：[时间] (弹幕数) 弹幕内容\n- ⭐空降 标记：如"空降5:35"表示观众在跳过广告后从该时间点继续看，是广告起始点的强信号\n- ⭐感谢 标记：如"谢谢xxx""感谢赞助"等，通常出现在广告结束后正片恢复时，是广告结束点的信号\n- 末尾的【空降弹幕汇总】列出了所有空降弹幕及其指向的时间点，请重点参考\n\n【判断要点】\n请结合视频标题理解视频内容，区分视频正文和广告段落，不要把视频内容本身的讨论误判为广告。重点判断"妙界"，"转转"这种比较常见的广告。\n\n只返回一行合法 JSON，不要其他文字、不要 Markdown。has_ad 只能是布尔值 true 或 false；start_time、end_time 为整数秒。\n示例（有广告）：{"has_ad":true,"start_time":120,"end_time":180}\n示例（无广告）：{"has_ad":false,"start_time":0,"end_time":0}';

var DEFAULTS = {
  workflowEnabled:   false,
  autoSkip:          true,
  danmakuFallback:   false,
  llmProvider:       'deepseek',
  llmApiKey:         '',
  llmModel:          'deepseek-v4-flash',
  qwenApiKey:        '',
  qwenTextModel:     'qwen-turbo',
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

// ── Chip 选择 ──────────────────────────────────────────
function setChip(groupId, val) {
  document.querySelectorAll('#' + groupId + ' .chip').forEach(function (c) {
    c.classList.toggle('active', c.dataset.val === val);
  });
  var hidden = document.getElementById(groupId + '_val');
  if (hidden) hidden.value = val;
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

    if (elEnabled)  elEnabled.checked  = get('workflowEnabled');
    if (elAutoSkip) elAutoSkip.checked = get('autoSkip');
    if (elFallback) elFallback.checked = get('danmakuFallback');
    if (elApiKey)   elApiKey.value     = get('llmApiKey');
    if (elQwenKey)  elQwenKey.value    = get('qwenApiKey');
    if (elDoubaoKey) elDoubaoKey.value = get('doubaoApiKey');
    if (elDoubaoEp)  elDoubaoEp.value  = get('doubaoEndpoint');
    if (elPrompt)   elPrompt.value     = get('llmPrompt');

    setProvider(get('llmProvider'));
    setChip('chips_llm_model', get('llmModel'));
    setChip('chips_qwen_text', get('qwenTextModel'));
    setChip('chips_doubao_model', get('doubaoModel'));
    setSampleSize(get('danmakuSampleSize'));
  });
}

// ── 保存 ──────────────────────────────────────────────
function saveConfig() {
  var sampleEl = document.getElementById('danmakuSampleSize');
  var config = {
    workflowEnabled:   document.getElementById('workflowEnabled').checked,
    autoSkip:          document.getElementById('autoSkip').checked,
    danmakuFallback:   document.getElementById('danmakuFallback').checked,
    llmProvider:       document.getElementById('llmProvider').value,
    llmApiKey:         document.getElementById('llmApiKey').value.trim(),
    llmModel:          document.getElementById('chips_llm_model_val').value || 'deepseek-v4-flash',
    qwenApiKey:        document.getElementById('qwenApiKey').value.trim(),
    qwenTextModel:     document.getElementById('chips_qwen_text_val').value || 'qwen-turbo',
    doubaoApiKey:      document.getElementById('doubaoApiKey').value.trim(),
    doubaoModel:       document.getElementById('chips_doubao_model_val').value || 'doubao-seed-2-0-pro-260215',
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
  if (elApiKey)   elApiKey.value     = '';
  if (elQwenKey)  elQwenKey.value    = '';
  if (elDoubaoKey) elDoubaoKey.value = '';
  if (elDoubaoEp)  elDoubaoEp.value  = DEFAULTS.doubaoEndpoint;
  if (elPrompt)   elPrompt.value     = DEFAULTS.llmPrompt;
  setProvider(DEFAULTS.llmProvider);
  setChip('chips_llm_model', DEFAULTS.llmModel);
  setChip('chips_qwen_text', DEFAULTS.qwenTextModel);
  setChip('chips_doubao_model', DEFAULTS.doubaoModel);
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
    model = document.getElementById('chips_llm_model_val').value || 'deepseek-v4-flash';
  } else if (provider === 'qwen') {
    apiKey = document.getElementById('qwenApiKey').value.trim();
    endpoint = 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions';
    model = document.getElementById('chips_qwen_text_val').value || 'qwen-turbo';
  } else {
    apiKey = document.getElementById('doubaoApiKey').value.trim();
    endpoint = document.getElementById('doubaoEndpoint').value.trim() || 'https://ark.cn-beijing.volces.com/api/v3/chat/completions';
    model = document.getElementById('chips_doubao_model_val').value || 'doubao-seed-2.0-pro';
  }

  var resultEl = document.getElementById('testResult');
  var btn      = document.getElementById('testBtn');

  if (!apiKey) { toast('请先填写 API Key', 'error'); return; }

  btn.textContent = '测试中...';
  btn.disabled = true;
  resultEl.style.display = 'none';

  try {
    var res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + apiKey },
      body: JSON.stringify({
        model: model, max_tokens: 30, stream: false,
        messages: [{ role: 'user', content: '请回复"连接成功"四个字。' }]
      })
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
  document.querySelectorAll('.chip').forEach(function (c) {
    c.addEventListener('click', function () {
      var group = c.closest('.chips');
      if (group) setChip(group.id, c.dataset.val);
    });
  });

  var saveBtn  = document.getElementById('saveBtn');
  var resetBtn = document.getElementById('resetBtn');
  var testBtn  = document.getElementById('testBtn');
  if (saveBtn)  saveBtn.addEventListener('click', saveConfig);
  if (resetBtn) resetBtn.addEventListener('click', resetConfig);
  if (testBtn)  testBtn.addEventListener('click', runTest);
});
