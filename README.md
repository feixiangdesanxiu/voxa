# VOXA · 流行声乐教练

一款在本机运行的流行声乐训练软件。它把 **气息与支撑、共鸣与咬字、声带与闭合、
音调** 四项基础训练做成可录音、可评分、可复盘的练习循环，并在此基础上加入
**音阶 / 琶音 / 颤音 / 音域滑梯、音程与级数听辨、旋律模唱** 和 **歌曲跟练**。
它用一个在歌声数据上训练过的专用声学模型来读取声音，再给出新手能立刻执行的
下一条建议。

![VOXA 首页](docs/screenshots/home.png)

> 所有录音、特征与分数都在当前设备上处理；没有账号、没有上传、没有分析追踪。

**GitHub 仓库：** <https://github.com/feixiangdesanxiu/voxa>  
**在线体验（GitHub Pages）：** <https://feixiangdesanxiu.github.io/voxa/>

> **v1.1 新增：** 进阶音高实验室、练耳、本地歌曲跟练（UltraStar / MIDI + 可选伴奏）、
> 逐句报告、声学细项、专家校准工具包、MIT 代码许可与 CI。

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

进阶练习与歌曲跟练：

| 音高实验室 | 练耳 |
| --- | --- |
| ![音高实验室](docs/screenshots/lab.png) | ![练耳](docs/screenshots/ear.png) |
| **歌曲跟练** | **逐句报告** |
| ![歌曲跟练](docs/screenshots/song.png) | ![歌曲报告](docs/screenshots/song-report.png) |

手机端为响应式布局，并附带可安装的 PWA 清单与离线缓存：

![手机端](docs/screenshots/mobile.png)

> 截图中的历史记录与歌曲素材为演示/测试用示例数据。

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

刚结束的练习报告还可回放/下载本次 WAV，并导出完整报告 JSON 与音高轨迹 CSV；
这些文件只在当前页面会话里保留，离开或刷新后不会自动保存。

> 咬字反馈评估的是字头、字腹、字尾的声学表现，不核对歌词的具体字词内容。
> 评分是教学方向提示，不是医学诊断或专业嗓音评估。

## 进阶练习

### 音高实验室

从首页或侧栏进入“进阶练习”：

- **五声音阶**：Do–Re–Mi–Sol–La–高 Do，先试听再跟唱；
- **琶音跳唱**：Do–Mi–Sol–高 Do–Sol–Mi–Do，练大跳的落点；
- **长音与颤音**：稳定长音 + 本机估算的颤音速率、幅度与规律性；
- **音域滑梯**：一次近似音域测量，只取稳定发声的 5%–95% 音高。它是当天状态下的
  近似值，不是“高音能力”评分。

每个模式都有实时音高轨道、当前目标、录音回听、WAV 下载、逐音 CSV、轨迹 CSV 和
报告 JSON 导出。音阶/琶音/颤音的目标旋律可先试听；倒计时 3 秒后开始录音。

### 练耳

- **音程辨别**：听两音，选大二度、大三度、纯五度或八度等；
- **音阶级数**：先听 C 大调音阶，再判断目标音是第几级；
- **旋律模唱**：随机生成 4 个五声音阶音，听完再唱回来，系统按音高命中给反馈。

### 歌曲跟练

在“歌曲跟练”页导入：

1. **音符文件（必需）**：UltraStar `.txt` 或标准 MIDI `.mid` / `.midi`；
2. **伴奏音频（可选）**：mp3 / wav / m4a / ogg。

音符文件决定目标旋律、逐句结构；音频只负责伴奏和时间对齐。选择片段起点与
30/60 秒分析时长，戴耳机跟唱。录音时画面会显示目标音高轨道与实时音高，
结束后得到：

- 逐音命中率、平均音分偏差、音高起伏和整段 HNR；
- 逐句音准列表，按句显示命中音符与中位偏差；
- Vibrato 的音色/支撑/闭合相关观察与问题排序；
- 本次录音回听、WAV、逐音 CSV、轨迹 CSV 和完整 JSON 导出。

