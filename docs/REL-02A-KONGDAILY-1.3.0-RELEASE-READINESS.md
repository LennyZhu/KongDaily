# REL-02A · KongDaily 1.3.0 发布前最终审计及版本配置

审计日期：2026-11-30（香港）。**结论：CONDITIONAL GO。** 技术回归及版本解析通过，可继续发布准备；**生成最终发布包前须补齐并批准渡轮隐私披露，核对构建时远端编号仍符合 Build 5 预期。当前不直接构建或提交审核。** 761P 专项与正式版真机原地升级仍为 PENDING，必须在 App Store 提交前闭合；后者需要后续 TestFlight 构建，不能作为已完成条件。

本轮没有新增功能、修改业务代码／数据库／依赖、部署网站、启动模拟器、创建 EAS Build 或执行 Git 写操作。用户关于港九小轮正式开放的决定及未取得营办商书面授权的事实保留，未重复开展数据授权审计。

## 1. Git 与候选发布基线

| 项目 | 证据及状态 |
| --- | --- |
| 当前分支 | `develop`，开工工作区干净，PASS |
| HEAD／origin/develop | `367d227de9ff6740981bf0e8738338e087db1de7`，PASS |
| main／origin/main | `675470db7ab00ae492d4c186fff188dacdfb6d30`，PASS |
| v1.2.0 | 注释 Tag 对象 `3cc1981a8f98b1cc91369f21ee0dbfce5ef3f673`，解引用 Commit 为 `675470d…`，与正式版 main 一致 |
| 远端真实性 | 使用只读 `git ls-remote` 核对 GitHub develop、main、Tag 及解引用；与本地记录一致。没有 fetch 或改写引用 |
| 发布差异 | v1.2.0 至功能 HEAD：12 个 Commit、120 个文件，9334 行增加／601 行删除；包含 5A1–5A9、相关测试、来源样本、OpenCC 及文档，以及先前官网政策同步 |
| 当前候选 SHA | `367d227…` 是已提交的功能基线；本轮 1.3.0 版本修改尚未提交，**最终 Release Commit SHA 待用户手动提交后确定**，不能将工作区等同于原 Commit 的内容 |

审查了差异文件清单、生产源码中的日志／开发开关、跟踪文件中的凭据及临时产物路径。未发现意外业务功能、私钥或构建包。`.env.local` 为既有忽略文件，本轮生产静态导出明确不加载 dotenv；没有读取或输出其中其他凭据。源码只有受 `__DEV__` 保护的巴士诊断日志，以及语言读写错误处理日志，没有新调试界面。历史审计和原始固定数据样本保留。

## 2. 冻结功能范围

| 阶段 | 当前接入证据 | 结论 |
| --- | --- | --- |
| 5A1 | 首页原生 RefreshControl、`home-eta-refresh.ts`、各交通注册刷新 | PASS 自动化；用户已验收 |
| 5A2 | 四根 Tab 的滑动区域、悬浮 Tab 栏、边界／地图隔离及 Reduce Motion | PASS 自动化；用户已验收 |
| 5A3 | 附近全部模式四种原交通聚合及统一距离排序 | PASS |
| 5A4 | `homeTransportLimit=4`、数据库四位置约束、默认 300 米／四档距离 | PASS |
| 5A5 | 显式首页新增意图沿导航传递，事务收藏＋自动置顶；普通入口仅收藏 | PASS |
| 5A6／FIX1／FIX2 | 巴士辅助行精简、稳定铁路方向身份、legacy 兼容、方向导航及 JSX Key 回归 | PASS 自动化；**特殊路线／总站人工 PENDING** |
| 5A7 | OpenCC 离线标准化、原文保留、稳定身份及本地索引缓存 | PASS |
| 5A8 | 巴士常规说明移除、铁路去重复方向、上下文字列对齐、异常方向保留 | PASS 自动化；用户已验收 |
| 5A9 | HKKF 四航线／六码头／八方向、搜索／附近／全部、详情、计划开航与抵达预报、方向收藏、四项置顶、持久时间表更新 | PASS 自动化；用户报告 5A9-D 21/21 PASS |

用户提供累计人工记录 **162/163 PASS**，本轮未重新执行或更改人工统计。没有将其写成全部通过。没有增加其他渡轮公司、船票、规划、电车、第五项置顶或其他未冻结功能。

## 3. 正式交通门禁

