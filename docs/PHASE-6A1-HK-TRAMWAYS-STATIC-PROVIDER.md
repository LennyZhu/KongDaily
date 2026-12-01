# Phase 6A1 · 香港电车静态数据层及 Provider 复用与加固

日期：2026-12-01（香港）。本轮仅静态 Repository／附近 Provider 语义加固，生产 gate 仍关闭，未进入 6A2。

## 1. Git 基线与既有实现

开工 develop，HEAD `553cf9c38ea0e46645824e17facc62113cab8922`（`docs(tram): complete Phase 6A0 integration readiness audit`），工作区干净。用户提交的 6A0 报告及 `docs/audit-data/PHASE-6A0-TRAM-SOURCE-VERIFICATION.json` 均已跟踪。本轮没有切分支、修改 Git 引用或提交。

复用：

- `assets/data/tram-static.json` 及原始冻结 XML／GeoJSON 输入、manifest。
- `scripts/build-tram-static.py`、HK1980 网格交叉核验及 Python 测试。
- `tram-static.ts` 的不可变路线、方向、实体站点和 visit Repository；双语及简繁搜索索引。
- `nearby-tram.ts` 的真实距离及每方向最近有效上车站选择、`affectedTerminus` 提示。
- 既有分类、搜索及直接路由 gate、unknown 来源区轻提示、关闭站点公告 UI，均未调整。

没有实现第二套 Provider、重复数据文件或提前开发营办商实时 loc_code crosswalk。

## 2. 静态快照与核验日期

继续使用 `td-tram-2026-11-18-57e3ae98e234`，sourceUpdatedAt 仍为 **2026-11-18T19:03:25+08:00**。计数 **6 路线／12 方向／117 站点／427 停靠**。

6A0 在 **2026-12-01** 获取的 ROUTE／RSTOP／STOP XML 与 GeoJSON 四份文件哈希均与冻结输入一致，本轮复用已提交的核验证据，不重复联网下载。原 XML 生成日期、HTTP 修改时间、行级更新日期及核验／下载日期各自保留；不将 12 月 1 日冒充源数据更新时间。

静态快照、生成器及冻结输入没有修改。重建 `--check` 逐字节验证通过，未无意义生成新快照版本。

## 3. 上下车权限：问题复现及修复

原 `nearby-tram.ts`：路线模式使用 `scheduledBoardingVisits`，但站点模式的 choices 取 `getTramVisitsForStop` 全量记录。实际复现：西港城 99140 的站点 choices 包含 `td:tram:route:4001:1:40`，该记录 pickDrop=1，仅可下车，不应作为可乘搭路线推荐。

先新增全站扫描的定向回归，未修复时失败，日志 `/tmp/phase6a1-before.log`；修复后通过，没有用更换 key 或删除原数据绕过问题。

### Repository 接口与语义

| 接口／字段 | 含义 |
| --- | --- |
| `getTramVisitsForStop`、方向的 `visits` | 完整官方停靠；保留站序、上下车限制、到达终点 |
| 新增 `getTramBoardingVisitsForStop` | 静态允许上车的停靠：pickDrop **2 或 3** |
| 新增 `getTramAlightingVisitsForStop` | 静态允许下车的停靠：pickDrop **1 或 3** |
| `scheduledBoardingVisits` | 使用同一静态上车接口；不声称实时服务已确认 |
| `verifiedBoardingVisits` | 仅状态明确 active 时提供；unknown 保持空数组 |
| Nearby 的路线／站点 choices | 都使用经过状态过滤的站点及其 `scheduledBoardingVisits` |

新接口返回原有 visit 对象引用的冻结数组，不复制业务实体、不重建方向或改动身份。未知 stopId 返回冻结空数组。静态权限接口本身不承担关闭过滤：例如 99313 的官方允许上车停靠仍可在 Repository 查询，附近服务索引负责排除已关闭站点，避免抹掉历史资料。

