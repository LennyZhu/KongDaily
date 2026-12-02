# Phase 6A-ETA2 · 香港电车实时 Provider 与受控页面接入

日期：2026-12-02（香港）。**自动化 PASS；阶段 CONDITIONAL PASS，等待用户 iPhone 人工验收及产品审核。生产电车及 ETA 继续关闭。** 本轮没有进入 ETA3。

## 1. Git 与发布基线

开工 `develop` 工作区干净，HEAD 与 `origin/develop` 均为 `f5de8928c54f4ebeaff0e98b6fc5baa888c8857b`，ETA1 已由用户提交。正式版本仍为1.3.0 Build6，SQLite v14，四个共享首页置顶、默认300米及四档距离、五种已开放交通保持不变。

复用 ETA1 的97实体／374可上车visit确认范围、纯解析模块、130记录的目录证据和确定性crosswalk生成器。未扩大映射、修改运输署6路线／12方向／117实体／427停靠快照或运营覆盖。15个歧义、4个未映射、1个关闭实体继续留待专项核验。

## 2. 运行时映射与追溯

新增 `scripts/build-tram-eta-runtime.py`，完全离线：先将审查JSON与ETA1生成器重建结果比较，再投影到 `assets/data/tram-eta-mapping.json`。

产物 **17,614字节**，对比完整审计JSON186,847字节，约减少90.6%；只包含：schemaVersion、静态版本、营办商原始目录SHA、审计产物SHA、97个可靠绑定及374个完整visit键、12个目的地代码与双语标签。没有坐标副本、原始home、新闻、debug、候选列表或另建一套静态Repository。

`tram-eta-mapping.ts` 复用原Repository验证：

- 静态版本、元数据格式、站牌方向身份唯一。
- 每个visit确实存在于该stop，允许上车且无重复引用。
- 关闭覆盖优先；失配时整个索引安全拒绝，页面回退“暂未支持”，不猜别站。
- 首次受控查询才建立一次复用索引；普通首页／Nearby不触发该索引查询或网络访问。
- 站点返回全部独立绑定，路线使用完整visit键；未来多个已核验方向可分别表达，不默认取数组首项。合成测试验证此能力，不改变真实97／374覆盖。

生成／校验：

```sh
python3 scripts/build-tram-eta-runtime.py
python3 scripts/build-tram-eta-runtime.py --check
```

输入或静态数据换版时先重审crosswalk，再重建投影；不能仅更新版本字段或跳过校验。

## 3. 独立 Provider 与共享身份

`tram-eta-client.ts` 负责请求与内存资源；`tram-eta.ts` 提供页面共享的单例。复用现有fetch、AbortController、`nextTrainClock` 与ETA1 `normalizeTramEta`。现有HKKF请求工具未直接套用，原因是本轮要求“最后一个消费者取消才终止底层请求”、20秒缓存及不同限流策略；没有改动其他交通的客户端。

唯一请求身份为 `hkt:stop:{direction}:{loc_code}`，URL为：

```
https://api.hktramways.com/api/v1/tram-eta/{loc_code}/{direction}
```

页面只能提供来自可靠映射的target，单例再次核对stop／loc_code／direction。无映射、关闭、仅下车、版本失配不会发请求。普通路线详情没有selected visit时不创建订阅。无运行时home目录下载、附近逐站请求或首页预热。

HTTPS正常验证、`credentials: omit`、Accept JSON；无App伪装、API Key、Token、私有SDK、隐藏接口或认证绕过。401／403会停用该单例并取消其他在途请求；如真实访问出现认证或明确使用限制，应停止该路径并报告，不尝试规避。

## 4. 合并、缓存、取消与总超时

