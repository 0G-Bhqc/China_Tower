# 运行时与发布验收

`pnpm test:assets` 使用临时小文件验证发布资产核验器：九个已登记楼阁档位和三个 `assets-v1` 补充资产必须逐一存在并匹配 SHA-256；同长度损坏、缺失、清单重定向及重复声明会被拒绝。三个补充资产的固定摘要来自已校验的 `assets-v1` 包，包摘要及测试环境记录在 `artifacts/acceptance/lifecycle-20261110/README.md`。资产升级时应先核对新包来源、清单与对应运行时代码，再同步更新摘要；本检查不能认证未经独立校验的清单来源。

`pnpm test:browser` 启动本地 Vite 和 Playwright，将 GLB 请求替换成脚本生成的小型合法模型，分别测试三楼正常加载、缺少首选 LOD 后回退、无效文件与所有档位失败后的降级、以及请求未完成时通过键盘快捷键切换产生的取消。默认使用 Playwright 安装的 Chromium；本地可设 `CHINA_TOWER_CHROMIUM_EXECUTABLE`。该夹具验证应用加载和状态行为，不验证真实建筑几何、纹理、性能或真实手机。

`.github/workflows/runtime-fixtures.yml` 在推送、PR 和手动运行时执行类型检查及上述夹具，不下载大型资产。发布流程的 `build-final-html.mjs` 与 `verify-final-html.mjs` 分别对真实资产逐项做清单与摘要检查；`fetch-assets.mjs` 不再仅凭已存在的 marker 判定资产可用。真实资产的浏览器长期切换与快速切换测试另见 `scripts/check-lifecycle.mjs` 及 `artifacts/acceptance/lifecycle-20261110/`，仍需在目标手机补充性能验收。
