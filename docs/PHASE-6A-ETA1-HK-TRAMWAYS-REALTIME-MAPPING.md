# Phase 6A-ETA1 · 香港电车实时接口及站牌映射

核验日期：2026-12-01（香港）。**最终 CONDITIONAL PASS；可供审核后进入隔离的 6A-ETA2 受控实现，不具备本轮直接生产开放条件。** 本轮无 UI、网络 Provider 或调度器接入；交付后停止。

## 1. Git 与产品基线

开工时 `develop` 工作区干净；HEAD 与 `origin/develop` 均为 `704071eb837b8a68383afe775f6ab20bf3c600a6`，上一提交 `feat(tram): integrate tram into nearby transport aggregation`。用户已确认 6A3 人工验收 **12/12 PASS**，本报告引用用户结果，不冒充本轮现场测试。

正式版 1.3.0 Build 6，SQLite v14；下一版规划 1.4.0。四项共享置顶、默认300米、300／500／1000／2000米、五种正式交通不变。电车 gate 与 `tramCapabilities.realtimeEta=false` 保持原值。本轮没有修改任何已跟踪 App 文件、官方静态快照或运营覆盖；只新增隔离纯契约、离线测试、证据与报告。

复用 6A0 的接口发现、目录及既有 ACTUAL／ARRIVED 样本，复用 6A1 的 pickDrop 与关闭规则、6A2 的目录／详情、6A3 的 All 聚合测试。没有重做运输署静态或全面授权审计。原始静态来源仍为 `td-tram-2026-11-18-57e3ae98e234`，源生成时间仍为 `2026-11-18T19:03:25+08:00`；本轮获取／核验时间不冒充官方更新时间。

## 2. 最新低频公开请求与证据

本轮仅5次普通 HTTPS GET，无登录、Cookie、API Key、Token、认证绕过、App伪装或批量压力请求；未访问其他隐藏端点。前3次在香港23:12:20—21完成，HVT两次在23:13:41完成。全部200、有效JSON；这是一次短时间技术可达性验证，不是长期可用性／现场准确率或许可证明。网络错误、429和超时只在离线测试中模拟。

| 请求路径（基址 `https://api.hktramways.com`） | HTTP／字节 | 观察 |
| --- | --- | --- |
| `/api/v1/home` | 200／87255 | westbound66、eastbound64；与6A0目录逐字节相同 |
| `/api/v1/tram-eta/76W/westbound` | 200／989 | ACTUAL，`arriving_in` 字符串0／4／4；WD与KTT目的地 |
| `/api/v1/tram-eta/75E/eastbound` | 200／1009 | ACTUAL，字符串2／5／5；SKT目的地 |
| `/api/v1/tram-eta/HVT/westbound` | 200／1384 | SCHEDULED，数值1／12／22；KTT与SKT计划开出 |
| `/api/v1/tram-eta/HVT/eastbound` | 200／1357 | 相同目的地／开出时间，`route_stations` 随方向参数改变 |

原始响应与每次 requestedAt／receivedAt／状态／字节数／SHA-256：`scripts/fixtures/tram-realtime/2026-12-01/`。manifest使用真实UTC时间，转香港时间加8小时；它不是源数据 generated timestamp。原始响应只作审计与测试，不成为 App 运行时数据副本。

home SHA-256：`1083035bf05ed98c4635915989eec3e1c7bd042b3a2907f754fff8d297f47f2d`。其余四份哈希逐项保存在manifest，并由自动测试校验。响应没有总目录版本／整体更新时间，不能将请求日期当数据版本。

### 目录字段及身份

保留130条查询方向记录，**不是130个新的运输署站点**。原始可用字段包括 id、loc_code、type、direction、中／英／简中名称、字符串坐标、created_at／updated_at／deleted_at、district、别名、location_polygon及should_show_in_picker。规范化对象只取身份、查询方向、源声明方向、双语名称及数值坐标；映射审计产物额外保留id／type／picker标记。无明确相邻站关系字段，不用数组顺序伪造邻接。

键为 `hkt:stop:<queryDirection>:<loc_code>`，与 `td:tram:stop:<stopId>`、路线／方向／visit键隔离。相同HVT、KTT、SKT等在不同bucket出现可以是合法的两条查询记录；bucket不等同已验证实际轨道方向。环线记录源 direction 为 Happy Valley Loop，不能直接当Eastbound／Westbound。

## 3. Crosswalk 与确认标准

审查产物：[`PHASE-6A-ETA1-TRAM-CROSSWALK.json`](audit-data/PHASE-6A-ETA1-TRAM-CROSSWALK.json)。完整117实体、130营办商记录、候选证据、绑定的可上车visit键、只下车visit键、12方向覆盖、未使用营办商记录及12个目的地标签均在该文件中，未创建第二套静态Repository。

