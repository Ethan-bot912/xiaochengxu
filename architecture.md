# 晓橙序 iOS 架构与交付（收口版）

> 收口自 `/Users/ethan/orca/workspaces/晓橙序/ios-architecture/ios-architecture.md`（路线 A/B 对比分析）与本 worktree 旧版 `spec.md` 第 7 节技术边界，并落地 Ethan 本轮拍板的宿主/存储/字体方案。产品行为以同目录 `spec.md` 为准，本文件管技术实现与前后端接口契约，两者口径必须一致。

---

## 1. 宿主与存储方案（✅ 已拍板，取代此前「路线 A/B 待选」）

不再是「WKWebView + Swift HTTP server」vs「SwiftUI 原生重写」二选一，而是融合两者优点的第三种确定方案：

| 部分 | 实现 |
|---|---|
| 宿主 | `WKWebView` + `WKURLSchemeHandler`：自定义 scheme `xcx://app/` 托管 `WebDist/` 静态资源（HTML/JS/CSS/字体/图片）及 `/blobs/<photoKey>` 本地照片读取，不经过任何 HTTP server。 |
| 前后端桥接 | `WKScriptMessageHandlerWithReply`，handler 名固定为 `xcx`。网页侧用 `window.webkit.messageHandlers.xcx.postMessage(...)` 替代原 `fetch("/api/actions")`；浏览器开发态保留 `/api/actions` 回落路径，便于不依赖 WKWebView 直接在浏览器里跑前端。 |
| 本地存储 | Swift 原生 `SQLite3`（系统自带 `libsqlite3`，不引入 GRDB/Vapor 等三方依赖）。表结构沿用 `0002_xiaochengxu_tables.sql` / `0003_wishlist_province.sql` 迁移，以 `PRAGMA user_version` 维护后续升级（替代原 Drizzle 迁移机制）。 |
| 照片 | 存于 `Application Support/xcx/blobs/`（随系统正常备份，不借道 base64→HTTP，不受原 2.8MB request body 限制）。`xcx://app/blobs/<photoKey>` 读取时 `WKURLSchemeHandler` 直接从文件系统流式返回。 |

放弃理由记录：
- 不采用「Swift HTTP server 转发 `/api/actions`」（原路线 A）：引入本地 HTTP server（无论 Vapor 还是自实现 `Network.framework`）属不必要的中间层，`WKURLSchemeHandler` + `WKScriptMessageHandlerWithReply` 是苹果官方给 WKWebView 做原生桥接的标准方式，零额外网络栈依赖。
- 不采用「SwiftUI 全量重写」（原路线 B）：放弃约 2500 行 `App.tsx` 到 SwiftUI 的翻译成本，直接复用已经过多轮实测的 `client/dist` Web UI。
- 不采用 GRDB：系统原生 `SQLite3` 已足够覆盖现有 6 张业务表的 CRUD 需求，少一层依赖。

