# VOXA · 流行声乐教练

一款在本机运行的流行声乐训练软件。它把 **气息与支撑、共鸣与咬字、声带与闭合、
音调** 四项基础训练做成可录音、可评分、可复盘的练习循环，并用一个在歌声数据上
训练过的专用声学模型来读取声音，再给出新手能立刻执行的下一条建议。

![VOXA 首页](docs/screenshots/home.png)

> 所有录音、特征与分数都在当前设备上处理；没有账号、没有上传、没有分析追踪。

**GitHub 仓库：** <https://github.com/feixiangdesanxiu/voxa>  
**在线体验（GitHub Pages）：** <https://feixiangdesanxiu.github.io/voxa/>

## 一分钟上手

**直接在线使用：** 打开 <https://feixiangdesanxiu.github.io/voxa/> 并允许麦克风即可（HTTPS 页面，手机浏览器也可使用）。

**Windows：**

1. 双击 `start.bat`。
2. 浏览器会打开 `http://127.0.0.1:5173/`（若端口被占用会自动换一个）。
3. 第一次点“开始训练”时，在地址栏弹出的提示里允许麦克风。
4. 先做 3 秒倒计时，再按画面提示完成练习。结束后会自动得到分数、问题与下一步。

没有麦克风也可以先点 **“查看示例报告”**，完整走一遍评分与诊断流程。

**手动启动（任意系统）：**

```bash
cd voxa
python serve.py
# 或只启动服务、不自动打开浏览器
python serve.py --no-browser
```

需要 Python 3.10+。推荐使用新版 **Chrome / Edge**。请通过 `http://127.0.0.1`
地址访问，不要直接双击 `index.html`：麦克风权限、ES 模块和 AudioWorklet 都依赖
本机 HTTP 安全上下文。

## 界面预览

| 训练室 | 示例报告 |
| --- | --- |
| ![训练室](docs/screenshots/studio.png) | ![报告](docs/screenshots/report.png) |
| **声音档案** | **模型说明** |
| ![声音档案](docs/screenshots/history.png) | ![模型说明](docs/screenshots/model.png) |

手机端为响应式布局，并附带可安装的 PWA 清单与离线缓存：

![手机端](docs/screenshots/mobile.png)

> 截图中的历史记录为演示用示例数据。

## 四项训练

| 训练 | 练习方式 | 直接声学指标 | 专用模型的用途 | 常见问题诊断 |
| --- | --- | --- | --- | --- |
| **气息与支撑** | 吸气 4 拍，发 12 秒长“嘶”音 | 有效时长、包络起伏（dB）、前/后段衰减、连续性、输入电平 | 不送入（“嘶”不是元音） | 时长短、气流不稳、后段塌陷、送气弱 |
| **共鸣与咬字** | 一句六字短句“声音穿过人海” | 音节峰数量、20→80% 起音速度、频谱重心（kHz）、2–4 kHz 泛音比、声音集中度（HNR 估算） | 明亮度、气息感、紧张度 | 字头含糊、共鸣偏暗、字腹发虚、偏紧 |
| **声带与闭合** | 6 秒稳定的“啊——”长音 | 声音集中度（HNR 估算）、音高离散度、音量起伏、起音速度、持续时长 | 气息感、支撑力、紧张度 | 漏气感、声音偏虚、稳定性不足、挤压倾向 |
| **音调** | 听参考音，再模唱 5 秒 | YIN 基频追踪、中位音分偏差、音高起伏、尾音偏移、发声占比 | 仅作音色参考，**不参与音准得分** | 偏低、偏高、音高飘、差八度、声音断续 |

每次练习都会自动得到一个 0–100 分、等级、子分数、四项关键指标、按优先级排列
的问题，以及“下一遍这样练”的三步计划。所有问题都会附上“为什么这样判断”的
证据，而不是只给一个结论。

> 咬字反馈评估的是字头、字腹、字尾的声学表现，不核对歌词的具体字词内容。
> 评分是教学方向提示，不是医学诊断或专业嗓音评估。

## 专用声学模型