| 项目 | 实现 |
| --- | --- |
| 同key并发 | 一个共享flight，多消费者分别订阅 |
| 单消费者取消 | 该Promise以cancelled结束，不影响仍在等待的消费者 |
| 最后消费者取消 | 删除flight、清计时器、中止底层；迟到响应不能回写 |
| 总超时 | 12秒，覆盖fetch、headers及response.text等待；超时结束所有本次消费者 |
| 请求状态保护 | flight身份＋finished标志＋页面controller身份，取消／超时旧请求不能覆盖新请求 |
| 新鲜缓存 | 20秒；路线上车visit与站点详情共享同key数据 |
| 手动刷新 | 20秒内复用真实缓存，不改变receivedAt；之后可请求新数据，仍受全局冷却／合并限制 |
| 有效上限 | 单调时钟年龄达到90秒即stale，不继续标有效实时 |
| 有界缓存 | 最大64个站牌方向键，LRU；构造参数拒绝无效上限 |
| 持久化 | 不持久化ETA，不使用SQLite或后台任务 |

成功缓存只有规范化ready／noForecast结果；失败不覆盖最后的成功缓存，也不把缓存读取伪装成新接收。每次消费者读取／页面时钟更新都会按当前时间判断是否仍有效；已经过了绝对预报时间的行独立标旧资料。手动刷新失败时页面优先显示本次失败状态，不宣称仍是最新预报。

接收点捕获真实wall＋monotonic；缓存年龄使用monotonic，wall与monotonic变化相差超过5秒则判时钟不可靠。明显跳变后不复用该键旧缓存；没有把本地receivedAt冒充来源generated timestamp。未来服务端未提供授时契约前，无法保证异常设备时钟下的真实绝对时间，这个限制仍保留。

## 5. 限流、退避与生命周期

- HTTP429解析Retry-After秒数或HTTP-date；日期优先以HTTP Date作参考，否则使用本地wall。至少遵守退避时间，明确的更长Retry-After优先。
- 冷却属于整个Provider，不能通过换75E／76W或不同路线逃避。已有成功缓存可供参考，不产生新请求。
- 网络、5xx、异常JSON、source不可用等失败采用30秒起、指数至5分钟并加少量抖动的有限退避；成功清除连续失败计数。没有递归重试或后台重试定时器。
- `useTramEta` 复用Expo Router focus生命周期：离开页面／切换target取消本页订阅，后台取消不必要请求并结束Loading；回到前台更新缓存时钟，**不自动发真实请求**，可以主动刷新。
- 页面1秒轻量时钟用于倒计时／新鲜度，本身不调用接口。45秒自动刷新分支可通过依赖注入做mock验证，集中能力 `automaticEta=false`，实际页面没有开启入口。
- 初次主动进入一个可靠站点／带可靠上车visit的详情会查询一次；再次进入先按共享缓存／冷却规则处理。连续刷新、自动策略与手动策略相遇时均只共享同key的一个flight。

所有参数都是工程边界，不是营办商授权配额或服务承诺。

## 6. 站点与路线详情

复用原 `src/app/tram/[kind].tsx`，没有创建新页面、改旧站序或Nearby卡片。

### 站点详情

保留原中英文站名及地图入口；在地图／关闭公告之后、可乘搭路线之前加入 `TramArrivals`。可靠绑定显示真实营办商站牌，例如76W与西行，不显示运输署stopId。相同站牌的多个静态路线不会复制同一预报组件。

没有可靠绑定仅显示简洁“不支持此站实时预报”，保留静态查询；关闭99313继续显示原公告，不创建实时区或上车请求。未来多个可靠方向绑定分别呈现。

### 路线详情

只在已有可靠selected visit的高亮站点旁显示预报。绑定核对routeId／directionId／stopSequence对应的完整visit及stopId、pickDrop。切方向使旧selected无效时立即卸载预报并取消订阅；切回来可复用同站缓存。无所选上车站的普通路线不请求整条线路。

区域标题固定“此站到站預報／Arrivals at this stop”，并说明包含该站不同目的地，**不是当前静态routeId的班次列表**。ETA1没有真实完整路径证书，本轮也没有新增证书；不以destination、名称或debug.route_code推断路线归属。

