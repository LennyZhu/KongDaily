# FB-08 港鐵巴士及接駁巴士接入

2026-12-07。基线：develop `f9fca34`，开工工作树干净；用户已验收及提交 FB-07，CJS 494 项，SQLite v15。本轮完整接入已实现，**按用户明确批准升级到 SQLite v16**，等待人工验收及手动提交。未改版本号／Build、未执行 Git 写操作、未启动模拟器、Dev Server 或 App／EAS 构建。

## 根因与完成范围（代码证据）

原 `src/bus-routes.ts` 的 `busSources` 只有 kmbLwb／citybus／nlb，没有港鐵巴士目录、站序及 POST ETA adapter；v15 的 source CHECK 也拒绝新营办商。因此 K65 搜不到属于整类来源尚未接入。

现在使用独立 `mtrBus` 来源，繁中「港鐵巴士」、英文「MTR Bus」，仍属现有巴士分类。复用 FB-06 分组和走线选择、FB-07 搜索排序，不新增交通类型或 Tab。

| 已接入功能 | 实际实现与身份保护 |
| --- | --- |
| 全域搜索／查看全部、独立巴士搜索 | `bus-data.ts` 提供随包目录；`bus-route-groups.ts` 按官方方向及真实终点分组；沿用完全匹配 > 前缀 > 包含，分组排序后才截取。特殊走线的官方名称也参与匹配 |
| 方向与走线、精确导航 | `mtr-bus-static.ts`／`bus-stops.ts` 使用 `MTR-BUS:<REFERENCE_ID>:<O或I>`，保留 REFERENCE_ID、lineRef、方向；仅提供 CSV 实际存在的组合。不生成 service_type |
| 附近路线／车站模式、站点详情 | `nearby-bus-data.ts` 一次导入 675 个真实站点；`nearby-stop-routes.ts` 复用内存反向索引，先生成真实候选再展示分组；不跨站牌合并，不丢 seq |
| 路线详情及地图 | 复用现有详情、方向／走线选择、所选站同步和地图导航；全部站序及坐标来自官方 CSV。循环线显示官方路线名。没有已验证的道路轨迹时只显示真实站点，不伪造道路折线 |
| ETA | `mtr-bus-eta.ts` 精确匹配 routeName＋lineRef＋busStopId＋有效停靠序号，接入路线／站点详情、附近、收藏及首页现有前台订阅 |
| 收藏／首页新增常用交通 | `bus-favorites.ts` 保存真实 referenceId、lineRef、方向、stop_id、seq；mode 仍为 bus，沿用四个共享置顶名额与原排序。旧收藏不合并、不迁移身份 |
| 双语与来源披露 | `i18n.ts`、既有紧凑巴士卡片及详情增加开出／计划预报语义；`compliance-credits.ts` 增补港鐵巴士来源及原有港铁署名 |

FB-07 联营映射、现有其他营办商与另外五种交通的业务逻辑保持原有行为。批准的后续 **89 个联营编号及城巴未覆盖方向** 已记入现有开发路线图；本轮没有实施该独立任务。

## 官方数据证据与可重复构建

本轮只下载两份全量 CSV、两份技术规范，并分别采样 K65、K65A、506 各一次 POST；没有逐条查询全部路线 ETA。使用最新版目录的实际记录，不用 PDF 的旧路线举例推断仍在营运。

| 指标 | 数量 |
| --- | ---: |
| 路线编号 | 26 |
| REFERENCE_ID 走线 | 41 |
| 有实际站序的走线方向／不同 lineRef | 56 |
| 完整停靠记录 | 855 |
| 不同 STATION_ID | 675 |

完整编号：506、K12、K14、K17、K18、K51、K51A、K52、K52A、K52P、K53、K53S、K54、K54A、K58、K65、K65A、K66、K68、K73、K74、K75A、K75P、K75S、K76、K76S。**目录收录不代表查询当时正在营运**。

资源目录更新日 **2026-09-28**；两份 CSV 的 HTTP Last-Modified 均为 **2026-09-27 13:31:32 UTC**，本轮擷取时间 **2026-12-07 22:42:52 HKT**。新静态包 `assets/data/mtr-bus-static.json` 为 240,407 字节，包含来源、日期、SHA-256 及全部真实站序。

