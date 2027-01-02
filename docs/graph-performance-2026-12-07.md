# 知识图谱性能优化：候选补丁与验收

## 范围

- 原始提交：20b957ce8762fdb3bd1636e660a9cda5518f8a73；落地基线：282c01b440c4b6786387a33c467ab704e4861beb。
- 原 graph.js Blob：066038a6567c3d3e9c9852c61fb383cc5b8eb289；补丁 Blob：bbad5c8b13752f058d007726e5595b04bedf9ab3。
- 两个基线的 graph.js、graph.json 一致；graph.json Blob：08d1c1f112943667840e8f7fc4b95142692a4e9b，576 节点、3293 边、10 类。
- 仅生产改动 scripts/graph.js：稳定 keyed join，复用 DOM/拖拽，隐藏标签跳过位置写入，筛选保留 0 坐标及标签状态，清理 tooltip，加载前重置视图安全返回。不增加运行时依赖，不改变力导向参数。原版点击处理为空，继续保留；未新增点击详情。标签重新开启时不再叠加组 opacity（轻微视觉差异）。
- Canvas 混合只做实验，未进入生产。HTML 静态旧统计、真实触摸、Safari/Firefox、全视觉一致性仍待验证。

## 已执行的对照结果

先前隔离 Chromium 144 实验：同规模合成拓扑、复刻 CSS、本地重建 D3 模块，不是正式 CDN/真实图谱实测。3 轮交错，每种方案/标签状态 180 个 tick 样本、72 个 rAF 样本。中位数：

| 指标 | 原版 SVG | 增量 SVG | Canvas 混合 |
| --- | ---: | ---: | ---: |
| 标签显示 total tick (ms) | 12.10 | 13.50 | 5.80 |
| 标签隐藏 total tick (ms) | 14.50 | 12.05 | 4.50 |
| 测试分类切换 ready (ms) | 34.1 | 2.7 | 未测 |
| 测试分类 DOM churn | 8877 | 13 | 未测 |
| 架构分类切换 ready (ms) | 28.4 | 8.3 | 未测 |
| 功能回归 | 13/16 | 16/16 | 未完整测试 |

ready 包括事件处理至坐标可用，不含后续绘制和收敛。小分类 12.63 倍耗时加速、682.85 倍 DOM 增删数量改善，后者不是性能倍数。开启标签连续渲染的增量方案中位数反而慢约 11.6%，Canvas 的开启标签 rAF 中位间隔无改善。不声称整体提速 100 倍，不声称代码减半：258 行→274 行。不以降低绘制质量或删功能换性能。

本次另运行仓库版精简 tests/graph_regression.py 的单轮冒烟（5 个 tick 样本/状态，1 次开关循环），同一合成数据及本地 D3 环境：原版 11/14，候选 14/14。原版失败项为筛选后隐藏标签、DOM identity、零坐标保留，均在候选通过。该脚本测事件+一次 draw 的筛选时间，与上表 ready 定义不同，不混合样本。

## 可复现验收（手动、只读）

在本分支的本地 checkout（需含原始提交历史），提供正式页面使用的本地 D3 v7 UMD bundle。安装 Playwright 和 Chromium（已有则复用）：

```sh
python -m pip install playwright
python -m playwright install chromium
python tests/graph_regression.py --d3 /path/to/d3.v7.min.js --rounds 5 --ticks 60 --samples 5 --out graph-results.json
```

可加 --chromium 指定已有浏览器。默认读取当前 checkout 的 graph.json、HTML、CSS，使用同一数据与 D3 比较原始提交和候选源码。将页面内嵌到隔离浏览器，不访问生产站，不运行进化任务，不修改真实数据。输出原始样本、中位数/P95、SHA256 和断言结果；候选任一断言失败则非零退出。--data 仅用于指定合成数据/自定义 fixture，应明确标识。新脚本仅比较 SVG；Canvas 结果来自先前独立实验。

## 合并条件

- [ ] 真实数据 + 正式 D3 + 原 CSS 运行上述回归，所有候选断言通过。
- [ ] 实际 PC 和移动设备检查拖拽/触摸/缩放/标签及视觉；全量标签 tick 与端到端帧间隔不得出现不可接受退化。
- [ ] 根据实际结果决定是否合并；本提交不触发部署、不启动周期/自进化任务、不包含自动运行 workflow。

当前候选仅供审查。由于本地环境无法直接访问 GitHub/CDN，真实图谱浏览器复测尚未取得，不能将合成结果视为生产性能承诺。
