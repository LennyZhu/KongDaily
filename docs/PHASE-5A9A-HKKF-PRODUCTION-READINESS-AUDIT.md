# Phase 5A9-A — 港九小轮正式开放前审计

审计日期：2026-11-30（香港）。仅新增本报告；没有解除门禁或修改 App。

**结论：NO-GO（当前状态不能直接开放生产）。** 已确认存在正式开放数据来源及附条件的商业再利用依据，但开放 API 与营办商数码服务条款 §13 的适用关系尚未闭合；当前代码还缺少渡轮「全部」附近聚合、详情 ETA UI 和完整署名。可复用现有实现，在这些条件关闭后重新评估，不需要重建渡轮系统。

本文中：**PASS** 为本轮有证据通过；**FAIL** 为与本次正式开放目标有已确认差距；**UNKNOWN** 为未能确认；**BLOCKED** 为启用依赖外部确认。技术验证通过不代表获得营办商授权。

## 1. 基线与范围

- 开工工作区干净。`develop` HEAD 与本地 `origin/develop` 都为 `605b5d469cc7b3c80235d19f73b259dcf368da03`（5A8）。未 fetch、切换分支或执行 Git 写操作。
- SQLite v13、四项共享置顶、附近交通默认 300 米均保留。
- 已读 [4B0](PHASE-4B0-FERRY-DATA-VALIDATION.md)、[4B1](PHASE-4B1-HKKF-DATA-ADAPTER.md)、[4B2](PHASE-4B2-HKKF-SEARCH-TIMETABLE.md)、[4B3](PHASE-4B3-HKKF-NEARBY.md)，并逐项检查当前数据层、查询 Hook、页面、导航、文案、门禁及测试。
- 本次不包含收藏、首页置顶、售票、其他渡轮公司或电车开放。**Phase 5A6 特殊路线及总站人工验收继续为 PENDING。**

## 2. 当前实现与实际来源

