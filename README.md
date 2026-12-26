# 中国楼阁 · 高模 3D 藏品

[![CI](https://github.com/0G-Bhqc/China_Tower/actions/workflows/runtime-fixtures.yml/badge.svg)](https://github.com/0G-Bhqc/China_Tower/actions/workflows/runtime-fixtures.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Code of conduct](https://img.shields.io/badge/Code%20of%20Conduct-Contributor%20Covenant-ff69b4.svg)](.github/CODE_OF_CONDUCT.md)
[![Contributing](https://img.shields.io/badge/Contributing-Welcome-brightgreen.svg)](CONTRIBUTING.md)
[![Security](https://img.shields.io/badge/Security-Policy-blue.svg)](SECURITY.md)

Three.js 中国楼阁高精度三维展示项目，包含岳阳楼、黄鹤楼、滕王阁三座经 DCC 高模解析的楼阁，以楼阁对应诗文为主叙事。

[快速开始](#快速开始) · [部署](#部署成品) · [楼阁说明](#楼阁说明) · [验证结果](#质量与调试参数)

## 预览

![滕王阁 · 落日](docs/screenshots/tengwang.png)

| 岳阳楼 | 黄鹤楼 |
| --- | --- |
| ![岳阳楼](docs/screenshots/yueyang.png) | ![黄鹤楼](docs/screenshots/huanghe.png) |

## 快速开始

```bash
# 克隆仓库并进入项目目录
git clone https://github.com/0G-Bhqc/China_Tower.git
cd China_Tower

# 安装依赖
pnpm install

# 拉取运行时 3D 资产（约 350MB，Release 一键下载 + SHA-256 校验，详见 docs/ASSETS.md）
pnpm assets

# 开发服务器
pnpm dev

# 生产构建
pnpm build

# 构建产物预览
pnpm preview
```

没跑 `pnpm assets` 也能启动：缺失 GLB 的楼阁会进入明确的降级模式（见 `src/runtime/loadVerifiedGlb.ts`）。

Windows 下也可直接双击 `start-preview.cmd` 一键启动开发预览。

## 部署成品

```bash
pnpm deploy                 # 构建 + 归档裁剪 + 契约校验，输出部署清单与缓存配置
DEPLOY_BASE=/towers/ pnpm deploy   # 子路径部署（首尾斜杠都要有）
```

把 `dist/` 整体搬到站点对应路径即可，JS/CSS 引用与运行时 `/assets` 拉取自动收敛到同一基座。详见 [docs/RELEASE.md](docs/RELEASE.md)。

## 测试

```bash
pnpm test:assets            # 运行时资产核验器：9 个楼阁档位 + 3 个补充 GLB 的清单与 SHA-256 校验
pnpm test:browser           # Playwright Chromium 夹具：三阁加载、LOD 回退、失败降级、切换竞态
pnpm screenshots            # 重新生成 README 预览图
pnpm verify:final-html      # 校验 dist 成品：资产清单与 HTML 契约
```

`test:assets` 与 `test:browser` 都用临时目录和程序生成的微型 GLB，不需要先跑 `pnpm assets` 下载约 350MB 运行时资产；CI（[.github/workflows/runtime-fixtures.yml](.github/workflows/runtime-fixtures.yml)）在推送、PR 和手动触发时执行 `tsc --noEmit` + 这两组测试。`test:browser` 依赖本机 Chromium，可用 `CHINA_TOWER_CHROMIUM_EXECUTABLE` 指定可执行文件路径。

验收失败截图（`artifacts/**/*.failure.png`）只在本地留存用于排查，不随仓库分发；同目录的 JSON 报告与 README 仍受版本跟踪。

## 项目结构

```
├── index.html              # 应用入口
├── package.json            # 项目配置
├── tsconfig.json           # TypeScript 配置
├── vite.config.ts          # Vite 构建配置
├── pnpm-lock.yaml          # 依赖锁定
├── pnpm-workspace.yaml     # 工作区配置
├── start-preview.cmd       # Windows 快速启动脚本
│
├── src/                    # 源代码
│   ├── main.ts             # 应用入口 & 场景初始化
│   ├── style.css           # 全局样式
│   ├── content/pavilionContent.ts          # 楼阁诗文内容
│   ├── createYueyangTowerNativeModel.ts    # 岳阳楼手写模型
│   ├── createYueyangTowerStructuralModel.ts # 岳阳楼结构模型
│   ├── createTengwangTowerHighModel.ts     # 滕王阁高精度 GLB 集成
│   ├── createHuangheTowerHighModel.ts      # 黄鹤楼高精度 GLB 集成
│   ├── createPavilionGalleryModel.ts       # 楼阁画廊 & 规格定义
│   ├── createTengwangProceduralTextures.ts # 滕王阁程序化纹理
│   ├── runtime/            # 运行时模块（质量分档、GLB 校验加载、后处理、水面、 godrays、诗文卡等）
│   └── vendor/             # meshopt 简化器
│
├── public/                 # 静态资源
│   ├── favicon.svg
│   └── assets/             # HDRI、draco 解码器、瓦片纹理、资产清单（随 git 分发）
│                           # 大体积运行时 GLB 不进 git，由 GitHub Release 分发（pnpm assets 拉取）
│
├── scripts/                # 成品链路脚本
│   ├── fetch-assets.mjs    #   pnpm assets —— 从 Release 拉资产并校验
│   ├── package-asset-pack.mjs # 维护者打包资产包
│   ├── deploy-static.mjs   #   pnpm deploy —— 构建 + 部署输出
│   ├── build-final-html.mjs / verify-final-html.mjs # dist 裁剪与契约校验
│   └── shot-screenshots.mjs #  pnpm screenshots —— README 预览图
│
└── docs/                   # 项目文档
    ├── ASSETS.md           # 资产分级与分发策略
    ├── RELEASE.md          # 部署说明与质量/调试参数
    └── screenshots/        # 预览图
```

## 楼阁说明

| 楼阁 | 模型类型 | 状态 |
|------|---------|------|
| 岳阳楼 | 程序化结构模型 | ✅ 完成 |
| 黄鹤楼 | 高精度 GLB | ✅ 完成 |
| 滕王阁 | 高精度 GLB（hero 档另有大师级烘焙版） | ✅ 完成 |

三座楼阁的运行时 GLB（各 LOD 档 + 环境 + 配景）统一由 Release 资产包分发，SHA-256 校验后解压到 `public/assets/`。

## 技术栈

- **渲染引擎**: Three.js r160+
- **构建工具**: Vite 7 + TypeScript
- **包管理器**: pnpm
- **后处理**: EffectComposer / UnrealBloomPass / BokehPass

## 质量与调试参数

2026-11-12 本地验证：TypeScript 类型检查通过，运行时资产与桌面浏览器夹具测试共 8 项通过。发布包清单中 29 个文件的 SHA-256 均匹配，构建时记录的 46 个源码和配置文件摘要与当前工作树一致。浏览器测试使用本机 Chrome；手机真机性能尚未验收。详情见 [发布验收记录](artifacts/acceptance/release-20261112/README.md)。

2026-12-05 本地验证（Windows，Node 24 / pnpm 10.12.4，`pnpm install --frozen-lockfile` 后）：`tsc --noEmit` 通过，`pnpm test:assets` 4 项通过，`pnpm test:browser` 4 项通过（Playwright Chromium）。手机真机性能尚未验收。

- 默认：设备检测自动选择 Standard 或 Mobile；`?quality=hero|standard|mobile` 可强制档位（hero 加载滕王阁大师版烘焙 GLB）。
- `?pavilion=yueyang|huanghe|tengwang` — 直接打开指定楼阁
- `?view=front|three-quarter|...|low-angle` — 固定审查视角
- `?lod=lod0|lod1|lod2` — 强制 LOD 档（受控审查用）
- `?noshadow=1` / `?nobloom=1` — 关闭阴影 / 泛光（诊断用）
- `?hideglb=1` — 隐藏 GLB 模型（诊断用）
- `?noadapt=1` — 关闭运行时自适应降载

## 社区与支持

- 缺陷、功能建议与使用问题：[GitHub Issues](https://github.com/0G-Bhqc/China_Tower/issues)
- 开发环境、测试要求与 PR 结构：[CONTRIBUTING.md](CONTRIBUTING.md)
- 私密漏洞报告：[SECURITY.md](SECURITY.md)
- 社区行为准则：[CODE_OF_CONDUCT.md](.github/CODE_OF_CONDUCT.md)
- 请勿在公开 issue 中发布凭据、私有部署配置或未经许可的模型资产。

## License

MIT，见 [LICENSE](LICENSE)。