站点模式仍保留有业务意义的静态站点记录，但只下车方向不作为可上车 choices；可以出现没有上车 choices 的站点。全港目录、详情完整站序及下车资料保持原样，不把“没有可上车方向”误写为不存在该站。

## 4. 稳定身份、跑马地与特殊名称

- 保留 `td:tram:route:<routeId>`、路线内方向、`td:tram:stop:<stopId>`，visit 键含路线＋方向＋stopSequence；不与 Light Rail ID 混用。
- 相同 stopId 在多个路线／方向／站序的引用独立；同名不同 ID 不合并，不倒转数组生成另一方向。
- 4002／4003 进入跑马地的站序仍为 99302→99303→99307→99304，末次停靠 pickDrop=1；离开仍为 99304→99308→99305→99309→99306，初次停靠 pickDrop=2。
- Nearby 跑马地总站只推荐离开方向；到达记录仍在完整 Repository 和路线详情中。没有暗示无需下车即可同车续乘。
- Python 测试继续覆盖未来同一方向再次停靠同一 stopId 时保留不同 stopSequence，并拒绝重复复合键、断序和缺失名称。
- 原始英文 `Kennnedy Town Terminus` 及太康／太安英文同名异常保留；没有擅自纠正官方源字段或把内部路线 ID 当乘客路线编号。
- 将来 ETA 的 loc_code／direction／destination_code 是独立营办商身份；本轮不绑定、推断或调用网络接口。

## 5. 石塘咀覆盖及状态规则

只修改 `assets/data/tram-service-status.json` 的 **checkedOn：2026-11-23 → 2026-12-01**，依据 6A0 已实际读取并保存的公告。publishedOn 仍为 **2026-09-09**，公告 URL 和双语内容不变。未再扩大授权或运营审计。

- 99313 官方静态记录保留，状态仍为 `temporarily_closed`（用户所述 closed 的实际枚举），附近两种模式均排除。
- 4004／4005 各两个方向的 `affectedTerminus` 提示全部保留，测试明确覆盖四个方向。
- 东行 07E 山道／西行 94W 车厂仅作为公告说明，不改写官方路径。
- 未向 4004／4005 插入运输署 99205 山道，也没有把普通屈地街自动映射成 94W；没有完整替代路径的证据就不生成临时站序。
- 关闭覆盖不自动过期、不自动恢复；需未来真实证据更新。unknown 可展示计划停靠，但不是 active，也不是 closed。
- active 仍要求明确覆盖证据；测试只在隔离 ServiceIndex 模拟恢复，不更改应用实际状态。
- 4C3-FIX1 的 unknown 来源区轻提示及明确关闭警示／官方链接保持不变，没有新增大警告卡。

## 6. 性能及资源

只为两种权限列表增加按 stopId 的会话级惰性 Map。首次需要时过滤，后续返回同一冻结数组；不在模块初始化预建所有上下车数组。最多受 117 个已知站点限制，未知 ID 不占缓存；缓存只保存原 visit 引用，不复制站名、坐标或全量数据。静态模块换版／App 重载时随模块重建，不存在另一份持久搜索索引。

附近查询复用同一上车列表，避免每次半径查询对同站反复创建权限数组。搜索索引和已有 routes／stops 的模块级复用不变。没有为理论性能改造原有顶层模块加载，没有声称 gate=false 就代表原模块完全不打包。

没有新增 GPS、SQLite 或网络请求。REL-02D-FIX1 的10秒／≤50米位置复用保持原样，REL-02D-FIX2 未实施。没有把原始 XML／GeoJSON import 到运行时或新增依赖。未测量真机内存、CPU 或优化百分比，不给出虚构性能收益。

## 7. 修改文件清单

1. `src/tram-static.ts`：上下车权限只读接口、按需缓存，附近服务索引复用上车接口。
2. `src/nearby-tram.ts`：站点 choices 与路线模式统一使用允许上车记录。
3. `assets/data/tram-service-status.json`：仅更新已核实的状态检查日期。
4. `scripts/test-tram-data.cjs`：3 项新增回归，修正旧测试中允许推荐只下车方向的错误期望，补齐300米边界。
5. `docs/PHASE-6A1-HK-TRAMWAYS-STATIC-PROVIDER.md`：本报告。