- [官方路线 CSV](https://opendata.mtr.com.hk/data/mtr_bus_routes.csv)，SHA-256 `4ec827f81e96a2a992b8671043410be0dba9b3d5d0a62832ebe829ddd0236508`。
- [官方站点 CSV](https://opendata.mtr.com.hk/data/mtr_bus_stops.csv)，SHA-256 `e30021b8e9816f646c10c812645667f476a27ebdea6ec4d796bc2a2c50a84a71`。
- [路线与站点数据集](https://data.gov.hk/en-data/dataset/mtr-data-routes-fares-barrier-free-facilities)、[ETA 数据集](https://data.gov.hk/tc-data/dataset/mtr-mtr_bus-mtr-bus-eta-data)。
- [API 规范 v1.14](https://opendata.mtr.com.hk/doc/MTR_BUS_API_Spec_v1.14.pdf)、[数据字典 v1.20](https://opendata.mtr.com.hk/doc/MTR_BUS_DataDictionary_v1.20.pdf)，均于 2026-09-28 更新；本轮已阅读相关字段表，PDF 只放临时目录，没有复制进仓库或 App。

构建工具 `scripts/build-mtr-bus-static.py` **不联网**，输入官方原始 CSV，验证路线、方向、lineRef、坐标、原始 seq 及引用完整性，再生成随包数据：

```sh
python3 scripts/build-mtr-bus-static.py \
  --routes /path/to/mtr_bus_routes.csv \
  --stops /path/to/mtr_bus_stops.csv \
  --captured-at 2026-12-07T22:42:52+08:00 \
  --updated-on 2026-09-28
```

本轮用同一份 CSV 字节重新执行构建函数，产物与随包 JSON **逐字节一致**。日后官方 CSV 可变，重现本轮快照须先比对上述哈希，不能把新下载数据冒充本轮数据。

数据边界：K73 回程原始 seq 有间隔，保留原值、不重新编号。22 条同 ID 元数据差异全部是站名差异，坐标最大差为 0 米；保留各走线的原始站名，附近物理 ID 索引取首条元数据，构建器拒绝同 ID 坐标冲突。目前 56 条走线内均没有重复 STATION_ID；仍保留序号身份，未来出现无法由 API 区分的同 ID 多次停靠时返回未匹配，不猜测 ETA。

## 关键路线及 ETA 实测

| 路线／走线 | 实际方向与 lineRef | 停靠数 |
| --- | --- | ---: |
| K65 | O／K65_LFS | 23 |
| K65 | I／K65_YLS | 19 |
| K65A | O／K65A_LFS | 13 |
| K65A | I／K65A_TSWS | 11 |
| 506 常规 | O／506_SL；I／506_TMFP | 12／14 |
| 506-1 | 仅 O／506_GG_TMS | 按原 CSV 完整保留 |

K65 普通搜索有两个真实方向，K65A 独立存在；506 的特殊走线与单向身份保留，K18 等循环线保留官方标识及名称。展示层可把同编号、同官方方向、同真实终点的走线集中展示，底层成员和默认打开的精确走线仍完整保留；不同终点继续独立。

官方 [ETA POST 端点](https://rt.data.gov.hk/v1/transport/mtr/bus/getSchedule) 请求只含 `language`、`routeName`，例如 `{"language":"zh","routeName":"K65"}`。三份真实响应保存在 `scripts/fixtures/mtr-bus-eta.json`，标明采样时间，**仅供离线测试，不进入产品预报**。

- **实际 K65／506**：`status="0"` 同时带有效 bus[] 和测试警示 footer。规范的 0 也可表示警示，不能仅凭 status=0 抹掉有效预报。现在按实际站点、lineRef、停运状态及有效时间处理，保留官方警示。两个样本首站均含 `arrivalTimeInSecond="108000"` 占位值，同时有有效 departure 字段；中途站有有效 arrival 字段。
- **实际 K65A**：本次 `status="0"`、busStop=[]，官方标题「到站時間暫時未能提供」。显示空预报及实际备注，不判断整条路线停运，不伪造时间。
- **时间语义**：非循环走线第一停靠使用 departureTime，界面显示「下一班預計開出／Next estimated departure」「首站開出／Departure from first stop」；其他停靠使用 arrivalTime。isScheduled=1 显示「時間表預報／Scheduled estimate」，紧凑列表逐班标「計劃／Scheduled」，不冒充实时预测。
- **过滤与失效**：跳过负值、非法值、108000、已离开及无服务文字；站点 isSuspended=1 不展示 ETA；只保留当前真实 lineRef。旧响应仍使用原接收时间及源时间，沿用 120 秒过期处理；不凭相同分钟数删班次。
- **请求复用与刷新**：同 routeName＋language 的不同站点共享同一 POST 和原响应接收时间。最多缓存 12 份，刷新不得早于 max(60 秒, appRefreshTimeInSecond)；手动刷新也不能绕过源响应有效期。复用 20 秒超时、前台生命周期、最后一个订阅者取消才中止底层请求、429 至少 60 秒退避。没有全路线预取、后台轮询或新增定位。

## v15 → v16 原位迁移（已批准、已验证）

批准前已用原建表语句在隔离 SQLite 验证：v15 拒绝 mtrBus。用户明确批准后，`database.ts` 在原有 **单一 withExclusiveTransactionAsync** 内调用 `database-mtr-bus-migration.ts`：

| 表 | 唯一必要变化 |
| --- | --- |
| bus_route_cache、bus_stop_cache | source CHECK 增加 mtrBus，保持原列及主键 |
| nearby_bus_sources、nearby_bus_stops | source CHECK 增加 mtrBus，恢复原坐标索引，保持原列及主键 |
| bus_favorites | source CHECK 增加 mtrBus；末尾加可空 mtr_reference_id、mtr_line_ref；旧行均为 NULL。新 MTR 行要求真实走线／方向字段，service_type 与 nlb_route_id 必须为空 |

仅重建上述五张 source 约束表，逐列 INSERT SELECT 复制；保存 ID、时间戳、所有旧服务字段及旧 pin_order。临时移除并恢复三条依赖巴士收藏的触发器；`home_transport_pins` 原 DDL、四个位置和记录不改，其他表不改。PRAGMA user_version=16 和 foreign_key_check 同属迁移事务；任意步骤失败均回滚全部 DDL、数据和版本。没有关闭外键、重置数据库或删除收藏的兜底。

**验证使用真实提交 f9fca34 生成的 v15 sqlite_master 结构**（`scripts/fixtures/database-v15.sql`），在临时文件 SQLite 插入具有旧来源／变体、搜索历史、其他交通收藏及四个置顶位置的数据；没有读取或改写用户设备数据库。测试执行实际 App 数据库入口／迁移代码，核对每张旧表的每个旧列，并验证：

1. v15 原位升级及新两列 NULL、home 表 DDL 不变、四个位置不变、外键启用及检查通过。
2. 删除附近临时旧表后、删除收藏旧表后、写入版本 16 后，分别故障注入；全部恢复精确 v15 DDL、数据、版本，再次启动可成功升级。
3. 重复启动不重复复制或重置数据；全新安装 v16 的 integrity_check、foreign_key_check、目标触发器及四名额约束正常。
4. 新 MTR 收藏完整身份写入／读回／导航／置顶、重复保存；既有 v8 至 v15 升级、备份恢复、混合交通置顶及回滚测试继续有效。

## 合规、隐私及未覆盖范围

**本轮证据结论**：CSV／API 分别由官方 DATA.GOV.HK 资源发布，权利人为香港铁路有限公司。平台 [使用条款 v1.2](https://data.gov.hk/tc/terms-and-conditions) 提供附条件的商业／非商业复制及分发依据，要求来源及权利人署名、不得暗示认可等；沿用项目既有港铁署名及免责处理，随包数据和 App「資料來源」保留相关信息。技术 PDF 的文档版权／保密表述与开放数据再利用分开处理，不分发 PDF，也不宣称取得港铁特别书面授权。本轮未发现该 CSV／API 资源另有明确禁止随包数据或短时缓存的条件，接入保持启用。

隐私实际变化：新增 `rt.data.gov.hk` 的 MTR Bus POST，仅传路线编号和语言；源服务仍可接收 IP 等连接信息。不发送 GPS、收藏清单、账号或搜索原文，不加入第三方 SDK／分析，不增加后台行为；附近距离仍在设备计算。既有政策已披露公共交通请求、港铁服务和连接信息，但当前文案只明确写港铁／轻铁预报，**建议 1.5.0 发布前统一补充港鐵巴士、上述两字段及短时内存缓存**。本轮已补 App 资料来源，未改已发布隐私政策版本、日期或官网。

未覆盖／待真机确认：目录外、无官方站序或已从现行 CSV 移除的旧 API 示例路线不补造；没有为全部 26 个编号证明采样时正在营运。K65A 本次无有效预报，需在实际服务时段人工复核。没有新增 MTR 道路轨迹、票价映射、车辆定位或未核实联营映射。自动化采用真实 SQLite 和已安装 RN Yoga，不能替代设备原生字体、VoiceOver、权限及系统地图验收。

性能：静态包约 235 KiB；首次附近准备一次性插入新增 675 行，此后沿用 FB-04 内存准备、候选快照和 5 分钟复用；旧三家数据日期不被覆盖。路线与站名读取直接使用随包内存，搜索和切换不新增逐路线网络请求。新 ETA 只由现有可见前台目标触发，同路线共享响应；既有联营 ETA 逻辑未改。

## 验证结果与人工验收

- `npm run typecheck`：PASS。
- 按要求仅运行 **一次完整** `node --test scripts/test-*.cjs`：509 项，首轮 507 PASS、2 FAIL；两项都是旧基线测试断言（来源列表缺 mtr-bus、Schema 固定 v15），不是功能失败。已补充来源署名校验并更新 v16 预期，`test-compliance.cjs`＋`test-search-history.cjs` 定向复测 **12/12 PASS**；没有再次运行全套。全部 509 项均已有本轮通过结果，但不将首轮记成 509/509 单次 PASS。
- 新增 MTR 定向测试 **15/15 PASS**：含三处迁移故障回滚、全新安装、重复启动、精确身份、全目录、搜索／方向／走线、真实距离／地图、实际 ETA 回放、无效／停运、请求共享／取消／过期／退避及双语详情。
- 相关布局：Home 实际组件 Yoga **570/570** 场景及 FB-06D 走线选择 **18/18** 场景通过（确定性文字度量，不是 iOS 字体测量）。六个变更 UI 文件静态设计扫描无发现；React 检查保留前台订阅、请求去重、现有操作与无障碍组件。
- 官方 CSV 重建逐字节一致。`git diff --check`：PASS。

人工验收清单：

1. 用已有 v15 安装数据升级，核对旧收藏、特殊变体、搜索历史、四个混合交通置顶及次序；重新启动再核对。另测全新安装。
2. 繁中／英文在全域及查看全部、独立巴士搜索 K65、K65A、506：K65 两方向、K65A 独立、506 特殊走线不串；K18 循环、K73 原始站序正确，完全匹配先于前缀／包含。
3. 到港鐵巴士范围或手动选区，在全部／巴士、路线／站点模式查看真实站牌、直线距离；进入详情、切方向／走线、选站、地图及系统导航，确认身份与目标同步。
4. 实际服务时段检查 K65 首站开出与中途到站、计划标识、官方警示；K65A 无预报时如实提示。不同方向／站点不混用；断网、429、后台／返回前台、两站同路线共享及手动刷新正常。
5. 收藏并从首页新增常用交通置顶 MTR Bus；四名额已满时保持旧记录，取消／排序／重启正确；606 联营、城巴 14 及其他五种交通回查。
6. 大字号、窄屏、VoiceOver、长中英文名、暖缓存及附近 5 分钟快照体验；资料来源署名可见。发布前统一核对隐私文案。

本轮在此停止，等待用户人工验收及手动提交。