巴士、港铁、轻铁、专线小巴维持正式入口；HKKF 默认正式开放。`hkkfEnabled = EXPO_PUBLIC_HKKF_DISABLED !== '1'`，不依赖 `__DEV__` 或旧 `EXPO_PUBLIC_HKKF_PREVIEW`。旧 PREVIEW 的 0／1 不改变正式可用性。

- 交通分类、路线／码头搜索、全域及简繁搜索、附近全部／单独分类均经过同一 HKKF 开关。
- `hkkfRouteParams` 只接受 `operatorId=hkkf` 和已验证 route ID；其他营办商没有开放路径。
- 收藏、首页置顶及首页新增流程继续使用既有 Gate 和稳定身份。紧急禁用时保留隐藏收藏／物理席位，不清空资料。
- 电车 `tramFeatureEnabled=false`。分类、搜索、附近结果及直接详情均有保护；静态数据和测试保留，不接入私有 ETA。
- 只读查询 EAS Production 的项目级、账号级 `EXPO_PUBLIC_HKKF_DISABLED`：两者均为 **not found**，没有远端禁用覆盖。未改环境变量。

生产反汇编验证见第 10 节。公开页面没有“仅供开发预览”残留；文件名／内部键中的 preview 是兼容命名，不是用户文案或生产访问限制。

## 4. SQLite v11 → v14 发布升级

现有测试 `testV12FourPins` 从 **v1.2.0 对应正式 Commit 675470d 的原始 11 段 SQL** 建库，并逐字比对当前历史 SQL；不是以当前新 Schema 伪造旧库。本轮完整执行该测试及 v12／v13／v14、旧 v8 链路、孤立置顶、Repository、回滚、并发及重启回归。

另用隔离临时脚本 `/tmp/rel02a-sqlite.cjs` 直接加载现有真实 Repository 测试适配器，并从 `git show v1.2.0:src/database.ts` 建立已填充旧库：

- 巴士、港铁、轻铁、小巴和设施收藏；原三项置顶及顺序。
- 英文语言设置、巴士历史、路线／站序／站点缓存、附近站点资料及天气缓存。
- v11→v12→v13→v14 后逐表核对全部旧记录；铁路旧方向为 `legacy`，没有自动拆分或猜测。
- 分别在 v12、v13、v14 注入 DDL 后故障，三次都完整回滚至 v11，逐表数据一致。
- 成功升级后第四项可置顶，第五项被拒绝；重开顺序不变；可添加去回程渡轮收藏及置顶，删除释放席位。
- `PRAGMA integrity_check=ok`；`foreign_key_check` 无异常。

**约束说明：** 这里没有声称存在原生多态外键。当前共享置顶关联采用 CHECK、唯一性和目标校验／删除清理／身份保护 Trigger，加上 Repository 事务；原生 `foreign_key_check` 不是这些关联完整性的唯一证据，实际保护由相应负向写入及删除测试验证。

自动化结果 PASS；正式版 iOS 容器、系统备份和签名升级行为 **PENDING**，TestFlight 阶段由用户验收。持久时间表存储使用独立 `hkkf-timetables.db`，不改变主库 v14；临时 SQLite 文件的重启恢复及失败保护测试通过。

## 5. 渡轮时间表新鲜度及首次安装

- 初始快照 `hkkf-preview-2026-11-30`，真实采集日期 2026-11-30，现有来源 URL 与哈希可追溯。`build-hkkf-preview.cjs --check` 重建一致：4 航线、6 码头、8 方向、324 条班次。
- 今天仍在七个香港日历日窗口内，因此**没有修改采集日期或重写来源样本冒充重新下载**。本轮没有必要刷新初始快照；5A9-C 的同日八 CSV 实测记录保留。
- 11 月 30 日获取的数据于香港时间 12 月 7 日 00:00 过期；不是滚动 168 小时，也不按每次校验时间续期。
- 首次安装即使初始快照已经过期，Store 仍会从官方 `opendata/time_table/{route}/{direction}` 下载、验证、原子保存；不依赖安装时存在旧缓存。
- 已有固定测试在空持久缓存、首次读取过期随包数据的情况下验证更新和恢复，并再次推进七天后验证能继续更新；不是只覆盖已有在线缓存的更新。
- 首页／详情共用缓存；同方向请求合并，手动／自动更新受成功冷却、429 退避和总超时保护。断网／HTTP 异常／未知备注／解析错误不会覆盖最后验证资料。
- 过期数据可参考，但不当作有效“下一班”；重启恢复有效缓存。公众假期、凌晨前一服务日归属、尾班、选开备注及不借用翌日班次均有回归。
- 官方 CSV 没有版本日期及适用日期范围；获取时间、本地核验时间、内容身份与官方实际版本明确区分。特殊规则变化会安全拒绝更新，不推断新服务安排。
- 现有公众假期覆盖至 2027-12-31；覆盖外返回未知日型，后续版本需更新日历。首次安装完全断网且随包数据已过期时，只能显示过期参考，不能承诺有效预报。

