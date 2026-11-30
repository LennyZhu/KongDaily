# REL-02B · KongDaily 1.3.0 双语隐私政策与发布资料

更新日期：2026-11-30（香港）。**REL-02B-DEPLOY：PASS，已按用户新增授权执行现有官网 Vercel Production 部署，并完成正式域名匿名公网验证。** 隐私政策 v1.2 已于香港时间 2026-11-30 19:53 正式公开，原始生效日仍为 2026-11-20。1.3.0 网站功能继续标注即将推出，当前商店版仍为 1.2.0。未修改 App Store Connect、创建 EAS Build 或执行 Git 写操作。实际部署证据见第 14 节。

## 1. 基线与 REL-02A 问题处理

开工为 `develop`、HEAD `367d227de9ff6740981bf0e8738338e087db1de7`。REL-02A 的 `app.json` 1.3.0 修改及审计报告均为未提交状态，已完整保留。SQLite v14、四项共享置顶、港九小轮正式启用及电车关闭不变。

| REL-02A 事项 | 本轮结果 |
| --- | --- |
| 隐私政策没有列明渡轮 Provider／请求／缓存／收藏 | PASS：在共用双语正文补齐，App 与网站读取同一份数据 |
| 英文 scope 仍只写 bus information | PASS：改为 public transport information |
| 定位范围、Support 离线能力不含码头／时间表 | PASS：补齐相关范围及过期参考说明 |
| 1.3.0 网站和商店资料 | PASS：文稿完成；网站明确 Coming soon，商店资料未上传 |
| 新政策批准及日期配置 | PASS：用户批准 v1.2，按计划公开日配置 2026-11-30，生效日不变；网站发布校验通过 |
| v1.2 公网部署及日期实况 | PASS：2026-11-30 19:53 HKT Production READY，19:54 正式域名匿名核验通过；修订日无需变更 |
| 761P 专项、正式版真机原地升级 | PENDING：本轮没有执行或改成 PASS |

REL-02B 最初将日期和审批留空；现已依据用户明确决定完成正式配置，原有校验保留。**公网部署已完成，但没有宣称所有送审条件已经完成**。营办商书面授权未取得的事实及此前审计记录保留；没有重复开展数据授权审计。

## 2. 双语政策修订

唯一内容源仍为 `content/compliance.json`，经 `content/compliance-policy.js`、`src/compliance-content.ts` 提供给 App，网站由原有 `website/build.cjs` 生成。没有复制出第二套政策或增加远端政策服务。

| 部分 | 修订内容 |
| --- | --- |
| scope | 英文改为公共交通，而非只指巴士 |
| location | 繁中／英文补充港九小轮码头；保留前台授权、手动地标、无后台定位及无位置历史 |
| local-data | 增加渡轮方向收藏、本机持久时间表、获取及核验记录、五种交通共用四项置顶；明确简繁转换离线、外部地标搜索仍按原规则发送查询 |
| online-services | 列明港九小轮有限公司、DATA.GOV.HK 和 `www.hkkfeta.com`；请求携带公共路线、方向或码头身份，不附送设备 GPS 或收藏列表 |
| 第三方处理 | 保留服务商可以接收 IP 等连接资料、日志／留存由服务商按其安排处理；没有声称不记录 IP 或日志 |
| 来源链接 | 增加 HKKF 官方开放数据集及 API 规范，保留原有 Apple、地政总署、Google、Vercel 链接 |
| Support | 补充计划开航与船舶抵达区别、时间表更新及离线过期参考 |

运营者 Lenny、品牌、邮箱、Support／Privacy URL、支援邮件保留期限、用户权利、位置兜底及备份说明均保留。测试逐项对比旧身份、网站／邮件披露、retention、security、rights，未删除其有效内容。

新增核心披露原文（其余完整内容见共用 JSON 及本地生成页）：

### zh-HK

> App 亦在裝置上保存已驗證港九小輪時間表的本地快取、資料獲取時間及核驗記錄。港鐵、輕鐵及渡輪收藏可記錄所選方向；五種交通共用最多四個首頁置頂位置，並保存在本機。簡繁中文轉換在裝置上離線進行，不使用網上翻譯服務；線上地點搜尋仍依下述方式傳送查詢。

> 渡輪航線、碼頭、計劃開航時間表及船舶預計抵達資料來自港九小輪有限公司透過 DATA.GOV.HK 公布的官方開放資料服務。App 向 www.hkkfeta.com 查詢相關資料；請求包含公開航線、方向或碼頭識別資料，不附送裝置 GPS 座標或收藏清單。計劃開航時間表可在裝置持久快取，並按有效期及使用需要重新獲取及核驗。船舶抵達預報與計劃開航時間分開處理，兩者均不代表可登船時間。


### en

> The app also stores a local cache of validated HKKF timetables, including acquisition and validation records, on your device. MTR, Light Rail and ferry favourites can retain your selected direction. The five transport types share up to four Home pins stored locally. Simplified and Traditional Chinese conversion runs offline on your device without an online translation service; online place searches still send queries as described below.

