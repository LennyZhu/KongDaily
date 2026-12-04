# FB-05 首页轻铁车厢数量图示

开发开始时 `develop` 与 `origin/develop` 同为 `02aa678`，工作区干净。原完整 CJS 基线为 445 项，验证使用 Node 22.13.0。

## 字段与班次对应

MTR 在 `platform_list[].route_list[]` 为各班提供数值字段 `train_length`。资料字典定义其类型，API v1.1 的示例包含数值 1 和 2，分别显示为一节和两节。查询沿用现有 `getSchedule`、`station_id` 及 `with_special=1`。 [官方资料字典](https://opendata.mtr.com.hk/doc/LR_Next_Train_DataDictionary_v1.0.pdf) · [官方 API v1.1 规范](https://opendata.mtr.com.hk/doc/LR_Next_Train_API_Spec_v1.1.pdf)

原解析器没有保留这个字段。新增可选的 `LightRailTrain.trainLength?: 1 | 2`，以严格数值比较接受 1 或 2。缺失、null、数字字符串、非整数、0、负数及其他未知值均省略该属性，对应 ETA 继续按原规则显示。

每班列车的编组与该班已有的路线、目的地、到／离站和时间属性保存在同一对象上。首页沿用原有的方向、路线、月台筛选与顺序，分别从所选预报读取车厢数量。即使两班分钟数相同，仍按独立源记录展示。目的地、月台、到离站语义或备注不同时，保留原有分组及其左侧说明。

## 图示、布局及无障碍

- 原创侧面车厢由现有 React Native 图形布局绘制。单卡显示一节带窗和车轮的轮廓。双卡显示两节相连车厢。图示槽为 24 × 10pt，保留可见数量差异，沿用第一班主题色与第二班次强调色。
- 图示紧邻每班 ETA 左侧，ETA 栏仍使用实际内容宽度。未知编组不占图示槽，只有一班时自然只有一行。继续沿用三行站点资料、完整月台文字单元及最右箭头。
- 短繁中文案在测试覆盖的常见宽度保持单行。英文洪水橋样本在约 390pt 视口可出现方向／月台换行。更宽的视口可保持紧凑行。窄屏、长文与大字号沿用自然换行，ETA 组可下移，文字和图示可完整显示。
- 含图示的卡片用现有整卡按钮朗读站点、路线、方向、月台与逐班预报。每班时间附「單卡列車／雙卡列車」或「1-car train／2-car train」。图示从无障碍树隐藏，保留单一详情焦点。实际 iOS VoiceOver 仍需人工检查。

## 异常保护及请求数量

编组随现有 ETA 阅读缓存更新。首页只在既有新鲜度及路线筛选接受该预报时显示车厢。已过期、接口异常、暂停和无有效预报的班次没有图示。有效的即将抵达、正在到站、正在离开及总站离站仍使用该条记录的真实编组。刷新后的值直接替换对应时间行所读的记录。

改动限于现有响应解析和首页显示。请求 URL、缓存、刷新频率、下拉刷新注册及详情路线一致。使用真实客户端和 mock 传输验证两个同站不同路线卡片各显示自己的编组，共用一次站点请求。新鲜缓存期间重复渲染后仍为一次请求。测试使用受控预报，没有请求实况来制造不同编组样本。

## 修改文件

| 文件 | 改动 |
| --- | --- |
| `src/light-rail-realtime.ts` | 逐班解析数值 1 或 2 为可选字段 |
| `src/components/home-favorite-railway.tsx` | 首页轻铁配对图示、布局及逐班朗读 |
| `src/components/home-transit-card.tsx` | 让现有整卡按钮可接收轻铁提供的无障碍标签 |
| `src/i18n.ts` | 中英文单卡、双卡无障碍用语 |
| `scripts/test-home-light-rail-train-length.cjs` | 10 项新回归，覆盖组合、等分钟、非法值、双语配对及更新 |
| `scripts/test-home-transit-layout.cjs` | 增加车厢、混合缺失及长文几何场景 |
| `scripts/test-mtr-next-train.cjs` | 真实客户端 mock 请求计数与导航回归 |
| 本报告 | 实施、验证及真机验收步骤 |

## 自动化验证

| 检查 | 结果 |
| --- | --- |
| TypeScript `npm run typecheck` | PASS |
| 轻铁及首页定向 CJS | 86/86 PASS |
| 完整 CJS | 455/455 PASS，原有 445 项加 10 项。零失败、取消或跳过 |
| React Native Yoga | 480/480 场景 PASS，包含于定向及完整 CJS |
| iOS Metro／Hermes 正式静态导出 | PASS，`entry-c59d9ec170e96e059db8d283892231d9.hbc`，约 9MB |
| `git diff --check` | PASS |

定向命令为 `node --test scripts/test-home-light-rail-train-length.cjs scripts/test-home-transit-compact.cjs scripts/test-home-transit-layout.cjs scripts/test-home-railway-two-etas.cjs scripts/test-mtr-next-train.cjs scripts/test-facility-favorites.cjs`。Yoga 使用项目安装的 React Native 引擎，涵盖繁中／英文、320 至 768pt 及 1／1.5／2.5 字号比例的组件几何。文字宽度为近似输入，实际设备字体与 VoiceOver 由人工验收。

完整回归使用 `node --test scripts/test-*.cjs`。导出使用 `EXPO_NO_DOTENV=1 NODE_ENV=production npx expo export --platform ios --output-dir /tmp/kongdaily-fb05-ios`。布局静态扫描没有发现问题。

## iPhone 人工验收

1. 置顶天水圍 751 往友愛及洪水橋 751 往天逸。确认站名、路线、方向、月台在左，图示与对应 ETA 在右，箭头在最右，普通繁中布局保持紧凑。
2. 遇到两班不同编组，逐行辨认一节与两节轮廓，核对第一班主强调、第二班次强调以及时间右对齐。实况缺少混合编组、单班或未知编组场景时，用本轮 fixture 验证，并记录对应真机用例待测。
3. 下拉刷新，检查编组随新预报更新。若进入无预报、失败或过期状态，确认没有上一轮的车厢图示。复查正在到站和总站离站的原有语义。
4. 切换英文并放大系统字体。检查长文可换行，月台保持可读，图示、时间及箭头不重叠。打开 VoiceOver，检查每班时间紧接其编组，无额外图示焦点。
5. 点击站名及 ETA 区的任意位置，确认进入正确车站、路线及方向详情。快速查看港铁及其他已置顶交通卡片。

真实 iPhone 图示辨识、实时编组样本与 VoiceOver 仍为 PENDING。FB-04 真机性能验收及 P0 发布阻塞仍按其交付报告跟踪。 [FB-04 验收记录](PHASE-FB-04-NEARBY-TRANSIT-PERFORMANCE.md)

本轮未启动模拟器、Dev Server 或 EAS Build，未执行 Git 写操作。