上述为自动化／代码证据；签名包的首次安装及真实网络恢复仍列入专项验收。

## 6. 双语、隐私、数据来源一致性

### 已确认

- UI 支持 zh-HK／English；简繁兼容仅在搜索层，未增加简体界面或上传在线转换内容。
- 首页上限、分类、方向、状态文案与四个共享位置一致；五种交通共用同一规则。
- HKKF 与 DATA.GOV.HK、知识产权、独立第三方、临时安排及计划开航／抵达区别在详情、附近码头和数据来源页保留。没有 Logo 冒用、官方合作或书面授权声明。
- 自 v1.2.0 新增的依赖仅 `opencc-js 1.4.2`，纯 JS 离线转换，MIT／Apache-2.0 来源及许可证说明已接入；没有新增分析、广告或身份 SDK，没有改 Expo／React Native 原生依赖版本。
- 没有新增账号、追踪标识、后台定位或向 HKKF 发送设备 GPS／收藏列表。HKKF 请求使用公共路线／方向／码头 ID；服务端可接收 IP 等连接资料。

### 必须补齐，尚未修改

`content/compliance.json` 中两种语言的 privacy.location、local-data、online-services 尚未列明 HKKF／渡轮缓存，英文 scope 仍以 bus information 表述。现有政策 v1.1 首次生效 2026-11-20、更新 2026-11-26；当前内容不完整反映正式五交通功能。

**这是最终发布包前的必要披露修订条件。** 最小处理是批准第 13 节文本，更新同一个共享内容源及政策发布审批记录，重新生成／验证 App 与网站；保留首次生效日，更新日采用实际批准发布日，不预填未来网站部署日期。本轮没有擅自改变已批准政策、运营者身份、Support URL 或执行网站部署。

- 官网本地静态内容由相同共享源生成，亦需要同步；本轮没有宣称公网政策已经更新。
- Support 已写四项置顶，但离线说明仍应补充“港九小轮附近索引／已保存时间表可参考，抵达预报和更新需联网”。
- 旧 RG-02 的 1.2.0 Review Notes 写“三项、渡轮不可用”，是历史记录，不应复制给 1.3.0；新的最小 Review Notes 见第 13 节。

### iOS 声明与 App Store 隐私问卷

Expo introspection 的前台定位用途、双语权限文本、HTTPS 限制及 entitlements 均维持原配置；没有后台定位权限或新敏感权限。安装依赖的 RN、Localization、Constants、Maps 隐私清单在场；本轮没有修改它们。Maps 原有清单包含 Precise Location 声明，不能据“没有新增 SDK”就断言 App Store 问卷必然无需检查。