## 7. 状态、目的地与时间

- 目的地优先用精确destination_code对应的源双语标签；未知code保留响应原始destination，不自译、不强配静态路线。
- ACTUAL显示有效剩余时间或Due，不解释为已经抵达。
- ARRIVED显示“已到站／Arrived”，不生成0分钟。
- SCHEDULED只显示“預定開出／Scheduled departure”及开出时间，不混作抵达倒计时。
- 空列表为“暂无到站预报”，不声称停驶。source=false、HTTP、超时、429、坏JSON、方向／站牌不匹配均有准确终态。
- 超时提示可稍后重试；429提示等待，不诱导连续点击绕过冷却。
- 接收时间明确标为“資料接收時間／Data received at”，不是上游更新时间；时间显示香港时间，跨日显示日期，解析不依赖设备时区。
- 超过90秒、个别班次已过预测时间或时钟跳变时不继续展示为有效live；旧行保留可读的过期提示。
- unknown运营状态不会因为收到ETA而变active。仅ETA预览中的来源说明改为“路线及停靠为静态资料”，避免整个页面自称只有静态资料；静态预览的既有说明不变。

组件沿用surface、brand primary、圆角及现有字号；文字可换行、没有固定卡高／强制截断，刷新点击区使用44pt `touchTarget`。标题header、按钮role／busy／disabled、成组预报与状态文字可供读屏；中文／英文静态渲染测试通过。真实VoiceOver、长英文及Dynamic Type视觉仍待用户验收。

## 8. 开发预览与生产隔离

只有下列条件全部成立：`__DEV__=true`、非production、TRAM_PREVIEW=1、TRAM_ETA_PREVIEW=1，才创建可查询的页面入口及启用单例。默认／仅静态预览不会发ETA请求。

静态预览保留：

```sh
EXPO_PUBLIC_TRAM_PREVIEW=1 npm start -- --clear
```

受控手动ETA预览：

```sh
EXPO_PUBLIC_TRAM_PREVIEW=1 EXPO_PUBLIC_TRAM_ETA_PREVIEW=1 npm start -- --clear
```

命令由用户手动执行；本轮Codex未启动DevServer、模拟器或连接设备。

`tramCapabilities.realtimeEta=false`不变。新增集中 `tramPreviewCapabilities` 只表达受控开发能力，`automaticEta=false`始终保持。生产误传两个变量也无法开放电车页面、搜索、All或发电车ETA请求。没有新增普通设置、收藏、首页置顶或深链接绕过能力。

## 9. 生产产物与资源体积

以下是ETA2初版导出记录；本次FIX1按指定范围未重新执行Metro／Hermes导出，不将旧产物哈希当作FIX1最终产物。

双预览变量故意设1、`NODE_ENV=production EXPO_NO_DOTENV=1`的iOS Metro／Hermes导出成功。最终目录：`/tmp/kongdaily-eta2-ios-final`。

Hermes：**8,666,720字节**；SHA-256 `ba21418257e328d0307218e574821b3dbf3eedf2dd3d5974cbdd504afc4cc71b`。

**如实说明：精简allowlist及Provider代码可以出现在生产bundle依赖图中**，字节检查也可找到接口域名和hkt:stop。功能门禁是禁止可达性与请求，不等同编译裁剪；不宣称生产产物完全不存在电车代码。必要精简JSON仅17,614字节，没有把约187KB审计资料作为运行时导入。

产物未见 `location_polygon`、`should_show_in_picker`、`maxCandidateDistanceMetres`、审计basis标记；逐文件SHA检查未发现完整审计JSON及原始响应副本。运行时没有导入scripts/fixtures或docs/audit-data。原官方静态快照仍按既有架构保留，不另外打包XML／GeoJSON副本。

