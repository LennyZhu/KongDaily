# KongDaily 1.5.0 隐私政策、资料授权及官网发布准备

2026-12-10（香港时间） · `develop` `86c55c8147c3`，对照正式发布标签 `v1.4.0`（Build 7）。

**最终状态**　香港时间 2026-12-10，双语私隱政策 v1.4 已获批准并在既有生产官网公开。App 共用相同正文。发布证据见下方「最终修正及生产发布」。App Store 送审前仍须核对私有问卷、适用接收方实际留存及签名候选包的 Privacy Report。

## 1.4.0 → 1.5.0 数据流

| 功能 | 实际处理 |
| --- | --- |
| 港鐵巴士 | 随包路线与站点。ETA 直接向 `rt.data.gov.hk/v1/transport/mtr/bus/getSchedule` 发 POST，JSON 只有 `routeName` 与 `language`（`zh`／`en`）；按路线与语言短暂复用内存响应。站牌、方向和走线在本机匹配。请求无 GPS、账户、收藏清单及搜索原文。见 [mtr-bus-eta.ts](../src/mtr-bus-eta.ts)。 |
| 巴士时间表及特殊服务 | 运输署 XML／GTFS 整理为离线资料，App 本机读取走线、服务日和总站时间；没有运行时 GTFS 下载或用户资料传送。见 [bus-timetable.ts](../src/bus-timetable.ts)。 |
| 特别交通消息 | 直接向运输署公开端点 GET 双语 XML，无用户位置、关键词或已读参数。可见前台画面共享请求，约 60 秒刷新，资料有效期 5 分钟，响应仅在内存。附近筛选使用已有参考位置。见 [traffic-news-store.ts](../src/traffic-news-store.ts)、[traffic-news-hooks.ts](../src/traffic-news-hooks.ts)。 |
| 天气及交通提醒已读 | 两类记录独立保存在现有 SQLite 的命名空间行，记录公开消息身份、内容版本及查看时间；读取时修剪超过 30 日等记录，限制数量和体积。天气正文核对继续使用现有香港天文台接口；已读纪录不会随请求传出。见 [alert-read-state.ts](../src/alert-read-state.ts)、[weather-alert-reads.ts](../src/weather-alert-reads.ts)。 |
| 餐厅及 v17 | FEHD 牌照与 CSDI 座标的 17,259 条目录随包按需导入独立 SQLite。文字检索、地图范围、距离和牌照收藏在本机处理。既有 v17 迁移只扩展设施收藏类别；设备无需向 FEHD／CSDI 请求。主动导航把选定餐厅公共座标和步行模式交给 Apple 地图或 Google Maps。见 [restaurants.ts](../src/restaurants.ts)、[database-restaurant-migration.ts](../src/database-restaurant-migration.ts)、[facility-navigation.ts](../src/facility-navigation.ts)。 |
| 定位、地标及开发者收件 | 仍为前台按需定位，参考位置和距离本机处理，MapKit 可按 Apple 政策处理地图和位置。原有线上地标查询仍直接把符合条件的文字作为 `q` 发给地政总署；可能包括地址，未附 GPS。上述直接请求的接收方可能获得 IP 等连线资料，端点留存期限未获证实。营运者仍可收到用户主动发出的支援或私隐电邮及附件；官网托管商独立处理连线资料。见 [nearby-bus-location.ts](../src/nearby-bus-location.ts)、[landsd-location-search.ts](../src/landsd-location-search.ts)。 |

## 官方来源及再利用

