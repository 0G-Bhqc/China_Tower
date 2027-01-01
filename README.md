# 中国楼阁 · 交互式 3D 展览

**在浏览器中游览岳阳楼、黄鹤楼与滕王阁：诗文叙事、多档 LOD、动态光照与水面，以及可复现的静态构建链路。**

[在线体验](https://0g-bhqc.github.io/China_Tower/) · [查看预览](#预览) · [本地运行](#本地运行) · [构建与部署](#构建与部署) · [验收范围](#验收范围) · [资产与权利](#资产与权利)

[![CI](https://github.com/0G-Bhqc/China_Tower/actions/workflows/runtime-fixtures.yml/badge.svg)](https://github.com/0G-Bhqc/China_Tower/actions/workflows/runtime-fixtures.yml)
[![Pages](https://github.com/0G-Bhqc/China_Tower/actions/workflows/deploy-pages.yml/badge.svg)](https://0g-bhqc.github.io/China_Tower/)
[![Node 22.12+](https://img.shields.io/badge/Node-22.12%2B-green.svg)](https://nodejs.org/)
[![Code: MIT](https://img.shields.io/badge/Code-MIT-yellow.svg)](LICENSE)

## 预览

| 滕王阁 · 落日 | 岳阳楼 | 黄鹤楼 |
|---|---|---|
| ![滕王阁落日场景](docs/screenshots/tengwang.png) | ![岳阳楼场景](docs/screenshots/yueyang.png) | ![黄鹤楼场景](docs/screenshots/huanghe.png) |

项目包含 **3 座楼阁、每座 3 个 LOD，共 12 个运行时 GLB**，并以对应诗文组织观览路线。这里的 LOD 是渲染资产档位，不是建筑测绘精度声明。

**在线演示**：[**https://0g-bhqc.github.io/China_Tower/**](https://0g-bhqc.github.io/China_Tower/)（由 GitHub Actions 自动拉取 `assets-v1` 校验资产并部署至 GitHub Pages；首次加载高模 GLB 需稍候）。也可按下方步骤在本地启动。

## 本地运行

要求 Node.js **22.12+**、pnpm **10.12.4**。先启动界面和程序化环境：

```bash
git clone https://github.com/0G-Bhqc/China_Tower.git
cd China_Tower
pnpm install --frozen-lockfile
pnpm dev
```

打开 **http://127.0.0.1:5173/**。

要显示完整楼阁，再下载约 **348 MB** 的运行时资产包：

```bash
pnpm assets
pnpm dev
```

资产脚本从 Release 下载并做 SHA-256 校验。没有运行 `pnpm assets` 时，HDRI 与程序化环境仍可显示，但楼阁会依次尝试 LOD 回退；当前三座楼均没有程序化楼阁兜底，**全部 GLB 缺失时根节点为空**，界面明确显示“高模资产缺失 · 已降级显示”。

Windows 也可运行 `start-preview.cmd` 启动开发预览。

## 构建与部署

```bash
pnpm build        # TypeScript 检查 + Vite 生产构建
pnpm preview      # 本地预览 dist/
pnpm deploy       # 构建、归档裁剪与契约校验
```

子路径部署使用 `DEPLOY_BASE=/towers/ pnpm deploy`（首尾斜杠都需要）。把 `dist/` 放到站点对应路径即可。详见 [部署说明](docs/RELEASE.md)。

## 可验证的能力

| 能力 | 接口 / 证据 |
|---|---|
| 楼阁、诗文与视角切换 | `?pavilion=yueyang\|huanghe\|tengwang`、`?view=front\|three-quarter\|low-angle` |
| 渲染质量与 LOD 控制 | `?quality=hero\|standard\|mobile`、`?lod=lod0\|lod1\|lod2` |
| 故障降级 | 缺失或损坏资产进入明确的 `degraded` 状态 |
| 运行时资产完整性 | `pnpm test:assets` 校验 9 个楼阁档位与 3 个补充 GLB |
| 浏览器状态机 | `pnpm test:browser` 覆盖加载、LOD 回退、失败降级与切换竞态 |
| 静态成品契约 | `pnpm verify:final-html` |

诊断参数：`?noshadow=1`、`?nobloom=1`、`?hideglb=1`、`?noadapt=1`。完整说明见 [RELEASE.md](docs/RELEASE.md)。

## 验收范围

| 证据 | 能说明什么 | 不能说明什么 |
|---|---|---|
| TypeScript 与 Vite 构建 | 源码类型检查和生产打包通过 | 真实建筑几何是否正确 |
| 资产清单与 SHA-256 | 文件完整性与已记录来源可核对 | 第三方版权已获再分发授权 |
| 微型 GLB 浏览器夹具 | 加载、LOD、失败状态和竞态处理符合契约 | 纹理质量、真实性能或手机兼容性 |
| 2026-11-12 桌面验收 | 记录快照在 Chrome 157 / SwiftShader 下完成真实资产切换检查 | 当前 HEAD 已逐项复验，或手机真机性能 |

该验收记录覆盖当时快照；当前工作树已有部分源码发生变化。**Android/iOS 真机的帧率、发热、内存、触控与 Safari/Chrome 兼容性尚未验收。** 桌面环境下的 `mobile` 画质档不等于手机测试。详见 [运行时验收范围](docs/runtime-acceptance.md)。

## 项目导航

| 文档 | 用途 |
|---|---|
| [ASSETS.md](docs/ASSETS.md) | 资产分级、下载、打包与维护 |
| [RELEASE.md](docs/RELEASE.md) | 部署、质量档位与诊断参数 |
| [runtime-acceptance.md](docs/runtime-acceptance.md) | 自动化验收覆盖范围与限制 |
| [release-20261112 验收记录](artifacts/acceptance/release-20261112/README.md) | 历史桌面验收细节 |

## 贡献

欢迎从可复现的小改动开始：

1. 阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [ASSETS.md](docs/ASSETS.md)。
2. 涉及新模型、资产分发、部署布局或视觉方向时，先开 Issue 确认范围与权利。
3. 本地运行 `pnpm build`、`pnpm test:assets`、`pnpm test:browser`。
4. 视觉改动附前后截图；PR 写明 Summary、Scope、Validation、Limitations、AI assistance。

问题与建议：[GitHub Issues](https://github.com/0G-Bhqc/China_Tower/issues) · 私密漏洞报告：[SECURITY.md](SECURITY.md) · 行为准则：[CODE_OF_CONDUCT.md](.github/CODE_OF_CONDUCT.md)

## 资产与权利

[LICENSE](LICENSE) 适用于本项目代码与文档。**MIT 不自动覆盖外部 HDRI、纹理、GLB、场景包或鸟模型。** 逐文件来源与 SHA-256 见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

- HDRI、纹理小图、Draco 解码器与清单随仓库分发；大体量运行时 GLB 通过 Release `assets-v1` 分发。
- GLB 清单中的来源路径和 SHA-256 用于追踪与完整性校验，**不等于再分发许可**。
- 部分资产缺少完整的逐文件作者、许可证与上游链接；公开发布或商业使用前，应补齐第三方资产授权记录。
- 请勿在公开 Issue 中提交凭据、私有部署配置或未经许可的模型资产。
