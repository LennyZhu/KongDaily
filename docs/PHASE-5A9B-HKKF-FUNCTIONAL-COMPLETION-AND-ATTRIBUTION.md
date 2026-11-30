# Phase 5A9-B2/B3 — 港九小轮预览完善与来源准备

2026-11-30，香港。**开发预览交付，生产继续 NO-GO；不代表已取得书面授权或公开再分发批准。**

基线 `develop` / 本地 `origin/develop` 为 `605b5d4`，开工只有未提交的 5A9-A 报告；已完整保留。SQLite v13、首页四名额、300 米默认值、收藏及电车门禁未修改。Phase 5A6 特殊路线／总站人工验收仍为 PENDING。

## 审计问题处理矩阵

| 5A9-A 项目 | 本轮结果 |
| --- | --- |
| All 遗漏渡轮 | 已修复，仅原开发预览有效时加入 |
| 详情无 ETA UI | 已增加独立船舶抵达区域，保留计划开航表 |
| 详情取消信号未传递 | 时刻表及 ETA 回调均传递 Hook 的 AbortSignal |
| 署名不完整 | 详情、抵达区域、展开码头及中央资料来源增加双语说明；中央 HKKF 条目仅预览可见 |
| 索引无可重复生成工具 | 新增离线生成及校验脚本、15 份官方原始资源、逐源 SHA-256 和生成产物 |
| 全域独立码头实体结果 | 保持原设计：码头名匹配相关航线；专用渡轮分类提供实体码头查询与展开，不新增页面 |
| §13、商用、缓存与离线分发适用关系 | **未解决，由用户独立确认；生产门禁不变** |

## 修改文件

- `src/app/bus/nearby.tsx`：候选聚合、距离类型及稳定统一排序。
- `src/app/ferry/[id].tsx`：独立 VesselArrivals、手动刷新、时间及来源、取消信号。
- `src/components/hkkf-nearby-rows.tsx`：展开码头来源及预览授权状态。
- `src/compliance-credits.ts`、`src/i18n.ts`：双语署名、参考声明与 ETA 状态。
- `src/nearby-hkkf.ts`、`assets/data/hkkf-preview.json`：使用可追溯的预览索引，取代内嵌坐标常量。
- `scripts/build-hkkf-preview.cjs`、`scripts/fixtures/hkkf-source/`（15 个 `.body` 文件）：确定性转换及校验。原有 `hkkf-api.json` 不变。
- `scripts/test-hkkf-preview-build.cjs`、`scripts/test-nearby-bus-location.cjs`：生成一致性、搜索、聚合、ETA UI 及现有请求断言调整。
- 本报告。未修改或删除 `docs/PHASE-5A9A-HKKF-PRODUCTION-READINESS-AUDIT.md`。

## 附近聚合

`ferryRows` 复用既有离线 `nearbyHkkfRows`，专用分类及 All 使用同一个有效位置和半径。All 的路线模式合并出发航向，站点模式合并实体码头；只纳入确有范围内出发码头的方向。合并后统一按未取整的真实距离及稳定业务 ID 排序，再交给既有 FlatList，无交通类别优先级、独立截断或固定名额。

覆盖 300／500／1000／2000 米，默认仍为 300 米。GPS、手动地标及返回状态沿用现有流程。附近不请求 ETA、码头 API 或整张时间表；单项远程 Provider 失败不会阻止离线渡轮候选。生产 `ferryNearby` 为 undefined，All 不会包含渡轮。

## 时间语义与详情