导出不是签名IPA／TestFlight或真实车辆精度证明；日志仅有NO_COLOR／FORCE_COLOR环境警告，没有本轮导出失败。

## 10. ETA2初版自动化实际结果（FIX1最新结果见第14节）

| 检查 | 结果 |
| --- | --- |
| TypeScript | PASS |
| 映射、解析、Provider、hooks、门禁、静态及页面定向 | **199/199 PASS** |
| 其中Provider／运行时映射 | **14/14 PASS** |
| hooks生命周期／mock45秒策略 | **3/3 PASS** |
| ETA1解析映射 | **18/18 PASS**，保持通过 |
| 完整CJS | **324/324 PASS**，原298＋26 |
| Python数据测试 | **7/7 PASS** |
| 原冻结快照重建 | PASS，6／12／117／427未变 |
| ETA1 crosswalk重建 | PASS，97／374及20个暂缓实体未变 |
| 精简runtime投影重建 | PASS，17,614字节一致 |
| 两预览变量production导出 | PASS |
| UI静态detector | 无报告项；不等同真机视觉通过 |
| `git diff --check`及新增文件空白检查 | PASS |

新增26项：Provider／投影14、hooks3、页面7、门禁2。真实异步mock验证同key合并、独立／全取消、fetch与body挂起超时、晚响应、缓存20秒／90秒、wall跳变、429秒及日期、跨key冷却、有限退避恢复、64键上限、认证限制停用。页面验证两语站牌／目的地、ACTUAL／ARRIVED／SCHEDULED、错误／空状态、切方向与后台退出、静态预览不显示实时区；hook mock验证45秒与连续触发不重复请求。

初版测试曾因离线fixture的旧绝对时间在模拟退避恢复后已经过期而失败，改用明确空预报验证恢复；页面文本子节点数组断言也已修正。没有改真实固定响应或放宽业务校验，最终上述全部通过。

复现命令：

```sh
npx tsc --noEmit
node --test scripts/test-tram-realtime.cjs scripts/test-tram-eta-client.cjs scripts/test-tram-eta-hooks.cjs scripts/test-tram-preview.cjs scripts/test-tram-data.cjs scripts/test-nearby-bus-location.cjs
node --test scripts/test-*.cjs
python3 scripts/test-tram-static.py
python3 scripts/build-tram-static.py scripts/fixtures/tram/td-tram-2026-11-18.zip scripts/fixtures/tram/td-tram-2026-11-18.json --check
python3 scripts/build-tram-crosswalk.py --check
python3 scripts/build-tram-eta-runtime.py --check
NODE_ENV=production EXPO_NO_DOTENV=1 EXPO_PUBLIC_TRAM_PREVIEW=1 EXPO_PUBLIC_TRAM_ETA_PREVIEW=1 npx expo export --platform ios --output-dir /tmp/kongdaily-eta2-ios-final
git diff --check
```

日志 `/tmp/kongdaily-eta2-{ts,target,all,python,static,crosswalk,runtime,export}.log`。本轮**0次真实营办商接口请求**；所有错误、限流、并发及页面响应都是固定样本／mock，没有对真实接口制造压力。ETA1的公开可达性证据仍保留，不能把本轮mock PASS写成最新网络实测或现场准确率。

## 11. 新增与修改文件（15个）

新增：

1. `assets/data/tram-eta-mapping.json`：精简查询allowlist及目的地标签。
2. `scripts/build-tram-eta-runtime.py`：离线可追溯投影与校验。
3. `src/tram-eta-mapping.ts`：按原Repository校验、解析stop／visit。
4. `src/tram-eta-client.ts`：共享请求、缓存、取消、总超时、全局退避。
5. `src/tram-eta.ts`：受集中门禁控制的共享单例。
6. `src/tram-eta-hooks.ts`：focus／AppState／时钟生命周期，默认仅主动查询。
7. `src/components/tram-arrivals.tsx`：共用站牌级展示。
8. `scripts/test-tram-eta-client.cjs`：14项映射及真实异步测试。
9. `scripts/test-tram-eta-hooks.cjs`：3项生命周期及mock轮询测试。
10. `docs/PHASE-6A-ETA2-HK-TRAMWAYS-REALTIME-PROVIDER.md`：本报告。