离线生成：`python3 scripts/build-tram-crosswalk.py`；校验：`python3 scripts/build-tram-crosswalk.py --check`。输入为冻结TD快照＋本轮home固定响应及manifest，不会发网络请求或改写源快照。再次采集不自动覆盖旧证据，需要人工审查后替换输入并重建。

verified的含义是**多证据静态身份匹配已满足本轮规则**，不是每个站牌都进行过现场／逐站ETA实测。规则同时要求：

1. 两个来源中英文名称去掉方向括号／标点后均一致；保留原始官方名称，不自动纠错或翻译。
2. 两份WGS84坐标真实距离≤50米；仅≤65米且至少一种名称相同的对象只列候选。
3. 运输署名称明确东／西行，营办商bucket、原始direction、loc_code E／W后缀一致。
4. 使用4C0已审计的六路线主线方向映射，静态可上车visit的方向一致且没有相反方向上车冲突；不靠routeSeq数字猜方向。
5. 总站／支线／特殊实体仍需独立运营语义证据，本轮全部保守暂缓，不因名字近、坐标近而放行。

`validateTramCrosswalk` 校验schema、静态版本、营办商目录哈希与规范化目录、实体完整性、唯一绑定、引用存在、停靠属于正确stop及允许上车。关闭ID不能在此被解除；不可信记录不返回绑定。`resolveTramBoardingVisit` 按完整visit键解析，pickDrop=1永不产生上车请求入口。产物及返回对象不可变，静态换版／目录换版校验失败，不回退到猜测映射。

同一TD实体未来可有多条**分别覆盖不同visit**的营办商方向绑定，测试证明结构可表达；真实HVT尚无此批准，不用合成测试提高真实覆盖率。同一operator query key不得被重复认领，重复visit不得交叉分配。

## 4. 覆盖率与完整清单

| 层级 | 已确认／总数 | 比例 |
| --- | --- | --- |
| 运输署实体 | 97／117 | 82.91% |
| 营办商方向记录 | 97／130 | 74.62% |
| 可上车停靠（pickDrop2／3） | 374／415 | 90.12% |
| 路线方向 | 12／12有部分覆盖 | **0／12可宣称全方向完整映射** |

实体状态：verified97、ambiguous15、unmapped4、closed1。427条原停靠全部保留，415条可上车＋12条只下车。实体覆盖与可上车visit覆盖分母不同，不能混用。

### 各路线方向

| routeId | directionId | 已映射／可上车 | 比例 |
| --- | --- | --- | --- |
| 4001 | 1 | 37／39 | 94.87% |
| 4001 | 2 | 38／40 | 95.00% |
| 4002 | 1 | 23／29 | 79.31% |
| 4002 | 2 | 24／30 | 80.00% |
| 4003 | 1 | 25／30 | 83.33% |
| 4003 | 2 | 25／32 | 78.12% |
| 4004 | 1 | 23／24 | 95.83% |
| 4004 | 2 | 23／25 | 92.00% |
| 4005 | 1 | 30／32 | 93.75% |
| 4005 | 2 | 29／31 | 93.55% |
| 4007 | 1 | 49／53 | 92.45% |
| 4007 | 2 | 48／50 | 96.00% |

### 未确认或关闭实体（全部20项）

| TD stopId | 官方繁中名 | 状态 | 具体限制 |
| --- | --- | --- | --- |
| 99104 | 聖十字徑 (西行方向) | ambiguous | 英文源拼写Patht与Path不一致，保留08W候选，不自动改名 |
| 99140 | 上環街市(西港城)總站 | ambiguous | 与99212同名；WMT候选不证明各自上车方向 |
| 99150 | 堅尼地城海傍 (西行方向) | ambiguous | 英文源Kennnedy与Kennedy不一致，保留98W候选 |
| 99201 | 堅尼地城總站 | ambiguous | KTT跨两个bucket重复，须确认总站出发语义 |
| 99212 | 上環街市(西港城)總站 | ambiguous | 与99140同名；不能将WM与WMT混为同一站牌 |
| 99225 | 銅鑼灣總站 | ambiguous | CBT总站，到达／离开语义待确认 |
| 99252 | 太安街 (東行方向) | ambiguous | 中文太安街对应，但英文Tai Hong与Tai On不同 |
| 99301 | 富明街 | ambiguous | 支线105—112跨bucket重复；须独立核实路径与站牌，不套主线方向 |
| 99302 | 禮頓道 | ambiguous | 支线105—112跨bucket重复；须独立核实路径与站牌，不套主线方向 |
| 99303 | 樂活道 | ambiguous | 支线105—112跨bucket重复；须独立核实路径与站牌，不套主线方向 |
| 99304 | 跑馬地總站 | ambiguous | HVT两参数的班次相同而路径冲突，禁自动选方向 |
| 99305 | 皇后大道東 | ambiguous | 支线105—112跨bucket重复；须独立核实路径与站牌，不套主线方向 |
| 99306 | 軒尼詩道 | unmapped | 源名称／位置无可靠候选，不将天樂里直接当轩尼诗道 |
| 99307 | 黃泥涌道 | ambiguous | 支线105—112跨bucket重复；须独立核实路径与站牌，不套主线方向 |
| 99308 | 天主教墳場 | unmapped | 不将香港墳場直接当作天主教墳場 |
| 99309 | 禮頓道 | unmapped | 不因临近把摩理臣山道当禮頓道 |
| 99310 | 筲箕灣總站 | ambiguous | SKT跨bucket同实体，须确认总站上车方向 |
| 99311 | 北角道 (東行方向) | unmapped | 与营办商春秧街等记录无可靠双语匹配 |
| 99312 | 北角總站 | ambiguous | NPT总站独立语义未完成 |
| 99313 | 石塘咀總站 | closed | 既有关闭覆盖优先，WST可查询不代表恢复 |

