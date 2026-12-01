# Phase 6A0 · 香港电车接入基线复核及实施准备

核验日期：**2026-12-01（香港）**。范围仅审计，包含用户产品补充决定，不实施 6A1。

## 1. 决策摘要

- **运输署静态数据：GO（进入 6A1 复用及加固），正式开放前 CONDITIONAL GO。** 最新下载与旧源文件逐字节一致；已有数据层、搜索、详情和附近能力，不需从零开发。公开上车推荐仍需处理受影响总站、上下车限制和“全部”聚合。政府开放数据许可范围内不另设营办商书面授权要求。
- **实时 ETA：CONDITIONAL GO（存在可用的无认证公开访问技术路径，优先继续验证完整接入）；尚不具备直接生产启用条件。** 两个方向 ETA 和目录实际无凭据返回 200。不能再把“没有正式 API 文档”写成“没有可用接口”。当前未查明商业再利用、缓存条件、承诺配额，且站牌映射／时间新鲜度规则尚未完成；不据此断言接口违法，也不虚报许可或稳定性已确定。
- **可以进入 6A1：是，限数据层／Provider 复用与审计列明的加固。** 用户及产品负责人审核后再启动。电车 gate 仍 false；本轮不改变此前“取得 ETA、实现与验收后再开放”的生产策略。若希望静态功能先独立公开，需要产品另作决定，不能本轮自行改变。

## 2. Git 与发布基线

| 引用 | 只读实测 SHA |
| --- | --- |
| develop／origin/develop | `c4f642cc7cdaa08b6a0c46e3c9cd7fe5620e0d82` |
| main／origin/main | `52525a28ffaab9ade1be7bc14e6cbb87a6644e21` |
| v1.3.0 注释 Tag 对象 | `711bb171d407d85c77a5b0e18a73e3a2b8b1e1c9` |
| v1.3.0 解引用 Commit | `52525a28ffaab9ade1be7bc14e6cbb87a6644e21` |

开工工作区干净；`git ls-remote` 实际确认远端，不修改本地引用。1.3.0 Build 6 已上架依据用户发布确认；本轮未访问 ASC 或 EAS 内部记录。SQLite v14、四项共享置顶、附近 300／500／1000／2000 米、简繁搜索及五种正式交通保持不变。1.4.0 是规划目标，**没有修改实际 Marketing Version**。

## 3. 既有成果复用清单

| 状态 | 现有成果／最小后续工作 |
| --- | --- |
| 已实现 | `tram-static.ts`：route／direction／stop／visit 分层，冻结对象，命名空间、双语索引、地理查询、状态覆盖；`tramCapabilities.realtimeEta=false` |
| 已实现 | `tram-search.ts`、`global-search.ts` 注册源、导航及 `src/app/tram/[kind].tsx` 路线／站点详情、方向与站序高亮 |
| 已实现 | `nearby-tram.ts`、电车卡片、分类内路线／站点模式；已支持四档距离，非历史报告所写的仅三档 |
| 已实现 | `tram-feature.ts=false`；分类、全域搜索、搜索导航及直接路由受保护；旧选中状态回退可用类别 |
| 已实现 | 4C3-FIX1：unknown 不显示独立大警告卡，来源区保留静态提示；关闭站点保留明确公告 |
| 已审计未实现 | 合法商业 ETA 的生产数据层、营办商站牌号与运输署 ID 的完整映射；静态时刻／票价数值展示未实施 |
| 需要加固 | `nearby.tsx` 的 All 合并当前只有 bus／rail／gmb／ferry，未加入电车；不能只翻转 gate 就声称全部聚合完整 |
| 需要加固 | `nearby-tram.ts` 站点模式 choices 使用全量 visits，含只下车记录。详情可保留，但“可上车路线”需独立过滤 pickDrop；路线模式已用 scheduledBoardingVisits |
| 需要更新 | 状态覆盖 checkedOn 仍为 2026-11-23；官方关闭公告本轮仍在，未来更新核验记录不等于重写静态站序 |
| 尚未验证 | 真机 CPU／内存、完整站牌映射、ETA 现场准确性、长期接口可用性、全方向／循环支线实时覆盖 |

