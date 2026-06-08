// 显示工作流状态
chrome.storage.sync.get(['workflowEnabled'], function(data) {
  var el = document.getElementById('workflowStatus');
  if (data.workflowEnabled) {
    el.innerHTML = '<span class="status-dot dot-on"></span>已启用';
    el.style.color = '#3fb950';
  } else {
    el.innerHTML = '<span class="status-dot dot-off"></span>未启用';
    el.style.color = '#8b949e';
  }
});

// 立即重新分析
document.getElementById('runBtn').addEventListener('click', function() {
  chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
    var tab = tabs[0];
    if (!tab || !/bilibili\.com\/video\//.test(tab.url)) {
      alert('请先打开一个B站视频页面！');
      return;
    }
    chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['content.js']
    }).then(function() {
      window.close();
    });
  });
});

// 打开设置页
document.getElementById('optionsBtn').addEventListener('click', function() {
  chrome.runtime.openOptionsPage();
  window.close();
});