已确认97项见文末附录（完整绑定visit见JSON）。未使用的33条营办商方向记录完整列在JSON的 `unmatchedOperatorKeys`；包括总站／环线的重复查询记录、94W车厂、97E车厂、67E春秧街以及本轮暂缓的08W／98W／93E等。未使用不代表不存在或永久不支持。

## 5. 石塘咀、跑马地与同名平台

- 99313维持temporarily_closed；运营公告、四个4004／4005方向提示、07E上车及94W终止说明原样保留。不会因home或ETA有数据而恢复。94W目录 `should_show_in_picker=false`，不等于正常上车推荐。
- 07E为Hill Road／山道，坐标22.2871116,114.1343611，与99205相距约11.84米并满足方向／双语／原静态visit依据；其绑定仅覆盖99205本来存在的路线停靠。**未把99205插入4004／4005**。
- 94W为Whitty Street Depot／屈地街電車廠，22.2875329,114.1349579；普通99147绑定90W屈地街，两者不能合并。ETA目的地WD也是独立目的地命名空间，不能凭同名把destination WD当query loc_code94W。
- 99304保留到达pickDrop1与离开pickDrop2。HVT westbound／eastbound均返回KTT、SKT同组计划开出时间，但路径不同：westbound KTT路径经109—112再50W，eastbound SKT路径经109—112再51E；另两个组合出现108—105再逆向主线的可疑序列。query方向只是回显，不能据此证明乘客该用哪个参数，更不能把两者视为两股合法相反轨道。
- 本轮只记录HVT样本，不为它建立verified绑定、不推断同车续乘、不重写4002／4003、不创建临时路线。6A-ETA2先实现已确认主线站牌；HVT及105—112待独立公开运营路径核验。
- 99140／99212西港城、KTT／SKT等总站均分别保留TD身份及每次停靠，不能按同名去重。99131虽属991xx编号，官方名字／坐标／路线一致支持39E东行，**不根据ID前缀猜东西行**。

## 6. 目的地与静态路线兼容规则

目录12个目的地代码：CBT、HVT、HVT_B、HVT_K、KTT、NPT、ED、SKT、WST、WM、WMT、WD。JSON保留源双语标签及 `hkt:destination:<code>`。`resolveTramDestination` 只按精确code取标签，不按译名合并；HVT三个代码和WM／WMT即使标签相同仍独立。

| 代码组 | 可确认标签／限制 |
| --- | --- |
| KTT／SKT／NPT／CBT | 可确认源目的地名；与静态主要总站相符不代表完整运行路径及上车参数已确认 |
| HVT／HVT_B／HVT_K | 同名跑马地，仍是三个目的地身份；具体支线差异未明确 |
| WST | 源目的地存在，但石塘咀关闭不能自动解除 |
| WM／WMT | 同名西港城标签；站牌与总站不可互换 |
| ED／WD | 车厂／短途真实目的地，不能伪装成六条常规静态路线的终点 |

**本轮没有批准任何ETA→单一TD routeId的自动归属。** 同站可服务多路线，同终点可有多路径，`debug.route_code`在75E→SKT样本甚至标为`R1_WKT_to_WM`，与实际目的地不一致。解析产物丢弃debug、无routeId字段，保留源destination_code／destination及route_stations；未知code只保留原始标签，不造官方翻译。

