# 发布构建与生命周期复验

2026-11-11 在 macOS 的隔离目录构建，Node 24.22.1，桌面 Chrome 157.0.8103.50 无头运行，SwiftShader 软件渲染，1000×750，mobile 画质、LOD2、禁用自适应。前两批期间同时运行了浏览器夹具，因此这些记录不用于性能比较。

资产包为 assets-v1，SHA-256 为 `6608ee5ddb9065ab28b896864b980cbff8cc2399051a8978feb8b3abb19e7124`，与此前记录的摘要一致。构建前逐项核验 12 个必需运行时 GLB，构建后再次核验并通过发布清单检查。TypeScript 检查、四项资产夹具和四项浏览器夹具通过。构建目录为 `/tmp/china-tower-v4.ST7cRY`，其发布包可能被系统清理。

预热后三批各 10 轮的真实模型切换，geometry 均为 1408、texture 均为 34、program 均为 36。快速切换最终为岳阳楼 ready，浏览器错误为空。原始记录为 [lifecycle.json](lifecycle.json)，发布文件清单为 [china-towers.release.json](china-towers.release.json)。测试脚本和主要源码摘要与 [2026-11-10 记录](../lifecycle-20261110/README.md)一致。手机真机性能待验收。
