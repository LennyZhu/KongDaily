# KongDaily 1.6.0 · 私隱与数据授权核对

2026-12-27 香港 · develop `8e8ca7d` · 对照 1.5.0 Build 9 及发布记录 `2a1b4c0`。第 1–3 节记录初审，第 4 节更新落实情况。目前待审核，暂不建议送审。

## 1. 新增处理及政策差异

App 和官网共用 [政策源文件](../content/compliance.json)。v1.4（2026-12-10）仍是已批准文本。建议下一版 v1.5 保留首次公开日、运营者、支援电邮规则及权利，注明新增功能适用于 App 1.6.0 起，生效日待实际公开确定。以下修改需繁中和英文同步。

| 范围 | 可复核的行为 | 需补足的披露 |
|---|---|---|
| 时间表 | [前台触发](../src/bus-timetable-runtime.ts)、[同步及校验](../src/bus-timetable-sync.ts)。有订阅者且在前台时从 `kongdaily-site.vercel.app/bus/v1/` 获取固定的 manifest.json，有兼容新版本才获取 timetable.json。省略凭证，无用户、路线、站点、GPS、搜索或收藏参数。成功后通常隔一天检查，失败通常一小时后重试。验证结果及重试时间保存在本机独立缓存，支持随包回退。 | 现有 Vercel 段只说明浏览网页。加入 App 自动访问、托管方可能处理连接资料、路径及时间、本机缓存与离线回退。检查间隔不等于数据保留期。 |
| 渡轮与附近预报 | [新渡轮](../src/sun-ferry.ts) 经[共用请求层](../src/hkkf-client.ts)访问 www.sunferry.com.hk/eta/?route=公开方向码，覆盖四对码头八个方向。港九小轮保留原接口。运输署船期来自离线快照。其他附近预报复用各运营方公开站点、方向等标识。 | 改正仅列港九小轮的定位、收藏及来源描述。说明显示附近结果时也可能触发请求，公开站点可能透露查询区域。分开描述预计抵达与计划开航。 |
| 超市、食肆 | [离线设施](../src/facilities.ts)、[搜索](../src/components/nearby-search-sheet.tsx)、[导航](../src/facility-navigation.ts)。超市与餐厅默认本机搜索，主动开启线上地标查询后符合条件的文字会发给地政总署。其余类别可自动联网搜索地标。导航交付目的地坐标及步行方式。 | 写明 OSM 社区点位与政府餐厅资料的区别、本机距离、收藏和搜索、线上查询边界。清空已选地点可以重新请求前台定位。离线指名录，底图及导航仍可联网。 |
| 本机存储 | SQLite 18 扩展渡轮身份，19 扩展设施收藏类别。检索、四个共享置顶及已读记录沿用原机制。 | 无需把本机数据库字段列为开发者收集。保留现有 iOS 备份提示。 |

## 2. 授权与署名