已复用 4C0、4C1、4C2、4C3、4C4 与 4E0／4D0 的模型与风险记录，未复制成另一套实现。现有地图主要是其他交通／设施组件；电车详情目前为站序列表，未实现官方轨道 polyline 地图，不应假称已有完整路线地图。

## 4. 最新官方静态来源与差异

用户指定 [公共交通路线及收费目录](https://data.gov.hk/tc-data/dataset/hk-td-tis_3-routes-and-fares-of-public-transport) 是 MDB 与 CSV 版本；现有生成器使用同系列 [XML 目录](https://data.gov.hk/en-data/dataset/hk-td-tis_14-routes-fares-xml) 和 [GeoJSON](https://data.gov.hk/en-data/dataset/hk-td-tis_23-routes-fares-geojson)。目录说明每月两次更新，临时改道另查营办商；本轮不为换格式重建 MDB 解析器。

2026-12-01 **19:25:54 HKT** 下载并校验：

| 原始文件（可点击 URL） | HTTP Last-Modified（UTC）／XML generated | SHA-256（与冻结输入相同） |
| --- | --- | --- |
| [ROUTE_TRAM.xml](https://static.data.gov.hk/td/routes-fares-xml/ROUTE_TRAM.xml) | 11-18 11:03:21／2026-11-18T13:39:58 | `311dc3f492d181c5d20eb99cbc90baa1d83e7a166ab4c90275b23a1af1e2d36d` |
| [RSTOP_TRAM.xml](https://static.data.gov.hk/td/routes-fares-xml/RSTOP_TRAM.xml) | 11-18 11:03:24／2026-11-18T13:40:14 | `eba013a05842725038afea0092d671a893142e81b0316377a0f9ec78491066d5` |
| [STOP_TRAM.xml](https://static.data.gov.hk/td/routes-fares-xml/STOP_TRAM.xml) | 11-18 11:03:25／2026-11-18T13:40:03 | `9b4a9d36dbd77fc01ac7ee6043f8047c1b248d7a0ed08e83abcc0fa90ee3c8bd` |
| [JSON_TRAM.json](https://static.data.gov.hk/td/routes-fares-geojson/JSON_TRAM.json) | 11-18 11:03:15／不适用 | `529c8a2b00e6cc6e55281d65a482ed3490913d930c2ebdc911869239897fc780` |

HTTP 年份均为 2026；XML generated 无显式时区，不能自行追加 Z。行级 LAST_UPDATE_DATE：路线为 2025-05-13／2026-06-24；停靠另有 2025-02-14／2026-07-20；坐标全部 2026-11-16。获取日不等于资料实际更新日，资源页面日期亦不能取代源文件元数据。

[XML 字典](https://static.data.gov.hk/td/routes-fares-xml/dataspec/ptroutefare_xml_dataspec.pdf) 仍标 2026-07-06，SHA `f062d2bdb6cdc27705ea81028a300f8126554dad147e12e11eb9cb2ba3f8aa17`，与 4C0 一致。

同次读取目录实际链接的 `routes-and-fares/ROUTE_TRAM.csv`、`RSTOP_TRAM.csv`、`STOP_TRAM.csv`：前两份只有表头，后一份列 117 个 UPDATE。CSV 是相对上一批的变动日志，**不表示相对 KongDaily 快照发生 117 个新变化**；全量四文件哈希一致才是本轮零增删、零字段变化的依据。未覆盖生产快照或运营状态文件。

### 身份、坐标及数量

- 6 个内部 ROUTE_ID：4001、4002、4003、4004、4005、4007；12 个路线内 ROUTE_SEQ；117 个 STOP_ID；427 个 `(ROUTE_ID, ROUTE_SEQ, STOP_SEQ)` 停靠键。数字是运输署内部关联，不作为乘客路线编号展示。
- pickDrop 1 只下车／2 只上车／3 上下车；实际首末停靠确定两端，方向不能简单反转数组。
- STOP 的 X/Y 为香港 1980 Grid（EPSG:2326）；现有生成器用 hk-grid 转换交叉验证 GeoJSON WGS84，经度在前。最新下载通过同一生成器的全量引用、站序、坐标验证并与已打包 JSON 完全一致。
- 同名不同 ID、相邻站台仍保留。99140／99212、西港城等不可凭名称或坐标合并。99201 的 `Kennnedy`、99248／99252 的英文同名异常仍存在，不擅改官方原文；可另审显示别名。

## 5. 运营路线、总站及支线

[官方班次页](https://www.hktramways.com/en/schedules-fares/) 列的六条主要路线，与运输署六个路线的常规两端对应：西港城—筲箕湾、跑马地—筲箕湾、石塘咀—北角、石塘咀—铜锣湾、坚尼地城—跑马地、坚尼地城—筲箕湾。官方地图的东／西行展示用于交叉核查，不当作完整机器可读轨道资料。首末班页面分日型且有跨午夜时间，是服务概况而非中途站 ETA；不得用平均班距推算下一班。

- **石塘咀**：本轮实际读取 [2026-09-09 公告](https://www.hktramways.com/en/service-updates-detail/141/en/press-releases)，仍为总站关闭直至另行通知、东行从 07E 山道上车、原相关西行在 94W 车厂终止。99313 原始记录继续保留和排除附近正常上车推荐；4004／4005 的四个方向需受影响提示。运输署 99205 山道不等于可随意插入这两条路线；99147 普通屈地街也不能自动代替 94W 车厂。
- **跑马地**：保留 4002／4003 官方进出支线站序；同一总站 99304 的到达只下车和离开上车身份分别保留。不连接两段猜测同车循环续乘，不把路线内方向数字当全球东／西行。
- **状态**：unknown 不是关闭，也不是已核实正常；不能为了扩大结果标 active。临时公告与静态源分层，尚未核实恢复不得自动解除。

## 6. 静态再利用条件

[DATA.GOV.HK 条款 v1.2（2025-05-26）](https://data.gov.hk/en/terms-and-conditions) 提供商用／非商用下载、复制及分发依据，并要求遵守条款、标明来源、承认政府及相关机构知识产权、署名和承担规定责任。运输署静态生成索引可按该依据随安装包分发，不因使用商业 App 就另索取电车公司书面批准。当前 XML 字典未发现另列这批运输署数据需申请 API Key 或个别再分发许可。

保留「香港特別行政區政府運輸署及 DATA.GOV.HK」双语署名、源 URL、版本和采集记录。这个结论不扩展到营办商 Logo、图片、整站内容或所有 ETA 后端数据。[营办商 RPI 免责声明](https://www.hktramways.com/en/disclaimer) 说明资讯参考性质、可能中断和修改；它没有给出明确第三方商业 API 条款，也没有仅凭免责声明文字就禁止所有独立技术访问。本审计不将“没有明示许可”自动等同于违法。

## 7. ETA 专项：积极调查与只读实测

### 7.1 候选比较

| 来源 | 实际证据 | 使用及技术结论 |
| --- | --- | --- |
| 运输署 XML／GeoJSON／CSV | 正式开放静态数据，实测完整 | 稳定、可离线、成本低；不包含实时 ETA，不能伪装实时 |
| `api.hktramways.com/api/v1` 公网后端 | 本轮少量无认证 GET：`home`、76W westbound、75E eastbound 全部 200 JSON | **优先技术候选**；不需此次访问的 Key、Token、注册或 App 凭据。不是在 DATA.GOV.HK 找到的 ETA 开放许可，商业再利用／配额／SLA 尚未确认 |
| ByteLand [公开项目](https://github.com/ByteLandTechnology/hktramways-openapi) | 独立整理协议、SDK；README 研究及互操作用途，并明确不用于商业运营／自动抓取；仓库同时有 MIT LICENSE | 可作本轮技术研究，不把 MIT 当上游数据许可。**不推荐直接把该 SDK／规范用于商业生产**；README 限制属于作者声明，不能冒称它就是营办商对独立实现的法律禁令 |
| Moovit 商业 API／合作渠道 | [官方文档](https://api-docs.moovit.com/) 与既有官方合作先例 | 可洽询现成商用条件；当前电车实时覆盖、价格、Key、缓存许可未验证，维护及费用高于直连，非首选默认依赖 |
| 旧网页／站牌二维码及官方 App | [官方 2026-04-14 公告](https://www.hktramways.com/media/files/press-releases/20260414_Press%20Release_Hong%20Kong%20Tramways%20Unveils%20Official%20Mobile%20App.pdf) 描述乘客实时能力 | 可提供官方资讯入口；不保证网页当前可直接按运输署 ID 查询。不猜测深链接，不抓私有凭据 |

[独立 App KongRide](https://kongride.hk/) 宣传电车；[Ding Ding 的开发者产品页](https://play.google.com/store/apps/details?id=com.oriens.hktram) 宣传官方实时资料。它们是用户需求和可行性参考，未公开可验证的上游合同／接口条款，不能替 KongDaily 授权。APP1933 官方菜单也提供 TRAM 查询线索；没有探测这些 App 的流量或私有接口。社区 Telegram bot 原入口本轮 404，不能依靠旧链接作生产依据。其他 App 用途与自身协议范围不详，不推定其违法或全部可复制。

### 7.2 本轮真实响应

2026-12-01 **19:26:44–45 HKT**，使用识别为 KongDaily 审计的普通 User-Agent，无 Cookie／认证头／Token，三次公开 GET，无轮询和并发压力测试。仅阅读开发者公开公布的路径，没有反编译、绕过保护或提取凭据。

```text
GET /api/v1/tram-eta/76W/westbound  -> HTTP 200, success=true
GET /api/v1/tram-eta/75E/eastbound -> HTTP 200, success=true
GET /api/v1/home                  -> HTTP 200, success=true
```

西行 sample：`current_station=76W`、`direction=westbound`；有 destination_code WMT／KTT、destination、arriving_in 字符串 1／4／5、eta_type ACTUAL、route_stations、estimated_arrival_time（无时区字符串），estimated_dep_time 为 null。东行 sample 有 `ARRIVED` 及 SKT。完整两个响应、哈希及时间在独立证据 JSON。

**身份与时间风险是具体工程问题，不是笼统合规否决：**

1. `/home` 实际返回 westbound 66、eastbound 64，共 **130 条方向站点记录**；包括 07E、94W 和 WST。此数字不是 117 运输署实体 ID 的更新版，更不能全部按同名合并。需用官方双语名、坐标、轨道方向及邻接停靠制作可审查 crosswalk；歧义站不映射。
2. ETA 以 **营办商 loc_code＋方向**请求，目的地用 SKT／WMT／KTT 等身份。不能用运输署 routeId 或 1／2 直接请求。实际包含 `debug.route_code`，不把调试字段作为稳定业务主键；也不能假设它和六条静态路线一一相等。
3. `ACTUAL` 是源标签，不能解释为实际到站已发生；`ARRIVED` 不转成虚假 0 分钟。`estimated_arrival_time` 无 offset，需明确香港本地解析、跨午夜与源端时间约束；sample 无 generated_timestamp，必须分开 receivedAt 与 source timestamp，不能编造生成时间。
4. source 提供 route_stations 可辅助验证可到达目的地，短途和特别班次不能只比显示名称。亭站／总站及南北跑马地分支是否全由 eastbound／westbound 参数覆盖，尚未验证；不能宣称 130/130 有实时数据。
5. sample 未验证空预报、计划班次、停驶、429 配额、恢复和持续准确性；没有为了这些情况高频或错误请求压测。错误合同先使用本地固定样本再做小量合规验证。

### 7.3 使用条件结论与最小关闭方式

本轮没有找到营办商正式第三方 API 技术文档、开发者注册要求、商业再分发条款或配额。**实测公开可访问**与**平台明确许可的开放数据**分别记录；不会将无文档接口一概称为受保护内部接口，也不会将 200 当成商用许可。

ETA 生产 CONDITIONAL GO 的最小条件：核实适用于直连后端的公开使用条款是否涵盖第三方展示／短时缓存；若仍确有适用范围歧义，可通过 [官方联系渠道](https://www.hktramways.com/en/contact-us/) 询问“是否有适用的公开商用条款及请求建议”，不要求必须签合同或单独书面许可。若公开许可已经覆盖即可采用；若有明确商业禁止或认证限制，则停止该途径并改用许可覆盖的渠道。未给所有开发任务设置外部审批前置门槛，也未替用户发送任何咨询。

**推荐顺序：** 独立、隔离的直连 Provider 可行性验证 → 关闭映射、新鲜度、限流与适用条款缺口 → 达标后完整 ETA 接入；直连明确不适用再考虑商业供应商。技术验证期间静态查询和官方资讯链接仍是可靠回退，**不是预先决定产品永远仅静态**。

## 8. 架构、性能与业务身份

无需重构五种交通。TransportMode 已有 tram；保留 `td:tram` 静态键与新增营办商 ETA loc_code 命名空间分离。统一源接口可延续 routes／stops 搜索分组及稳定导航，复用 Filters、卡片、EmptyState、来源组件；不能把电车接到 Light Rail Provider。

- 6A3 为 All 加入 tram 候选后，统一距离排序／分页，不能每类先裁切。只上／下车过滤与 closed／unknown 语义同时测试。
- 不新增定位；保留发布版 REL-02D-FIX1 **10 秒、≤50 米**复用。REL-02D-FIX2 延后。
- 静态 JSON **29,652 bytes**，运营覆盖 740 bytes，共 30,392 bytes；原始 GeoJSON 635,125 bytes、站序 XML 159,488 bytes 为构建输入，不应额外转成运行时副本。
- 当前 `tram-static.ts` 顶层构建 stops／routes／visits 和搜索字段，route search WeakMap 复用；已被部分共享模块静态 import，不能声称 gate=false 便不加载／不打包。6A1 可测量后延迟加载，避免为开放电车新增首页启动负担；本轮不重构。
- 按位置重新计算117点开销需真机测量，不虚报毫秒或内存峰值；无需额外系统 GPS，也不需每站实时请求。未来仅展开／可见详情按站牌合并请求，自动刷新建议初始30–60秒（工程建议，不是已确认官方配额），尊重429 Retry-After、退避、总超时、abort、后台停刷与有界缓存。官方 App 每15秒是社区观察，不是第三方获准频率。
- 数据换版需重建静态／搜索索引和 crosswalk；不把旧映射套给新快照。网络 Provider 出错不阻塞其他五种交通，静态离线继续可用。

## 9. 收藏及首页置顶预研（不实现）

推荐静态收藏身份：`td:tram + routeId + directionId + stopSequence`，附 stopId 作恢复校验，不使用站名或当前ETA序号。实体 stopId 只定位站台不足以表达用户目的地方向；单存方向也可能无法区分短途和多路线。允许同站多目的地方向、保留未来重复停靠。

若产品最终选择“站牌＋乘车目的地”而非六条静态服务，先把营办商 stop／destination 与运输署的 crosswalk 定义清楚，不能把临时 route_code／月台当主键。升级不改已有其他交通收藏身份。没有合法可用 ETA 时，收藏仍可作站序／方向／地图捷径，但首页只有静态信息价值，应明确无实时预报；是否占首页四项稀缺位置需 6A4 产品确认，不自动开放。

SQLite 保持 v14，本轮不新增 tram CHECK 类型、表或迁移。将来需扩展类型约束再设计 forward migration／回滚；四名额和已有排序保留。小巴收藏及首页置顶按用户本轮安排留给 Phase 6B，不借此修改历史实现或增加名额。

## 10. 后续阶段与验收门槛

| 阶段 | 最小工作与验收条件 |
| --- | --- |
| 6A1 静态数据／Provider | 复用生成器及不可变 Repository；记录此次同源核验；补齐状态及上下车审查，任何快照变动先出 diff；6/12/117/427、重复生成、坏数据、四档半径、关站过滤通过；gate 保持关闭 |
| 6A2 搜索／详情 | 复用已有页面，复验简繁／英文、同名异站、跑马地、方向与高亮、未知状态／公告、长名大字 VoiceOver；ID 不显示为虚构路线编号；官方资讯链接真实可用 |
| 6A3 附近 | 电车加入 All 两种模式、统一排序、四档边界、GPS／地标复用；只下车与已关闭站不作可上车推荐；单 Provider 异常隔离及性能实测 |
| 6A-ETA 独立子阶段 | 优先核实公开直连适用条款，不依赖受限 SDK；固定样本 Adapter、crosswalk、空／失败／过期／429、总站／跑马地覆盖、小量真值验证；生产启用前关闭具体未决项 |
| 6A4 收藏方案确认 | 决定站牌／目的地与route身份及无ETA首页价值，确需 Schema 时另设计事务 forward migration、去重与旧数据保护；不抢先编码 |
| 6A5 正式启用 | 用户批准范围后变更 gate 及其现有书面ETA条件注释；生产搜索／All／深链接／收藏全链路回归，五种既有交通无退化，资源署名、真机性能及ETA准确性验收；不能只翻开关就完成 |

仍需产品选择：完整 ETA 达标再整体开放，或未来批准静态先行；若目标为完整体验，优先推进 ETA 子阶段，不为静态层要求额外营办商审批。

## 11. 验证、证据及改动清单

| 验证 | 本轮结果 |
| --- | --- |
| Git 本地及远端基线 | PASS，含 annotated Tag 解引用 |
| TypeScript `npm run typecheck` | PASS |
| 完整 CJS `node --test scripts/test-*.cjs` | **PASS 252/252**，包含10项电车数据测试、搜索／导航／门禁及其他交通回归 |
| Python `python3 scripts/test-tram-static.py` | **PASS 7/7** |
| 最新原始文件重新生成核验 | PASS：`python3 scripts/build-tram-static.py /tmp/kongdaily-phase6a0 scripts/fixtures/tram/td-tram-2026-11-18.json --check` |
| 线上来源读取 | 四份静态数据、字典、三份CSV、公告、三个公开后端请求实测；单次结果不证明持续 SLA |
| `git diff --check` | PASS |

最新文件核验使用旧 manifest 是为了验证相同哈希输入能重现原快照，**未将旧 fetchedAt 冒充本次采集时间**；本次时间／源哈希独立保存。Python urllib 对部分政府域 TLS EOF，改用正常验证证书的 curl 成功；没有关闭证书验证或绕过访问控制。

新增两项：

1. `docs/PHASE-6A0-HK-TRAMWAYS-INTEGRATION-READINESS.md`（本报告）。
2. `docs/audit-data/PHASE-6A0-TRAM-SOURCE-VERIFICATION.json`（来源清单、零差异结论、独立ETA固定样本、时间／哈希）。

下载原文／响应在 `/tmp/kongdaily-phase6a0/`，未加入 App 快照、依赖或运行时数据层。测试日志 `/tmp/phase6a0-typecheck.log`、`/tmp/phase6a0-cjs.log`、`/tmp/phase6a0-python.log`。本轮未启动模拟器、连接真机、构建IPA或部署网站；未改生产代码、数据库、隐私、版本及 Git 引用。

**最终：静态数据 GO 进入 6A1；ETA CONDITIONAL GO 继续完整接入可行性验证，生产缺口已具体列出。尚未授权本轮实施或正式启用。交付后停止等待审查。**