纯本机收藏、四项置顶、离线简繁转换不新增服务器收集；新增 HKKF 连接资料及第三方处理应按实际服务复核现有申报。本轮没有访问 ASC 当前问卷或签名归档，因此 **问卷最终结论与聚合 Privacy Manifest 仍 UNKNOWN／待发布核对**，不将“不需改”写成 PASS。[Apple 隐私申报要求](https://developer.apple.com/app-store/app-privacy-details/)区分仅在设备处理的数据和实际离开设备的收集，并要求考虑第三方处理。

## 7. 实际版本与构建号

| 配置 | 结果 |
| --- | --- |
| `app.json > expo.version` | 本轮 `1.2.0 → 1.3.0` |
| Expo production introspection | `version=1.3.0`；`CFBundleShortVersionString=1.3.0`，PASS |
| 原生源码 | 仓库没有自维护的 ios 项目；由 CNG／EAS 生成，未编辑原生文件 |
| Bundle ID／EAS ID | `com.lennystudio.kongdaily`／`46b3f4a1-36a6-4a62-aebf-2a65b795e9fd`，不变 |
| 平台／Team／签名 | iOS only、supportsTablet=false、既有图标与品牌不变；未改本地配置或远端签名资料，签名有效性需实际构建时验证 |
| package.json version | 保持内部私有包 `0.1.0`；不是 Expo 的 Marketing Version 来源，无需联动依赖锁文件 |
| EAS | `appVersionSource=remote`、production `distribution=store`、`environment=production`、Release 真机、`ios.autoIncrement=buildNumber`，全部未改 |
| 远端版本只读结果 | `eas build:version:get ... --json` 返回 **`{"buildNumber":"4"}`** |
| 最近构建 | EAS finished Production `1.2.0 (4)`，2026-11-23，Commit `675470d…`；最近五条查询没有后续构建（共返回 4 条） |
| 下一编号 | 按当前远端值及自动递增，**预期 5，未预留／锁定**；Apple 端是否有其他上传记录未核实 |

本地 introspection 的 `CFBundleVersion=1` 是没有设置本地 buildNumber 时的生成默认值，**不是 EAS 最终 Build 号**。不得为了对齐它而同时设置本地 5 或执行远端 version:set。远端管理与自动递增说明见 [Expo 版本文档](https://docs.expo.dev/build-reference/app-versions/)；只读命令见 [EAS CLI](https://docs.expo.dev/eas/cli/#eas-buildversionget)。

实际构建前，用户重新只读核实远端仍为 4、没有并行构建及 ASC Build 5 冲突；若远端已经前进，不要自动重设为 4，应确认新的构建计划。没有执行 set、sync 或构建命令。

## 8. 自动化结果

| 项目 | 本轮实测 |
| --- | --- |
| TypeScript | PASS，`npm run typecheck` |
| 完整 CJS | **PASS 243/243**，Node 22.13.0；实际计数，不从历史报告复制 |
| SQLite Repository／迁移 | PASS，完整 CJS 含真实 SQLite；另有第 4 节已填充正式 v11 全链及三处回滚专项 |
| 渡轮生成 | PASS，`node scripts/build-hkkf-preview.cjs --check` |
| 时间表及过期恢复 | PASS，Store 固定样本、真实临时 SQLite 文件、连接／响应体超时、取消、重启、香港公假／跨日、首次过期恢复 |
| 生产交通 Gate | PASS，旧 PREVIEW 不影响 HKKF、紧急禁用有保护、电车搜索／导航不可达 |
| 生产 Expo 配置解析 | PASS，使用禁 dotenv、production introspection |
| iOS Metro／Hermes | PASS，1831 modules，33 assets，见下一节 |
| git diff --check | PASS |

没有新构建错误或严重警告。Node 的 `node:sqlite`／MockTimers 实验性警告为测试工具提示；旧 EAS CLI 的版本通知和 punycode 弃用提示未导致已获网络权限后的只读查询失败，未升级 CLI／SDK。React Key 回归渲染测试通过，但这不是对所有真机运行时的保证。

本轮没有重跑无关大规模来源审计，没有修改源数据来使测试通过。

## 9. 未关闭条件与风险

| 等级／阶段 | 状态 | 最小后续动作 |
| --- | --- | --- |
| 构建前必要条件：双语隐私及 Support 覆盖渡轮 | 未完成，当前披露缺项 | 审批第 13 节最小修订，应用共享源／发布审批，同步网站及 App 后跑合规回归 |
| 构建编号 | 当前远端已验证 4，预期下一 5，未锁定 | 构建前再次只读核对 EAS／ASC，不手动双重递增 |
| 761P 特殊路线／总站人工专项 | **PENDING** | 完成第 11 节 A；如不符合预期，作为真实缺陷修复再发布 |
| 正式版 v11→v14 真机升级 | **PENDING** | 在已保留正式版资料的设备上安装 TestFlight 验证，不能卸载后称为原地升级 |
| ASC 隐私问卷／归档清单／签名结果 | UNKNOWN | 后续真实构建／ASC 核对；本轮不改声明或上传 |
| 官方 CSV 缺版本及临时安排 | 已知限制 | 保留本地获取／核验元数据、七天窗口、失败保护和官方公告说明 |
| 公假覆盖截至 2027 | 后续维护 | 覆盖外保持未知，不推算；按官方更新维护日历 |
| 营办商书面授权事实 | 尚未取得，用户开放决定保留 | 本轮不重复审计或虚称取得；原审计记录继续保留 |

没有发现需在本轮新增功能或改 Schema 才能解决的工程阻塞。**不能据自动化全部通过直接提交 App Store。**

## 10. 生产静态产物

执行：

```sh
NODE_ENV=production EXPO_NO_DOTENV=1 EXPO_PUBLIC_HKKF_PREVIEW=0 npx expo export --platform ios --output-dir /tmp/kongdaily-rel02a-ios
```

支持的 Node 22 PATH 下导出成功。最终产物：

- `/tmp/kongdaily-rel02a-ios/_expo/static/js/ios/entry-81bd108ef19bdb956415eeb3e9ed5d27.hbc`
- **8,598,573 bytes**；SHA-256 **`a60630503641115e12545ffc788ebbe566e276f9d767ccc0710b74b36541a6f8`**。
- Hermes 反汇编确认 HKKF 导出模块为 true 并创建客户端，电车模块为 false，不只是匹配可见字符串。
- 存在 `HomeFavoriteFerry`、`FerryFavoriteAction`、`refreshHomeFerryTimetables`、`createHkkfTimetableStore`、`useHkkfTimetable`、KV 数据库名与初始时间表快照版本；生成校验确认该快照 4／6／8／324。
- 没有来源测试样本路径、抽查私钥／常见生产密钥形态、或开发预览专用提示。静态抽查不是全面机密扫描保证。

**这不是 EAS Build、签名 IPA、TestFlight 安装或真实设备内存／性能测量。** 当前云端打包、聚合 Privacy Manifest 和签名仍需后续构建证明。

## 11. 最小专项人工验收

### A. 761P／特殊路线和总站（保留 PENDING）

只补缺口，不重跑所有历史案例：

1. 搜索轻铁 761P，分别检查两个官方站序：天逸 550→元朗 600、元朗 600→天逸 550；现有第二方向末尾重复 550 是保留的官方停靠记录，不能按站名猜测或直接当成两个可上车方向。
2. 普通沿线站分别进入两个可靠方向；检查方向继承、独立收藏、取消及首页只显示所选方向。无 ETA 不等于方向不存在。
3. 在天逸／元朗总站检查仅提供有效可上车方向，不将终到记录或重复停靠当成另一正常发车服务；遇到短途／特殊目的地核对实际路线与月台，不以反方向班次替代。
4. 用一次旧双方向收藏主动转换，核对置顶位置保留；马场等已有受限入口不应绕过安全限制。若当时没有相关实际班次，记录未覆盖，不能标 PASS。

### B. 正式版 1.2.0 (4) → 1.3.0 TestFlight 原地升级

1. 升级前保留真实 App Store 安装，在 App 内截取语言、四种旧收藏、legacy 铁路收藏及原三项首页顺序。可用旧功能添加代表性小巴收藏。不要卸载 App 或删除数据。
2. 经用户后续授权构建／上传 TestFlight 后，在**同一设备、同 Bundle ID** 上覆盖安装；确认 version/build，第一次打开完成迁移，无白屏或丢失记录。
3. 核对收藏、三项置顶顺序、语言及其他设置；新增第四项成功、第五项被拒绝。去回程 HKKF 可分别收藏，普通入口不自动置顶，首页新增入口会置顶。
4. 删除／取消置顶、跨交通移动后，完全退出并重启，确认结果持久化和席位正确释放。不要将自动化数据库文件复制测试当成已完成此项。

### C. 五交通与时间表快速验收

- 选择五种交通各一个代表性详情；首页任选四项混合，自动／下拉刷新、进后台再回前台，无持续 Loading。
- HKKF 查询中／英／简体、附近全部、方向及计划开航；船舶预计抵达不能当作乘客开航时间。电车分类和直接详情仍关闭。
- 首次安装／空缓存且快照过期的独立测试设备：断网只能显示过期参考，联网后更新时间表恢复；重启仍使用已验证缓存。已有主测试机不要为了此项卸载正式版资料；可在真实日期过期后验证，或使用受控测试副本，不为生产新增调试开关。

## 12. 下一阶段最小执行顺序

1. 用户审阅本报告及隐私修订；批准后只更新共享法律／Support 内容和必要审批记录，保留运营主体、首次生效日及 URL，按实际发布日期更新日期。网站部署另获用户确认。
2. 运行合规与配置回归，完成 761P 可执行专项；用户手动提交／推送 develop，记录**最终**候选 SHA。
3. 只读复核 EAS 仍为 4、ASC 未占用 Build 5，再由用户明确授权从 develop 创建 1.3.0 Production 构建；本轮不执行。
4. TestFlight 原地升级及五交通／首次过期缓存专项通过后，核对 ASC 隐私问卷、1.3.0 元数据／截图／Review Notes，再由用户提交审核。
5. **只有 Apple 审核通过并实际公开上架后**，才由用户合并 main 并创建发布 Tag。本轮 main／Tag 保持不变。

## 13. 待审批的最小双语披露／发布资料

以下是具体审阅稿，不表示已经修改 App、批准新政策或部署官网。建议仍以共享 `content/compliance.json` 为唯一内容源，政策版本及更新时间另按正式批准／实际发布填写；首次生效日维持 **2026-11-20**。

### 隐私 location 首段中的设施范围

繁中替换相应短语为：“巴士、港鐵、輕鐵、專線小巴站點及港九小輪碼頭”。英文为：“bus, MTR, Light Rail and green minibus stops, and HKKF ferry piers”。现有前台授权、手动地标、没有后台定位／位置历史的说明不变。

### 隐私 local-data 首段补充

繁中：

> App 亦在裝置上保存港九小輪方向收藏，以及已驗證時間表的本地快取、資料獲取時間及核驗記錄。五種交通共用最多四個首頁置頂位置。簡繁中文轉換在裝置上離線進行，不使用網上翻譯服務；線上地點搜尋仍依下述方式傳送查詢。

English:

> The app also stores HKKF direction favourites and a local cache of validated timetables, including acquisition and validation records, on your device. The five transport types share up to four Home pins. Simplified and Traditional Chinese conversion runs offline on your device without an online translation service; online place searches still send queries as described below.

英文原句 “an on-device SQLite database” 宜改为 “on-device SQLite databases”，反映主库及独立时间表缓存。英文 scope 中 “bus information” 改为 “public transport information”。

### 隐私 online-services 增补

繁中：

> App 亦向港九小輪的官方開放資料服務查詢航線、碼頭、計劃開航時間表及船舶預計抵達資料。請求包含公開航線、方向或碼頭識別資料，不附送裝置 GPS 座標或收藏清單。服務供應者可接收 IP 位址等連線資料；其日誌及留存安排由供應者管理。計劃開航時間表可在裝置快取，並按有效期及使用需要重新獲取及核驗。

English:

> The app also requests routes, piers, scheduled departure timetables and estimated vessel arrivals from HKKF’s official open data services. Requests include public route, direction or pier identifiers, without attaching device GPS coordinates or your list of favourites. The provider may receive connection information such as your IP address and manages its own logs and retention. Departure timetables can be cached on your device and fetched and validated again according to freshness and use.

现有通用网络、删除、备份及服务商留存说明保留；没有扩大“不收集”的承诺。ASC 问卷按实际处理另行核对。

### Support 离线段补充

繁中：“港九小輪附近碼頭索引及已保存時間表可離線參考。過期時間表會標示為僅供參考；載入航線目錄、船舶抵達預報和更新時間表需要網絡。”

English: “The HKKF nearby pier index and saved timetables can be consulted offline. Expired timetables are marked for reference only. Loading the route catalogue, vessel arrival forecasts and timetable updates requires a connection.”

### 1.3.0 Review Notes 最小替换稿

> No account is required. KongDaily supports buses, MTR, Light Rail, green minibuses and four HKKF ferry routes. Save a service in its details, then manage up to four shared Home pins in Saved; saving from Home’s Add transport flow also pins it when space is available. Railway favourites can specify a direction. Ferry cards show scheduled departures, separately from estimated vessel arrivals in details; timetables can update from official open data and persist locally. Nearby offers manual landmarks if location is denied. Existing local favourites and pins migrate to SQLite v14. Tram features remain unavailable. Privacy and Data Sources are in Settings.

不能继续使用旧版“最多三项／渡轮关闭”的描述，也不能宣传香港电车、其他渡轮公司、实时开航或船票。以上仅为准备稿，没有写入 App Store Connect。

## 14. 修改文件及最终状态

本轮正式工作区仅：

1. `app.json`：Marketing Version 更新为 1.3.0。
2. `docs/REL-02A-KONGDAILY-1.3.0-RELEASE-READINESS.md`：本报告。

其他只读结果／测试库／静态导出保存在 `/tmp`，没有改用户数据库、政策或审批记录。`develop` HEAD、origin/develop、main、origin/main、v1.2.0 均未改写。没有执行 commit、push、merge、tag、EAS Build、ASC 提交或网站部署。

**结论仍为 CONDITIONAL GO：满足构建前披露及编号条件后再构建；满足专项和 TestFlight 条件后再提交审核。等待用户确认下一步。**