- 运输署 [路线 XML](https://data.gov.hk/en-data/dataset/hk-td-tis_14-routes-fares-xml)、[GTFS](https://data.gov.hk/en-data/dataset/hk-td-tis_11-pt-headway-en) 与[新渡轮](https://data.gov.hk/en-data/dataset/sunferry-eta-eta)适用数据集条件及 [DATA.GOV.HK 使用条款](https://data.gov.hk/en/terms-and-conditions)。允许合规再利用和分发，需标明来源及权利人。现有[资料来源](../src/compliance-credits.ts)已列相关单位。时间表与渡轮随包日期均为 2026-12-21。官网[生成器](../website/bus-timetables.cjs)保留 credit、sources，部署后验证线上文件。渡轮署名受港九小轮开关控制，生产如关闭该开关应确认仍启用的渡轮来源不被一并隐藏。新渡轮接口规范 PDF 本次未能读取，未独立确认额外限制。
- 餐厅 139 条修订中 138 条参考[数字政策办公室 ALS](https://data.gov.hk/en-data/dataset/hk-dpo-als_01-als)，1 条参考[环保署回收点](https://data.gov.hk/en-data/dataset/hk-epd-recycteam-waste-less-recyclable-collection-points-data)。均为制作快照时使用，已标来源和近似位置，不将用户查询发送到这两个服务。
- [OSM 独立目录](../assets/data/osm-supermarkets.json)含 417 条，2026-12-27。已提供贡献者署名、ODbL 链接和经支援渠道免费索取 JSON 的说明。发布前归档当版 JSON，确认支援渠道可免费交付同版、机器可读、无额外使用限制的副本，附署名、许可与筛选说明。可选择官网直接下载。无需因此公开整个 App。核对地图、搜索、收藏等界面的来源可达性。依据 [OSM 署名](https://www.openstreetmap.org/copyright)及 [ODbL §§4.2–4.7](https://opendatacommons.org/licenses/odbl/1-0/)。
- **需补齐** 新直接依赖 `@noble/hashes@1.8.0` 用于校验文件。未在应用署名或随包许可目录发现其版权及许可全文。按安装包 LICENSE 保留 Paul Miller 版权和完整 [MIT 许可](https://opensource.org/license/mit)，在候选包核实可读。

## 3. 送审前门禁

1. 只读查询现有 Vercel 项目 kongdaily-site，Web Analytics 未见启用时间，项目 Drains 返回空列表。未读取访问明细。上述结果不排除平台保留日志。[防火墙文档](https://vercel.com/docs/vercel-firewall/firewall-observability)支持按路径和来源 IP 分组，[可观测性文档](https://vercel.com/docs/observability)中的查询窗口不能证明删除期限。核实本项目对静态文件的 IP、请求路径、请求头、时间、派生地区的可读性、用途、关联及删除期，必要时向 Vercel 书面查询。向新渡轮确认方向参数及连接日志同类问题。沿用 [1.5.0 留存核对清单](REL-1.5.0-E-APP-PRIVACY.md)，复用已有书面答复，尤其检查地标搜索词。
2. 按 [Apple App Privacy](https://developer.apple.com/app-store/app-privacy-details/) 逐接收方核对超过即时服务所需时间仍可读取的资料。未见新增追踪、广告、分析 SDK、后台定位或推送。建议追踪选否。本机处理不新增精确位置或搜索历史申报。若适用方保留可读查询词、访问行为或 IP，按实际用途核对 Search History、Product Interaction、Diagnostics、Coarse Location 或 Device ID。仅实际用于相应目的才选 App Functionality 或 Analytics。未确认去标识及再关联限制前，不承诺未关联，也不直接确认 Data Not Collected。未读取 App Store Connect 私有问卷。
3. 未见新增原生依赖或 [Required Reason API](https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api) 类别。保留 MapKit、Maps SDK、Expo FileSystem 的候选包核验。最终以 1.6.0 签名 IPA、同次归档 Privacy Report 及问卷对照为准。
4. 双语政策需审核后另行发布。同步时更新官网仍称 1.4.0 的介绍。在授权前不修改批准日期、不部署、不提交审核。

验证通过 21/21 项，涵盖 compliance、bus-timetable-sync、td-ferries、supermarkets。测试只验证现状，不代表授权义务已全部履行。

## 4. v1.5 双语草稿及授权声明落实情况

- App 及官网本地预览共用同一份繁中、英文政策。已补充第 1 节所列变动，范围注明 App 1.6.0 起。保留首次公开日、运营者、联系及支援电邮规则，保留期限、安全与权利章节逐项未变。官网旧版介绍已标为历史记录。
- 已补齐 [MIT 全文](../assets/licenses/noble-hashes.json)，与本机 1.8.0 LICENSE 一致。已更新渡轮、时间表和超市署名，运输署渡轮来源独立于港九小轮开关。官网生成的 data/osm-supermarkets-2026-12-27.json 含 417 条，与随包目录逐字节相同。双语支援页及 App 提供下载入口，保留电邮索取方式。下载地址尚待部署验证。
- 定向检查 26/26 通过（含双语、发布历史、模拟线上副本不一致拦截、时间表、渡轮、超市）。TypeScript、git diff --check、官网本地预览通过。正式发布检查按预期拒绝草稿、空日期及旧批准版本。
- 待批准后保留 v1.4 记录，按香港实际公开日填写日期，更新批准记录并复核发布门禁，另行授权部署后执行 check-live。本次未部署。第 2 节新渡轮规范缺口及第 3 节留存、问卷、签名包核对仍待完成。

## 5. 正式发布记录（取代上节待批准及待部署状态）

用户已批准双语 v1.5 正文和生产部署。首次公开日保留 2026-11-20，生效及更新日均为 2026-12-27（香港）。共享正文未再修改，已保留 v1.4 批准记录。

- homeypaw/kongdaily-site [生产部署](https://vercel.com/homeypaw/kongdaily-site/Et5qCSxKnAyGDnGp7gApwabzjUtb) `dpl_Et5qCSxKnAyGDnGp7gApwabzjUtb` 于香港时间 23:16:33 READY，生产别名 https://kongdaily-site.vercel.app 已确认，23:17:38 前匿名核验完成。
- 双语定向测试 6/6、发布输入、19 个静态文件及 git diff --check 通过。check-live 通过 28 项检查，含预期重定向及未发布资源的 404。[繁中](https://kongdaily-site.vercel.app/privacy/)与[英文](https://kongdaily-site.vercel.app/en/privacy/)均返回 HTTP 200，正文、日期及联系方式与批准版本一致。
- [超市目录](https://kongdaily-site.vercel.app/data/osm-supermarkets-2026-12-27.json)（417 条）、[巴士版本清单](https://kongdaily-site.vercel.app/bus/v1/manifest.json)和[时间表](https://kongdaily-site.vercel.app/bus/v1/timetable.json)匿名下载均为 HTTP 200，与发布文件逐字节相同。清单部署前为 404，现已可用。未在设备上模拟版本升级。
- 本次仅批准政策与官网。新渡轮规范、外部服务留存、App Store 私隐问卷及签名包检查仍按上文处理。