参考：[Apple WKURLSchemeHandler](https://developer.apple.com/documentation/webkit/wkurlschemehandler) · [Apple WKScriptMessageHandlerWithReply](https://developer.apple.com/documentation/webkit/wkscriptmessagehandlerwithreply) · [SQLite PRAGMA user_version](https://sqlite.org/pragma.html#pragma_user_version)

---

## 2. 字体方案（✅ 已拍板，取代霞鹜文楷草案）

| 用途 | 原方案（草案，已废弃） | 本轮拍板 |
|---|---|---|
| 标题/手写（`.hand`） | 霞鹜文楷 LXGW WenKai（97 个 woff2 分片，约 4.6MB） | **马善政毛笔楷书 Ma Shan Zheng**，许可 SIL OFL 1.1 |
| 正文/按钮 | Noto Sans SC | 维持 **Noto Sans SC**（保持沉浸感，不改） |

- 两套字体均为开源可免费内嵌，离线随 App 包打包，使用过程零外部网络请求（不走 Google Fonts CDN 或任何远程字体 API）。
- Web 侧：两套字体以 woff2 形式放入 `WebDist/assets/fonts/`，`@font-face` 在 `theme.css` 中声明，通过 `xcx://app/` scheme 由 `WKURLSchemeHandler` 本地提供，不依赖网络也不需要 Swift 层注册系统字体（因为渲染发生在 WKWebView 内容区，走 CSS 即可，不需要 `CTFontManagerRegisterFontsForURL`）。
- 若后续有原生 Swift UI 元素（例如 tab bar 文案）需要同款字体，再按需用 `CTFontManagerRegisterFontsForURL` 注册 ttf/otf 版本；当前宿主方案下首页内容全在 WKWebView 内，不作为本版必须项。

---

## 3. 应用怎么分

| 部分 | 职责 |
|---|---|
| Web 前端（`WebDist/`） | 复用首页、表单、卡盒、地图和插图；沿用现有界面状态和查询刷新方式。JS、CSS、字体、地图和声效随安装包携带。调用改走 `xcx` bridge（见第 4 节），不再用 `fetch("/api/actions")` 作为唯一入口。 |
| Swift 宿主 | `WKURLSchemeHandler` 托管 `WebDist/` 静态资源及 `/blobs/<photoKey>` 本地照片；`WKScriptMessageHandlerWithReply`（handler 名 `xcx`）接收界面发来的操作并回传结果。照片选取及需要真机验证的触感由 iOS 侧处理。 |
| 本地数据 | Swift 原生 `SQLite3` 作为记录的来源，Swift 处理读写和规则，库文件放在 `Application Support/xcx/`。数据库从空结构创建，从第一版就维护结构版本（`PRAGMA user_version`），覆盖更新时迁移已有数据。 |

---

## 4. 前后端接口契约（`xcx` bridge 协议）

### 4.1 调用协议

```
// Web 侧调用（开发态浏览器回落到 /api/actions，生产态走 xcx handler）
const result = await window.webkit.messageHandlers.xcx.postMessage({
  action: "addShop",
  args: { name, prov, city, cat, stars, date, note, photoKey }
});
// 成功：result = { data: {...} }
// 失败：result = { error: "错误信息" }（Promise reject 或 resolve 视 WKScriptMessageHandlerWithReply 实现约定，统一走 reject 处理错误态）
```

- `WKScriptMessageHandlerWithReply` 原生支持 Promise-based 回传，Web 侧无需自己拼 XHR/fetch。
- 浏览器开发态（非 WKWebView 环境）检测 `window.webkit?.messageHandlers?.xcx` 是否存在，不存在则回落到原 `fetch("/api/actions")`，复用本地 Node/Bun mock server 做开发调试，不影响生产态协议。

### 4.2 Action 列表（涵盖 Store 15 个数据 action + 4 个原生宿主桥接 action）

| Action | 请求字段与说明 | 响应变更 | 对应说明 |
|---|---|---|---|
| `getState` | 无变更 | 新增 `seeded: Bool` 与 `todayDraw: TodayDraw?`（未抽卡或空字段按显式 `null` 输出） | 第 8 节 #6 |
| `importSeed` | 无变更，但 **iOS 侧首开不自动调用**，仅保留供手动调试触发 | 无变更 | 第 8 节 #6 |
| `addShop` | 支持可选 `address` 与 `photoBase64` / `wishId`（见 4.3） | 返回 `{ id, milestone }`；若带 `wishId`，**同事务内迁入店铺并删 wishlist** | 第 8 节 #3 |
| `updateShop` | **新增 action**：`{ id, name?, prov?, city?, address?, cat?, stars?, date?, note?, photoBase64?, clearPhoto? }`；`address` 遵循 `COALESCE(?, address)`：**省略/null 表示保持原值，传 `""` 表示显式清空** | `{ ok: true }` | 第 8 节 #4 |
| `deleteShop` | 无变更 | 无变更 | — |
| `addWish` | 新增可选 `address`（选填，区/街道） | 无变更 | — |
| `deleteWish` | 无变更 | 无变更 | — |
| `drawTodayCard` | **新增 action**：`{ date, faceIndex(0...29), name, moodWord? }`；按 `today_draws(date)` 持久化，同一本地自然日重复调用返回首次结果且 `alreadyDrawn: true` | `{ date, faceIndex, name, moodWord, alreadyDrawn }` | spec §3/§4 |
| `collectCard` | `{ faceIndex(0...29), name, iso, tags, moodWord? }`，校验 `0..<30` | `{ id }` | spec §3 |
| `deleteCard` | 无变更 | 无变更 | — |
| `addDance` | 新增可选 `address` 与 `city`（写入前经 `PlaceLookup.normalizeCity` 归一化为地级市短名） | 无变更 | spec §3 |
| `deleteDance` | 无变更 | 无变更 | — |
| `addMood` | 字段不变（`date, word, note`），**改为直接 INSERT，不先 DELETE WHERE date=?** | 响应返回 `id` 与毫秒级 `createdAt` | 第 8 节 #2 |
| `deleteMood` | 无变更 | 无变更 | — |
| `addCustomProv` | 无变更 | 无变更 | — |
| `openExternalMap` | **原生桥接**：`{ app: "apple" \| "amap" \| "dianping", query, city?, address? }` | `{ opened, message?, fallbackUrl? }` | 第三轮地图直达 |
| `readClipboard` | **原生桥接**：`{ knownCities, city? }`，读取 `UIPasteboard.general.string` 并在本地解析分享文本 | `{ text, place? }` | 第三轮方案 A |
| `searchPlaces` | **原生桥接**：`{ query, city?, knownCities }`，按需调用系统 `MapKit` `MKLocalSearch` 返回最多 8 条 POI | `[PlaceResult]` | 第三轮方案 B |
| `haptic` | **原生桥接**：`{ style: "selection" \| "light" \| "medium" \| "success" \| "warning" }`，真机走 `UIFeedbackGenerator`（受开关控制） | `{ ok: true }` | 触感反馈 |

### 4.3 照片传输与读取（已落地约定）

- 写入路径：`addShop` 与 `updateShop` 继续使用 `photoBase64`（可选）通过 `xcx` bridge 传入；`updateShop` 额外支持 `clearPhoto: true` 删除旧照片；Swift 宿主解码后写入 `Application Support/xcx/blobs/<photoKey>`。
- 存储与展示约定：接口字段 `photoUrl` 对齐为相对路径 `./blobs/<photoKey>`（保留与独立版一致的 URL 形态），在 `WKWebView` 内通过相对 `xcx://app/` 基址走 `XCXSchemeHandler` 直接从本地 `blobs/` 目录流式返回，不经过本地 HTTP server。

### 4.4 数据模型（v5 schema，与独立版 SQLite / Swift `Migrations.swift` 对齐）

| 表 | 关键字段 | 备注 |
|---|---|---|
| `shops` | id, name, prov, city, address(v4新增), cat(默认'other'), stars(默认0), date(TEXT YYYY-MM-DD), note, photo_key, is_seed, created_at(INTEGER ms) | — |
| `wishlist` | id, name, city, prov(v2加入), address(v4新增), note, is_seed, created_at | — |
| `cards` | id, face_index(0...29), name, iso(TEXT YYYY-MM-DD), tags(TEXT JSON数组), mood_word, is_seed, created_at | tags 存 JSON 字符串 |
| `dances` | id, date, minutes(默认60), studio, style, time_text, note, address(v4新增), city(v5新增), is_seed, created_at | city 归一化存地级市短名 |
| `moods` | id, date, word, note, created_at(ms) | **不再要求同日唯一**，INSERT-only |
| `today_draws` | date(PK YYYY-MM-DD), face_index, name, mood_word, created_at | **v3 新增**，持久化每日限抽 1 张 |
| `meta` | key, value | `seeded` 标记种子数据是否导入（iOS 首开不自动触发） |
| `custom_provs` | key, short, full | 内置省份列表之外的自定义省份 |

---

## 5. 已知问题修复位置（对应 `spec.md` 第 8 节）

| # | spec §8 问题 | iOS 版修复方式 |
|---|---|---|
| 1 | 保存后仍误弹「还没存的内容会丢掉」 | Web 侧 mutation 成功回调里调用 `markSheetDirty(false)`，逻辑与独立版一致，无需改桥接层 |
| 2 | 抽卡前点心情会清掉同日备注 | `addMood` 处理逻辑改为直接 INSERT（不 DELETE），见 4.2 |
| 3 | 想吃转吃过旧备注丢失 | 转换请求带入原 `wishlist.note`，且与移除 wishlist 记录同事务完成，见 4.2 |
| 4 | 店铺详情只能删除无法编辑 | 新增 `updateShop` action + Web 侧详情页编辑入口，见 4.2 |
| 5 | 品类默认奶茶、跳舞默认 2 小时 | 默认值留模拟器实测确认（见 `spec.md` 第 11 节），当前不改动初始值逻辑 |
| 6 | 新建空库被静默导入种子数据 | iOS 侧首次启动不调用 `importSeed`，该 action 仅保留供手动调试触发，见 4.2 |

日期未来校验：原服务端用 `serverTodayIso()` 校验 `addShop/addDance/addMood` 的 `date` 不能是未来。iOS 完全离线无服务端，改为取**设备本地当前时间**做校验（Swift 侧 `Date()` 转 `YYYY-MM-DD`）。

---

## 6. Liquid Glass 与首页视觉基准

**✅ 已定**

- 不强制套用系统 Liquid Glass 视觉风格。
- 首页及安全区按网页版在 iPhone 17 Pro（402×874）下还原：保留原有区块顺序、导航方式、插图和入口位置，仅为适配圆角/Dynamic Island 等安全区做必要调整。
- 当前方案下 UI 内容区全部渲染在 WKWebView 内，Liquid Glass 效果为零（CSS 无法模拟系统级玻璃材质）；若后续需要在 tab bar 等宿主层元素上呈现 Liquid Glass，可选用系统原生 `UITabBarController`（自动获得该效果），内容区仍为 WKWebView，不影响本节「不强制」的结论。

---

## 7. 分发约束

- Ethan 手动发 IPA，SideStore 个人证书签名，每 7 天续签。
- 本方案（WKURLSchemeHandler + WKScriptMessageHandlerWithReply + 原生 SQLite3）不引入 Vapor/GRDB 等三方依赖，IPA 体积增量主要来自字体（马善政毛笔楷书 + Noto Sans SC，具体体积待实际打包后统计）与图片资源，无额外网络栈依赖导致的体积或签名风险。

---

## 8. 模拟器与下载状态核查（第三轮已更新，详见 `/tmp/xcx-r3-verification/report.md`）

- 第二轮记录的 `xcodebuild -downloadPlatform iOS` 下载卡住、模拟器运行时缺失的问题已解决：第三轮验收已在 iPhone 17 Pro 模拟器 `27A4A089-2DCE-4669-ADC8-B5A6069F7D21`（iOS 27.2）上完成构建、安装、启动，并逐张核查了 27 张截图，详见第三方验收报告。
- `xcodebuild` BUILD SUCCEEDED（无 warning/error），`swift test` 24 项通过 0 失败，`bun run typecheck` / `bun test` / `bun run build` 均通过，SQLite 完整性校验与 WebDist 一致性校验均为 `ok`。
- spec.md 第 11 节「默认值确认」「未收藏卡片跨自然日展示方式」两项待确认开放问题，本轮报告未见明确拍板记录，**仍需 Ethan 对照截图确认**，不代表已自动关闭。

---

*本文件取代并合并 `/Users/ethan/orca/workspaces/晓橙序/ios-architecture/ios-architecture.md` 的路线分析结论（已拍板为融合方案，不再是 A/B 二选一）。产品行为以 `spec.md` 为准。*