后续筛选约定：先以verified boarding visit找到唯一loc＋queryDirection，再按station级真实目的地展示。只有另有**完整、独立核验的当前上车站至终点operator路径**与目的地代码集合时，才可用 `evaluateTramRouteCompatibility` 作全路径有序精确比较；缺失／部分路径／短途／未知目的地／不可靠预报返回stationOnly。pathCompatible仅证明可兼容，仍不证明唯一属于某一条静态路线。本轮真实完整路径证书为0，测试中的正例只验证纯契约。若目的地／路径不够明确，不把六路线的收藏或筛选条件套到ETA上。

## 7. 响应标准化与香港时间

新增 `src/tram-realtime-data.ts`，纯函数、不导入运行时依赖、不发请求、不被现有页面导入。目录解析、版本化crosswalk校验、上车解析、时间解析、ETA标准化、目的地标签及路径兼容契约独立可测。

| 数据／错误 | 规范化语义 |
| --- | --- |
| ACTUAL＋合法非负分钟／日期 | live或due；ACTUAL不等于已到站 |
| arriving_in精确ARRIVED＋ACTUAL＋近当前时间 | arrived；不伪造minutes=0 |
| SCHEDULED＋合法estimated_dep_time | scheduledDeparture，只有计划开出时间，arrivalAt为空 |
| etas=[] | noForecast；不能据此声称停驶 |
| success=false／HTTP503 | unavailable；只反映源不可用，不造停驶公告 |
| 网络／超时／取消／非2xx（含422／429／500） | requestFailed，保留错误种类／状态 |
| 接收后超过90秒 | stale，不当新数据展示 |
| 畸形JSON／方向或站牌不匹配／null／空值／非法数／未知类型／非法日期 | unreliable；无效行保留异常状态，不变成0分钟 |

实测分钟存在**字符串与数值**两种，空值／布尔值／负数不参与数值转换。有效ACTUAL有 `estimated_arrival_time`；本轮HVT SCHEDULED仅有 `estimated_dep_time`、arrival为null。计划开出不能当实时到站。源`arriving_in=0`可标即将到站；若绝对时间仍有8秒，数值倒计时向上取整，不伪造已经抵达。

时间是完整 `YYYY-MM-DD HH:mm:ss`、无时区。本轮23:12接收对应23:12—23:17的预报，分钟数与HK本地绝对时间相符，6A0样本亦一致；**香港语义有实测支持，尚非正式接口契约保证**。按UTC构造后减8小时、日期回读校验，跨午夜保留源日期，设备TZ在香港／伦敦／洛杉矶均同结果；不把缺日期字符串补成“今天”。

没有source generated timestamp，产物 `sourceGeneratedAt=undefined`，只保存调用方捕获的真实receivedAt。当前目录updated_at不是每次ETA的更新时间。新鲜度90秒、分钟与绝对时间容差90秒、ARRIVED时间窗60秒均为**保守工程候选值，非营办商承诺**；超过窗口或时钟倒退／明显不一致时拒绝正常预报。收到响应时必须捕获真实时间，缓存读取不可重写receivedAt。绝对到站时间过后标stale，保留源值作诊断，不无条件倒数到0。

设备整体系统时钟与请求接收时刻一起偏移时，客户端无法仅凭此接口证明真实标准时间；本模块只能拦截已发现的倒退、非有限数和相对时间矛盾。ETA2需记录单调时钟接收年龄，系统时间显著跳变时使缓存失效／提示校时，不声称已具备可靠服务端授时。未测现场车辆实际到站误差。

## 8. 6A-ETA2 请求／缓存／限流设计（未实现）

- 按 `hkt:stop:direction:loc_code`合并，同站多静态路线共享一次请求；只对用户选择、展开或可见的verified站牌查询。All不逐个查117站，首页启动不预请求全港。
- 候选自动刷新30—60秒，短缓存15—30秒；仅前台且可见时刷新。手动刷新受同一冷却、inflight合并及失败退避约束。这些是工程建议，不是已获授权频率／配额。
- 共享有界内存LRU（候选64键），不持久化ETA；保留真实receivedAt，过期可附“旧资料”展示但不能标有效live。未来目录／crosswalk换版清理依赖缓存，不重新解析全量索引。
- 总超时候选12秒，涵盖连接、response body及JSON解析等待；每消费者超时／取消结束自己的Loading。同key共享底层请求采用订阅者引用计数，单人取消不影响其他消费者，无消费者才中止底层。请求epoch／generation防止已取消或迟到响应复活。
- 429尊重合法Retry-After（秒或HTTP-date）；无值时指数退避＋抖动，候选30秒起至5分钟；全Provider冷却避免通过不同站牌逃避限制。5xx／断网／JSON异常也有限退避，无递归立即重试。
- 后台停刷、页面退出取消订阅，前台恢复先检查冷却和新鲜度；单站失败不阻塞五种既有交通。timeout／cancelled有明确终态，禁止无限Loading。
- 只需现有fetch／AbortController能力，无新服务器／GPS请求／依赖／SQLite变更。ETA2应另测请求合并、单调用方取消、429全局冷却、背景退出与恢复；本轮仅用failure/httpStatus契约固定错误语义，没有假称已完成调度器。