> Ferry routes, piers, scheduled departure timetables and estimated vessel arrivals come from Hong Kong & Kowloon Ferry Limited (HKKF) through its official open data services listed on DATA.GOV.HK. The app requests this information from www.hkkfeta.com. Requests include public route, direction or pier identifiers, without attaching device GPS coordinates or your list of favourites. Departure timetables can persist in an on-device cache and be fetched and validated again according to freshness and use. Estimated vessel arrivals and scheduled departures are handled separately; neither represents a boarding time.


## 3. v1.2 最终配置与实际公开日期

- 政策版本 **1.2**；原始生效日 **2026-11-20** 不变。
- `updatedOn=2026-11-30`，原为用户批准的计划部署日，现已由实际 Production READY 及正式域名公网结果确认，实际公开日为同一香港日期。
- 新批准写入 `website/release.json.approvalReference`，明确引用 REL-02B-FINAL 和日期条件；`approvedPolicyVersion=1.2`，移除过时的 pending 标识，保留 v1.1 的原批准记录。
- 首次网站公开时间 `2026-11-20T11:49:55.999Z`、域名、运营者核实、图片权利批准和现有 URL 均未改变。

真实配置通过现有 `publicationIssues`、`releaseIssues`、`--check-release`、`--release` 和 `--check-output`，没有删除或绕过校验。缺日期／缺批准的负向测试仍会拒绝发布。

候选 App 中英文离线政策及网站两种正式输出都使用同一正文、v1.2、原生效日及实际修订日，不再显示审阅提示。App **实际组件渲染结构**与正式 HTML 的段落、版本及两个日期逐项核对通过，不只是检索源码字符串。单独的 review 输出依然可用于开发审阅，但不能部署它；正式输出无审阅框或 noindex。

网站部署不可能更改已上架 1.2.0 二进制里的离线政策；这里的一致性针对本次 1.3.0 候选 App 和对应网站输出。用户已允许网站新政策先行公开，候选 App 随后使用同一已核实内容构建。

**跨日规则：** 如果网站没有在 2026-11-30 香港日期实际公开，必须按实际公开日修正同一个 `updatedOn`、重新构建并公开网站，再验证 App／网站一致后才准备正式 iOS 包。不要把 staging 创建时间、计划部署时间或 App Store 上架日当作政策公开日。

用户计划今晚提交审核只是计划，不是 1.3.0 公开上架日期。之后 Apple 审核通过且实际公开上架时，只切换网站产品功能状态；**不因 Coming soon 文案改为正式上线而再次修改政策日期，除非政策正文发生变化**。

## 4. 网站源文件与公开时序

改动 `content/compliance.json` 中两种语言的 Home／Privacy／Support 文案，以及 `website/release.json` 和 `website/README.md`。没有改 CSS、页面框架或 Vercel 项目配置；REL-02B-DEPLOY 随后经用户授权部署这些既有网站源文件。

Home 保留现有 1.2.0 能力介绍，并将新增部分明确标注 **“即將推出 · KongDaily 1.3.0 / Coming soon · KongDaily 1.3.0”**，涵盖：

- 巴士、港铁、轻铁、小巴和 HKKF，四项共享首页置顶及方向收藏。
- 简繁搜索、首页下拉刷新、根 Tab 滑动及更紧凑的交通信息。
- 附近交通默认 300 米、四档直线距离、GPS／手动地标；没有将设施距离策略也改成 300 米。
- 计划开航与船舶抵达分开，不暗示实时开航或登船时间。

没有宣传电车或其他渡轮公司。即便用户后续先发布网站，也须保持 Coming soon，直到 1.3.0 实际公开上架，不能仅凭审核通过移除。

本次已部署输出：`website/dist/release/`，繁中 `/privacy/`、英文 `/en/privacy/`，无审阅提示／noindex。另有 review 输出仅供审阅，不能用于部署。公开域名和 Support URL 不变；本次除正式文件校验外，也已读取正式域名返回的 HTML 并逐项比对。

## 5. 申报影响检查

| 项目 | 实际判断／动作 |
| --- | --- |
| 政策披露 | PASS：内容、日期、审批与正式域名公开同步已完成 |
| Privacy URL／Support URL | PASS：地址不变，繁中和英文原路径均匿名返回 200，并提供本次批准内容 |
| App Store App Privacy 问卷 | 未读取或修改 ASC 当前答案。应对照新 Provider 的实际连接资料与留存处理复核；不能凭“公开 API”或“仅传公共 ID”推断全部不用申报，也不凭空新增追踪／账户数据收集选项 |
| 仅设备收藏／缓存／简繁转换 | 数据保存在设备，本轮不新增服务器、同步、在线转换或分析追踪；不能把它们虚构成开发者后台收集 |
| iOS Privacy Manifest | 本轮没有新增 Required Reason API、SDK 或原生调用，没有证据要求修改清单；最终签名归档的聚合 Privacy Report 仍待后续构建核对 |
| iOS 权限用途说明 | 原有中英文前台定位用途覆盖公共交通及设施，无新增权限，不修改；后台定位未开放 |
| 第三方依赖 | 没有变更依赖或其隐私清单。原有 Maps 精确位置声明的归档／问卷一致性仍须在发布核对，不能因本轮只是文案修改就忽略 |