DATA.GOV.HK 与 CSDI Portal 条款允许有条件商业及非商业复制、分发。保留政府、相关权利人、供给平台和来源标示，遵守责任与免责条款。CSDI 宣传网站的一般版权声明与本轮使用的 CSDI Portal 开放数据条款各有适用范围。仅复核条款、元数据和既有报告，未重新下载全量资料。 [DATA.GOV.HK 使用条款](https://data.gov.hk/tc/terms-and-conditions) · [CSDI Portal 使用条款](https://p1static.csdi.gov.hk/csdi-webpage/doc/TNC)

| 来源 | 随包及应用内证据 |
| --- | --- |
| 香港铁路有限公司 | 随包路线及站点日期 2026-09-28。资料来源列明港铁及平台、官方链接和不构成认可；ETA 区分首站开出与计划预报。技术 PDF 仅供开发核验。 [官方 ETA 数据集](https://data.gov.hk/tc-data/dataset/mtr-mtr_bus-mtr-bus-eta-data) · [FB-08 证据](PHASE-FB-08-MTR-BUS-INTEGRATION.md) |
| 运输署 XML／GTFS | 快照日期 2026-12-04。资料来源及时间表列署名、更新日和总站开出语义，提醒实际服务以营办商安排为准。随包为重整后的时间表和分类。 [XML](https://data.gov.hk/tc-data/dataset/hk-td-tis_14-routes-fares-xml) · [GTFS](https://data.gov.hk/tc-data/dataset/hk-td-tis_11-pt-headway-en) · [FB-12 证据](PHASE-FB-12-BUS-SERVICE-TIMETABLE.md) |
| 运输署特别交通消息 | 资料来源及消息页保留运输署、政府、官方链接及更新时间，以官方事件状态为准。运行时短时缓存官方消息；规范文件未随包。 [官方数据集](https://data.gov.hk/tc-data/dataset/hk-td-tis_19-special-traffic-news-v2) · [FB-13 证据](PHASE-FB-13-SPECIAL-TRAFFIC-NEWS.md) |
| FEHD 牌照及 CSDI 空间资料 | 名录 2026-12-08，空间修订 2026-12-07。App 资料来源及详情折叠说明保留 FEHD／CSDI、数据日期、来源链接及非实时营业说明。缺乏可靠座标的 46 条记录只用于文字搜索及详情。 [牌照数据](https://data.gov.hk/tc-data/dataset/hk-fehd-fehdlmis-restaurant-licences) · [空间资源](https://data.gov.hk/tc-data/dataset/hk-fehd-fehdlmis-restaurant-licences/resource/94a62bb7-93f7-45af-a399-5936a0e44c33) · [FB-14 证据](PHASE-FB-14-RESTAURANTS.md) |

## App Store 隐私申报与生产配置

香港公开商品页已核实显示「不收集資料」，政策链接为现有 `/privacy/`。该页面只证明已公开标签，私有 App Store Connect 问卷和待发布草稿未读取。Apple 对收集的判定涉及数据传出后，开发者或适用第三方合作方是否仍能在即时服务所需时间以外存取。 [香港商品页](https://apps.apple.com/hk/app/kongdaily-hong-kong-transit/id6837312302) · [Apple 隐私标签](https://developer.apple.com/app-store/app-privacy-details/) · [App Store Connect 字段](https://developer.apple.com/help/app-store-connect/reference/app-information/app-privacy/)

| 申报项目 | 本轮结论及人工确认 |
| --- | --- |
| 标签及新增数据类型 | 源码未见 1.5.0 新增开发者收集类型。离线目录、餐厅查询／收藏及本机已读无新增标签项。直接 ETA／消息请求及既有地标请求须核对接收方角色、IP／请求字段是否留存和用途。若适用接收方保留地标原文，评估 **Search History／App Functionality**；保留 IP 或请求事件则按实际用途映射位置、互动或诊断等类别。用户主动支援电邮按收件、用途及 Apple 可选披露条件复核。完成问卷对照前，不能签结现有标签一定无需改动。 |
| 身份关联及追踪 | 没有发现新增账户、装置识别符、广告、分析、崩溃上报或跨服务追踪接线，也没有新增推送或后台定位。若证实某项数据留存，按接收方实际关联方式确定 linked，并单独核实 tracking。 |
| Privacy Manifest／Required Reason API | 功能改动未发现新调用类别，未改清单。已安装的 Maps SDK 清单仍声明未关联、非追踪的 Precise Location（App Functionality）及 File Timestamp（C617.1）。Expo FileSystem 源清单含 File Timestamp 和 Disk Space 理由；历史归档曾缺该资源清单。本轮未构建成品，须用实际 Xcode Archive 的 Generate Privacy Report、所含 SDK 清单及 Apple 通知核对，确认 MapKit／SDK 实际位置接收与适用理由，按证据决定是否补正。 [历史归档证据](REL-03D1-APP-PRIVACY-GATE-C.md) · [Apple SDK 要求](https://developer.apple.com/support/third-party-SDK-requirements/) · [Required Reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api) |

对照发布基线，`package.json`、锁文件、`app.json`、`eas.json` 及 `vercel.json` 无变化。核对 Expo 58.1.1、React Native 0.88.1、Expo Location 58.0.24、Expo SQLite 58.0.18 与 react-native-maps 1.29.11，生产配置仅 iOS、ATS 禁任意加载、无后台定位及推送配置。Vercel 本地绑定仍是 `homeypaw/kongdaily-site`，Git 自动部署关闭。未读取 EAS 远程变量或修改 App Store Connect。

## 政策及官网审阅阶段记录

- App 和官网共用 [compliance.json](../content/compliance.json)。繁中香港与英文增补离线资料、两类已读、直接官方请求和餐厅导航，保留运营者、邮箱、12 个月支援邮件保留规则和用户权利。未改现有 URL、样式及非隐私正文。
- 本地审阅版保留 `/privacy/`、`/en/privacy/`，带审阅标记和 `noindex`。匿名读取两条生产 URL，均仍是已公开 v1.3，日期 2026-12-04。草稿的政策版本、更新及生效字段留空，保留首次公开日期 2026-11-20；2026-12-10 只标为审阅日期。
- 两个定向 CJS 文件共 **6/6** 通过，覆盖 App 与官网两语逐段一致、资料来源和批准门禁。TypeScript、`git diff --check` 及本地网站审阅输出通过。生产 `--check-release` 如预期拦截未批准草稿。

**审阅阶段拟定的发布步骤**

1. 用户审批双语正文，确认实际香港公开日和新政策版本。在共享内容记录版本、状态与日期，并更新 `website/release.json` 中本次审批依据及 `approvedPolicyVersion`，保留历史和现有生产域名。
2. 对同一候选运行 `node website/build.cjs --check-release`、`node website/build.cjs --release` 和 `node website/build.cjs --check-output website/dist/release`。确认指向现有 Vercel 项目后，再按授权执行生产部署。
3. 部署后记录香港实际公开日期，运行 `node website/build.cjs --check-live`，匿名复核两语隐私页、生效及更新日期和政策链接。若跨日，先校正并复核网页，再使用同一共享正文准备 App 候选。 [现有官网发布流程](../website/README.md)

## 最终修正及生产发布

用户于 2026-12-10（香港时间）批准繁中香港及英文正文的最终修正、独立的私隱政策 v1.4，以及在现有项目正式发布。共享正文补充前台定位用途涉及餐厅、港鐵巴士和电车，说明附近交通消息复用已有参考位置。统一所有支持置顶的公共交通最多四个首页名额及本机排序规则。两类已读纪录在读取时清理过期及超限资料。餐厅名称和地址在本机搜索，用户主动使用的在线地标查询才向地政总署发送合资格文字。旧版本措辞已按当前行为整理，新增功能披露明确适用于 App 1.5.0 及之后的相应功能。营运者、联系方式、支援电邮保留规则及用户权利保持原文。

`content/compliance.json` 的政策版本为 `1.4`，生效及更新日期均为 **2026-12-10**，首次公开日期保留 **2026-11-20**。两语正文和版本资料由 App 与官网共用。 `website/release.json` 已记录本次正式批准及对应政策版本，并保留 v1.3 批准依据。

| 生产证据 | 实际记录 |
| --- | --- |
| Vercel 项目 | `homeypaw/kongdaily-site` · `prj_yDBRUuUSfMvkDr6qwLGt55lU352D` |
| Deployment ID | `dpl_Dui6vxmFSDzpSqhxUtfMyiQzV6nB` |
| 生产别名 | [kongdaily-site.vercel.app](https://kongdaily-site.vercel.app) |
| 部署地址 | [kongdaily-site-ejxqsdeok-homeypaw.vercel.app](https://kongdaily-site-ejxqsdeok-homeypaw.vercel.app) · [Vercel 部署详情](https://vercel.com/homeypaw/kongdaily-site/Dui6vxmFSDzpSqhxUtfMyiQzV6nB) |
| 实际公开时间 | **2026-12-10 18:30:07.424 HKT**，Vercel `aliasAssignedAt`。部署状态 `READY`、`production`，`aliasError=null`。 |
| 公网核对 | **2026-12-10 18:30:35 HKT** 完成匿名 `--check-live`，两条政策 URL 均为 HTTP 200，版本、日期、全文及 `lenny996@163.com` 与批准输出一致。 [繁中香港](https://kongdaily-site.vercel.app/privacy/) · [English](https://kongdaily-site.vercel.app/en/privacy/) |

双语定向 CJS **6/6**、TypeScript、`git diff --check`、生产前置检查及 16 个静态输出文件核对均通过。匿名公网检查亦覆盖现有路由、重定向、支援页面、署名及图片。未修改 App 营销版本或 App Store Connect。私隱政策 v1.4 的批准不等同于 App Store 私隱标签获最终批准。