**边界：** 不会从任意音频自动提取旋律，必须提供音符文件；也不会托管、下载或
提供曲库。当前一次最多分析 60 秒，长歌请用“片段起点”切换片段。跟唱得分以
音高和逐句完成度为主，音色与声音状态单独观察。没有谱面时可以用
[UltraSinger](https://github.com/rakuri255/UltraSinger) 等工具生成，或让音序器导出 MIDI。

### 声学细项

除原有指标外，报告现在会显示 LPC 估算的 **F1/F2 共振峰**、周期级
**Jitter / Shimmer**、以及 **CPPS 类似值**。它们是本机估算，不参与主评分，
也不是医学或 Praat 级别的嗓音测量。相关实现、测试与限制说明在
`js/dsp-voice.js` 和 `tests/dsp-voice.test.mjs`。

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
- 进阶练习和歌曲跟练的音频/音符文件只在本机内存中读取；导入的伴奏在内存里解码，
  不会上传。只有你主动点击“下载 WAV / 导出报告”时，浏览器才会保存文件。
- 当前“歌曲跟练”和“进阶练习”的结果只保留在本次页面会话里，刷新或离开后会清除；
  它们不会自动写入“声音档案”。四项核心训练才写入最多 30 条本地历史。
- 练耳与歌曲练习不会设置账号、分析追踪或云端存储。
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
│  ├─ dsp-voice.js          LPC 共振峰、周期扰动、CPPS 补充指标
│  ├─ analysis.js           每项训练的声学特征提取与错误处理
│  ├─ scoring.js            分数、子分数、问题风险与教练计划
│  ├─ note-files.js         UltraStar .txt 与标准 MIDI 解析
│  ├─ practice.js           音阶/琶音/颤音/音域/模唱分析与题库
│  ├─ practice-scoring.js   进阶练习与歌曲跟练的教练评分
│  ├─ practice-views.js     进阶练习/歌曲跟练的页面模板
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
│  ├─ note-files.test.mjs   UltraStar/MIDI 解析测试
│  ├─ dsp-voice.test.mjs    扩展声学指标测试
│  ├─ practice.test.mjs     进阶练习/歌曲跟练分析与评分测试
│  ├─ e2e-browser.mjs       可选：真实 Chrome 虚拟麦克风端到端测试
│  ├─ e2e-practice.mjs      可选：进阶练习/歌曲跟练浏览器测试
│  ├─ synth.js              测试用合成音与“嘶”音
│  └─ fixtures/             Vibrato JS/PyTorch 对齐夹具
├─ third_party/vibrato-v2/  上游代码、模型卡、checkpoint、Apache-2.0 文本
├─ manifest.webmanifest     PWA 清单
├─ sw.js                    离线壳缓存
├─ LICENSE                  MIT（VOXA 代码）
├─ CONTRIBUTING.md          贡献与本机测试说明
├─ CHANGELOG.md             版本变更记录
├─ .github/                  CI、issue 与 PR 模板
├─ tools/calibration/       盲评流程、模板与统计脚本
├─ serve.py / start.*       本地启动器
└─ docs/                    中文模型卡、音高后端评估与界面截图
```

## 开发与测试

```bash
npm test                 # 四组 Node 测试：核心、解析器、扩展声学、进阶/歌曲
npm run test:e2e         # 可选：核心四项训练的 Chrome 端到端
npm run test:e2e:practice # 可选：进阶练习、歌曲跟练与移动端检查
npm run export:model     # 重新导出 models/vibrato-v2_2-quality.*
```

当前验证结果：

- **44/44** Node 测试通过：核心 DSP/评分 14 项、UltraStar/MIDI 解析 13 项、
  扩展声学指标 9 项、进阶/歌曲分析 8 项。
- JavaScript 推理与 PyTorch 参考（原始 `vibrato-v2_2.pt` + 上游 `model.py`）在固定
  片段上的最大输出差约为 **1.3e-5**。
- 核心浏览器端到端测试走通：虚拟麦克风 → 授权 → 倒计时 → AudioWorklet →
  Worker → Vibrato → 报告 → 保存到声音档案，并验证示例报告、历史筛选、清空确认、
  再练一次、手机布局与断网后的 Service Worker 离线壳。
- 新增浏览器测试走通：进阶音阶、音域、长音/颤音、练耳答题和歌曲跟练
  （UltraStar + 本地音频）；确认歌曲报告使用 Vibrato、报告含逐句与录音回放面板，
  并检查移动端无横向溢出。

测试环境为 Windows、Chrome、Python 3.12、Node 24；Chrome 端到端脚本需要以足以
启动浏览器子进程的权限运行。

尚未完成、需要真实外部条件的验证：

- 还没有招募真实的声乐老师完成盲评；[tools/calibration/](tools/calibration/README.md) 已提供流程、评分模板与
  ICC/Spearman/MAE 统计脚本，但不能替代真实专家数据。
- 音高底层仍以 YIN 为主；CREPE/SwiftF0 等神经后端的离线对比尚未完成。

## 已知限制

- 模型训练数据是 20 位专业歌手。它对专业歌手的音色预测更可靠，对完全陌生、
  未经训练的初学者声音没有经过标注验证。
- 音色指数是相对参考，不是绝对声压、音准或医学结论；麦克风频响与距离会带来差异。
- 气息训练不使用 Vibrato；“嘶”音只根据包络、时长与后段保持评估。
- 不识别歌词、不判断演唱情感，也不提供录音棚级混音或修音；歌曲跟练的“咬字”
  仍只来自音高/包络，不是歌词发音识别。
- 歌曲跟练必须提供 UltraStar/MIDI 音符文件，不能从任意音频自动提取旋律；
  每次最多分析 60 秒，长歌分段练。
- 进阶练习/歌曲跟练结果只保留在当前页面，暂不写入声音档案；核心四项训练会保存。
- 音高追踪仍以 YIN 为主。CREPE/SwiftF0 等神经后端的收益评估尚未完成，当前基准与
  评估方案见 [docs/PITCH_BACKENDS.md](docs/PITCH_BACKENDS.md)；当前实现优先保证
  浏览器离线、轻量和实时。
- 还没有真实声乐老师完成盲评校准；[tools/calibration/](tools/calibration/README.md) 是待执行流程与统计工具，
  不是已验证的专家结论。
- 评分规则为启发式教学反馈，不是听觉测试金标准。持续沙哑、疼痛或明显不适时请
  停止训练并咨询专业人士。

## 许可与参考

- **VOXA 代码**：MIT，见 [LICENSE](LICENSE)。
- **Vibrato v2.2**：Apache-2.0，<https://huggingface.co/Vibrato-ai/vibrato-v2>。
- **VocalSet**：CC BY 4.0，Wilkins et al., ISMIR 2018，
  <https://zenodo.org/records/1492453>。
- 完整第三方声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)，
  Apache-2.0 文本见 `third_party/vibrato-v2/LICENSE-APACHE-2.0.txt`。

VOXA 是独立项目，与 Vibrato 或 VocalSet 作者没有关联，也未获得其背书。