依据为现有 HKKF 请求参数、`credentials: omit`、本机 Store／Repository 及与 REL-02A 相同的依赖、权限配置。仅设备处理与第三方实际处理的区别见 [Apple App Privacy](https://developer.apple.com/app-store/app-privacy-details/)。本轮不重做无关授权／完整隐私审计，也没有替服务商确认未公开的日志保存期限。

## 6. ASO 基线及长度

`content/app-store-1.3.0.json` 是独立待审阅资料，不由 App 引用，不会自动上传。名称／副标题／关键词逐字保持 RG-02 已批准基线；本轮没有访问 ASC 实时字段或擅自优化它们。

| 字段 | 繁中 | English |
| --- | --- | --- |
| Name | `KongDaily - 香港交通生活` | `KongDaily - Hong Kong Transit` |
| Subtitle | `巴士到站・港鐵輕鐵・天氣公廁` | `Bus & Rail Arrivals, Weather` |
| Keywords | `專線小巴,車站搜尋,路線查詢,寵物公園,行山地點,即時班次,附近設施` | `minibus,metro,light rail,nearby stops,route search,public toilets,parks,hiking,commute` |

| 长度 | 繁中 | English |
| --- | ---: | ---: |
| 名称字符 | 18 | 29 |
| 副标题字符 | 14 | 28 |
| 推广文本字符 | 86 | 163 |
| 描述字符 | 917 | 2712 |
| 更新说明字符 | 197 | 636 |
| 审核备注字符 | 665 | 2268 |
| 关键词 UTF-8 bytes | 90 | 86 |

推广文本均不超过 170 字符，描述及更新说明均不超过 4000；关键词未改且仍低于 100 bytes。[Apple 平台版本字段](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information) 也说明推广文本可独立于新版本提交修改，因此**不要在 1.3.0 上架前将新功能推广文本更新到公开的旧版产品页**。

## 7. 完整 App Store 可粘贴资料

下列内容由同一份 metadata JSON 写入，包含繁中和英文；普通用户文案没有内部 Phase、数据库或 SDK 细节。尚未上传或发布。

### 繁體中文

#### Promotional Text

```text
港九小輪加入 KongDaily！查航線、碼頭及計劃開航時間，收藏乘車方向，與巴士、港鐵、輕鐵及小巴共用四個首頁位置。支援簡繁中文搜尋、首頁下拉刷新及更順手的附近交通查詢。
```

#### App Description

```text
香港日常資訊，一個 App 輕鬆掌握。

KongDaily 整合香港巴士、港鐵、輕鐵、綠色專線小巴及港九小輪資料，配合天氣、附近公共設施與精選探索地點，方便安排每日出行。毋須註冊或登入。

【五種公共交通查詢】
搜尋巴士路線及車站，查看預計到站時間；查閱港鐵列車和輕鐵月台預報，以及專線小巴路線、方向、站序與到站預報。可按附近路線或站點查詢，亦可全港搜尋。

【港九小輪】
支援港九小輪四條航線的航線、碼頭及附近出發方向查詢。查看計劃開航時間表，並在獨立區域查閱船舶抵達預報。可收藏去程或回程，置頂首頁查看下一班可確認的計劃開航時間。
計劃開航時間並非即時開航預報；船舶抵達時間亦不代表可登船或開航時間。臨時安排及服務限制以營辦商公布為準。

【四項常用交通】
五種交通共用最多四個首頁置頂位置，並可跨交通調整順序。港鐵、輕鐵及渡輪支援方向收藏，方便區分去程和回程。從首頁「新增常用交通」加入服務，有名額時便會一併置頂；一般入口收藏後，可在「收藏」自行置頂。

【搜尋與附近】
以簡體、繁體或混合中文搜尋本機交通和地點資料，結果依 App 語言顯示。附近交通預設 300 米，可選 500 米、1 公里或 2 公里直線距離。允許定位即可使用目前位置，亦可手動選擇地標。

【操作更順手】
首頁下拉可刷新已置頂公共交通資料；左右滑動可切換首頁、附近、探索及收藏。保留簡潔交通卡片及詳情入口。

【香港天氣與生活設施】
查看香港天文台天氣、九天天氣預報及天氣警告。透過地圖或清單尋找公共廁所、公園及寵物公園，並使用外部地圖導航。瀏覽八個精選探索地點的照片、看點、交通提示及官方資料。

KongDaily 支援繁體中文及英文。收藏和首頁置頂保存在裝置上。部分路線、站點及地點資料可離線查看；即時預報、最新天氣、線上地點搜尋及時間表更新需要網絡。過期渡輪時間表僅供參考。

交通預報及計劃班次僅供參考，資料及知識產權屬相關供應者。港九小輪資料來自港九小輪有限公司及 DATA.GOV.HK。KongDaily 是獨立第三方應用程式，並非營辦商官方產品或合作夥伴。

香港生活，簡單一點。
KongDaily by Lenny Studio
```

#### What’s New in 1.3.0

```text
• 新增港九小輪航線、碼頭、附近查詢及計劃開航時間表，船舶抵達預報獨立顯示。
• 支援渡輪方向收藏及首頁置頂，五種交通共用最多四個位置。
• 港鐵及輕鐵可按乘車方向收藏，返回詳情時保留方向。
• 簡體、繁體及混合中文都可搜尋本機交通和地點資料。
• 首頁下拉刷新常用交通，左右滑動切換四個分頁。
• 附近交通預設 300 米，保留多檔距離及手動地標。
• 精簡首頁交通卡片，改善對齊及操作體驗。
```

### English

#### Promotional Text

```text
HKKF ferries join KongDaily. Check scheduled sailings, save directions and share four Home pins with buses, rail and minibuses. Chinese search and pull to refresh.
```

#### App Description

```text
Hong Kong’s everyday information, together in one app.

KongDaily brings together buses, MTR, Light Rail, green minibuses and Hong Kong & Kowloon Ferry (HKKF), alongside weather, nearby public facilities and selected places to explore. No account or login is required.

TRANSPORT SEARCH
Find bus routes and stops with estimated arrivals. Check MTR trains, Light Rail platform forecasts, and green minibus routes, directions, stop sequences and predictions. Browse nearby services or search across Hong Kong.

HKKF FERRIES
Find four HKKF routes, their piers and nearby departure directions. Browse scheduled departure timetables and a separate section for estimated vessel arrivals. Save an outbound or return direction and pin it to Home for the next confirmed scheduled departure.
Scheduled departures are not live departure forecasts. Vessel arrival times are not boarding or departure times. Check the operator’s notices for temporary arrangements and service restrictions.

FOUR HOME PINS
All five transport types share up to four Home pins, with one order across transport types. MTR, Light Rail and ferry favourites can keep your chosen direction. Services saved through Home’s Add frequent transport flow are also pinned when space is available. Services saved elsewhere can be pinned later in Saved.

SEARCH AND NEARBY
Search local transport and place data with Simplified, Traditional or mixed Chinese input. Results follow your app language. Nearby transport starts at 300 m, with 500 m, 1 km and 2 km straight-line options. Use your location or choose a landmark manually.

EVERYDAY CONTROLS
Pull down on Home to refresh pinned transport information. Swipe between Home, Nearby, Explore and Saved, with compact cards and access to full service details.

WEATHER AND PUBLIC FACILITIES
Check Hong Kong Observatory weather, the nine-day forecast and warnings. Find public toilets, parks and pet parks on a map or list, then open directions in an external map app. Explore eight selected places with photos, highlights, transport tips and official sources.

Available in Traditional Chinese and English. Favourites and Home pins stay on your device. Selected routes, stops and place information can be viewed offline. Live predictions, current weather, online place search and timetable updates need a connection. Expired ferry timetables are for reference only.

Predictions and scheduled sailings are for reference. Data and intellectual property belong to the relevant providers. HKKF data comes from Hong Kong & Kowloon Ferry Limited and DATA.GOV.HK. KongDaily is an independent third-party app, not an official operator product or partner.

Hong Kong life, a little simpler.
KongDaily by Lenny Studio
```

#### What’s New in 1.3.0

```text
• Added HKKF routes, piers, nearby search and scheduled departure timetables, with vessel arrival forecasts shown separately.
• Save ferry directions and pin them to Home. All five transport types now share up to four pins.
• Save a specific MTR or Light Rail direction and keep it when opening details.
• Search local transport and place data with Simplified, Traditional or mixed Chinese input.
• Pull down on Home to refresh pinned transport, and swipe between the four tabs.
• Nearby transport starts at 300 m, with more distance options and manual landmarks.
• Cleaner Home cards, improved alignment and smoother everyday controls.
```

## 8. App Review Notes

建议审核使用英文稿，中文提供给发布负责人核对。操作路径及手动地标可供香港以外的审核人员使用；没有把未完成人工验收的事项写成通过，也未声称营办商书面授权。

### English · 推荐提交

```text
No account, registration or login is required.

This update adds four Hong Kong & Kowloon Ferry (HKKF) routes, pier lookup, direction favourites and Home pins. It does not add other ferry operators. Hong Kong Tramways remains unavailable.

Ferry path: Home → Transport Search (under Quick links) → Ferry. Search “Peng Chau” or “Central” and open the Central–Peng Chau route. Switch its direction to inspect the origin and destination piers, scheduled departures and the separate vessel arrival section.

For reviewers outside Hong Kong, GPS is not required: in Nearby transport, open the reference-location / options control, choose “Choose a landmark”, then “Central Ferry Pier”. Select Ferry and By Route or By Pier. If needed, increase the straight-line radius from the default 300 m to 1 km. Text search is Hong Kong-wide and works without location permission.

Save the selected ferry direction in route details. In Saved → Ferry, use Pin to Home and the More actions menu to manage it. All five transport types share four Home pins. Entering through Home → Add frequent transport saves and pins a service when space is available. Ordinary saves do not automatically pin it.

Ferry timetables show scheduled departure times, not live departure estimates. Estimated vessel arrival information is separate and does not indicate boarding or departure time. Data is shown only when available; no arrival forecast does not imply cancellation. Times use Hong Kong time.

An initial timetable is bundled. Validated official timetable updates are cached locally and restored after restart. Use Update timetable in route details, or pull down on Home for pinned services; requests respect caching and cooldowns. Expired timetables remain reference-only and do not supply a current next-departure countdown until a valid update succeeds.

Settings → Privacy Policy and Data Sources provides the disclosures and official links. HKKF data is supplied through its official open data listed on DATA.GOV.HK. Intellectual property belongs to the provider. KongDaily is an independent third-party app; it does not claim operator partnership or endorsement.

Location is foreground-only, with manual landmarks available if permission is denied. No ferry ticket purchase is offered.
```

### 繁中 · 对照稿

```text
毋須帳戶、註冊或登入。

本次新增港九小輪四條航線、碼頭查詢、方向收藏及首頁置頂，不涵蓋其他渡輪營辦商。香港電車尚未開放。

操作路徑：首頁 → 生活快捷入口的「交通查詢」→ 渡輪。搜尋「坪洲」或「中環」，開啟中環往來坪洲航線；切換方向可查看出發／目的地碼頭、計劃開航時間及獨立的船舶抵達預報。

香港以外的審核人員毋須提供 GPS：在附近交通開啟參考位置／選項控制，選擇「選擇地標」→「中環碼頭」，再選渡輪及按航線／按碼頭。如有需要可將預設 300 米直線距離擴大至 1 公里。文字搜尋為全港搜尋，不需定位權限。

在航線詳情收藏當前方向，再於「收藏」→ 渡輪使用「置頂首頁」及更多操作管理。五種交通共用四個首頁位置。從首頁「新增常用交通」進入的收藏流程有名額時會同時置頂，一般收藏則不會自動置頂。

時間表為計劃開航，不是即時開航預報；船舶抵達預報不等於可登船或開航時間。資料按官方可用情況顯示，沒有抵達預報不代表停航。時間使用香港時區。

初始時間表隨 App 提供，經核驗的官方更新會快取在本機並在重啟後恢復。可在詳情更新時間表，亦可在首頁下拉更新已置頂服務；請求遵守快取及冷卻機制。過期時間表僅供參考，成功更新前不會顯示為有效下一班倒計時。

設定內可查閱私隱政策、資料來源及官方連結。港九小輪資料由其在 DATA.GOV.HK 公布的官方開放資料服務提供，知識產權屬供應者。KongDaily 為獨立第三方 App，並非官方產品，亦不代表營辦商合作或認可。定位僅在前台使用，拒絕後可選手動地標。App 不提供船票購買。
```

## 9. 截图更新建议

尚未制作、替换或上传截图。使用真实 1.3.0 iPhone 画面，不伪造 ETA、服务状态或距离；系统尺寸按实际目标设备生成。前三张优先：

| 次序 | 真实页面 | 繁中标题 | English title |
| --- | --- | --- | --- |
| 1 | Home with four real mixed transport pins, including a ferry scheduled departure | 四項常用交通，一眼掌握 | Four services, one Home |
| 2 | HKKF Central–Peng Chau route details, direction selector and next scheduled departure | 港九小輪，開航時間更清楚 | Your next scheduled sailing |
| 3 | Nearby transport All at a real Central Ferry Pier manual landmark, with an honest chosen radius and distance order | 附近有甚麼車，一起找 | Find transport nearby |
| 4 | Saved with MTR or Light Rail direction favourites and compact pin actions | 去程回程，分開收藏 | Save the direction you need |
| 5 | Search with an actual simplified-Chinese query such as 天水围 and the corresponding official Traditional Chinese result | 簡體繁體，都能搜尋 | Search in either Chinese script |

首页只展示真实的四个混合置顶，不拼成五张；渡轮时间保留“计划开航”标签。附近截图可按真实结果选择合适半径，但显示实际选择，不把扩大范围后的画面标作默认 300 米，也不人为按交通类型置顶。不要展示电车或其他渡轮营办商。搜索截图保留原始简体输入和官方繁体结果。已有天气／设施／探索截图若仍对应当前 UI 可继续使用。

## 10. REL-02B-FINAL 自动化验证及 DEPLOY 补充

| 项目 | 实测结果 |
| --- | --- |
| TypeScript | PASS，`npm run typecheck` |
| 双语政策／文案定向 | PASS，5/5；覆盖真实已批准 App 组件与网站正式 HTML 的正文／版本／日期及无审阅提示 |
| 完整 CJS | **PASS 247/247**，Node 22.13.0 |
| 网站真实正式输入 | PASS，`node website/build.cjs --check-release` |
| 网站正式构建 | PASS，`node website/build.cjs --release` |
| 正式静态输出校验 | PASS，`node website/build.cjs --check-output website/dist/release`：16 files |
| 缺日期／缺批准负向校验 | PASS，仍阻止发布；未修改校验实现 |
| Coming soon、ASO 基线、字段长度 | PASS，1.3.0 仍即将推出，名称／副标题／关键词未改 |
| 生产 Metro／Hermes | PASS，非 EAS Build／签名 IPA |
| 公网 v1.2 及实际发布日期 | **PASS（REL-02B-DEPLOY 补充）**：正式域名 25 项检查通过，实际公开日 2026-11-30 |
| `git diff --check` | PASS |

导出命令：

```sh
NODE_ENV=production EXPO_NO_DOTENV=1 EXPO_PUBLIC_HKKF_PREVIEW=0 npx expo export --platform ios --output-dir /tmp/kongdaily-rel02b-final-ios
```

产物：`/tmp/kongdaily-rel02b-final-ios/_expo/static/js/ios/entry-e4c79f04e4fa8117a105a1af1e216c80.hbc`，**8,603,501 bytes**；SHA-256 **`07995dfa55b963651f122ce367a68d025f7a2daeb6d6e0197a33336313386fae`**。

HKKF Gate 维持开启、电车维持关闭；版本仍为 1.3.0，SQLite v14、依赖、iOS 权限、ETA、收藏及 EAS 未改。完整回归覆盖这些既有业务；没有重复全面授权审计。EAS 远端 4／下一次预计 5 沿用 REL-02A 证据，本轮未递增或预留编号。

**导出通过只证明本地候选可打包，不能代替公网验证、TestFlight 原地升级或人工测试。**

## 11. 全部待提交文件与建议 Commit Message

保留 REL-02A、REL-02B，当前共 **9 个未提交文件**，5 个已跟踪修改、4 个新增：

| 文件 | 内容 |
| --- | --- |
| `app.json` | REL-02A 保留的 1.3.0 Marketing Version |
| `content/compliance.json` | 双语政策 v1.2 正式元数据、渡轮披露、Support 及网站 Coming soon 文案 |
| `content/app-store-1.3.0.json` | 双语 App Store 资料及截图方案，ASO 基线不变 |
| `website/release.json` | 新批准、计划日期说明、旧批准保留及既有身份／URL |
| `website/README.md` | 项目、手动部署、日期防错及部署后验证说明 |
| `scripts/test-compliance.cjs` | 真实批准配置下 App 实际组件与网站正文／元数据一致、无审阅提示 |
| `scripts/test-release-1.3.0-copy.cjs` | 实际正式状态、缺项拒绝、Coming soon 及商店文案回归 |
| `docs/REL-02A-KONGDAILY-1.3.0-RELEASE-READINESS.md` | 保留 REL-02A 审计 |
| `docs/REL-02B-KONGDAILY-1.3.0-PRIVACY-AND-STORE-METADATA.md` | 本报告、FINAL 收尾及 DEPLOY 实际部署记录 |

建议 Commit Message（**官网部署及验证已完成，接下来由用户手动提交**）：

```text
chore(release): prepare KongDaily 1.3.0 with privacy policy v1.2
```

HEAD 仍为 `367d227de9ff6740981bf0e8738338e087db1de7`。没有 commit、push、merge 或 tag。不要提交 `.vercel/`、`.env.local`、网站生成输出或临时测试文件；它们仍受现有忽略规则保护。

## 12. 正式构建与送审前剩余条件

1. **已完成：官网 Production 部署及实际公开日核验。** 正式域名未变，公开的是 release 输出。
2. **已完成：既有公网校验函数的 25 项检查及实际 HTML 语义检查。** 用户可浏览确认后，手动提交上述 9 个文件并推送 origin/develop，记录最终候选 SHA。未把浏览器人工验收标为 PASS。
3. 创建 iOS Production Build 前再只读核对远端仍为 4／下一次预期 5、ASC 没有编号冲突；不同时手改本地／远端编号。本轮不创建 Build。
4. **761P 特殊路线及总站专项、正式版 v11→v14 真机原地升级仍 PENDING，必须在提交 Apple 审核前完成**。升级需后续 TestFlight 同一设备覆盖安装，不能把卸载重装或自动化测试写成已验收。
5. 最终归档 Privacy Report／ASC 问卷、真实截图及商店文案核对仍需完成；不自动填写或上传。
6. 用户计划 2026-11-30 晚送审，不代表已经完成上述条件。历史人工累计仍为 162/163，5A9-D 为 21/21；本轮没有新增人工 PASS。
7. Apple 审核通过**且实际公开上架后**，才移除网站 1.3.0 的 Coming soon、手动合并 main 和创建发布 Tag。功能状态编辑不自动修改政策日期，不预设公开上架日。

**结论：网站及政策前置条件已满足，可以由用户提交本轮代码；提交、推送及构建号复核后，可进入 EAS Production Build。761P、真实设备升级及最终隐私申报等送审条件仍未关闭。Codex 已按本轮授权部署官网，没有提交代码或创建 Build。**

## 13. 已核实的网站项目与 Production 操作方案

只读使用 Vercel MCP 及既有 CLI 检查，均确认：

- Owner／Scope：`homeypaw`，Team ID `team_9K1ZOehVf8MJNL1jYmhjcHAd`。
- 项目：`kongdaily-site`，ID `prj_yDBRUuUSfMvkDr6qwLGt55lU352D`。
- 正式域名：`https://kongdaily-site.vercel.app`，保留既有 Privacy／Support URL。
- Root Directory：仓库根目录 `.`；Node `22.x`；Framework `Other`。
- Install Command：`true`；Build Command：`node website/build.cjs --release`；Output Directory：`website/dist/release`。
- 本机 `.vercel/project.json`、仓库配置及远端 CLI 项目检查一致；自动 Git 部署仍关闭。
- 已检查缓存中 Vercel CLI **65.14.0** 的真实命令帮助和项目读取行为。默认 PATH 没有全局 `vercel`，因此下面使用固定版本 `npx`，不要求全局安装或升级依赖。

**以下为 FINAL 阶段准备的操作方案，保留作运行记录；REL-02B-DEPLOY 已获新的明确授权并完成正式部署，无需用户重复部署。** 复制完整括号块；内部任一检查失败会停止，不能跳过日期检查只运行最后一行。项目检查必须仍显示同一 Owner、Name 和 ID。需要登录时使用正常 Vercel 登录流程，不粘贴 Token、不创建或链接新项目。

```sh
(
set -eu
cd /Users/zhushunli/Desktop/project/KongDaily
export PATH="/Users/zhushunli/.nvm/versions/node/v22.13.0/bin:$PATH"
node website/build.cjs --check-release
node website/build.cjs --release
node website/build.cjs --check-output website/dist/release
node -e 'const p=require("./content/compliance-policy").getPolicyPublication(); const d=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Hong_Kong",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date()); if(!p||p.updatedOn!==d) { console.error("STOP: reconcile the policy date with the actual Hong Kong publication date"); process.exit(1); } console.log("Planned policy publication date:",d);'
npx --yes vercel@65.14.0 project inspect --non-interactive --scope homeypaw
npx --yes vercel@65.14.0 deploy --prod --project prj_yDBRUuUSfMvkDr6qwLGt55lU352D --scope homeypaw
)
```

这是从仓库根目录提交源码的 Production 部署，云端按既有配置生成且只公开正式网站输出。不要在 `website/dist/release` 内运行，不要加 `--prebuilt`，也不要将仓库当作静态文件目录公开。

### 部署后验证（本次已执行，可供复查）

```sh
(
set -eu
cd /Users/zhushunli/Desktop/project/KongDaily
export PATH="/Users/zhushunli/.nvm/versions/node/v22.13.0/bin:$PATH"
node website/build.cjs --check-live
)
```

此命令会对公网进行实际比对，包括两种语言、版本／日期／全部正文、Support、首页、照片署名、图片、样式、跳转和 404。它不自动记录这份修订首次公开的时刻；仍须核对 Vercel 成功公开／域名分配的香港时间，并确认日期与 `updatedOn` 一致。

在登出浏览器逐项确认：

- `/privacy/` 与 `/en/privacy/`：v1.2，首次生效 2026-11-20，修订日与实际公开日相符，当前计划为 2026-11-30；无审阅提示。
- 两语政策均公开 HKKF Provider、请求范围、本地缓存／收藏／四项置顶，原权利和邮箱仍在。
- `/support/` 与 `/en/support/`：200、语言互换／隐私／联系方式链接正常，时间表过期参考说明存在。
- `/` 与 `/en/`：当前公开版 1.2.0 与 1.3.0 即将推出明确分开；Coming soon 标记仍在，不宣称 1.3.0 或渡轮已在 App Store 上架。
- 同一路由从旧缓存／无痕浏览器刷新后仍为新版本；`--check-live` 必须通过，不把本地生成通过当公网通过。

若 2026-11-30 未完成公开，先按实际香港公开日修正共用政策元数据、重新构建／部署并验证，再准备正式 App。保留原始生效日与网站首次公开时间。未来仅将 1.3.0 功能状态从 Coming soon 改为正式上线时，不改政策修订日，除非政策内容同时变更。

**当前公网 v1.2 状态：PASS。已创建现有项目的新 Production Deployment 并验证正式域名；没有执行代码提交、iOS Build 或 Apple 送审。详见第 14 节。


## 14. REL-02B-DEPLOY 实际 Production 部署与公网验收

### 14.1 授权、项目与实际时间

用户明确解除官网部署禁令，仅授权现有官网 Production 部署及公网验证；其他限制保留。部署前香港日期仍为 2026-11-30，故没有调整已批准的政策日期。CLI 身份为 `lennyzhu`，沿用 `homeypaw/kongdaily-site`，没有登录其他账户、创建项目、改域名或操作其他 App 网站。

| 项目 | 实际结果 |
| --- | --- |
| Vercel Project ID | `prj_yDBRUuUSfMvkDr6qwLGt55lU352D` |
| Team ID | `team_9K1ZOehVf8MJNL1jYmhjcHAd` |
| Deployment ID | `dpl_Af8XQR4enAuAYeXK4x583vwDtWGa` |
| Production Deployment URL | https://kongdaily-site-el71cix0s-homeypaw.vercel.app |
| Vercel Inspector | https://vercel.com/homeypaw/kongdaily-site/Af8XQR4enAuAYeXK4x583vwDtWGa |
| 正式域名 | https://kongdaily-site.vercel.app |
| 创建时间（香港） | 2026-11-30 19:53:40.906 HKT |
| Ready 时间（香港） | 2026-11-30 19:53:45.890 HKT |
| 正式域名 HTML 验证完成（香港） | 2026-11-30 19:54:34.374 HKT |
| 环境／状态 | Production / READY，`aliasError=null` |
| 域名绑定证据 | 以正式域名查询 Vercel deployment，返回上述新 ID；aliases 包含 `kongdaily-site.vercel.app` |

既有 CLI 65.14.0 原生启动路径仅打印版本后停滞，远端检查未创建新部署。停止该本机挂起进程后，使用同一已安装 CLI 的内置 JavaScript 路径完成部署（`VERCEL_VC_NATIVE=1`）；没有重复创建部署、安装新依赖或修改项目设置。成功执行的命令为：

```sh
PATH=/Users/zhushunli/.nvm/versions/node/v22.13.0/bin:$PATH VERCEL_VC_NATIVE=1 /Users/zhushunli/.npm/_npx/67eb4586ca667318/node_modules/.bin/vercel deploy --prod --project prj_yDBRUuUSfMvkDr6qwLGt55lU352D --scope homeypaw
```

部署来自当前未提交源码，不是仅构建 HEAD 的远端 Git 部署。Vercel 中 Git SHA 元数据仍显示 `367d227…`，**不能将其误认为本次网站修改已经提交 Git**。

### 14.2 正式域名匿名实际返回结果

使用既有 `verifyPublishedWebsite`，对正式域名发起无认证公开请求，并额外核对返回 HTML 的政策元数据、HKKF 披露、当前版本及 Coming soon 文字。没有使用临时链接的结果替代正式域名，也没有使用登录或保护绕过令牌。

| 页面／检查 | 结果 |
| --- | --- |
| `/`、`/en/` | PASS，HTTP 200，返回内容与已批准的正式输出一致 |
| `/privacy/`、`/en/privacy/` | PASS，HTTP 200，v1.2、生效 2026-11-20、修订 2026-11-30 |
| `/support/`、`/en/support/` | PASS，HTTP 200，Support／Privacy／语言互换及联系链接保留 |
| 双语 `/credits/explore/` | PASS，HTTP 200，照片来源及署名保留 |
| 版本及功能公开时序 | PASS，当前正式版 1.2.0；1.3.0 仍为「即將推出 / Coming soon」；不宣传电车开放 |
| 渡轮隐私披露 | PASS，两语已公开官方服务请求、公共 ID、连接资料、本机时间表缓存及方向收藏说明 |
| 无临时审阅状态 | PASS，正式页面无审阅提示框／noindex，未部署 review 输出 |
| 图片、样式、跳转与 404 | PASS，7 张允许发布图片哈希及 CSS 一致；未批准的西九图片和不存在路径按规则返回 404，非损坏页面 |
| App 内／网站对应语言一致性 | PASS，公网完整 HTML 与共用政策渲染逐项相同；结合 FINAL 真实 App 组件一致性测试，候选 App 和线上对应语言的正文、版本及日期一致 |
| 港九小轮 DATA.GOV.HK 链接 | PASS，实际 GET 返回 HTTP 200 HTML |
| HKKF 官方 API 规范链接 | PASS，实际 GET 返回 HTTP 200 PDF，文件头 `%PDF-` |
| App Store 跳转链接 | N/A：现有网站没有 `apps.apple.com` 或 `itunes.apple.com` 超链接，不能虚报此项已验证；本次没有新增或猜测商店链接 |

共 **25 项既有公网检查通过**，另完成上述语义及两条来源链接检查。官网更新不能修改已上架 1.2.0 App 内的离线政策；一致性结论针对待构建的 1.3.0 候选 App。没有把静态／网络验证等同于真实 iPhone 或 TestFlight 验收。

本机证据（临时文件，不提交仓库）：

- `/tmp/rel02bdeploy-production-node.log`：成功 CLI 部署日志。
- `/tmp/rel02bdeploy-deployment-result.json`：新部署 ID、Production URL、READY。
- `/tmp/rel02bdeploy-public-result.json`：25 项正式域名检查、HTTP 状态、政策版本及日期。
- `/tmp/rel02bdeploy-live-*.html`：实际公开返回的双语页面 HTML。
- `/tmp/rel02bdeploy-external-links.json`：两条官方来源链接实际 HTTP 结果。

部署前再次执行正式输入校验、正式构建、16 文件输出校验，均 PASS；部署后 `git diff --check` PASS。完整 CJS 247/247、TypeScript、真实 App 组件与政策测试及 Hermes 结果沿用第 10 节 FINAL 实测，本次只部署既有输出并更新报告，没有重做全面审计或修改 App。

### 14.3 最终交付与构建条件

**PASS：官方网站正式部署及公网验证全部通过。** 网站原始首次公开记录与政策原始生效日均保持不变，v1.2 修订日现已确认与实际公开的香港日期一致。保留港九小轮知识产权及独立第三方应用声明，没有声称已取得营办商书面授权。

待提交文件仍为第 11 节的 9 个文件。本 DEPLOY 阶段仅更新本报告，保留全部 REL-02A、REL-02B 及 FINAL 未提交改动；没有更改 App 版本、Build Number、Schema 或功能门禁。

用户可手动提交／推送当前候选代码，建议沿用第 11 节 Commit Message。**官网／政策这一构建前置条件已满足**；用户确认源码并提交后，再只读核对 EAS 远端及 ASC 构建编号是否仍匹配预期，随后由用户创建 Production Build。当前没有创建 Build，也没有锁定或递增编号。761P 专项、v11→v14 真机原地升级及最终归档／隐私申报核对仍须在 Apple 送审前完成，不标 PASS。1.3.0 实际公开上架日期仍未预设。