## 9. 实际适用条件及最小未决项

沿用6A0。运输署XML／GeoJSON的DATA.GOV.HK许可依据不自动扩张至 `api.hktramways.com` 实时资料。本轮无认证公开GET成功，说明存在可研究的技术路径，不等于商业展示／短缓存许可或长期服务保证。

[营办商RPI免责声明](https://www.hktramways.com/en/disclaimer)指出资料参考性质、可变更／中止且不保证连续服务；本轮未从该页找到明确第三方商业API条款、调用配额或一概禁止独立商业实现的文字。未因缺API文档判定接口不可用，也没有把未查明项写成“已授权”。

[独立OpenAPI项目原仓库](https://github.com/ByteLandTechnology/hktramways-openapi)自述为非官方研究／互操作整理，并限制其规范用于商业运营及自动抓取；MIT标识不能替上游授予数据许可。本轮未安装或复制其SDK／规范实现；仅复用6A0公开技术线索，以自有少量响应编写纯解析契约。该项目作者限制也不能直接当成营办商对所有独立实现的商业禁令。

| 项目 | 证据／当前结论 | 最小解决方式 |
| --- | --- | --- |
| 无凭据公众访问 | 本轮5次200；PASS（本次可达） | ETA2维持正常TLS、诚实身份、低频访问；若出现认证／限制则停止，不绕过 |
| 第三方App查询／展示、商用分发 | 尚未查明此后端适用的明确公开使用依据；UNKNOWN | 查明适用的公开服务条款；若确有范围歧义，仅询问官方该直连用途适用规则 |
| 短时内存缓存／数据再展示 | 未发现明确缓存条款；UNKNOWN | 确认是否有保留时间／再展示限制；不先持久化／大量再分发实时数据 |
| 配额／请求建议 | 无公开已确认配额；UNKNOWN | 确认建议频率；遵守429，不宣称候选30—60秒已获认可 |
| 服务稳定性／准确性 | 单时段4份ETA样本，没有SLA或现场准确率；UNKNOWN | 小范围受控实际核验，不扩大并发或伪报长期稳定 |

若既有公开许可明确覆盖上述用途，即可据该依据使用，**不额外要求独立书面授权／合同**。如存在明确商业禁止则调整数据路径；若仅有具体重要歧义，可通过[官方联系渠道](https://www.hktramways.com/en/contact-us/)询问适用条款、短时缓存与频率，不代表用户发信。本轮未代表用户联系任何人，也未重复扩大法律审查范围。

## 10. 自动化与生产隔离验证

| 检查 | 实际结果 |
| --- | --- |
| TypeScript `npx tsc --noEmit` | PASS |
| 新增映射／解析测试 | **18/18 PASS** |
| 页面＋静态电车＋新测试 | **172/172 PASS**（原154＋18） |
| 目录／门禁相关电车子集 | **34/34 PASS**（数据＋preview＋新增） |
| 完整CJS | **298/298 PASS**（原280＋18） |
| Python电车数据 | **7/7 PASS** |
| 原始静态快照重建 `--check` | PASS，6／12／117／427未变 |
| crosswalk重建 `--check` | PASS，确定性输出一致 |
| iOS Metro／Hermes生产导出 | PASS，故意传TRAM_PREVIEW=1仍受现有production gate保护 |
| `git diff --check`及新增文件空白检查 | PASS |

生产导出在 `/tmp/kongdaily-eta1-ios`，Hermes **8,613,259字节**，SHA-256 `781152a9d2569c809972ce8cb764d483fff8891988bdf9b2eca4b66c6675213b`。字节检查未见新纯模块特有错误字符串／营办商API域名／crosswalk文件名；导出文件无与新fixture相同SHA的副本。新模块没有App导入，`scripts/`、`docs/audit-data/`未作为运行时资产引用。此证据说明**本轮新增**的原始响应及映射未接入生产包，不声称原有静态电车代码／TD快照已被完全裁剪。生产电车仍依现有gate关闭，搜索、目录、直接路由与All测试继续通过。

完整回归覆盖原五种交通、HKKF时间表／抵达、收藏与共享四项、自动／下拉刷新、简繁搜索、目录／详情、All统一距离；没有改动这些业务。导出只有现有NO_COLOR／FORCE_COLOR环境提示，无失败；静态导出不等于IPA安装、TestFlight、现场ETA真值或真机内存性能验证。

复现命令：

```sh
npx tsc --noEmit
node --test scripts/test-tram-realtime.cjs
node --test scripts/test-nearby-bus-location.cjs scripts/test-tram-data.cjs scripts/test-tram-realtime.cjs
node --test scripts/test-tram-data.cjs scripts/test-tram-preview.cjs scripts/test-tram-realtime.cjs
node --test scripts/test-*.cjs
python3 scripts/test-tram-static.py
python3 scripts/build-tram-static.py scripts/fixtures/tram/td-tram-2026-11-18.zip scripts/fixtures/tram/td-tram-2026-11-18.json --check
python3 scripts/build-tram-crosswalk.py --check
NODE_ENV=production EXPO_NO_DOTENV=1 EXPO_PUBLIC_TRAM_PREVIEW=1 EXPO_PUBLIC_HKKF_PREVIEW=0 npx expo export --platform ios --output-dir /tmp/kongdaily-eta1-ios
git diff --check
```

执行日志 `/tmp/kongdaily-eta1-{typecheck,cjs,target,page-target,python,rebuild,crosswalk,export}.log`。离线初版测试有1项失败：合成过期样本的分钟字段与接收时间自相矛盾；修正为一致的1分钟样本后重跑，上述最终结果全部通过，没有改变真实fixture或放宽解析规则。

## 11. 新增文件与资源影响

- `src/tram-realtime-data.ts`：隔离纯数据契约，未接入任何正式页面或Provider。
- `scripts/build-tram-crosswalk.py`：可重复的离线多证据映射生成／校验。
- `scripts/test-tram-realtime.cjs`：18项真实固定样本与异常分支测试。
- `scripts/fixtures/tram-realtime/2026-12-01/home.json`、`eta-west.json`、`eta-east.json`、`eta-hvt-west.json`、`eta-hvt-east.json`、`manifest.json`：5份原始响应和取证清单。
- `docs/audit-data/PHASE-6A-ETA1-TRAM-CROSSWALK.json`：审查产物，约187KB；未作为运行时数据引用。
- `docs/PHASE-6A-ETA1-HK-TRAMWAYS-REALTIME-MAPPING.md`：本报告。

共11个新增文件；原始响应约92KB，加manifest约94KB；无新增依赖、无首页初始化／索引／GPS／网络开销。没有改运输署快照、运营覆盖、SQLite v14、版本、Build、官网、隐私政策、Feature Gate、收藏、首页、五种交通业务或已验收UI。未启动DevServer／模拟器、未连接真机、未创建EAS、未执行Git写操作。

## 12. 结论、限制与后续准入

| 维度 | 结论 |
| --- | --- |
| 接口技术可行性 | **PASS（本次小量请求）**：目录和两个主线站牌及HVT两参数可达；无长期稳定性保证 |
| 站牌／目的地映射 | **CONDITIONAL PASS**：97实体／374可上车visit可供隔离实现；20实体暂缓，目的地仅标签级，不强配静态路线 |
| 时间／准确性 | **CONDITIONAL PASS**：ACTUAL／ARRIVED／SCHEDULED及HK时区离线解析通过；HVT路径冲突、来源无生成时间／正式时区契约、车辆真值未验证 |
| 生产使用条件 | **UNKNOWN／待关闭具体缺口**：适用第三方展示、短缓存与配额规则未确认；未证明明确商业禁止，也未虚报已获许可 |
| Phase6A-ETA1 | **CONDITIONAL PASS**，交付后停止 |
| 能否进入6A-ETA2 | **具备提交审核、申请隔离受控实现的技术条件**，需要用户及产品负责人确认；不自动进入、不生产启用 |

推荐6A-ETA2最小范围：已确认主线站牌的独立dev-only请求Adapter＋共享缓存／取消／429退避，站牌级真实目的地展示，解析失败准确回退；明确屏蔽未确认／关闭／只下车入口。把调度器真实异步测试、少数站牌现场时间比对、剩余适用条款问题单独列验收。HVT、特殊总站及多route归属作为独立映射补证，不为追求全覆盖借用别处ETA。未来生产开放另行决策及回归，仍优先完成合理可用的完整ETA体验，不把静态查询定为永久最终方案。

本轮没有需要重复的页面人工视觉验收，因为没有UI改动。产品审核应逐项审查下面97个确认绑定、20个异常实体、HVT两份固定样本和生产未接入证据；**现场ETA准确性、真实设备时钟／网络生命周期、特殊路线及总站仍未验收**。Phase5A6特殊路线及总站人工PENDING状态继续保留；本轮不改为PASS。

## 附录：97项已确认静态身份绑定

仅列站牌级映射，不表示全部班次已准确分配六条静态路线。完整每次停靠绑定和距离／双语／方向证据见JSON。

| TD stopId | 官方繁中名称 | 营办商查询身份 | 可上车visit数 |
| --- | --- | --- | --- |
| 99101 | 柴灣道 (西行方向) | hkt:stop:westbound:02W | 3 |
| 99102 | 新成街 (西行方向) | hkt:stop:westbound:04W | 3 |
| 99103 | 海富街 (西行方向) | hkt:stop:westbound:06W | 3 |
| 99105 | 太康街 (西行方向) | hkt:stop:westbound:10W | 3 |
| 99106 | 太古城道 (西行方向) | hkt:stop:westbound:12W | 3 |
| 99107 | 康山 (西行方向) | hkt:stop:westbound:14W | 3 |
| 99108 | 船塢里 (西行方向) | hkt:stop:westbound:16W | 3 |
| 99109 | 柏架山道 (西行方向) | hkt:stop:westbound:18W | 3 |
| 99110 | 芬尼街 (西行方向) | hkt:stop:westbound:20W | 3 |
| 99111 | 渣華道 (西行方向) | hkt:stop:westbound:22W | 3 |
| 99112 | 健康東街 (西行方向) | hkt:stop:westbound:24W | 3 |
| 99113 | 健康西街 (西行方向) | hkt:stop:westbound:26W | 3 |
| 99114 | 電照街 (西行方向) | hkt:stop:westbound:28W | 3 |
| 99115 | 書局街 (西行方向) | hkt:stop:westbound:30W | 3 |
| 99116 | 北角道 (西行方向) | hkt:stop:westbound:32W | 4 |
| 99117 | 炮台山 (西行方向) | hkt:stop:westbound:34W | 4 |
| 99118 | 木星街 (西行方向) | hkt:stop:westbound:36W | 4 |
| 99119 | 琉璃街 (西行方向) | hkt:stop:westbound:38W | 4 |
| 99120 | 留仙街 (西行方向) | hkt:stop:westbound:40W | 4 |
| 99121 | 維多利亞公園 (西行方向) | hkt:stop:westbound:42W | 4 |
| 99122 | 信德街 (西行方向) | hkt:stop:westbound:44W | 4 |
| 99123 | 邊寧頓街 (西行方向) | hkt:stop:westbound:46W | 5 |
| 99124 | 百德新街 (西行方向) | hkt:stop:westbound:48W | 5 |
| 99125 | 堅拿道西 (西行方向) | hkt:stop:westbound:50W | 4 |
| 99126 | 杜老誌道 (西行方向) | hkt:stop:westbound:52W | 5 |
| 99127 | 巴路士街 (西行方向) | hkt:stop:westbound:54W | 5 |
| 99128 | 柯布連道 (西行方向) | hkt:stop:westbound:56W | 5 |
| 99129 | 汕頭街 (西行方向) | hkt:stop:westbound:58W | 5 |
| 99130 | 機利臣街 (西行方向) | hkt:stop:westbound:60W | 5 |
| 99131 | 分域街 (東行方向) | hkt:stop:eastbound:39E | 5 |
| 99132 | 軍器廠街 (西行方向) | hkt:stop:westbound:62W | 5 |
| 99133 | 金鐘港鐵站 (西行方向) | hkt:stop:westbound:64W | 5 |
| 99134 | 紅棉道 (西行方向) | hkt:stop:westbound:66W | 5 |
| 99135 | 銀行街 (西行方向) | hkt:stop:westbound:68W | 5 |
| 99136 | 畢打街 (西行方向) | hkt:stop:westbound:70W | 5 |
| 99137 | 砵甸乍街 (西行方向) | hkt:stop:westbound:72W | 5 |
| 99138 | 機利文街 (西行方向) | hkt:stop:westbound:74W | 5 |
| 99139 | 文華里 (西行方向) | hkt:stop:westbound:76W | 5 |
| 99141 | 港澳碼頭 (西行方向) | hkt:stop:westbound:78W | 4 |
| 99142 | 干諾道西 (西行方向) | hkt:stop:westbound:80W | 4 |
| 99143 | 修打蘭街 (西行方向) | hkt:stop:westbound:82W | 4 |
| 99144 | 東邊街 (西行方向) | hkt:stop:westbound:84W | 4 |
| 99145 | 西邊街 (西行方向) | hkt:stop:westbound:86W | 4 |
| 99146 | 水街 (西行方向) | hkt:stop:westbound:88W | 4 |
| 99147 | 屈地街 (西行方向) | hkt:stop:westbound:90W | 4 |
| 99148 | 山道 (西行方向) | hkt:stop:westbound:92W | 2 |
| 99149 | 皇后大道西 (西行方向) | hkt:stop:westbound:96W | 2 |
| 99151 | 山市街 (西行方向) | hkt:stop:westbound:100W | 2 |
| 99152 | 士美菲路 (西行方向) | hkt:stop:westbound:102W | 2 |
| 99153 | 爹核士街 (西行方向) | hkt:stop:westbound:104W | 2 |
| 99202 | 北街 (東行方向) | hkt:stop:eastbound:01E | 2 |
| 99203 | 荷蘭街 (東行方向) | hkt:stop:eastbound:03E | 2 |
| 99204 | 皇后大道西 (東行方向) | hkt:stop:eastbound:05E | 2 |
| 99205 | 山道 (東行方向) | hkt:stop:eastbound:07E | 2 |
| 99206 | 屈地街 (東行方向) | hkt:stop:eastbound:09E | 4 |
| 99207 | 水街 (東行方向) | hkt:stop:eastbound:11E | 4 |
| 99208 | 西邊街 (東行方向) | hkt:stop:eastbound:13E | 4 |
| 99209 | 東邊街 (東行方向) | hkt:stop:eastbound:15E | 4 |
| 99210 | 皇后街 (東行方向) | hkt:stop:eastbound:17E | 4 |
| 99211 | 港澳碼頭 (東行方向) | hkt:stop:eastbound:19E | 4 |
| 99213 | 禧利街 (東行方向) | hkt:stop:eastbound:21E | 5 |
| 99214 | 機利文街 (東行方向) | hkt:stop:eastbound:23E | 5 |
| 99215 | 租庇利街 (東行方向) | hkt:stop:eastbound:25E | 5 |
| 99216 | 畢打街 (東行方向) | hkt:stop:eastbound:27E | 5 |
| 99217 | 雪廠街 (東行方向) | hkt:stop:eastbound:29E | 5 |
| 99218 | 銀行街 (東行方向) | hkt:stop:eastbound:31E | 5 |
| 99219 | 美利道 (東行方向) | hkt:stop:eastbound:33E | 5 |
| 99220 | 金鐘港鐵站 (東行方向) | hkt:stop:eastbound:35E | 5 |
| 99221 | 軍器廠街 (東行方向) | hkt:stop:eastbound:37E | 5 |
| 99222 | 盧押道 (東行方向) | hkt:stop:eastbound:41E | 5 |
| 99223 | 柯布連道 (東行方向) | hkt:stop:eastbound:43E | 5 |
| 99224 | 菲林明道 (東行方向) | hkt:stop:eastbound:45E | 5 |
| 99226 | 杜老誌道 (東行方向) | hkt:stop:eastbound:47E | 5 |
| 99227 | 堅拿道西 (東行方向) | hkt:stop:eastbound:49E | 6 |
| 99228 | 波斯富街 (東行方向) | hkt:stop:eastbound:51E | 5 |
| 99230 | 百德新街 (東行方向) | hkt:stop:eastbound:53E | 5 |
| 99231 | 信德街 (東行方向) | hkt:stop:eastbound:55E | 4 |
| 99232 | 維多利亞公園 (東行方向) | hkt:stop:eastbound:57E | 4 |
| 99233 | 興發街 (東行方向) | hkt:stop:eastbound:59E | 4 |
| 99234 | 永興街 (東行方向) | hkt:stop:eastbound:61E | 4 |
| 99235 | 木星街 (東行方向) | hkt:stop:eastbound:63E | 4 |
| 99236 | 炮台山 (東行方向) | hkt:stop:eastbound:65E | 4 |
| 99237 | 北角道 (東行方向) | hkt:stop:eastbound:69E | 3 |
| 99238 | 書局街 (東行方向) | hkt:stop:eastbound:71E | 3 |
| 99239 | 電照街 (東行方向) | hkt:stop:eastbound:73E | 3 |
| 99240 | 健康西街 (東行方向) | hkt:stop:eastbound:75E | 3 |
| 99241 | 健康東街 (東行方向) | hkt:stop:eastbound:77E | 3 |
| 99242 | 渣華道 (東行方向) | hkt:stop:eastbound:79E | 3 |
| 99243 | 芬尼街 (東行方向) | hkt:stop:eastbound:81E | 3 |
| 99244 | 柏架山道 (東行方向) | hkt:stop:eastbound:83E | 3 |
| 99245 | 船塢里 (東行方向) | hkt:stop:eastbound:85E | 3 |
| 99246 | 康山 (東行方向) | hkt:stop:eastbound:87E | 3 |
| 99247 | 太古城道 (東行方向) | hkt:stop:eastbound:89E | 3 |
| 99248 | 太康街 (東行方向) | hkt:stop:eastbound:91E | 3 |
| 99249 | 海富街 (東行方向) | hkt:stop:eastbound:95E | 3 |
| 99250 | 南康街 (東行方向) | hkt:stop:eastbound:99E | 3 |
| 99251 | 柴灣道 (東行方向) | hkt:stop:eastbound:101E | 3 |