修改：

11. `src/tram-feature.ts`：独立ETA opt-in与开发有效能力。
12. `src/app/tram/[kind].tsx`：站点／所选上车visit最小接入，方向切换清理。
13. `src/i18n.ts`：两语ETA状态、站牌、接收时间及静态说明。
14. `scripts/test-nearby-bus-location.cjs`：7项真实组件渲染及生命周期回归，mock注入。
15. `scripts/test-tram-preview.cjs`：双开关生产拒绝矩阵与单例隔离。

未修改其他五种交通、Nearby业务、首页、SQLite、收藏、四名额、版本、Build、EAS、依赖、官网、隐私、静态源或运营覆盖。没有Git写操作。

## 12. iPhone手动验收路径（PENDING）

按第8节受控命令由用户启动。仅在真实服务时段低频查看／刷新，不打开全港并发请求。

入口：附近交通 → 電車 →「···」→ 查看全港路線及車站 → 按站点，搜索下列名称，辨别官方静态名字中的方向后进入。完整目录不依赖GPS。

| 搜索词／英文 | 应见站牌 | 验收定位参考（内部身份，不在UI展示） |
| --- | --- | --- |
| 文華里／Man Wah Lane，西行 | 76W | stop99139；4001方向1站序39 |
| 健康西街／Healthy Street West，东行 | 75E | stop99240；4001方向2站序28 |
| 柴灣道／Chai Wan Road，西行 | 02W | stop99101；4001方向1站序2 |
| 堅拿道西／Canal Road West，西行 | 50W | stop99125；4001方向1站序26 |
| 金鐘港鐵站／Admiralty MTR Station，东行 | 35E | stop99220；4001方向2站序9 |

1. 先只开静态预览：上述页面仍保持原静态功能，无实时区／请求。两开关均开后，进入可靠站点应有一次实际请求，站牌方向正确、无需GPS。
2. 比对真实响应与官方同时间资讯：实际目的地、到站／即将／已到、接收时间准确；不要求固定分钟数，暂无预报也可能是正确源结果。需在站牌现场同步比对实际车辆；模拟器不能证明准确率。
3. 站点上有多条静态路线时，实时区只出现一次。由“可乘搭路线”进入带该visit的路线详情，显示“此站到站预报”及同一站牌，不能自称当前静态路线班次。
4. 20秒内在站点与所选路线间切换／刷新，接收时间不应凭空更新；如使用开发网络面板，可确认共享缓存／inflight。20秒后单次刷新可取新数据，仍可能因上游冷却而等待。
5. 路线切相反方向，旧选站预报消失；切回原方向可重用缓存。打开没有selected visit的普通路线，不能自动查全部站。
6. 跑马地99304、西港城同名总站等未核验实体显示简洁未支持，静态信息、地图及完整目录正常。石塘咀仍明确关闭；只下车终点不能变成上车ETA入口。
7. 开启页面时断网／请求未返回，12秒内Loading结束；恢复网络后按退避等待再刷新，不应持续空转。429测试使用mock，不主动对营办商制造429；真实401／403则停止该路径并报告。
8. 请求中退出页面、快速切换站点／方向或App进后台，再返回：不能显示别站旧数据、复活取消请求或无限Loading。后台回来不自动轮询，点击刷新后按规则恢复。
9. 留页面90秒不刷新，旧资料提示出现，不继续标为有效实时。接收时间始终保留真实语义；可验证非香港设备时区仍显示香港时间，跨日不误当同一天。
10. 中文、英文、大字号、VoiceOver检查长目的地、状态、刷新busy／disabled、44pt热区；不裁切关键信息、不重复大型unknown提示。
11. Nearby All／单类四半径、GPS／手动地标、完整目录、电车静态搜索详情及HKKF时刻／抵达快速回归；Nearby不批量请求ETA，首页／收藏没有本轮电车变化。
12. 关闭实时开关恢复仅静态；production双开关误传仍不可达，不能通过直接路由／搜索绕过。生产门禁以自动矩阵及导出证据为基础，实际IPA验收后续单独执行。

