# VoxCoach / Vibrato v2.2 模型卡

## 1. 这是什么

VOXA 使用 **Vibrato v2.2** 的音色回归头作为声学特征引擎，再结合本机 DSP
（YIN 音高、HNR 估算、包络、音节峰与起音速度），为四项流行声乐训练生成
可解释的分数、问题排序和下一步练习。

它不是“端到端给四维打分的黑箱”。真正由预训练神经网络输出的是四个音色
指数：明亮度、气息感、紧张度、支撑力；任务分数与问题来自透明的声学规则。

## 2. 上游模型

| 项目 | 内容 |
|---|---|
| 模型 | Vibrato v2.2（epoch 47，balanced checkpoint） |
| 维护方 | Anycompany LLC / Vibrato-ai |
| 仓库 | <https://huggingface.co/Vibrato-ai/vibrato-v2> |
| 许可 | Apache-2.0 |
| 原模型 | 多任务 1D CNN，269,464 个参数 |
| 输入 | 0.25 秒、16 kHz 原始单声道音频（4,000 个采样点） |
| 训练数据 | VocalSet：20 位歌手、约 8.8 小时、CC BY 4.0 |

上游模型有四个输出头：声型、演唱技术、元音与音色（brightness、breathiness、
strain、power、stability）。三个分类头在 VOXA 中被刻意省略：

- 声型 / fach 在 VocalSet 中无法从录音稳定学习；
- falsetto / nasal / mixed 等类别缺少训练样本；
- 本应用的四项训练不需要把歌手的“技术标签”作为结论。

## 3. 本地导出与推理

VOXA 只导出：

- 共享卷积编码器（4 个 Conv1d 块，通道 1→32→64→128→256，stride 2）；
- 音色回归头（256→128→ReLU→5，Sigmoid）。

导出时把 BatchNorm 折叠进卷积，因此浏览器只计算 Conv1d + ReLU + 全局平均池化
+ 两个全连接层。本地推理参数量为 **167,365**，权重文件约 0.67 MB。
JavaScript 实现位于 `js/vibrato.js`。

```text
4000 raw samples @ 16 kHz
  → Conv k=7, s=2, 32 ch          (2,000)
  → Conv k=5, s=2, 64 ch          (1,000)
  → Conv k=3, s=2, 128 ch         (500)
  → Conv k=3, s=2, 256 ch         (250)
  → global average pool           (256)
  → Linear 256→128 → ReLU
  → Linear 128→5 → Sigmoid
  → brightness, breathiness, strain, power, stability
```

每段录音最多选取 5 个 0.25 秒的有声片段，输出取平均。48 kHz 麦克风音频先用
加窗 sinc 重采样至 16 kHz。推理在模块 Worker 内完成，不阻塞录音界面。

## 4. 上游报告的泛化指标

以下数字来自上游模型卡的未见歌手测试集，仅作透明披露，不是 VOXA 对这些任务
的重新训练结果。

| 音色维度 | R² | VOXA 是否用于分数 |
|---|---:|---|
| 明亮度 brightness | 0.787 | 是（共鸣咬字） |
| 气息感 breathiness | 0.643 | 是（共鸣咬字、声带闭合） |
| 紧张度 strain | 0.377 | 是（挤压/紧张风险提示） |
| 支撑力 power | 0.973 | 是（声带闭合） |
| 稳定性 stability | 0.050 | 否；改用直接音高离散度 |

上游还报告：技术分类准确率 0.696、宏 F1 0.463，元音分类准确率 0.747。这些
分类头未打包进本地模型。

## 5. 明确不用于判断的内容

- 不诊断声带疾病，不替代医生或持证声乐教师。
- 不核对歌词内容；咬字反馈仅基于声学起音与音节峰。
- 不根据“明亮/气息”指数判断审美风格；它们是训练语料内的相对指数，不是
  绝对声压或医学指标。
- 气息训练使用纯“嘶”音，没有送入 Vibrato（训练语料是元音/歌声），仅使用
  包络、时长与后段衰减。

## 6. 边界与风险

- 训练数据只有 20 位专业歌手，对初学者、业余声音、不同语言的泛化尚未验证。
- 声学指数受麦克风频响、距离与房间影响；应用关闭了浏览器的降噪与自动增益，
  但不同硬件仍会带来差异。
- 评分规则是教学启发式：它们帮助决定“下一步练什么”，不是听力测试或专业
  嗓音评估的金标准。
- 若出现持续沙哑、疼痛或明显不适，应停止训练并咨询专业人士。

## 7. 复现与验证

```bash
python training/export_vibrato.py       # 重新导出权重，不需要 PyTorch
node tests/run-tests.mjs               # DSP、评分、Vibrato JS/PyTorch 对齐
node tests/e2e-browser.mjs             # 可选：真实 Chrome 虚拟麦克风端到端
```

测试中，JavaScript 推理与 PyTorch 参考在固定片段上的最大输出差约为
`1.3e-5`。导出文件的 SHA-256 与层布局见
`models/vibrato-v2_2-quality.json`。

## 8. 引用与许可

- Vibrato：Vibrato-ai / Anycompany LLC，Apache-2.0。
- VocalSet：Wilkins, Seetharaman, Wahl & Pardo, ISMIR 2018，CC BY 4.0，
  <https://zenodo.org/records/1492453>。
- 完整 Apache-2.0 文本见 `third_party/vibrato-v2/LICENSE-APACHE-2.0.txt`；
  修改说明见 `third_party/vibrato-v2/NOTICE.md`。
