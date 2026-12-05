# 晓橙序（Xiaochengxu）

一款本地优先（Local-First）的 iOS 个人生活记录应用，围绕**美食足迹、练舞打卡、每日心情卡片与时间线**整理日常点滴。采用原生 Swift 核心 + `WKWebView` 自定义 scheme 桥接 React/TypeScript 前端，零第三方 Swift 依赖，所有数据与照片均留在手机本地，并支持一键 `.zip` 全量备份还原。

## 核心功能

- **美食地图与想吃清单**：支持全国 32 个省级行政区交互地图（双指缩放拖拽）、46 个可搜索美食品类、高德/大众点评分享口令识别、MapKit 地点联想与「想吃 → 吃过」一键转换。
- **舞蹈历**：近两月练舞热力图、舞种贴纸、舞房地址与多图详情记录。
- **每日一卡与心情**：每日抽取带 30 张手绘插画背景的今日状态卡（支持自定义标签），永久收入卡片盒随时翻看。
- **时间线**：按时间顺序汇总饮食、练舞、心情与卡片记录，支持关键字筛选与列表左滑快速删除。
- **守护与离线备份**：完整 SQLite + 照片文件 `.zip` 导出与还原；自动读取签名证书 `embedded.mobileprovision` 计算真实过期时间，提供 Sideloadly 7 天续签与 `.ipa` 升级引导。

## 技术架构

- **原生宿主层**（`ios/Sources/XiaochengxuApp`）：`WKWebView` + `WKURLSchemeHandler`（`xcx://app/` 托管静态资源与 `/blobs/` 本地照片）、`WKScriptMessageHandlerWithReply`、MapKit / CoreLocation、本地通知与系统分享/文档选择。
- **纯 Swift 核心层**（`ios/Sources/XCXCore`）：SQLite3 数据存储与迁移、照片 Blob 管理、`.zip` 备份包加解密/完整性校验、签名有效期解析，可直接在 macOS 运行 `swift test`。
- **前端界面**（`web/client`）：React 19 + TypeScript + TanStack Query，构建产物同步至 `ios/Resources/WebDist`。

## 本地开发与测试

```bash
# 前端类型检查、单测与构建
cd web
bun install
bun run typecheck
bun test
bun run build

# iOS 核心库单测（macOS 直接运行，无需模拟器）
cd ../ios
swift test
```

## 打包与 Sideloadly 安装

仓库不依赖付费开发者账号，可在装有 Xcode 的 Mac 上编译出无签名 `.ipa` 后通过 [Sideloadly](https://sideloadly.io) 安装到真机：

```bash
# 同步前端构建并在桌面生成无签名 Release IPA
./scripts/make-ipa.sh

# 校验打包结构与纯净度
./scripts/test-ipa.sh
```

也可以在 macOS 访达中直接双击 [scripts/打包IPA.command](scripts/打包IPA.command) 自动构建到桌面，再将生成的 `.ipa` 拖入 Sideloadly（保持 `Use automatic bundle ID` 勾选）覆盖安装或续期，本地数据会完整保留。