以上均为**待用户执行**，不冒称真机PASS。Phase5A6特殊路线及总站原人工PENDING也没有在本轮关闭。

## 13. 使用条件、特殊站与下一阶段

沿用ETA1：公开无凭据接口在6A0／ETA1有技术实测，缺少正式API文档不等于不可实现；HTTP200也不是商用许可。本轮批准仅覆盖隔离技术实现。适用的第三方展示、短时缓存及请求规则仍未查明，候选45秒不是已获准配额。本轮未重复授权审计、未引入第三方受限SDK、未代表用户联系营办商，也未声称获得书面授权。若公开条款已充分覆盖用途，无需额外创造独立书面授权要求；生产决定仍需后续单独确认具体未决项。

ETA3待办：15歧义＋4未映射＋1关闭实体保持边界；HVT两方向路径冲突、105—112支线、KTT／SKT等总站重复bucket、西港城同名平台、英文源拼写异常需独立补证。07E／94W不生成替代站序、不恢复99313。不以填满覆盖率为目标猜测映射。

**最终：ETA2自动化PASS；受控页面可提交用户验收，阶段CONDITIONAL PASS。** 下一阶段须先完成上述人工链路／现场比对、产品审核，并明确剩余特殊映射的专项范围。正式启用电车、生产ETA、收藏／首页置顶及专线小巴收藏均未在本轮授权范围内实现。完成后停止，不自动进入ETA3。


## 14. Phase 6A-ETA2-FIX1 · 实时卡片轻量优化

2026-12-02（香港）。**本次自动化PASS，最终设备视觉与VoiceOver复验PENDING。** 用户提供的六张截图已获初步视觉批准，本轮以其批准布局及当前组件为基础；Codex没有启动模拟器、DevServer或另行制作截图。未将初步批准写成FIX1最终人工PASS。

### 基线与修改范围

HEAD仍为develop `f5de8928c54f4ebeaff0e98b6fc5baa888c8857b`。原ETA2的15个待提交文件全部保留。本次仅在原工作区继续修改以下5个文件，与本轮开始前的文件副本比较，未回滚或覆盖其他有效修改：

| 文件 | 本次变化 |
| --- | --- |
| `src/components/tram-arrivals.tsx` | 明确stop／route展示上下文，站点不渲染路线范围说明；轻分隔线、间距微调及源预报Key稳定化 |
| `src/app/tram/[kind].tsx` | 两个既有调用点分别传入stop／route，仅控制文案展示，不改变target或订阅逻辑 |
| `src/i18n.ts` | 对应的繁中／英文短文案 |
| `scripts/test-nearby-bus-location.cjs` | 原断言适配；新增4项固定样本／同分钟／重复记录及Key回归，提供样本接收时钟回放 |
| 本报告 | FIX1核验、验证及人工复验记录 |

### 文案与轻量布局

| 区域 | 繁中 | 英文 |
| --- | --- | --- |
| 站点标题 | 到站預報 | Arrivals |
| 站点编号示例 | 站牌 76W · 西行 | Stop 76W · Westbound |
| 路线标题（保留） | 此站到站預報 | Arrivals at this stop |
| 路线说明 | 顯示此站所有目的地的電車預報，不限於本路線。 | Predictions include all destinations served at this stop, not just this route. |
| 接收时间前缀 | 資料接收： | Received: |

