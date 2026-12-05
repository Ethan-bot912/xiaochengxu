# 晓橙序（Xiaochengxu）

[![CI](https://github.com/Ethan-bot912/xiaochengxu/actions/workflows/ci.yml/badge.svg)](https://github.com/Ethan-bot912/xiaochengxu/actions/workflows/ci.yml)
![iOS 18+](https://img.shields.io/badge/iOS-18%2B-F97316?style=flat&logo=apple&logoColor=white)
![Swift 6.0](https://img.shields.io/badge/Swift-6.0-F05138?style=flat&logo=swift&logoColor=white)
![React 19 · TypeScript](https://img.shields.io/badge/React_19-TypeScript-3178C6?style=flat&logo=react&logoColor=61DAFB)
![Zero 3rd-Party Swift Deps](https://img.shields.io/badge/Swift_Deps-Zero-2EA44F?style=flat)

一款本地优先（Local-First）的 iOS 个人生活手帐应用，聚焦**美食足迹、练舞月历、每日心情卡片与时间线**。采用独立纯 Swift 核心库 `XCXCore` + `WKURLSchemeHandler` 原生宿主桥接 React/TypeScript 前端，零第三方 Swift 依赖与后端服务器，所有记录与照片完全保存在本机，支持 `.zip` 离线全量备份与无付费开发者账号的 Sideloadly 真机分发。

## 页面预览

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/home.png" alt="首页" width="185" /><br /><sub><b>首页 · 速记与心情</b></sub></td>
    <td align="center"><img src="docs/screenshots/map-province.png" alt="足迹地图" width="185" /><br /><sub><b>足迹 · 32 省手绘地图</b></sub></td>
    <td align="center"><img src="docs/screenshots/timeline-river.png" alt="时间线" width="185" /><br /><sub><b>时间线 · 点阵年历与汇总</b></sub></td>
    <td align="center"><img src="docs/screenshots/food-categories.png" alt="美食品类" width="185" /><br /><sub><b>记录 · 46 类可搜索美食</b></sub></td>
  </tr>
</table>

## 核心特性

- **美食地图与想吃清单**：覆盖全国 32 个省级行政区手绘水彩地图（支持双指捏合缩放与拖拽）、46 个带手绘图标的精选品类、高德/大众点评分享口令解析、MapKit 地点联想与「想吃 → 吃过」一键转化。
- **舞蹈历**：近两月练舞热力图、舞种手绘贴纸、舞房地址导航与多图记录详情。
- **每日一卡与心情**：每日抽取带 30 张独立水彩插画背景（跨轮防重复洗牌）的状态卡，支持自定义标签并永久收进卡片盒翻看。
- **统一时间线**：按年月聚合吃喝、练舞、心情与卡片记录，支持关键字筛选、分类检索与列表行左滑快速删除。
- **守护与离线备份**：SQLite 数据库与本地照片 `.zip` 完整导出与事务回滚级还原；解析签名内嵌的 `embedded.mobileprovision` 真实 `CreationDate` / `ExpirationDate` 计算到期倒计时，配套 Sideloadly 7 天续签与 `.ipa` 升级指南。

## 技术架构与目录

```text
ios/
├── Sources/
│   ├── XCXCore/              # 纯 Swift 核心层（SQLite3 存储/迁移、Blob 管理、ZIP 备份、签名窗口解析）
│   └── XiaochengxuApp/       # iOS 宿主壳（WKURLSchemeHandler xcx://、WKScriptMessageHandlerWithReply、MapKit/定位、通知）
├── Tests/XCXCoreTests/       # macOS 可直接运行的 Swift 单元测试（58 tests）
├── Resources/WebDist/        # 同步嵌入包内的前端构建产物
└── Xiaochengxu.xcodeproj/

web/
├── client/src/
│   ├── App.tsx               # 应用主壳与弹窗/Tab 调度
│   ├── HomeHeader.tsx        # 顶部问候语、守护与快捷入口头部
│   ├── HomeView.tsx          # 首页（速记、心情抽卡、卡片盒、想吃清单）
│   ├── MapView.tsx           # 32 省手绘地图、城市足迹与想吃列表
│   ├── TimelineView.tsx      # 点阵年历与时间线流
│   ├── DanceView.tsx         # 舞蹈热力图与练舞记录列表
│   ├── DetailViews.tsx       # 吃过/跳舞详情与全屏多图预览
│   ├── ShopWishForms.tsx     # 吃过店铺与想吃表单
│   ├── DanceMoodForms.tsx    # 练舞与心情补充表单
│   ├── FormControls.tsx      # 星级评分与多图选择器
│   ├── LocationFields.tsx    # 城市离线检索、剪贴板口令识别与 MapKit 联想
│   ├── SafetySheet.tsx       # 守护中心（证书倒计时、Sideloadly 指引、备份还原、🍊tips）
│   ├── AppWidgets.tsx        # 热力图网格、舞录行、卡片放大器等复用组件
│   ├── SwipeRow.tsx          # 列表左滑删除手势容器
│   ├── CatSticker.tsx        # 可交互手绘小猫台词贴纸
│   ├── PlaceLookupSheet.tsx  # 外部地图跳转弹窗
│   ├── appTypes.ts           # 共享客户端类型与日期工具
│   ├── card-bgs.ts           # 30 张卡片背景跨轮不重抽调度
│   ├── data.ts / rpc.ts      # 静态字典与 WKWebView / HTTP 双通道 RPC 封装
│   └── *.test.ts             # 前端单元测试
└── server/                   # 开发期 Bun 服务端与契约测试

scripts/
├── make-ipa.sh               # 构建无签名 Release IPA 到桌面
├── test-ipa.sh               # 校验 IPA 目录结构、无签名状态与零数据残留
└── 打包IPA.command            # macOS 访达双击打包入口

.github/workflows/ci.yml      # GitHub Actions macOS-26 CI（typecheck / bun test / build sync / swift test / xcodebuild）
```

### 工程关键设计

1. **零本地 HTTP Server 的混合桥接**：原生侧注册 `xcx://` 自定义 `WKURLSchemeHandler` 直接从包内与本地目录提供前端资源和 `/blobs/` 图片，配合 `WKScriptMessageHandlerWithReply` 处理异步 RPC，浏览器开发态自动回落 `/api/actions`。
2. **核心层脱离 UIKit 独立测试**：业务逻辑、SQLite `user_version` 迁移、照片孤儿清理和 `.mobileprovision` CMS Plist 解析全部落在 `XCXCore`，支持 `swift test` 在 macOS 无模拟器毫秒级跑完 58 项单测。
3. **无账号本地证书真实有效期追踪**：针对免费签名 7 天到期痛点，直接解析签名包中的 `embedded.mobileprovision` XML Plist 读取苹果真实签发与到期时间，避免工具重签后文件 mtime 未刷新导致的误报。

## 本地开发与验证

```bash
# 1. 前端类型检查、单测、构建并与 iOS WebDist 保持同步
cd web
bun install
bun run typecheck
bun test
bun run build
rsync -a --delete client/dist/ ../ios/Resources/WebDist/

# 2. 纯 Swift 核心层单测（macOS 直接运行）
cd ../ios
swift test
```

## 打包与 Sideloadly 真机安装

支持免费个人 Apple ID 在任意装有 Xcode 的 Mac 上编出无签名 `.ipa`，再发到任意旧款 macOS 上通过 [Sideloadly](https://sideloadly.io) 覆盖安装或 Wi-Fi 自动续签：

```bash
# 生成桌面无签名 Release IPA（也可直接双击 scripts/打包IPA.command）
./scripts/make-ipa.sh

# 校验 IPA 产物结构与零签名/零测试数据残留
./scripts/test-ipa.sh
```

安装和更新时在 Sideloadly 保持使用同一个 Apple ID、保持 `Use automatic bundle ID` 勾选并直接覆盖（切勿卸载旧 App），手机本地记录与照片会完整保留。