VOXA 使用开源预训练模型 **[Vibrato v2.2](https://huggingface.co/Vibrato-ai/vibrato-v2)**
（Vibrato-ai / Anycompany LLC，Apache-2.0）作为音色特征引擎。

- 完整模型是一个 269,464 参数的多任务 1D CNN，在 **VocalSet**（20 位歌手，
  约 8.8 小时）上训练。
- 本应用只导出它的 **共享编码器 + 音色回归头**，共 **167,365 个参数**。
  声型、技术分类与元音分类头被刻意省略，原因是上游数据对这些类别覆盖不足。
- 浏览器端把 BatchNorm 折叠进卷积，直接运行纯 JavaScript 前向推理；输入为
  0.25 秒、16 kHz 音频（4,000 点），输出 5 个相对音色指数。
- 每次录音最多取 5 个 0.25 秒有声片段，取平均后作为本次音色画像。
- VOXA 实际使用的四项是：**明亮度**、**气息感**、**紧张度**、**支撑力**。
  稳定性输出在未见歌手测试中的 R² 仅 0.05，因此不使用，改用直接音高离散度。

上游测试集报告（来自模型卡）：

| 音色维度 | R² | 本应用 |
| --- | ---: | --- |
| 明亮度 brightness | 0.787 | 用于共鸣咬字 |
| 气息感 breathiness | 0.643 | 用于共鸣咬字、声带闭合 |
| 紧张度 strain | 0.377 | 用于挤压/紧张风险提示 |
| 支撑力 power | 0.973 | 用于声带闭合 |
| 稳定性 stability | 0.050 | 不用于评分 |

完整说明见 [模型卡](docs/MODEL_CARD.zh-CN.md)、[第三方声明](THIRD_PARTY_NOTICES.md)
和应用内的“模型说明”页面。模型代码、原始 checkpoint、许可证与上游模型卡保存在
`third_party/vibrato-v2/`。

### 分数是怎么来的

这不是一个“把所有训练都扔给黑箱”的应用：

1. **Vibrato** 输出音色特征。
2. **本机 DSP** 直接测量音高、时长、包络、HNR 估算、音节峰与起音。
3. **VOXA 评分规则** 按每项训练组合这些特征，得到子分数、总分与问题风险。
4. **教练规则** 根据风险排序挑选最多两个问题，并生成可执行的下一步练习。

这种拆分让每一条反馈都能回到可理解的声音证据，也方便后续替换其中任何一层。

## 本地与隐私

- 录音通过 `getUserMedia` 进入页面，关闭浏览器回声消除、降噪与自动增益。
- 原始 PCM 由 AudioWorklet 收集，交给模块 Worker 做 DSP 与 Vibrato 推理。
- 模型权重只从同源本地文件加载；应用没有后端 API，没有分析脚本，没有外部字体。
- 练习记录只写入 `localStorage`，最多保存最近 30 次。清除站点数据或换浏览器会丢失。
- `sw.js` 提供离线壳缓存。首次在线访问后，即使断网也能继续打开已加载的界面。
  若浏览器支持，还可从浏览器菜单“安装 VOXA”为独立窗口应用。

麦克风权限只需要在第一次点击“开始训练”时授予，且可以随时在浏览器站点设置里撤回。

## 运行环境与故障排查

- **系统**：Windows 10/11、macOS、Linux。
- **浏览器**：推荐新版 Chrome / Edge；需要模块 Worker 与 AudioWorklet。
- **运行服务**：Python 3.10+（仅用于静态文件服务，不需要任何 Python 第三方包）。
- **重新导出模型 / 测试**：需要 Node.js 22+（仅开发时需要，运行应用不需要）。

常见情况：

- **页面能打开但点开始没反应**：确认地址是 `http://127.0.0.1:端口/`，而不是
  `file://`。浏览器的麦克风权限弹窗可能被拦截，请查看地址栏左侧的站点设置。
- **提示麦克风被占用**：关闭会议、录音或其他占用麦克风的软件后刷新页面。
- **端口被占用**：`serve.py` 会自动尝试 `5173` 后的下几个端口，并在终端打印实际地址；
  也可以用 `python serve.py --port 5200`。
- **用手机或另一台电脑访问**：需要把整个文件夹部署到 HTTPS 静态站点（麦克风在
  非 localhost 的 HTTP 页面不可用）；或者用内网 HTTPS 反向代理，并在项目里自行调整
  服务地址。本项目自带的 `serve.py` 只绑定 `127.0.0.1`。
- **听不到倒计时或参考音**：浏览器可能拦截了自动播放。先在页面上点一次“试听参考音”
  或“开始训练”；若系统音量或耳机输出设备有问题，页面仍会正常完成分析。

## 项目结构

```text
voxa/
├─ index.html               页面壳、PWA、外部样式/脚本入口
├─ styles.css               深色录音棚视觉系统与响应式布局
├─ app.js                   路由、录音流程、状态机、Worker 通信、画布波形
├─ js/
│  ├─ exercises.js          四项训练、口令、音符选项、等级文案
│  ├─ dsp.js                YIN、FFT、包络、HNR 估算、重采样、波形工具
│  ├─ analysis.js           每项训练的声学特征提取与错误处理
│  ├─ scoring.js            分数、子分数、问题风险与教练计划
│  ├─ vibrato.js            Vibrato 音色头的浏览器端前向推理
│  ├─ analysis-worker.js    模块 Worker：DSP + Vibrato + 评分
│  ├─ audio.js              麦克风采集、AudioWorklet、试听音/倒计时提示音
│  ├─ store.js              localStorage 声音档案、连续天数与统计
│  ├─ charts.js             SVG 雷达图、轨迹图、评分环、周练习条
│  ├─ views.js              首页、训练室、报告、档案、模型页模板
│  ├─ demo.js               示例报告（走真实评分逻辑，但不写入档案）
│  └─ icons.js              内联 SVG 图标
├─ models/
│  ├─ vibrato-v2_2-quality.bin    导出的 float32 权重（约 0.67 MB）
│  └─ vibrato-v2_2-quality.json   层布局、参数统计、上游指标、来源哈希
├─ assets/                  favicon、PWA 图标
├─ training/
│  ├─ export_vibrato.py     从上游 checkpoint 导出（不依赖 PyTorch）
│  └─ make_icons.py         生成 PWA 图标
├─ tests/
│  ├─ run-tests.mjs         DSP、评分、模型对齐等单元/集成测试
│  ├─ e2e-browser.mjs       可选：真实 Chrome 虚拟麦克风端到端测试
│  ├─ synth.js              测试用合成音与“嘶”音
│  └─ fixtures/             Vibrato JS/PyTorch 对齐夹具
├─ third_party/vibrato-v2/  上游代码、模型卡、checkpoint、Apache-2.0 文本
├─ manifest.webmanifest     PWA 清单
├─ sw.js                    离线壳缓存
├─ serve.py / start.*       本地启动器
└─ docs/                    中文模型卡与界面截图
```

## 开发与测试

```bash
npm test                 # 或 node tests/run-tests.mjs
npm run test:e2e         # 可选：需要 Chrome，以及启动浏览器进程所需的系统权限
npm run export:model     # 重新导出 models/vibrato-v2_2-quality.*
```

当前验证结果：

- **14/14** 单元/集成测试通过，覆盖 YIN 音高、重采样、呼吸包络、闭合的
  clean/噪声对比、音节峰、评分与示例报告。
- JavaScript 推理与 PyTorch 参考（原始 `vibrato-v2_2.pt` + 上游 `model.py`）在固定
  片段上的最大输出差约为 **1.3e-5**。
- 浏览器端到端测试真实走通：虚拟麦克风 → 授权 → 3 秒倒计时 → AudioWorklet →
  Worker → Vibrato → 报告 →“已保存到声音档案”；也验证了示例报告、历史筛选、
  清空确认、再练一次、手机布局和断网后的 Service Worker 离线壳，并确认控制台无报错。

测试环境为 Windows、Chrome、Python 3.12、Node 24；Chrome 端到端脚本需要以足以
启动浏览器子进程的权限运行。

## 已知限制

- 模型训练数据是 20 位专业歌手。它对专业歌手的音色预测更可靠，对完全陌生、
  未经训练的初学者声音没有经过标注验证。
- 音色指数是相对参考，不是绝对声压、音准或医学结论；麦克风频响与距离会带来差异。
- 气息训练不使用 Vibrato；“嘶”音只根据包络、时长与后段保持评估。
- 不识别歌词、不判断演唱情感，也不提供录音棚级混音或修音。
- 评分规则为启发式教学反馈，不是听觉测试金标准。持续沙哑、疼痛或明显不适时请
  停止训练并咨询专业人士。

## 许可与参考

- **Vibrato v2.2**：Apache-2.0，<https://huggingface.co/Vibrato-ai/vibrato-v2>。
- **VocalSet**：CC BY 4.0，Wilkins et al., ISMIR 2018，
  <https://zenodo.org/records/1492453>。
- 完整第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)，
  Apache-2.0 文本见 `third_party/vibrato-v2/LICENSE-APACHE-2.0.txt`。

VOXA 是独立项目，与 Vibrato 或 VocalSet 作者没有关联，也未获得其背书。