站点详情不再渲染“所选静态路线”说明，连同该元素占位一起移除。路线详情保留其站牌级预报与静态路线的区别。编号和东西行继续取真实target；路线卡片原营办商站牌标签保留，不改数据身份。两种模式接收时间旁的“香港時間／Hong Kong time”均保留，不改为来源生成时间。

目的地仍在左、时间仍在右，时间的title字号／primary强调色不变。行间使用现有border色的hairline分隔；面板内部gap由8pt收紧至4pt，列表首尾不加多余padding，卡片原16pt内边距／圆角／背景、刷新44pt热区与无障碍状态保留。继续允许长文本及大字号自然换行，没有固定卡高或关键文本截断。

来源、参考性质、营办商安排优先及原静态资料声明均保持，没有删除适用条件要求保留的文案；本轮未开展新授权审查。

### 75E相同分钟预报核验

回放原始 `scripts/fixtures/tram-realtime/2026-12-01/eta-east.json`，以manifest中的真实接收时刻 `2026-12-01T15:12:21.137915+00:00`为参考：

| 源记录 | 目的地代码 | arriving_in | 香港绝对抵达时间 |
| --- | --- | --- | --- |
| 1 | SKT | 字符串2 | 2026-12-01 23:14:03 |
| 2 | SKT | 字符串5 | 2026-12-01 23:17:16 |
| 3 | SKT | 字符串5 | 2026-12-01 23:17:21 |

源列表本来就是3条，后两条相距5秒且分钟数相同；解析保留3条，实际页面也渲染3行，没有因多条静态路线而复制整份预报。原样本不是截图中的“三条3分钟”，不能据此宣称重建了截图当时的真实响应。新增mock另构造3条相近绝对时间、全部显示约3分钟的预报，验证没有按目的地＋分钟数合并，倒计时到约2分钟后仍是3行。

这些ACTUAL样本没有可确认的独立车辆ID。本轮只能确认它们是独立的**源预报记录**，不能证明代表3辆不同车辆；也不能因显示相同就删除。完全相同的源记录重复出现时仍逐条保留，专门的mock测试覆盖这一情况。

**未修改解析逻辑。** 唯一与列表身份相关的改动位于展示组件：原Key带全列表索引，现在使用sourceType＋目的地身份＋绝对arrival／departure时间，附相同身份在本次源列表中的出现序号。它不依赖舍入分钟、翻译后的站名或全列表位置。不同时间的预报在新增／重排后Key保持不变；完全相同记录以出现序号区分，绝不将该序号声称为营办商车辆身份。

真实样本回放使用自身manifest接收时刻；没有沿用西行样本相差约0.144秒的测试时钟，以免在整分钟边界把5分钟误断言为6分钟。Provider的取整、新鲜度和时钟算法均未调整。

### 验证结果

| 检查 | FIX1实际结果 |
| --- | --- |
| TypeScript | PASS |
| ETA／映射／Provider／hooks／门禁及页面定向 | **203/203 PASS**（原199＋4） |
| 完整CJS | **328/328 PASS**（原324＋4） |
| `git diff --check`及新增文件空白检查 | PASS |
| Impeccable静态检测 | 无报告项，不作为设备视觉证明 |
| 本轮前后业务／数据保护文件SHA检查 | PASS |

4项新增回归为：75E真实三条源记录逐条渲染；繁中／英文的三条同分钟记录、倒计时、刷新重排与Key；完全相同源记录不被删除。原测试增强了两语站点／路线文案区别、香港接收时间、来源／参考声明保留、无障碍行及时间左右排版检查。

保护文件SHA核对覆盖解析模块、Provider、hooks、共享单例、映射读取器、精简映射、生产Feature Gate、原静态Repository、原静态快照、运营覆盖、数据库及75E原始fixture，均与本轮开始前一致。97实体／374可上车停靠、石塘咀关闭、无映射回退、缓存／超时／取消／冷却／退避保持不变；真实自动轮询和生产电车／ETA继续关闭。