## 8. 自动化验证与生产门禁

| 检查 | 实际结果 |
| --- | --- |
| TypeScript | PASS，`npm run typecheck` |
| 电车定向 CJS | **PASS 13/13**（原10项＋3项） |
| 完整 CJS | **PASS 255/255**（原252项＋3项），含 Repository／迁移及现有五种交通回归 |
| Python 电车数据 | **PASS 7/7** |
| 静态重建核验 | PASS，原冻结输入及 manifest，`--check` 完全相同 |
| iOS Metro/Hermes production export | PASS，非 EAS Build／签名 IPA |
| `git diff --check` | PASS |

新增回归是：全117站点候选不含只下车停靠且完整终点仍保留；三类权限全量验证、不可变及同实例复用；四个受影响方向提示和禁止虚构替代站序。原测试继续覆盖6/12/117/427、双语／同名异站、跑马地、无效状态拒绝、unknown与active隔离、关站、真实距离升序。300／500／1000／2000 米均做内外边界和邻近模式回归。

完整页面回归继续验证默认 gate=false、电车分类与搜索过滤、旧状态回退、直接路由保护、All 不出现电车；已存在的受控测试可注入 gate 验证内部能力，不等同于正式开放。生产源码 gate 未变，HKKF正式开启未变。SQLite v14、收藏身份、四项置顶、默认300米和距离档位未变。

执行命令：

```sh
npm run typecheck
node --test scripts/test-tram-data.cjs
node --test scripts/test-*.cjs
python3 scripts/test-tram-static.py
python3 scripts/build-tram-static.py scripts/fixtures/tram/td-tram-2026-11-18.zip scripts/fixtures/tram/td-tram-2026-11-18.json --check
NODE_ENV=production EXPO_NO_DOTENV=1 EXPO_PUBLIC_HKKF_PREVIEW=0 npx expo export --platform ios --output-dir /tmp/kongdaily-phase6a1-ios
git diff --check
```

日志：`/tmp/phase6a1-target.log`、`/tmp/phase6a1-cjs.log`、`/tmp/phase6a1-typecheck.log`、`/tmp/phase6a1-python.log`、`/tmp/phase6a1-rebuild.log`、`/tmp/phase6a1-export.log`。导出能证明生产配置可编译，不代表真实设备或TestFlight已验收。

## 9. 后续依赖、限制及验收决定

- **6A1 最终：PASS。具备进入6A2的静态基础条件，须用户及产品负责人确认后再执行。**
- 本阶段无新公开UI且 gate关闭，**不需要为6A1单独开启生产电车做人工验收**。需要代码／产品审查；实际双语大字号、VoiceOver、特殊站台的体验验收可与6A2受控测试合并，未执行的人工项目不标PASS。
- 6A2复用现有详情与搜索，保持完整站序；不要将 Nearby 的上车过滤误用于完整详情。
- 6A3才把电车纳入All聚合及受控UI验证，沿用本次统一上车接口、状态及四档距离；本轮未加All。
- 轨道地图未做，静态参考点不等于轨道polyline。
- ETA仍是优先目标，后续隔离子阶段完成130条营办商方向站点crosswalk、适用使用条件、新鲜度／错误／限流与现场核验；本轮没有生产请求，不把静态go等同于ETA已获准或已实现。
- 电车收藏／首页置顶待6A4确认身份及产品价值后另做；小巴收藏及置顶按用户安排留给6B，本轮未开发或调整其业务。
- 静态快照与当前临时运营仍不同步，受影响方向只有公告提示，不能声称已有完整临时替代路线。未确认实时运营的站点继续unknown。

未修改版本、Build、官网、隐私、依赖或数据库。未启动模拟器、连接真机、创建EAS Build或执行Git写操作。完成后停止，等待审核，不自动进入6A2。
