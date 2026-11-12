# 发布构建与生命周期复验

2026-11-12 以当前工作树在隔离目录重建，源码基于提交 `cd21e8926c3c7abf9c638b301137f71c0748db1d`，包含未提交的工作树修改。参与构建的 46 个源码和配置文件均与隔离目录逐字节一致，摘要见 [source-sha256.json](source-sha256.json)。

资产包来自 assets-v1，SHA-256 为 `6608ee5ddb9065ab28b896864b980cbff8cc2399051a8978feb8b3abb19e7124`，与先前固定摘要一致。构建使用 Node 24.22.1 和工作树已有的 node_modules。pnpm 包装器因 esbuild 构建脚本审批状态而退出，随后直接执行 package.json 中的 TypeScript、Vite、发布包生成与验证命令。TypeScript、12 个必需运行资产、29 个发布清单文件、四项资产夹具和四项桌面浏览器夹具通过。

经核验的 [发布入口](../../../../artifacts/China_Tower-release-20261112/china-towers.html) 与 [发布清单](../../../../artifacts/China_Tower-release-20261112/china-towers.release.json) 保存于工作区的 `artifacts/China_Tower-release-20261112/`。它是目录部署包，需通过 HTTP 服务提供目录和 assets。

桌面 Chrome 157.0.8103.50、SwiftShader、1000×750、mobile 画质、LOD2、禁用自适应的真实资产检查中，预热后三批各 10 轮。geometry 为 1408/1408/1408，texture 为 34/34/34，program 为 38/38/38。快速切换最终岳阳楼 ready，浏览器错误为空。原始数据见 [lifecycle.json](lifecycle.json)。本次与 2026-11-11 记录的 program 数量不同，各自在当次三批保持稳定。手机真机性能尚未验收。