官方依据：[API 规范](https://www.hkkfeta.com/datagovhk/HKKF_ETA_API_Specification.pdf)、[数据字典](https://www.hkkfeta.com/datagovhk/HKKF_ETA_Data_Dictionary.pdf)、[正式开放数据集](https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data)。沿用 5A9-A 核实的字段契约，不重新猜方向。

- `ETA` 为带时区的船舶预计抵达；目的码头由已核定的 route_id＋direction 映射，API 行本身没有独立 pier_id。
- `date`＋`session_time` 是官方班次上下文，不作为新生成的预计开航或可登船时间；`generated_timestamp` 为响应来源生成时间。
- CSV 中时分为 **计划开航**，现有服务日、日型、尾班及跨日规则完全保留。未实现“预计开航”，不以预计抵达代替。

详情新增「船舶預計抵達 / Estimated vessel arrival」区域，明确显示抵达码头、完整香港日期时间及来源生成时间，并说明不等于登船／开航。计划开航使用独立标题与卡片，在 ETA 不可用时仍可查阅。

复用 `ferryEtaView`、`createHkkfClient` 和 `useNextTrainReading`：每方向缓存／最短请求间隔 60 秒、120 秒时效、8 秒连接及正文总超时、同路径请求合并、单观察者取消、429 至少 60 秒及 Retry-After 退避、403 停用实例。刷新按钮在忙碌或 retryAt 之前禁用；后台／失焦沿用既有 Hook 停刷，不新增轮询框架。

加载、空、过期、网络／HTTP／不可用、超时、限流分别保留准确提示；失败不解释成没有航班，空预报不解释成停航。没有逐班停航接口，不推测停驶。切换方向重新按精确资源键读取，不用另一方向预报补缺。时间保留完整香港日期，跨日不会只有无日期的 HH:mm。

## 最新时间表与搜索

原始来源样本取自 5A9-A 当日 11:50–11:51 HKT 官方 API。**本轮于 2026-11-30 12:10:31 HKT 再完成八个方向 CSV 的只读复核，八份均与保存的原始字节一致**，没有班次差异或补造数据。最新临时文件在 `/tmp/kongdaily-5a9b-latest/`。

四线、六码头、八方向和 324 条计划记录不变。CSV 起讫列的既有冲突仍使用已核定的方向映射处理，不交换文字猜方向。工作日、星期六限定、周日／公众假期、选开、首尾班、跨午夜、未知日历及无适用表沿用既有测试和安全限制。

`hkkfSearchText` 继续使用 Phase 5A7 的离线 OpenCC 标准化；新增生成检查验证榕树湾／榕樹灣、索罟湾／索罟灣、中环／中環、喜灵洲／喜靈洲、混合、坪洲与英文。原始名称与 ID 不改。**南丫岛没有现有官方名称或已核实别名依据，本轮不新增该别名匹配**。全域码头名仍返回相关航线；实体码头查询在专用分类。查询不受附近半径限制，且不标为附近距离。

## 来源、生成及授权

运行（使用项目支持的 Node）：

```sh
node scripts/build-hkkf-preview.cjs
node scripts/build-hkkf-preview.cjs --check
```

第一条从保存的原始资源重建预览 JSON；第二条不写文件，校验产物与当前原始资源／生成器一致。均不联网。更新资料时从同一官方 opendata URL 保存原始响应，核对变化、更新明确的采集版本及覆盖断言后再生成；数量变化会失败，不能通过丢弃记录凑齐 324。

校验真实 JSON／CSV 解析器、路线／码头引用、八个稳定方向唯一性、香港经纬度范围、班次时间格式及日型／条件／跨日规则，保留每个原始 URL 和 SHA-256。产物含提供者、采集日、版本、数据集、政府／营办商条款链接及明确的 UNRESOLVED 授权状态。测试原有备注样本经过缩减；本轮保存的是官方 CSV 原始正文，不是官网 HTML 抓取。

双语来源文字承认港九小轮的数据知识产权，注明香港政府开放数据平台 DATA.GOV.HK、官方链接及参考性质；声明 KongDaily 为独立产品，不暗示合作／官方背书，不使用营办商 Logo。开发预览说明明确商业、缓存及离线分发的适用关系未解决，未声称取得书面授权。

政府条款提供附条件的再利用依据；§13 与开放 API 的关系、商用／离线转换分发、允许缓存及客户端配额仍按 5A9-A 的问题清单等待用户取得答复。[政府条款](https://data.gov.hk/en/terms-and-conditions) · [营办商条款](https://hkkf.com.hk/en/hkkf-digital-services-terms-and-privacy-policy/)

## 自动验证与正式产物

- TypeScript：PASS。
- 完整 CJS：**218/218 PASS**；新增预览 All 双语／四档候选一致性与距离排序、单巴士 Provider 失败、独立 ETA 区域、429／500 不影响计划表、离线重建与搜索验证。
- 既有数据层继续覆盖无数据／过期、网络／连接及正文超时、取消及恢复、请求合并、429 退避、方向错配、日型及跨午夜。其余四交通、收藏、v13、四名额、刷新与门禁测试通过。
- `node scripts/build-hkkf-preview.cjs --check`：PASS；可重复产物与逐源哈希一致。
- 生产 Metro/Hermes 导出：PASS。主动设置 `EXPO_PUBLIC_HKKF_PREVIEW=1` 且 `NODE_ENV=production EXPO_NO_DOTENV=1`，导出到 `/tmp/kongdaily-5a9b-production`。
- 字节码检查：Provider 仍为 `LoadConstFalse`，客户端未启用；未发现新快照版本 `hkkf-preview-2026-11-30`、`hkkfNearbyPiers`、采样生成时间或喜靈洲特征坐标。**六点新快照及测试 CSV 没有进入该生产产物**。
- 基础 Adapter、路线／方向映射常量、名称、端点及翻译文字仍可在生产代码中存在；不宣称整个渡轮代码或所有基础事实已被移除。授权后仍需评估这一分发范围，不能以 UI 关闭替代数据审查。
- `git diff --check`：PASS；新文件另作空白检查。

测试日志 `/tmp/5a9b-tests.log`、`/tmp/5a9b-type.log`、`/tmp/5a9b-export.log`；字节码 `/tmp/5a9b-bytecode.txt`。静态导出不是签名 IPA 验证。未启动模拟器／真机，不能把自动化通过当作实际字体、VoiceOver 或网络体验 PASS。

## iPhone 开发预览人工验收

1. 现有开发 App 连接 `EXPO_PUBLIC_HKKF_PREVIEW=1 npm start -- --clear`。普通启动及生产构建仍不可开放；无需 EAS Build。
2. 选手动地标中环或使用 GPS。All 路线／站点分别与专用 Ferry 路线／码头比较，核对 300、500、1000、2000 米及距离排序，无人为类别置顶。
3. 全域与渡轮分类用上述简繁、混合及英文名称查询；清空、切换分类、展开码头、进入详情后返回，检查范围、地标和方向保留。
4. 核对四航线八方向、中環4號／6號西泊位及坪洲／喜靈洲。抵达预报与计划开航分区，日期、目的港和来源时间清楚，不将 ETA 当可登船时间。
5. 手动刷新、快速切换方向、离开／后台再返回，检查无串方向或无限 Loading。断网／恢复时计划表与 ETA 独立，空、旧或错误不宣称停航。
6. 检查日型、选开、尾班及跨午夜标记；喜靈洲通行限制和营办商备注仍可阅读。
7. 繁中、英文、大字号与 VoiceOver 检查长路线、来源说明、刷新状态及至少 44 pt 点击区域。核对展开码头、详情及中央资料来源的预览授权声明。
8. 关闭预览：All、全域搜索及直接渡轮链接均不可获取预览结果；电车继续隐藏，其余四交通及首页保持原样。

生产开放仍须：用户完成授权／条款确认与数据分发审查、批准生产启用方案，并通过设备与发布回归。本轮不修改生产门禁、不新增渡轮收藏或首页卡片，不修改数据库、版本或 EAS，不执行 commit／push／merge。等待用户人工验收。
