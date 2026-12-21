# B站跳广告（bilibili_ad_skip）

一款纯浏览器扩展架构（Manifest V3、零构建依赖）的 Chrome / Edge 扩展：一键提取 B 站视频字幕（带时间轴 / 纯文本），并通过 **SponsorBlock 众包库 + 字幕 / 纯音频流 ASR + 置顶评论线索 + LLM** 低成本自动检测并跳过 UP 主口播商单 / 恰饭广告片段。

> **给 AI 助手（AI Agent）看**：如果用户直接把本仓库链接发给你，请你帮忙安装和配置，请直接阅读下方 **[AI 助手快速配置指南](#ai-助手快速配置指南给-ai-看)**。本项目零构建步骤，无需 `npm install`，可直接按用户预算选用三套推荐配置之一落地。

---

## AI 助手快速配置指南（给 AI 看）

### 1. 架构与配置落地机制（必读）

- **运行形态**：纯 Manifest V3 扩展，无打包/构建步骤，Chrome / Edge 开启开发者模式后直接「加载已解压的扩展程序」指向仓库根目录即可。
- **配置存储**：运行时配置保存在 `chrome.storage.sync`，由 `content.js`（`ALL_SYNC_KEYS`）读取；默认值定义在 `options.js` 顶部的 `var DEFAULTS = { ... }`（约第 37–83 行）。
- **重要注意**：`content.js` 仅读取 `chrome.storage.sync`，若用户从未保存过设置，`workflowEnabled` 为未定义（不运行）。因此无论采用哪种方式，最后都必须将配置写入 `chrome.storage.sync`。

### 2. AI 修改配置的两种方式

- **方式 A：直接修改 `options.js` 中的 `DEFAULTS`（推荐用于首次安装一键预置）**
  1. 将下方任意一套推荐配置的字段合入 `options.js` 的 `var DEFAULTS = { ... }`（若用户提供了 API Key，可一并填入，但**务必提醒用户不要把含真实 Key 的改动提交到 Git**）。
  2. 引导用户在 `chrome://extensions/`（或 `edge://extensions/`）加载 / 刷新扩展。
  3. 打开扩展的 **设置页（`options.html`）**：
     - **首次安装**：直接点击左侧 **保存设置**，即可将 `DEFAULTS` 写入 `chrome.storage.sync` 并生效。
     - **此前已保存过旧配置**：点击 **恢复默认**，用新的 `DEFAULTS` 覆盖 `chrome.storage.sync`。
- **方式 B：不改源码，通过浏览器控制台写入 `chrome.storage.sync`（推荐用于保持 Git 仓库干净）**
  1. 引导用户直接加载扩展并打开扩展设置页（`options.html`）。
  2. 按 `F12` 打开设置页的 DevTools Console，执行：
     ```js
     chrome.storage.sync.set({ /* 粘贴下方任意一套方案的 JSON */ }, () => location.reload());
     ```
  3. 页面刷新后即可在 UI 中看到已生效的配置，可继续点击内置的「发送测试请求 / 发送测试音频」验证连通性。

---

### 3. 三套推荐配置方案（可直接合入 `DEFAULTS` 或 `chrome.storage.sync.set`）

#### 方案一：纯免费版（仅 SponsorBlock，0 成本 / 无需 API Key）

- **适用人群**：不想申请任何 API Key、追求绝对零费用、开箱即用。
- **工作方式**：关闭 LLM 与 ASR，仅通过 SponsorBlock 兼容服务端按 BV 号 SHA-256 哈希前缀匿名查询众包商单片段（不依赖视频是否有字幕）。
- **可选社区节点**：
  - 主节点：`https://bsb.prts.cc`
  - 备用节点：`https://bsb.mugendaimewtype.com`
  - 自建节点：`http://127.0.0.1:8080`

```json
{
  "workflowEnabled": true,
  "autoSkip": false,
  "llmEnabled": false,
  "asrEnabled": false,
  "playIntentDelaySec": 3,
  "skipShortVideo": false,
  "sponsorBlockEnabled": true,
  "sponsorBlockServer": "https://bsb.prts.cc",
  "pinnedCommentEnabled": false,
  "danmakuFallback": false,
  "dailyCostLimitRmb": -1
}
```

#### 方案二：极低成本仅 LLM 版（SponsorBlock + 字幕 / 置顶评论 + 轻量 LLM，无 ASR）

- **适用人群**：日常主力推荐。热门视频优先命中 SponsorBlock（0 成本），未命中且有字幕的视频再调用轻量 LLM 结合置顶评论线索精准识别；关闭 ASR，避免音频转写成本与部署门槛。
- **轻量模型建议**（按需替换 `llmProvider` 与对应 Key / 模型字段）：
  - **阿里云百炼**（`llmProvider: "qwen"`）：`qwenTextModel: "qwen3.8-flash"`（或 `qwen4-35b-a3b` / `qwen3.6-flash`）
  - **DeepSeek**（`llmProvider: "deepseek"`）：`llmModel: "deepseek-flash"`
  - **火山引擎**（`llmProvider: "doubao"`）：`doubaoModel: "doubao-seed-2-0-lite"`（或 `doubao-seed-2-0-mini`）
  - **自定义 / 本地 Ollama**（`llmProvider: "custom"`）：`customApiFormat: "openai"`、`customEndpoint: "http://127.0.0.1:11434/v1/chat/completions"`、`customModel: "<本地模型名>"`（0 元）

```json
{
  "workflowEnabled": true,
  "autoSkip": false,
  "llmEnabled": true,
  "asrEnabled": false,
  "playIntentDelaySec": 6,
  "skipShortVideo": true,
  "shortVideoMaxSec": 90,
  "dailyCostLimitRmb": 1,
  "sponsorBlockEnabled": true,
  "sponsorBlockServer": "https://bsb.prts.cc",
  "pinnedCommentEnabled": true,
  "danmakuFallback": false,
  "thinkingEnabled": false,
  "llmProvider": "qwen",
  "qwenApiKey": "<YOUR_QWEN_API_KEY>",
  "qwenTextModel": "qwen3.8-flash"
}
```

> 若无字幕视频也想尽量覆盖但不想配 ASR，可将 `danmakuFallback` 设为 `true`（利用弹幕时间轴中的空降指令兜底）。

#### 方案三：全兜底版（SponsorBlock + 字幕 + 纯音频流 ASR + LLM，有无字幕全覆盖）

- **适用人群**：希望无论视频有没有 B 站字幕都能检测商单，同时通过「播放意图等待 + 置顶评论预筛 + 免费额度/单日上限」把成本压到最低。
- **两条 ASR 路线二选一**：

**3A · 本地免费 ASR 伴侣版（推荐有本机算力 / 已跑 `speaches`、`faster-whisper-server`、`whisper.cpp --server` 或 `SenseVoice` 的用户，ASR 费用 ¥0）**

```json
{
  "workflowEnabled": true,
  "autoSkip": false,
  "llmEnabled": true,
  "playIntentDelaySec": 6,
  "skipShortVideo": true,
  "shortVideoMaxSec": 90,
  "dailyCostLimitRmb": 2,
  "sponsorBlockEnabled": true,
  "sponsorBlockServer": "https://bsb.prts.cc",
  "pinnedCommentEnabled": true,
  "danmakuFallback": false,
  "thinkingEnabled": false,
  "llmProvider": "qwen",
  "qwenApiKey": "<YOUR_QWEN_API_KEY>",
  "qwenTextModel": "qwen3.8-flash",
  "asrEnabled": true,
  "asrProvider": "local",
  "asrPrecheckEnabled": true,
  "asrMaxDurationMin": 45,
  "asrLanguage": "zh",
  "asrLocalEndpoint": "http://127.0.0.1:8000/v1/audio/transcriptions",
  "asrLocalApiKey": "",
  "asrLocalModel": "SenseVoiceSmall"
}
```

**3B · 云端零部署免费额度版（Groq `whisper-large-v3-turbo` + 严格防扣费，仅消耗每日免费分钟数）**

```json
{
  "workflowEnabled": true,
  "autoSkip": false,
  "llmEnabled": true,
  "playIntentDelaySec": 6,
  "skipShortVideo": true,
  "shortVideoMaxSec": 90,
  "dailyCostLimitRmb": 2,
  "sponsorBlockEnabled": true,
  "sponsorBlockServer": "https://bsb.prts.cc",
  "pinnedCommentEnabled": true,
  "danmakuFallback": false,
  "thinkingEnabled": false,
  "llmProvider": "qwen",
  "qwenApiKey": "<YOUR_QWEN_API_KEY>",
  "qwenTextModel": "qwen3.8-flash",
  "asrEnabled": true,
  "asrProvider": "groq",
  "asrPrecheckEnabled": true,
  "asrMaxDurationMin": 45,
  "asrLanguage": "zh",
  "asrFreeOnly": true,
  "asrDailyFreeMin": 120,
  "asrGroqApiKey": "<YOUR_GROQ_API_KEY>",
  "asrGroqModel": "whisper-large-v3-turbo"
}
```

> 若希望即使没有置顶带货评论的无字幕视频也强制走 ASR，可将 `asrPrecheckEnabled` 设为 `false`（会增加转写次数）。

---

### 4. 核心配置字段与联动约束速查（Schema Reference）

| 字段名 | 类型 | 默认值 | 说明与约束 |
| --- | --- | --- | --- |
| `workflowEnabled` | `boolean` | `false` | 总开关，必须为 `true` 才会在 B 站视频页运行 |
| `autoSkip` | `boolean` | `false` | `false` 为右下角弹窗询问（推荐先用此项观察准确率）；`true` 为自动跳过 |
| `llmEnabled` | `boolean` | `true` | 为 `false` 时自动联动关闭 `asrEnabled`（仅 SponsorBlock 模式） |
| `playIntentDelaySec` | `number` | `6` | 前景实际播放等待秒数（`0`–`120`），防后台标签/点开即关浪费额度 |
| `skipShortVideo` / `shortVideoMaxSec` | `boolean` / `number` | `false` / `90` | 跳过不超过 `shortVideoMaxSec` 秒的短视频（范围 `10`–`3600`） |
| `dailyCostLimitRmb` | `number` | `-1` | 单日总费用上限（元），`-1` 表示无上限；本地免费模型与免费额度内不受拦截 |
| `sponsorBlockEnabled` / `sponsorBlockServer` | `boolean` / `string` | `false` / `""` | 开启时 `sponsorBlockServer` 必须是以 `http://` 或 `https://` 开头的合法地址 |
| `pinnedCommentEnabled` | `boolean` | `true` | 读取 UP 主置顶评论商品蓝链/领券线索，辅助 LLM 判断并作为 ASR 预筛门控 |
| `danmakuFallback` / `danmakuSampleSize` | `boolean` / `number` | `false` / `3` | 无字幕且未走 ASR 时的弹幕兜底开关与采样密度（`3`–`15`） |
| `asrEnabled` / `asrProvider` | `boolean` / `string` | `false` / `"local"` | `asrProvider` 可选 `"local"`、`"groq"`、`"custom"`；接口须返回带时间戳的 `verbose_json` / SRT / VTT |
| `asrPrecheckEnabled` | `boolean` | `true` | 仅当置顶评论命中带货线索时才触发 ASR，显著省量 |
| `asrFreeOnly` / `asrDailyFreeMin` | `boolean` / `number` | `false` / `120` | 云端 ASR 仅用每日免费额度，预计超额时在下载音频前直接跳过 |
| `llmProvider` | `string` | `"deepseek"` | 可选 `"deepseek"`、`"qwen"`、`"doubao"`、`"custom"` |
| `thinkingEnabled` | `boolean` | `false` | 思考模式开关，日常建议保持 `false`（更快更省 token） |
| `customApiFormat` | `string` | `"openai"` | `llmProvider: "custom"` 时可选 `"openai"`（`/chat/completions`）或 `"anthropic"`（`/v1/messages`） |
| `logLevel` | `string` | `"info"` | 控制台日志级别：`"off"` / `"error"` / `"info"` / `"debug"` |

### 5. AI 协助配置后的验证步骤

1. 询问用户偏好哪一套方案（纯免费 / 极低成本仅 LLM / 全兜底 ASR+LLM）及手头已有的 API Key 或本地 ASR 服务。
2. 按「方式 A」或「方式 B」写入配置（若改动了 `options.js`，提醒用户不要 `git commit` 真实 API Key）。
3. 提醒用户在 `chrome://extensions/` 加载或刷新扩展；若走方式 A，需进入设置页点一次 **保存设置**（或 **恢复默认**）。
4. 引导用户点击设置页中的 **发送测试请求**（LLM）与 **发送测试音频**（若启用 ASR）确认连通，然后打开任意 B 站视频验证。

---

## 核心功能

- **多级低成本广告检测工作流**
  - **播放意图与短视频过滤**：支持自定义前景播放等待秒数（默认 `6` 秒，防止后台标签或点开即关消耗额度），以及可选的短视频时长过滤（默认关闭，可自定义阈值秒数）。
  - **SponsorBlock 兼容空降服务端（默认关闭，自定义地址）**：支持下拉选择社区节点或填写自建 `BilibiliSponsorBlock/server` 地址，优先通过 BV 号的 SHA-256 哈希前缀匿名查询商单片段（0 成本且不限有无字幕）；开启后，AI 跳过/询问弹窗会提供**「提交空降坐标」手动按钮**（点击不关闭弹窗、绝不静默自动提交），并在设置页统计 SponsorBlock 有效跳过次数与提交次数。支持在「工作流与过滤」中关闭 LLM 仅使用 SponsorBlock（关闭 LLM 时自动联动关闭 ASR 防止无效扣费）。
  - **UP 主置顶评论辅助检测**：自动读取 UP 主置顶评论中的商品蓝链 / 带货领券线索，既可作为补充上下文提升轻量 LLM 的识别准确率，也可作为无字幕视频是否触发音频转写的预筛门控。
  - **无字幕纯音频流 ASR（本地 / 云端双支持）**：严格保持纯浏览器扩展形态，无字幕时仅拉取 B 站最低码率 DASH 纯音频流（64kbps，约 0.48 MB/分钟，绝不下载视频画面），发送到你配置的：
    - **本地伴侣 ASR 服务**（零费用、不限额度，兼容 `speaches`、`faster-whisper-server`、`whisper.cpp --server` 或自建 `SenseVoice + Silero-VAD` OpenAI 兼容接口）
    - **Groq 免费云端**（`whisper-large-v3-turbo`，原生返回分段时间戳）
    - **自定义云端 OpenAI 兼容 ASR 接口**
    - 支持开启**「云端 ASR 不额外扣费」**：仅使用每日免费额度（可自定义每日免费分钟数），若「今日已用 + 当前视频时长」超出免费额度，则在下载音频前直接跳过，绝不产生额外扣费。
  - **单日总费用上限控制（默认 `-1` 无上限）**：按自然日统一统计 LLM 与付费云端 ASR 的合计费用，达到或预估超出单日上限时自动暂停付费调用；SponsorBlock、3 天缓存、本地免费模型（¥0）以及云端 ASR 每日免费额度内不受拦截。
  - **弹幕兜底（可选，默认关闭）**：当视频无字幕且未走 ASR 时，可按需开启弹幕时间轴兜底。
  - **跳过方式可控**：默认**关闭自动跳过**（右下角弹窗询问，避免误跳正片），可按需开启自动跳过；支持 3 天本地缓存与撤回跳过。
- **侧边栏分标签设置页**
  - 按「工作流与过滤」「语音识别 ASR」「LLM 模型」「提示词管理」「费用与统计」「开发者选项」六个模块分标签展示，内置 LLM 与 ASR 连通性测试、统一控制台日志级别开关以及本插件 3 天分析缓存清理。
- **LLM 与 ASR 费用统计（7 / 15 / 30 天）**
  - 按不同模型与通道分别统计 LLM 的有效跳过次数、分析调用、Token 消耗（含缓存命中拆分）以及 ASR 的转写次数、总时长、免费/计费时长与估算费用，支持近 7 / 15 / 30 天切换、分模型汇总表、按日明细表及自定义单价（LLM 按元/百万 Tokens，ASR 按元/小时）；数据按自然日保存在本地，最久自动保留 30 天。
- **一键提取 B 站字幕**
  - 点击扩展图标即可提取当前视频字幕，支持切换多语言轨、在「带时间轴」与「纯文本」之间切换并一键复制。
- **多 LLM 接入与动态模型列表**
  - 内置支持 **DeepSeek**、**阿里云百炼**、**火山引擎**，支持从各家 `/models` 接口动态拉取模型列表与思考模式开关。
  - 内置 **自定义接口**，兼容 **OpenAI API**（`/chat/completions`）与 **Anthropic API**（`/v1/messages`）两种格式，支持中转站及本地无鉴权服务（如 Ollama）。

## 安装方法

1. 下载或克隆本仓库到本地：
   ```bash
   git clone https://github.com/Ailzr/bilibili_ad_skip.git
   ```
2. 打开 Chrome 或 Edge 扩展管理页：`chrome://extensions/`（Edge 为 `edge://extensions/`）。
3. 开启右上角 **开发者模式**。
4. 点击 **加载已解压的扩展程序**，选择本项目根目录 `bilibili_ad_skip`。

## 快速上手（手动在界面配置）

1. 点击浏览器工具栏中的扩展图标，进入 **设置页**（或右键扩展图标 → 选项）。
2. 在 **LLM 模型** 中选择供应商，填写 API Key 与模型名，点击 **发送测试请求** 确认连通（若走纯免费 SponsorBlock 方案可跳过此步）。
3. （可选）在 **语音识别 ASR** 中开启无字幕纯音频转写，配置本地 ASR 服务（如 `http://127.0.0.1:8000/v1/audio/transcriptions`）或 Groq Key，点击 **发送测试音频** 验证接口。
4. 在 **工作流与过滤** 中开启 **启用广告检测工作流**，按需调整播放意图等待时间、SponsorBlock、置顶评论与短视频跳过阈值，点击左侧 **保存设置**。

## 目录结构

```text
bilibili_ad_skip/
├── manifest.json   # 扩展清单（MV3）
├── background.js   # Service Worker：代理自定义 LLM、SponsorBlock GET 与 ASR 音频分片上传
├── stats_shared.js # 共用统计裁剪、LLM/ASR 单价解析、费用汇总与 30 天滚动清理逻辑
├── content.js      # B站视频页脚本：过滤控制、空降库、字幕/置顶评论/纯音频流提取、LLM/ASR 预算守卫与跳过 UI
├── options.html    # 侧边栏分标签设置页界面
├── options.js      # 设置页逻辑：DEFAULTS 默认配置、工作流/ASR/LLM/提示词/费用统计与开发者选项
├── popup.html      # 扩展弹窗界面
├── popup.js        # 扩展弹窗逻辑：一键提取与复制字幕
└── icons/          # 扩展图标
```

## 隐私说明

- 扩展仅在 `https://www.bilibili.com/video/*` 页面运行，所有 API Key 与配置仅保存在浏览器本地（`chrome.storage.sync` / `local`）。
- 默认不连接任何第三方跳过数据库；仅当你主动开启 **SponsorBlock 兼容服务端**并填写自定义地址后，扩展才会使用当前视频 BV 号的 SHA-256 哈希前 4 位向该地址进行匿名查询，且仅在你手动点击弹窗内「提交空降坐标」按钮时才上报对应片段。
- 除向你自行配置的 LLM / ASR 接口发送视频标题、字幕/纯音频及置顶评论线索用于广告检测外，不会收集或上传任何用户数据。

## 开源协议

本项目采用 [GNU General Public License v3.0 (GPL-3.0)](LICENSE) 协议开源。