本轮0次真实营办商网络请求，未启动模拟器／DevServer、创建EAS Build或执行Git写操作；没有实施ETA3、数据库／版本／官网或其他交通改动。未扩展执行本次未要求的构建或发布任务。

日志：`/tmp/kongdaily-eta2-fix1/{typecheck,target,all}.log`，静态检测 `design-check.json`。运行命令与第10节相同的TypeScript／定向CJS／完整CJS／diff检查，最终数量以上表为准。

### 用户最终人工复验（PENDING）

1. 使用第8节既有双预览启动命令，打开76W文華里或75E健康西街站点详情：只见“到站預報／Arrivals”、短站牌标签，无静态路线范围说明及多余占位。
2. 从可乘搭路线进入携带该visit的路线详情：仍见“此站到站預報”，显示指定短说明；目的地、时间及原刷新交互正常，切方向无旧预报残留。
3. 查看多条预报的轻分隔线和紧凑间距：时间字号、强调色、左右排版及刷新热区保持；中文／英文和大字号不裁切，VoiceOver可逐条读出目的地与状态。
4. 相同目的地／分钟多次出现时保留源记录；不要以“必须出现三条3分钟”为固定验收条件。当前实际班次数及时间以官方实时响应为准，不把本轮mock当真实运营。
5. 两种详情的简短“資料接收／Received”仍带香港时间，来源与必要免责声明可见；关闭／未映射、异常／过期及仅静态预览回退保持。

**FIX1自动化PASS，等待用户最终人工验收。** 原ETA2使用条件未决项、特殊总站／环线与现场准确性限制不因本次视觉修正而关闭；交付后停止。

## 15. FIX1 补充 · 站点地图入口与预报状态层级

2026-12-02（香港）。自动化检查通过，设备最终复验待完成。本节记录 FIX1 最新验证结果。

- 已映射、未映射及关闭的站点都在双语站名下方右侧显示「查看地圖／View map」，并使用小型地图定位图标和外部跳转箭头。标题、地图入口及接续预报或状态共用 8 pt 间距，原先两个 24 pt 间隔各缩短 16 pt。链接保留至少 44 × 44 pt 点击区域、读屏标签和外部链接提示，按站点原坐标和本地化名称打开 Apple Maps，失败时显示原提示。站名及链接文字可自然换行。
- 有效实时分钟数及「即將到站／Due」继续使用现有 17 pt 强调样式。暂无预报、暂不可用、过期及无法核实采用 14 pt 次要文字，已到站及计划开出也使用此样式，并各自保留原标签。次要文字与白色卡片背景的静态对比度为 6.01:1，状态提示保留读屏语义。测试覆盖正常与无法核实预报同列的情况，三条源记录均显示。
- 修改 `src/app/tram/[kind].tsx`、`src/components/tram-arrivals.tsx`、`src/i18n.ts`、`scripts/test-nearby-bus-location.cjs` 及本报告。哈希核对通过，覆盖解析、Provider、缓存、倒计时相关 hook、97 站和 374 条可上车停靠映射、运营覆盖、生产门禁及数据库。生产电车与 ETA 门禁及真实自动轮询皆为关闭状态。

| 检查 | 结果 |
| --- | --- |
| TypeScript | PASS |
| ETA 与页面定向回归 | **204／204 PASS** |
| 完整 CJS 回归 | **329／329 PASS** |
| `git diff --check` 及新增文件空白检查 | PASS |

新增页面回归覆盖两种语言下三类站点的标题顺序、链接角色、点击区域、坐标和失败提示。原 ETA 测试补齐了即将到站、过期、空预报、异常、已到站及计划班次的文字样式断言。日志位于 `/tmp/kongdaily-eta2-compact/`。

最终人工复验仍按第 14 节执行，额外查看两语和大字号下的右对齐地图入口及点击区域，并核对正常到站时间与异常状态的视觉层级。设备视觉和 VoiceOver 实测待用户完成。
