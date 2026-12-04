# KongDaily 1.4.0 · REL-01 官网、隐私政策与发布资料

**REL-01-APPROVE 官网发布结论 · PASS。** 用户已批准双语政策 v1.3，现已部署并通过正式域名公网核验。App 与官网共用已批准政策。生产构建及提审的其余真机门禁继续保留。此前 REL-01／FINAL 的草案准备过程在本文保留作历史记录，第 14 节为最新发布状态。本文按香港日期 2026-12-04 记录准备工作。

## 1. Git 与发布基线

开始时 `develop` 工作区干净，本地 `HEAD` 与已记录的 `origin/develop` 同为 `4dc4833a1ff86c485f162e019b588e1edc21454e`，两者领先和落后均为零。该提交包含 UI-02-FIX1。公开版本为 1.3.0，Build 6 由用户确认。此前提交的 `v1.3.0` 指向 `52525a2`。本轮保留 Marketing Version 1.3.0 及现有构建编号配置，目标 1.4.0 留待 REL-02。

验证环境使用 Node 22.13.0，项目依赖为 Expo 58.1.1、React Native 0.88.1、React 19.3.0，数据库为 SQLite v15。既有 230 项定向和 480 项 Yoga 布局结果来自 UI-02-FIX1。用户已完成全 App 繁中和英文视觉检查并在 App Store Connect 填写双语 ASO 和商店资料。公开商店页面仍列 1.3.0。[香港 App Store 产品页](https://apps.apple.com/hk/app/kongdaily/id6837312302)

## 2. 官网双语产品介绍

保留原网站模板、品牌、下载链接和 1.3.0 上架状态。两种语言在相同位置加入 **1.4.0 即將推出 / Coming soon**，介绍六种交通查询、港九小轮指定航线、支持站牌的电车预报与收藏、电车首页置顶、四个共享名额、铁路双班预报、轻铁单卡和双卡图示、全域搜索历史、分区气温、顶部紫外线指数及两个附近入口的体验改进。编组以营办商有提供为条件。官网文案没有定位速度、缓存命中率或实时准确率承诺。

## 3. 隐私政策变更对照

草案版本为 **v1.3**，用户确认 v1.3 生效及最后修订日期均为 **2026-12-04**（香港时间）。`originalEffectiveOn` 另保留最早政策日期 2026-11-20，用于历史追溯及校验原网站首次公开记录。`status: draft` 显式保留正文待批准状态。实际公开时间在部署后核实，日期跨日时按实际情况同步 App 与官网。现有 v1.2 批准记录继续作为历史依据。App 内 Settings → Privacy Policy 与双语官网从同一份 `content/compliance.json` 及共用解析模块读取政策正文。静态验证对照两种语言的逐段文本、现有运营者身份、支援邮箱、12 个月支援邮件保存规则与用户权利。

| 政策章节 | 繁中与英文同步修订 |
| --- | --- |
| 本机储存与搜寻 | 新增前台定位复用、短期附近交通结果、装置本地电车收藏和四项共享置顶，以及最多 30 条全域搜索记录和最近使用时间。区分本地历史与在线查询。 |
| 线上查询与外部服务 | 新增电车静态资料来源、营办商端点域名、站牌和方向、前台自动更新及短暂内存缓存。新增天文台 UV 和分区气温公开资料请求，并说明这些请求不包含装置位置。原有网络 IP 与服务商各自处理日志的说明继续适用。 |
| 保存与删除 | 明确全域搜索历史可长按删除单笔或全部清除，以及最多 30 条的淘汰和移除 App 数据的影响。保留 iOS 备份、卸载和删除的原有区别。 |

## 4. 代码核对与实际数据流

| 项目 | 代码事实与边界 |
| --- | --- |
| 电车实时预报 | `src/tram-eta-client.ts`、`src/tram-eta-hooks.ts`、`src/tram-eta.ts` 及首页刷新协调器。设备以 HTTPS 直接 GET `https://api.hktramways.com/api/v1/tram-eta/{loc_code}/{direction}`，使用 `credentials: 'omit'`。路径含营办商站牌编号及方向，可反映所查询的站牌。请求不附 GPS、账户标识符或收藏清单。营办商可收到 IP 等网络元数据，留存未知。 |
| 电车刷新和缓存 | 仅在可用映射的可见详情、所选上车站或首页置顶查询。前台周期 60 秒，新鲜复用 20 秒，有效期上限 90 秒，超时 12 秒，最多 64 个键。内存 Map 按站牌／方向去重，陈旧项目在读取或淘汰时处理，进程结束不保留。离开详情、切后台或离开有效首页订阅时停止相应刷新。同进程返回仍可能使用缓存。 |
| 全域搜索 | `src/search-history-hooks.ts`、`src/search-history.ts`、`src/app/search.tsx`。Expo SQLite KV 独立本地库 `global-search-history.db`，存实际关键词及最近使用时间。使用已有搜索规范去重，保留实际输入显示，按近期排序，用户可单笔删除或清空。键盘提交、点击有效结果或历史标签才记录。历史库没有上传路径。 |
| 搜索连线例外 | `src/app/search.tsx` 调用已有小巴查询钩子，合格路线编号的在线查询发送编号和地区。目录刷新可另发获取公共目录或时间表的请求。附近地点搜索将合格输入通过 HTTPS 送往地政总署 Location Search，可能含输入的地址，未附设备 GPS。简繁转换和普通本地匹配在设备执行。第三方查询与网络日志留存以其安排为准。 |
| 附近定位与查询缓存 | `src/nearby-bus-location.ts` 在使用共享内存位置或 iOS 系统近期位置前核对前台权限及服务状态。可靠近期位置阈值为 10 秒及水平精度不超过 50 米。已有约略位置分支。 `src/nearby-transit-results.ts` 将附近交通快照留在进程内，历史结果重用上限 5 分钟，重用仍受身份及权限保护。 App 没有新增后台定位或持久化位置历史。 `src/nearby-location-diagnostics.ts` 的诊断仅在 `__DEV__` 开启，本轮未加入分析 SDK。Apple MapKit 和外部地图分别按服务商行为处理。 |
| 天文台数据 | `src/weather-data.ts`、`src/weather-uv.ts`、`src/weather-regional.ts`。天文台固定 URL 公开 CSV 分别提供最近 15 分钟平均 UV 和最近一分钟平均气温观测。无需装置坐标、用户标识或站点选择参数。请求合并，解析及核验后存储至既有 `weather_cache` 并按时效更新。一般天气 API 原有请求包含资料类型和语言。 |
| 轻铁编组 | `src/light-rail-realtime.ts` 从既有轻铁预报响应读取每班 `train_length`。该字段与原 ETA 同批处理。应用没有为车厢数量新增网络请求、额外设备数据或存储用途。[港铁轻铁实时列车资料](https://data.gov.hk/en-data/dataset/mtr-lrnt_data-light-rail-nexttrain-data)，[港铁数据字典](https://opendata.mtr.com.hk/doc/LR_Next_Train_DataDictionary_v1.0.pdf)，[API 规范](https://opendata.mtr.com.hk/doc/LR_Next_Train_API_Spec_v1.1.pdf) |

## 5. App 内资料来源及公网链接

Settings → Data Sources & Credits 现补齐香港电车集中署名，并沿用电车详情的静态数据来源与 ETA 参考说明。增加天文台两项观测数据的具名链接。轻铁预报原有港铁署名和参考声明保留，链接用已核实的官方数据集页。各存一项来源记录。政府数据与营办商服务分列。港九小轮既有署名保持。 [运输署路线及收费 XML](https://data.gov.hk/en-data/dataset/hk-td-tis_14-routes-fares-xml)，[香港电车官方班次与车费](https://www.hktramways.com/en/schedules-fares/)，[天文台紫外线数据](https://data.gov.hk/en-data/dataset/hk-hko-rss-latest-fifteen-minute-mean-uv-index)，[天文台分区气温数据](https://data.gov.hk/en-data/dataset/hk-hko-rss-latest-one-minute-mean-air-temp)

已保留用户在 6A5-FIX1 对实时接口的上线决定。适用的第三方实时再展示、缓存和分发条件仍未完全确认，未取得营办商书面授权。本轮仅复核已有决定和来源，没有向营办商发送查询。来源页能访问仅证明所链接资料可查阅。[6A5 生产准备记录](PHASE-6A5-HK-TRAMWAYS-PRODUCTION-READINESS.md)

## 6. App Privacy 申报建议

Apple 要求把 App 和第三方合作方的数据收集纳入评估。其收集定义关注离开设备后可被访问的时间是否超过实时处理请求所需。网络传输本身与数据是否被留存应分别确认。[Apple App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/)

| 数据或配置 | 相对 1.3.0 的建议 |
| --- | --- |
| 精确及约略位置 | FB-03／FB-04 的复用和距离排序属于设备处理。前台权限及可选精确位置用途保持原状。请将现有 ASC 位置条目与签名档案隐私报告及实际 MapKit 使用核对。源码审查中 `react-native-maps` iOS manifest 明示 Precise Location、App Functionality、未关联和非追踪，已构建产物是否归入同样范围待确认。若该声明适用于正式产物，应保留或补充对应申报。约略位置按实际外发及留存分别核对。 |
| 搜索历史 | 新增的本地 30 条历史无需单独新增 Search History 收集项。针对线上小巴路线查询和地政总署位置文本，继续核对服务端留存。如果确认存在超过实时处理所需的可访问留存，再按实际内容评估 Search History、位置或用户内容。 |
| 电车、天气与 IP | 新增营办商网络端点及公开天气资料请求。避免凭 app 无后端判定一概无收集。确认适用政策及留存范围后按实际资料类型、目的及是否关联身份填写。若确认可识别的 IP 或请求日志持续留存，按 Apple 分类和实际用途处理。公网资料未确认电车服务端留存，保留该项未知。 |
| 标识符、分析、诊断和追踪 | 源码、依赖清单与本轮数据流没有新增账户、广告标识符、分析 SDK 或生产定位诊断上报。保留支援邮件和外部服务既有披露。签名产物如显示其他 SDK 数据类型，按实际用途核对。 |
| Privacy Manifest 与 Required Reason APIs | 当前项目源配置未新添 `ios.privacyManifests`。现有安装依赖中 11 份可解析 manifest 涉及 File Timestamp、Disk Space、System Boot Time、UserDefaults，含 Expo、React Native 及地图依赖。Google Maps 资源 bundle 在依赖树中有单独声明，实际 iOS 页面走 Apple MapKit，依赖树存在不等同签名产物包含。REL-02 核验实际归档所含 SDK 与 manifest、Required Reason API 理由、Apple 隐私报告和上传验证。发现实际缺项才修正对应声明。[Apple Required Reason APIs](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api) |

`app.json` 保留本地化前台定位用途及禁用 Always 定位；这批代码没有新增权限。ASC 现有问卷未读取或修改。上线前由账户持有人比较已填内容与上述差异。

## 7. English App Review Notes

```text
KongDaily is an independent Hong Kong transport and city information app. No account or sign-in is required.

From Home, tap Transport Search to browse routes or stops for bus, MTR, Light Rail, green minibus, tram and selected Hong Kong & Kowloon Ferry services. Choose Tram and search for Chai Wan Road. Open the westbound stop (stop code 02W) to check the live predictions when the operator has data. The timetable for a ferry shows scheduled departures separately from estimated vessel arrivals.

To test Nearby Transport from outside Hong Kong, open Home > Transport Search, tap Choose a landmark and select Times Square, Causeway Bay. You can then switch between All and Tram, and between route and stop results. Location permission is optional for this test. If granted, KongDaily uses it in the foreground to find nearby stops and facilities, calculate straight-line distances and show your position on the facilities map. You can also choose a place on the Nearby facilities tab.

Use the bookmark button on a supported transport detail page to save the service. Open Saved to manage favourites and Home pins, or use Add frequent transport on Home when a slot is available. Up to four pins are shared across transport modes. Pull down on Home to refresh the pinned information. A Light Rail card displays a one-car or two-car icon for a prediction when the operator supplies that train formation.

For recent searches, tap the Home search field, enter a search term and submit it with the keyboard or open a matching result. Reopen search with an empty search field to see Recent Searches. Open the weather capsule on Home and tap View weather stations under Regional Temperatures. The observations card also shows the UV Index when an observation is available.

Live predictions depend on operator data and actual Hong Kong service conditions. Some stops or times may have no predictions. Sources are listed under Settings > Data Sources & Credits.
```

## 8. 修改文件

| 文件 | 变更 |
| --- | --- |
| `content/compliance.json` | 官网双语预告与共享私隐政策 v1.3 草案 |
| `src/compliance-credits.ts` | 电车、天文台和轻铁官方来源 |
| `website/build.cjs` | 正式生成时校验批准版本与共享政策版本一致 |
| `scripts/test-compliance.cjs` | 校验实际 App／网站渲染、资料来源及发布门禁 |
| `scripts/test-release-1.3.0-copy.cjs` | 保留 v1.2 历史批准和 1.3.0 商店资料验证，覆盖 1.4.0 双语预告及草案 |
| `docs/KongDaily_Development_Roadmap_2026-11-17_v2.md` | 记录 ASO、UI 完成及 REL 顺序 |
| `content/compliance-policy.js` | 显式草案状态与原始政策日期校验 |
| `src/components/saved-bus-ui.tsx` | 关键巴士备注解除两行限制 |
| `src/app/tram/[kind].tsx` | 关闭状态优先的 VoiceOver 标签 |
| `scripts/test-home-transit-compact.cjs` | 双语长备注实际渲染回归 |
| `scripts/test-nearby-bus-location.cjs` | 双语关闭与正常停靠标签回归 |
| `docs/PHASE-FB-04-NEARBY-TRANSIT-PERFORMANCE.md` | 用户 6/6 真机验收及 P0 关闭 |
| 本报告 | 数据流、审核备注、验证及发布风险 |

## 9. 自动化验证

### 官网构建及发布校验

- `node website/build.cjs` PASS，生成 16 个本地审阅文件，两种语言均含 1.3.0 上架状态及 1.4.0 预告。
- `node website/build.cjs --check-release` 及 `--release` 如预期拒绝当前草案，原因是政策正文为 draft、批准版本仍为 v1.2。正式模板、可分发文件和阻断路径由临时批准 fixture 验证。
- 两个 App Store 下载链接均解析到同一个 KongDaily 产品页。公网资料来源检查覆盖第 5 节所列链接、港铁数据字典和 API 规范。浏览工具本轮无法读取线上双语私隐页，正式发布后的公网一致性保留为待验证项。

### 双语政策、文案及资料来源测试

- `node --test scripts/test-compliance.cjs scripts/test-release-1.3.0-copy.cjs` **6/6 PASS**。覆盖 App/官网双语实际渲染逐段对照、草案状态、确认日期和审批门禁、旧版 v1.2 记录、已批准 1.3.0 ASO 及双语产品文案。数据来源检查确认电车 XML、营办商、UV、分区气温及轻铁条目。

- 最终巴士／电车页面及政策定向回归首轮 **192/192 PASS**，新增日期与草案发布渲染用例后纳入完整回归。静态 UI 检查返回零项。既有 Yoga 480/480 是前一阶段基线，本轮未重新运行。

### TypeScript

- `npm run typecheck` **PASS**。

### 完整 CJS 回归

- `node --test scripts/test-*.cjs` **461/461 PASS**，零失败、取消或跳过。Node 的实验性 SQLite 提示来自测试工具链。模拟器、签名 IPA 及 TestFlight 实机均未纳入本轮。

### Git 差异检查

- `git diff --check` **PASS**。

## 10. 官网部署与公开时机

1. 用户已确认 v1.3 生效日及修订日为 2026-12-04，最早政策日期 2026-11-20 另存于历史字段。正文批准后将共享 `publication.status` 改为 `approved`，在 `website/release.json` 同步 `approvedPolicyVersion: "1.3"` 及真实批准依据。保留旧批准记录。部署后核对实际香港日期，跨日时同步调整后重新验证。当前审阅构建禁止索引。
2. 在获授权的发布阶段生成正式网站并复核现有公开 Privacy Policy 与 Support URL、App／官网政策正文及日期。确认正式 App 候选产物离线政策已显示同一版本、无审阅提示。可在 App 公开前发布已批准的政策及预告，首页仍显示 1.3.0 已上架。
3. 1.4.0 实际上架后更新官网发布状态及公开日期。政策正文未变化时沿用 v1.3 的实际修订日期。两种语言同时更新。

## 11. 剩余发布阻塞及专项验收

| 事项 | 当前状态和门禁 |
| --- | --- |
| FB-04 真实 iPhone 附近交通性能 | **用户真实 iPhone 6/6 PASS，P0 已解除。** 覆盖首次进入、立即重入、10／30／60 秒重入及实际移动后更新。未记录具体毫秒耗时，不要求重复六项。 |
| FB-03 真实设备定位 | 待真机室内／室外首进、再次进入、手动定位及地图与列表一致。现有缓存回归不能代表设备耗时。 |
| 巴士重要营运备注 | UI-01 C01 已修复。必要备注自然换行，无备注的正常卡片结构不增加内容。受控长篇中英文营运限制实际渲染回归通过。真机字号及可读性继续专项核对。 |
| 电车关闭状态与 VoiceOver | UI-01 C02 已修复。关闭停靠的标签使用当前关闭及不上车建议，覆盖静态上／下车属性，并纳入受影响总站提示。正常停靠保留上下车限制。当前模型仅 active、temporarily_closed、unknown，暂停／临时停用以现有关闭覆盖保护。实际 VoiceOver、iOS 定位及预报状态播报继续待验（C03）。 |
| 电车现场 ETA 与使用条件 | 实际车辆、不同方向及 WST 计划开出语义对照待验。第三方再展示条件未知的部分保留既有产品决定及风险记录。 |
| 轻铁 761P 等特殊路线和总站、UV 跨日 | 特殊路线及总站方向和到达／开出，夜间无有效 UV 至次日恢复，英文及大字号下的关键内容均待真实设备专项验证。 |
| SDK 58 签名生产构建与原位升级 | 正式 1.3.0 Build 6 → 1.4.0 TestFlight 原位升级待验。核对 SQLite v15 后收藏、旧方向、置顶顺序和设置，检查签名产物的隐私报告及权限。 |
| 政策批准、公网和申报 | v1.3 日期已确认，正文批准待确认，正式政策、公网一致性和 App Privacy 差异需在提审前核实。 |

**下一阶段为 REL-02，先收口政策正文批准和实际公开验证，准备 SDK 58 签名候选。** 其余关键内容及真机升级条件满足后再提交审核。本轮未部署网站、未创建签名构建、未操作 App Store Connect，也未执行 Git 写操作。


## 12. REL-01-FINAL 用户确认与修复

用户于 2026-12-04 确认 FB-04 真实 iPhone 6/6 PASS，正式解除该 P0。政策日期已确认，正文尚未批准，网站未部署。App 与官网继续同源。已确认的两项源码缺陷已在本轮做局部修复，均有实际渲染回归。普通视觉建议继续延后。真实现场预报、FB-03 其余定位专项、轻铁特殊路线、UV 跨日、原生 VoiceOver、大字号、SDK 58 签名产物、TestFlight 升级及 SQLite v15 数据保留仍为待验事项。

当前电车运营覆盖模型只定义 active、temporarily_closed、unknown。临时关闭覆盖中的停靠不再朗读静态可上落车，未引入新状态。正常上下车限制仍按官方 visit 朗读。UI 视觉、请求及收藏逻辑保持原有行为。

## 13. 官网正式部署命令及验证

已核对本地关联项目为 `homeypaw/kongdaily-site`，项目 ID 为 `prj_yDBRUuUSfMvkDr6qwLGt55lU352D`，输出 `website/dist/release`，正式域名 `https://kongdaily-site.vercel.app`。沿用既有固定 CLI 版本。下列命令仅在用户批准正文并完成第 10 节批准元数据同步后执行。当前源文件仍为 draft，会按设计拒绝正式构建。本轮已在临时批准 fixture 中成功生成正式双语政策并逐段核对正文和 2026-12-04 日期，fixture 未修改源批准状态。

```sh
(
set -eu
cd /Users/zhushunli/Desktop/project/KongDaily
export PATH="/Users/zhushunli/.nvm/versions/node/v22.13.0/bin:$PATH"
node website/build.cjs --check-release
node website/build.cjs --release
node website/build.cjs --check-output website/dist/release
node -e 'const p=require("./content/compliance-policy").getPolicyPublication(); const d=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Hong_Kong",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()); if(!p||p.effectiveOn!==d||p.updatedOn!==d) process.exit(1); console.log("Hong Kong policy publication date",d);'
npx --yes vercel@65.14.0 project inspect kongdaily-site --scope homeypaw
npx --yes vercel@65.14.0 deploy --prod --project prj_yDBRUuUSfMvkDr6qwLGt55lU352D --scope homeypaw
)
```

核对项目检查输出与上述关联相符后再继续。部署完成后记录首次公开本次版本的香港时间、Deployment ID、状态 Ready 及域名 alias。运行以下公网精确内容核验。

```sh
cd /Users/zhushunli/Desktop/project/KongDaily
node website/build.cjs --check-live
```

以退出登录的浏览器访问 `/`、`/en/`、`/privacy/`、`/en/privacy/`、`/support/`、`/en/support/`。确认政策 v1.3、生效及修订日 2026-12-04、无草案提示、两种语言全文与 App 一致，首页仍为 1.3.0 已上架和 1.4.0 Coming soon，下载链接、官方来源和联系邮箱正常。脚本检查内容相等，首次公开日期另以部署记录核实。若跨香港日期，先同步日期并重新核验，之后再进行 REL-02。


## 14. REL-01-APPROVE 正式批准与公网发布

用户在 REL-01-APPROVE 中明确批准 REL-01-FINAL 双语政策全文、生效及最后修订日 2026-12-04、Asia/Hong_Kong 时区，并授权既有 kongdaily-site 项目 Production 部署。共享 publication.status 已为 approved，approvedPolicyVersion 已为 1.3，旧 v1.2 批准记录另行保留。正文没有修改。App／官网从同一正文与日期生成，正式页面没有草案或待批准提示。

| 发布记录 | 实际结果 |
| --- | --- |
| 项目／团队 | homeypaw/kongdaily-site，prj_yDBRUuUSfMvkDr6qwLGt55lU352D |
| Deployment ID | dpl_CJGAXMvUxfDa2gM2BXDFFc7Aj47N |
| 不可变部署 URL | https://kongdaily-site-b2rc220pe-homeypaw.vercel.app |
| 正式 Production URL | https://kongdaily-site.vercel.app |
| Ready 时间（香港） | 2026-12-04T20:18:27.667+08:00 |
| 公网内容核验完成（香港） | 2026-12-04T20:19:28+08:00 |
| 状态与域名 | READY，target production，alias 指向本部署，无 aliasError |
| 日期 | Ready 及实际公网验证均在香港 2026-12-04，符合政策日期 |

Ready 时间来自 Vercel 元数据，公网内容已由不携带登录凭据的 Node fetch 核对。上述核验时间记录本次检查完成时间，未推断毫秒级首次可访问时刻。Vercel 的 commit metadata 仍指向 HEAD 4dc4833，本次通过 CLI 上传当前工作区源码。公网逐文件内容验证对应本轮源文件。

### 本轮验证

- 正式构建及发布配置检查 PASS，正式输出 allowlist 检查 PASS（16 文件）。
- Vercel Production READY，正式域名 alias 与本次 Deployment ID 对应。
- website/build.cjs --check-live PASS，双语首页、隐私、Support、图片署名、7 张图片、CSS、尾斜杠重定向及指定 404 均通过。
- 正式 HTML 与批准模板逐字核对，双语政策均为 v1.3、生效及修订日 2026-12-04、无审阅提示。Support 邮箱及下载链接与批准产物一致，首页保留 1.3.0 已上架及 1.4.0 Coming soon。未测试邮箱实际收件能力。
- TypeScript PASS，隐私及资料来源回归 6/6 PASS，git diff --check PASS。
- 完整 CJS 461/461 为 REL-01-FINAL 已通过基线，本轮未重跑完整回归。测试中的当前批准状态断言同步为 approved，同时继续验证 draft 不能放行。

### 本轮新增变更及交接

本轮修改 content/compliance.json、website/release.json、scripts/test-release-1.3.0-copy.cjs、本报告和开发路线图。此前未提交文件全部保留，以当前 Git status 清单为准。网站源码正文未发生本轮实质修改，无 App 版本号或 Build Number 变动，无 Git 写操作。用户可手动提交，然后进入 REL-02。FB-04 P0 已关闭，其余真机及签名验收门禁继续按第 11／12 节跟进，政策批准及网站部署条件现已满足。
