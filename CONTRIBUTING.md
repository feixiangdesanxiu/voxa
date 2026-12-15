# Contributing

感谢愿意一起改进 VOXA。

## 本地运行与测试

```bash
python serve.py --no-browser
npm test
```

浏览器端测试需要 Chrome（Windows 默认路径或设置 `CHROME_PATH`）：

```bash
npm run test:e2e
npm run test:e2e:practice
```

## 改动原则

- VOXA 默认本地处理：录音、歌曲与音符文件不上传。
- 评分和建议是教学反馈，不是医学诊断或专业嗓音评估。
- 新增/调整评分规则时，请说明证据；涉及阈值或权重时，优先补充声乐老师或用户验证。
- 新增音频/模型/数据时，请补充来源、许可证和第三方声明。