| 内容 | 当前实现、来源及状态 |
| --- | --- |
| Provider | `src/hkkf-preview.ts` 只在 `__DEV__` 且 `EXPO_PUBLIC_HKKF_PREVIEW=1` 时创建客户端；`createHkkfClient()` 本身也默认禁用。**PASS：隔离，非生产启用。** |
| 路线目录 | `hkkf-client.ts` → `https://www.hkkfeta.com/opendata/route`；`hkkf-data.ts` 严格校验四线及官方端点名称。本轮该 URL 返回同域 301 到 `/opendata/route/`，后者 200；正常 fetch 的重定向可沿用，不将 301 当作无路线。 |
| 码头 | `https://www.hkkfeta.com/opendata/pier/{1..6}`；原始字段为 `pier_id`、双语名称、`lat`、`long`。码头独立身份为 `hkkf:pier:<id>`。 |
| 计划开航 | `https://www.hkkfeta.com/opendata/time_table/{1..4}/{inbound\|outbound}`，运行时读取 CSV，**不是随包保存的完整离线时刻表**。 |
| 船舶 ETA | `https://www.hkkfeta.com/opendata/eta/{route_id}/{direction}`；数据层已解析 `ETA`、`generated_timestamp`、`date`、`session_time`。**FAIL：当前详情没有调用 `readEta` 或显示 ETA 区域。** |
| 附近索引 | `src/nearby-hkkf.ts` 内六点常量，注释记录 2026-11-22 官方 Pier API 快照；路线及八方向由 `hkkf-data.ts` 显式映射构造。没有专用离线快照生成脚本或完整机器可读来源清单。 |
| 方向及规则补充 | 4B0 用营办商网页独立时刻表和运输署资料核定方向、跨日尾班、货运／选开标记；这些是人工核实规则，不应宣称全部由开放 API 自动生成。 |
| 测试样本 | `scripts/fixtures/hkkf-api.json`，采集日 2026-11-22，含 API 样本和独立网页时分对照；CSV 自由备注经过缩减。仅测试导入，不能视为完整原始归档或生产离线班次包。 |
| 公假日历 | `src/hong-kong-public-holidays.ts`：1823 官方 2025–2027 年日期；[独立政府资源](https://data.gov.hk/en-data/dataset/hk-dpo-statistic-cal/resource/7ce98bb9-6330-414d-83fa-48aa4f253789)。覆盖外保持 `calendarUnknown`。 |
| 外部链接 | `https://hkkf.com.hk/en/timetables/{slug}/` 只作为用户点击的官方时刻表链接。App 数据读取没有抓取该官网 HTML，没有调用私有 App 接口、Token、售票或票价接口。 |

目录及资源页明确列出上述类别和 HKKF 作为提供者／权利人；规范补足路径参数。因此这些是正式公布的 opendata 接口，并非猜测 URL。[开放数据集](https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data) · [路线资源](https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data/resource/c8537fa8-c998-4cda-8d82-aa5cdae7ef8d) · [码头资源](https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data/resource/0234cef8-df15-455e-a5dd-4e2a2c658361) · [时刻表资源](https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data/resource/c251709c-3a02-49d7-a23a-371e3ca60a09) · [ETA 资源](https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data/resource/b9928b03-573f-49b9-9d1c-28edb5d0439e)

### 官方身份与八方向

| route_id | inbound（出发 → 抵达码头 ID） | outbound | 两日型合计班次数（in / out） |
| --- | --- | --- | --- |
| 1 中環 ↔ 索罟灣 | 5 → 1 | 1 → 5 | 27 / 27 |
| 2 中環 ↔ 榕樹灣 | 3 → 1 | 1 → 3 | 63 / 64 |
| 3 中環 ↔ 坪洲 | 4 → 2 | 2 → 4 | 52 / 51 |
| 4 坪洲 ↔ 喜靈洲 | 6 → 4 | 4 → 6 | 20 / 20 |

码头 ID：1 中環4號、2 中環6號西泊位、3 榕樹灣、4 坪洲、5 索罟灣2號、6 喜靈洲。路线使用 `hkkf:route:<id>`，方向使用路线键加官方方向；不按显示文字或坐标去重。CSV 两方向仍沿用同一组路线级 origin/destination 字段，不能据此推断实际出发港；当前映射处理仍正确。

本轮再次核对运输署的中環6號西泊位、中環4號和索罟灣2號资料，以及营办商坪洲／喜靈洲明确标注的出发港栏位。没有将相邻码头合并，也没有把目的港当作上船码头。[运输署服务资料](https://www.td.gov.hk/en/transport_in_hong_kong/public_transport/ferries/service_details/index.html) · [中環—坪洲](https://hkkf.com.hk/en/timetables/central-to-peng-chau/) · [坪洲—喜靈洲](https://hkkf.com.hk/en/timetables/peng-chau-to-hei-ling-chau/)

## 3. 本轮在线样本与最新数据差异

受控下载窗口为 **2026-11-30 11:50:40–11:51:24 HKT**。成功取得 1 份目录、6 份码头、8 份 CSV、8 份 ETA；另记录路线 URL 的一次同域 301。只读、无认证绕过、无重试轰炸，未主动制造线上 403／429／500。

| 比对项目 | 结果 |
| --- | --- |
| 四路线 `data` | **PASS**：与 4B 固定样本完全一致，忽略自然变化的生成时间 |
| 六码头 `data` 及附近坐标 | **PASS**：名称、ID、坐标与固定样本及当前附近常量完全一致 |
| 八方向 CSV | **PASS**：用当前真实解析器解析，共 324 条；时间、日型、条件标记、跨日偏移与现有样本一致，未出现 `unverified` 条目 |
| CSV 自由备注 | **UNKNOWN（历史全文差异）**：当前响应可解析，但测试样本曾主动缩减备注，八份备注均与样本不同，不能据此宣称今天新改了备注或全文未变化 |
| ETA | 8 个方向均 200／可解析；1 outbound、3 inbound 各 1 条，其余 6 个方向当时为空。**不能把一次空数组解释为停航或该方向永久不支持 ETA** |
| HTTP 限制头 | 样本未提供数值配额、缓存许可或请求间隔承诺；JSON 仍以 `text/html` MIME 返回，已由现有解析器兼容；CSV 为 `text/csv` |

实测 ETA 摘录（不含用于展示的自行补造时间）：

```json
{"route_id":1,"direction":"outbound","date":"2026-11-30","session_time":"11:50:00","ETA":"2026-11-30T12:23:00+08:00"}
{"route_id":3,"direction":"inbound","date":"2026-11-30","session_time":"11:30:00","ETA":"2026-11-30T11:56:00+08:00"}
```

对应响应生成时间为 11:50:42、11:50:43。`session_time` 不是新生成的实时开航预报；`ETA` 保持抵达语义，不能替代乘客的下一班开航。响应没有独立 `pier_id`，内部抵达港来自已核实方向映射。[官方数据字典](https://www.hkkfeta.com/datagovhk/HKKF_ETA_Data_Dictionary.pdf)

原始响应、响应头、29 条下载记录及 SHA-256 清单保存在临时目录 `/tmp/kongdaily-5a9a-audit/`；这是本地审计证据，不是批准分发的数据包。可复核代表哈希：

| 文件 | SHA-256 |
| --- | --- |
| 路线最终 JSON | `669938ddcc52a3dcc1bdf405ffb7e92106d8e27ce9be2c27f61b5a1080707205` |
| 3 inbound CSV | `403283a3fcf8caaf1e3346db426a63ef9a4d3a4c4e6c9f007bedaa4e49477263` |
| API 规范 PDF | `03bc43b793bbf86210333d88f8f233cd6d511fbc44792e587a24b9ee6d244cb4` |
| 字典 PDF | `b8ee928ed19afbb2e9ec25d19345f13b73930a7c39e876ee4c088c77882cf743` |
| 营办商条款 HTML | `1ac31c3d6a1ce7d200749773da4a0dc903007581db75cb0028f6484c7f83a0b5` |
| 政府平台条款 HTML | `c901a8f56c42a4cbcb2502c10d3623309529500e38f5d6c247aab68c6149dde0` |

## 4. 数据使用条款与覆盖矩阵

**已确认的许可依据。** DATA.GOV.HK 条款 v1.2（页面列 2025-05-26 更新）明确允许附条件的商业及非商业下载、复制和分发，包括数字副本，要求清楚标明资料来源、政府与相关机构的知识产权及适当署名，并承担条款所列义务。它是本项目可主张的开放数据依据，不能因另有官网条款就忽略该依据。[政府平台条款](https://data.gov.hk/en/terms-and-conditions)

**仍存的实质歧义。** HKKF 数码服务条款 §1 的适用范围不限于官网和 App；§13 对复制、修改、衍生、分发及公开展示设书面许可要求，§12 保留限制或终止服务的权利。当前页面未明确排除 `hkkfeta.com/opendata`，也未说明与政府数据集许可的优先关系。不能认定政府开放数据已被撤回，亦不能自行宣布 §13 必然不适用；开放前需要有范围明确的答复或正式公开例外条款。[营办商条款](https://hkkf.com.hk/en/hkkf-digital-services-terms-and-privacy-policy/)

API 规范为 v1.2（2022-09），数据字典历史列 v1.3（2026-03，票价示例更新）。全文未找到额外的商用许可、Key 登记、数值配额、缓存时限或离线分发例外。规范列有 422／429／500，不能把“每分钟更新”视为每客户端获准每分钟调用的配额。[API 规范](https://www.hkkfeta.com/datagovhk/HKKF_ETA_API_Specification.pdf) · [字典](https://www.hkkfeta.com/datagovhk/HKKF_ETA_Data_Dictionary.pdf)

| 使用方式 | 已有依据／当前行为 | 生产授权结论 |
| --- | --- | --- |
| 四种官方 opendata 资源 | 正式目录及规范匹配；无私有抓取 | **PASS：来源身份**；不等于所有使用方式均获批 |
| 商业／非商业 App 显示 | 政府条款有明确再利用框架 | **BLOCKED：§13 适用关系未关闭** |
| App Store 安装包内六点索引、名称与方向 | 属数字副本／转换用途；现有预览索引未进入生产依赖图 | **BLOCKED：确认派生及离线分发范围，并补随包出处** |
| 本地解析、格式转换、内存缓存 | JSON／CSV 转类型化记录；静态 15 分钟、ETA 60 秒缓存，无持久化 ETA | **UNKNOWN：营办商附加条件与可接受保留期** |
| 设备直接访问、前台刷新 | 无 Key 的 GET 实测成功；规范未列个人开发者或商业 App 专属准入条件 | **UNKNOWN：登记、身份要求、配额及客户端数量限制** |
| 官网资料 | 仅历史人工规则核对、官方外链及测试时分；无运行时 HTML 抓取 | 不把普通网站内容自动纳入 opendata 授权；**UNKNOWN：人工补充资料再利用边界** |
| Logo／官方合作 | 当前使用通用系统图标，未发现 HKKF Logo 或合作声明 | **PASS：当前实现**；不得加入官方背书文案 |
| 票价／其他公司 | 未请求、未展示 | 本次不启用，不沿用其授权结论 |

### 需要营办商书面确认的问题

1. DATA.GOV.HK 列出的路线、码头、时刻表及 ETA，是否可由独立个人开发者在商业 iOS App 直接读取并展示？这些资源是否豁免 §13 的另行书面许可，或需要怎样的批准？
2. 是否允许把上述资料转换为离线码头／航线索引并随 App Store 安装包分发？是否限制转换、保存期限、备份或版本归档？
3. 静态内存缓存 15 分钟、ETA 缓存／前台请求间隔至少 60 秒是否可接受？是否有每设备、IP、App 总量配额及登记／API Key 要求？
4. 应采用什么版权、政府／门户署名及免责声明？是否认可下节拟稿，是否有必须就近显示的文字？
5. ETA 是否明确为该航向目的港的船舶预计抵达？是否有未公开的方向例外、停航状态或准确的空数组语义？
6. 官网用于核对的西泊位、跨日及特殊班次事实／说明，应否改由指定开放资源提供？

仅列待答问题，未代用户联络或发送邮件。本轮未找到项目内已获书面批准的记录。

## 5. 双语署名与离线产物方案

现有 `hkkfSource.attribution` 只有营办商＋DATA.GOV.HK 简称，详情有目录、营办商时刻表和公假链接。**FAIL：`src/compliance-credits.ts` 中没有完整 HKKF 项，也缺少明确权利归属和统一参考声明。**

拟放入详情“资料来源”及中央资料来源页，待授权条件确认后再实施：

> 資料來源：港九小輪有限公司、香港特別行政區政府開放數據平台 DATA.GOV.HK。港九小輪航線、碼頭、時間表及預報資料的知識產權屬港九小輪有限公司所有。KongDaily 是獨立應用程式，並非港九小輪官方產品，亦不表示雙方有合作或獲其背書。
>
> 計劃開航時間及船舶預計抵達資料僅供參考，兩者並不相同。臨時航班、停航及特別安排，以營辦商最新公告為準。距離為至碼頭參考點的直線距離，並非步行距離。

> Data sources: Hong Kong & Kowloon Ferry Limited and DATA.GOV.HK, the HKSAR Government’s open data portal. Intellectual property rights in the HKKF route, pier, timetable and forecast data belong to Hong Kong & Kowloon Ferry Limited. KongDaily is an independent app, not an official HKKF product, and does not imply a partnership or endorsement.
>
> Scheduled departures and estimated vessel arrivals are different and are provided for reference only. Check the operator’s latest notices for sailing changes, suspensions and special arrangements. Distances are straight-line distances to pier reference points, not walking distances.

链接应包含数据集、四类资源、适用条款、API／字典及营办商公告／时刻表。以上为 KongDaily 拟稿，不冒充营办商指定法律文字。

离线六点及四线可继续小规模打包，无需新增服务器。建议 5A9-B 增加轻量生成／校验工具，为产物保存逐源 URL、采集时刻、上游生成时刻（如有）、SHA-256、生成器版本、记录数、双语权利和许可链接、方向证据。校验失败保留上一已核定版本，不猜测补点。当前源码注释在编译后不构成面向用户的完整来源说明；需在产物元数据与来源页明确保留。

不把 324 条测试班次直接复制到生产离线包；继续按需取得最新 CSV。若未来要离线保存整张时刻表，应另核实授权、版本和有效期。CSV 未提供官方更新时间，UI 只能标“取得／查阅时间”，不能把本地抓取时刻冒称官方更新。

## 6. 技术回归审计

| 项目 | 证据及结论 |
| --- | --- |
| 简繁、混合、英文搜索 | **PASS**：`hkkfSearchText` 已用 5A7 `foldSearchText`；本轮对最新目录验证 `中环`、`榕树湾`、`榕樹湾`、`喜灵洲`、`Central Pier 6` 等，稳定 ID 不变，无网络转换 |
| 专用码头及航线查询 | **PASS（预览）**：独立 ID、双语、全港文字查询无距离伪装；码头卡片展开出发方向，再进入原航线详情，不存在独立码头详情页 |
| 全域搜索覆盖 | **部分覆盖**：现有注册表只返回 `ferry_route`；输入码头名能找到相关航线，但“交通车站”组没有独立 `ferry_pier` 结果。若正式目标含码头实体全域搜索，须补最小适配及导航，不应宣传为已具备 |
| 四档距离 | **PASS**：共享 `BusSearchRadius=300\|500\|1000\|2000`，默认 300；对每档±0.01 米边界及路线／码头模式验证，距离单调、稳定去重，无 ETA 请求 |
| 出发方向、坐标及去重 | **PASS**：六点与最新官方记录一致，八方向及 324 条记录仍通过；只从范围内出发码头生成方向。同名邻近 ID 不合并，ETA／时间表无需参与附近筛选 |
| 「全部」附近聚合 | **FAIL（已复现）**：`nearbyRows` 仅合并巴士、铁路及小巴；`ferryRows` 只在专用 `ferryMode` 计算。预览打开也遗漏，与生产门禁不是同一问题 |
| 聚合复现 | 临时复用现有真实页面测试 harness：坪洲 `22.284587,114.037164`、300 米下，专用路线有 `3/inbound`、`4/outbound`，码头有 `pier:4`；相同条件 All 两种模式均无渡轮。审计断言确认缺口，未修改代码 |
| 距离排序／分页 | 专用渡轮按未取整距离升序、同距 ID 稳定排序；All 现有四交通统一距离排序后交给 FlatList，无分别截断。**新增渡轮后的 All 排序尚未实现，不能标 PASS** |
| 计划开航 | **PASS**：`scheduledDeparture`、香港自然日／服务日、日型、已核定跨午夜尾班、选开及备注分开处理；无适用、今日结束、未知日历状态均有区别 |
| ETA 语义与 UI | **数据层 PASS；UI FAIL**：`liveArrival` 与计划开航分型，严格 ISO 时区、生成时间及 120 秒时效；页面目前只有 `readTimetable`。不得只翻开关便宣称已提供官方 ETA |
| 网络与无数据 | **数据层 PASS**：空预报、过期、网络、超时、HTTP 422／500、429、403 均有状态。计划表 UI 有失败／重试；生产 ETA 状态 UI 尚待补齐。空数组不能推断停驶，未验证逐班停航接口 |
| 缓存／去重／退避 | **PASS（固定测试）**：静态成功 15 分钟，失败 10 秒；ETA 60 秒缓存／失败冷却，同路径合并；429 按 Retry-After 且至少 60 秒，客户端共享冷却；403 停用实例，无无限重试 |
| 超时与取消 | **PASS（客户端）**：8 秒总超时覆盖连接和正文，单观察者取消不终止其他等待者，晚到响应不污染状态。现有详情 `read` 回调未传 Hook 的 signal，UI 有失焦保护且请求有总超时；5A9-B 宜补传 signal，沿用共享请求取消契约 |
| 焦点／前后台 | 当前时刻表 Hook 仅在聚焦前台按需读取，未开启自动轮询；实例短缓存复用。新增 ETA 应单独前台按需刷新，不能对附近列表批量请求 |
| 其他交通 | **PASS：现有完整 CJS 209/209**；本轮未修改其数据、查询、收藏、首页、搜索或刷新逻辑 |

### Phase 5A1–5A8 影响

- 5A1、5A4 首页四项自动／下拉刷新只涉及已支持收藏的四交通；渡轮仍不参与首页，不需增加置顶或数据库字段。
- 5A2 保留根 Tab 手势及详情栈生命周期；渡轮仍沿用已有详情导航，无需新页面体系。
- 5A3 修复范围是当时开放的四交通，不能当作渡轮已聚合的证据；正式开放时需扩展同一合并点及距离类型。
- 5A4 的 300 米和四档菜单已自然覆盖专用渡轮；GPS、手动地标、状态恢复继续复用现有位置流程。
- 5A5 特殊自动置顶意图不应赋予渡轮收藏能力；5A6 铁路方向及旧收藏转换不适用于 Ferry ID。
- 5A7 已接简繁匹配；5A8 仅改首页巴士／铁路展示，对渡轮无直接改动。

## 7. 生产门禁与自动验证

**PASS：本轮生产仍关闭。** `hkkf-preview.ts`、附近动态模块加载、全域搜索数据获取、`hkkfRouteHref` 和 `/ferry/[id]` 页面均受现有门禁约束。普通版可见 Ferry 未开放占位，不会据此发起查询；电车继续隐藏。不得仅删除附近分支的 `__DEV__` 判断。

| 验证 | 本轮结果 |
| --- | --- |
| TypeScript | PASS，`npm run typecheck`，Node 22.13.0 |
| 完整现有 CJS | **209/209 PASS**，含 HKKF 数据层、导航、日型、超时、429、生产禁用及其余交通回归 |
| 临时页面审计 | **95/95 PASS**：现有 94 项附近页面测试加 1 项“确认 All 遗漏”审计；不是增加 95 项新测试，也不是 All 新功能通过 |
| 最新数据离线比对 | PASS；真实项目解析器读取已下载响应，四线、六码头、八表及 324 条计划开航记录不变；四档边界、排序、双语搜索通过 |
| iOS Metro／Hermes | PASS；特意设置 `NODE_ENV=production EXPO_NO_DOTENV=1 EXPO_PUBLIC_HKKF_PREVIEW=1` 后静态导出成功 |
| 生产字节码 | 门禁模块为 `LoadConstFalse`，客户端 getter 为 undefined；没有附近模块标识 `hkkfNearbyPiers`、喜靈洲特征坐标或测试 ETA 时间戳。仍有基本 Adapter、名称及端点字符串，不能宣称渡轮代码完全不存在 |
| 空白检查 | `git diff --check` PASS；未跟踪报告另经尾随空白、末尾换行及本地报告链接检查，PASS |
| iPhone／签名构建 | **未执行**，不能由静态测试推定实际网络覆盖、系统字号及设备生命周期全部通过 |

证据目录 `/tmp/kongdaily-5a9a-audit/`：`manifest.json`、`verification.json`、`verify.cjs`、`ui-audit.cjs`、`cjs.log`、`ui-audit.log`、`export.log` 及 `production-bytecode.txt`。生产产物为 `production/_expo/static/js/ios/entry-967fe6556b1dccfe6f79e9e99ad91479.hbc`。临时验证脚本没有加入正式项目。

## 8. 启用前问题与最小修改文件

| 优先级／结论 | 必须关闭的事项 | 最小涉及文件 |
| --- | --- | --- |
| P1 / BLOCKED | §13 与开放数据、商业分发、转换及缓存适用关系；取得可审查证据 | 授权记录／本报告及来源元数据；不要先改开关 |
| P1 / FAIL | All 的路线及码头候选聚合，保持同一位置、四档半径和统一距离排序 | `src/app/bus/nearby.tsx`、必要的附近结果类型及 `scripts/test-nearby-bus-location.cjs` |
| P1 / FAIL | 详情独立“船舶預計抵達 / Estimated vessel arrival”及完整 ETA 状态；保留计划开航区 | `src/app/ferry/[id].tsx`、`src/i18n.ts`；复用 `hkkf-client.ts`、`ferry-data.ts` 及现有 Hook，不重写 API |
| P1 / FAIL | 双语完整来源／知识产权／参考声明，产物来源和生成证据 | `src/compliance-credits.ts`、`src/hkkf-data.ts`、`src/nearby-hkkf.ts`，轻量生成／校验脚本和对应测试 |
| 范围确认 | 全域码头实体结果是否列入 5A9-B；建议纳入以完成码头查询覆盖 | `src/global-search.ts`、`src/global-search-navigation.ts`、结果行组件及对应测试；复用码头展开上下文，不新建复杂详情页 |
| P2 | 传递详情取消信号；展示准确抓取／资料状态；公假覆盖和静态更新流程 | 现有详情、日历模块／维护文档，不新增轮询框架 |
| 最后一步 | 经授权和验收后统一启用；保留可关闭能力及开发／生产隔离测试 | `src/hkkf-preview.ts`（或轻量 Provider 门禁模块）、查询 Hook、附近加载点、导航及详情守卫；不可只翻一个页面条件 |

来源确认后如上线增加第三方请求，应同步核对现有双语隐私说明是否准确涵盖 HKKF；请求只需线路／方向等服务标识，附近计算继续留在设备，不上传 GPS 或搜索词。此项只是后续实施检查，本轮没有改法律页面。

## 9. Phase 5A9-B 最小实施与验收计划

1. **先关闭授权条件。** 保存正式答复或明确覆盖该数据集的公开条款、允许用途、缓存／配额与署名要求；未关闭则仅在原受控预览实施测试，生产保持关闭。
2. **复用并补齐数据出处。** 只为四线、六码头、八方向补可重复校验及产物元数据，不更换稳定 ID，不复制测试班次包，不改 SQLite。
3. **补 All 聚合。** 复用 `nearbyHkkfRows`，使用与其他候选同一有效位置和半径；合并后统一距离＋稳定 ID 排序，不按交通类别置顶、不分别截断；覆盖 GPS／地标及 300／500／1000／2000 米、两种模式、异步失败与切换恢复。
4. **补详情 ETA。** 独立抵达预报区域，按当前方向按需读取，显示来源时刻及空／旧／网络／超时／429／不可用状态；保留香港时间及日型表，绝不将抵达当开航。补传取消信号，前台按现有策略刷新、失焦／后台停止；列表不查 ETA。
5. **补署名和必要搜索覆盖。** 中央资料来源、详情及离线元数据一致；确认码头实体全域结果范围并补对应轻量适配，简繁和英文都验证。生产 Provider、查询、导航和附近入口使用同一启用条件，电车不变。
6. **最后验收再启用。** TypeScript、完整 CJS、生产禁用／批准启用两种构建路径、Metro/Hermes 检查；iPhone 验收四航线八方向、两个中环码头、喜靈洲限制、四档半径、All 与专用一致性、搜索返回、跨日、空预报、断网／超时及前后台。ETA 方向覆盖不足保持明确空状态，不假称已全部实测。

恢复 **GO** 的条件是授权范围可审查、上述 P1 实施完成且自动化／iPhone 验收通过。当前既不是无条件 GO，也不是允许直接解除门禁的 CONDITIONAL GO；不存在已获正式营办商合作或授权的结论。

本轮仅新增 `docs/PHASE-5A9A-HKKF-PRODUCTION-READINESS-AUDIT.md`。无 App、数据库、依赖、版本、EAS 或其他配置改动；未启动模拟器、创建 EAS Build、发送外部消息或执行 commit／push／merge。完成后等待用户确认 Phase 5A9-B。
