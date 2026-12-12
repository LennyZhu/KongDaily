# KongDaily REL-1.5.0-E · 最终私隱申报及送审准备

## 申报决定

2026-12-10（香港时间）。候选为已通过签名检查和用户真机复验的 **1.5.0 Build 9**，EAS Build ID `39587690-8f67-4b61-ad14-6dda14526961`，源码 `c6c069e8b55e5c3b5bb339b9fcac6fb17ffb6be7`。以下是问卷填写建议，私有问卷及未发布草稿仍需帐户负责人核实。 [Build 9 证据](REL-1.5.0-D1-IPA-INSPECTION.md#rel-150-d3--build-9-最终候选包检查) · [REL-B 数据流与政策](REL-1.5.0-B-PRIVACY-DATA-SOURCES.md)

- **Precise Location 暂不勾选。** 生产包内嵌地图只用 Apple MapKit。当前证据支持将 Apple 独立处理的位置归入 Apple 自身的数据处理。App 内本机定位及距离计算也无需申报。没有发现营运者或适用合作方取得装置 GPS 的业务路径。若后来确认另有适用接收方在即时请求之后仍能读取精确位置，按实证调整对应字段。 [Apple App Privacy Details](https://developer.apple.com/app-store/app-privacy-details/#additional-guidance)
- **不建议直接沿用「不收集資料」。** 对 App 明示的支援邮件路径，建议按 **Yes** 准备填写，申报运营者会收到并保留的 **Email Address、Customer Support**，以及实际收到的 **Name**。用途 **App Functionality**、与身份关联 **Yes**、用于追踪 **No**。该入口会打开外部邮件服务，用户自愿发送，现有界面并未显示 Apple 可选披露条件所要求的 App 内提交表格和显眼的姓名或帐户名，现有证据不足以采用这项豁免。若负责人认为此路径属于 App 以外的独立联系渠道，应在沿用「不收集資料」前向 Apple 确认该具体流程的申报范围。 [App 内联系入口](../src/components/compliance-document.tsx) · [Apple 可选披露条件](https://developer.apple.com/app-store/app-privacy-details/#optional-disclosure)
- **外部 API 项目暂缓签结。** 公开政策只能证明部分一般用途，尚欠适用接口的日志、可访问方及留存证据。须先解决下文缺口，再确认完整类型清单。现有生产证据未发现广告识别、跨公司广告归因或把资料交给数据经纪商的路径，建议追踪填 **No**，并向适用接收方确认实际用途。 [Apple 追踪与身份关联规则](https://developer.apple.com/app-store/app-privacy-details/)

## MapKit 与资料接收边界

- **候选证据。** Build 9 可执行文件链接 `MapKit.framework`，D1 已核对 AirMaps 实现，本轮再次检查同份 IPA。未见 Google Maps SDK 资源或链接，候选的设施与巴士地图没有设置 Google provider，两处均设 `showsUserLocation={false}`。设施地图可把装置位置画成本机 Marker，并以参考位置调整 MapKit 视口。随包 Maps 清单及同次 Xcode 报告保留 SDK 声明 **Precise Location / App Functionality / Linked No / Tracking No**。清单无法测出特定地图操作的网络字段、接收者或留存。 [设施地图实现](../src/components/nearby-facilities-map.tsx) · [巴士地图实现](../src/components/bus-stop-map.tsx) · [D1 归档证据](REL-1.5.0-D1-IPA-INSPECTION.md)
- **Apple 自身。** Apple 的 Maps 政策说明其地图服务可接收获授权的装置位置、可见地图范围、请求时间及设备／互动资料，供地图、导航、服务改进及运行维护使用。Apple 说明会在 24 小时内降低精确位置的精度，并使用轮换识别码处理部分使用指标。24 小时说明只适用于其描述的精度处理，公开政策未给出 KongDaily 每次 MapKit 请求的字段或所有日志的期限。本轮以原生集成与随包证据确认 App 使用的地图服务，未执行流量测量。Apple 明确要求开发者申报自己通过 Apple 框架取得的数据，Apple 独立收集的部分由 Apple 披露。 [Apple 地图及私隱](https://www.apple.com/legal/privacy/data/en/apple-maps/) · [定位服务及私隱](https://www.apple.com/legal/privacy/data/en/location-services/) · [Apple 标签指引](https://developer.apple.com/app-store/app-privacy-details/#additional-guidance)
- **外部导航与本机。** 用户选择 Apple Maps 或 Google Maps 导航时，App 交付公开目的地座标和步行模式，链接无起点 GPS。外部地图可以按其权限自行定位。未见将导航资料回传营运者的集成。餐厅／大部分全域搜索、历史、距离、收藏、首页置顶、天气及交通提醒已读均在本机处理。食环署／CSDI 随包餐厅名录及运输署随包巴士时间表没有相应用户请求。线上地标及符合格式的小巴查询另见下表。 [导航实现](../src/facility-navigation.ts) · [共享政策正文](../content/compliance.json)

## 官方接口留存证据及联系渠道

Apple 的申报门槛是资料传出后，开发者或适用合作方仍可在即时服务所需时间之外读取。直接访问独立的公共 API 会将请求送到服务端。适用性还取决于谁处理、能否读取、为谁处理及如何使用。公开数据的供应商身份与 Apple 问卷的合作方身份须分别核对。 [Apple 收集定义](https://developer.apple.com/app-store/app-privacy-details/#data-collection)

| 请求及接收方 | 已核实的处理与仍欠的证据 | 书面确认渠道 |
| --- | --- | --- |
| 地政总署 `www.map.gov.hk/gs/api/v1.0.0/locationSearch` | `q` 为用户选用线上搜索时输入的文字，可含住宅地址，无 GPS。GeoInfo Map 的网站声明提到访问统计，网站由数字政策办公室提供基础设施及托管。地点搜索 API 未公开 `q`、来源 IP、请求路径及备份日志的可读取期限，也未说明 API 日志向哪些团队开放。优先确认原文是否留存。 | `geoinfomap@landsd.gov.hk`，请转平台日志运营方。 [API 与联络](https://portal.csdi.gov.hk/csdi-webpage/apidoc/LocationSearchAPI) · [GeoInfo Map 政策](https://www.map.gov.hk/gm/gmid/wXsRQRnhpr?lg=tc) · [托管说明](https://www.map.gov.hk/gm/gmid/VGyxmil4kd?lg=en) |
| 港鐵巴士 `rt.data.gov.hk/v1/transport/mtr/bus/getSchedule` | POST 公开 `routeName` 和 `language`。站点及方向在本机配对。网关可接收请求及网络元数据，需确认港铁后端实际收到的字段。DATA.GOV.HK 站点政策提到统计和故障诊断，港铁一般政策使用目的所需的留存原则，两者均未说明此 API 的 POST 正文、IP、User-Agent、日志留存或转交。 | 同时询问港铁 `opendata@mtr.com.hk` 和数字政策办公室 `enquiry@digitalpolicy.gov.hk`，并请分别说明网关及后端范围。 [港铁数据集](https://data.gov.hk/en-data/dataset/mtr-mtr_bus-mtr-bus-eta-data) · [港铁政策](https://www.mtr.com.hk/en/customer/main/cust_privacy.html) · [平台政策](https://data.gov.hk/en/privacy-policy) · [数字政策办公室联络](https://www.digitalpolicy.gov.hk/en/contact_us/) |
| 運輸署特别交通消息 `www.td.gov.hk/tc/special_news/trafficnews.xml` | 固定公开 XML 请求，无地点、搜索字词或已读记录。运输署是数据发布方，公开资料未说明此下载路径在网站、反向代理或 CDN 保留何种连接日志及多久。 | `tdenq@td.gov.hk`，注明转交特别交通消息 API／网站日志负责人。 [数据集与联络](https://data.gov.hk/en-data/dataset/hk-td-tis_19-special-traffic-news-v2) · [运输署政策](https://www.td.gov.hk/en/privacy_policy/index.html) |
| 其他官方天气、交通接口 | 天文台 `data.weather.gov.hk` 收到天气类型、语言或固定观测文件请求，公开政策只有一般保留原则。港铁铁路、轻铁、城巴及新大屿山巴士经 `rt.data.gov.hk`，运输署小巴经 `data.etagmb.gov.hk`，九巴／龙运经 `data.etabus.gov.hk`，电车及港九小轮直连营办商。字段按接口为公开线路、地区、站点、方向、站序、服务类型、码头或语言。各 API 的连接日志、可访问团队、与其他数据合并及后端转交范围未经证实。 | 天文台 `mailbox@hko.gov.hk`。政府网关问数字政策办公室，运输署数据及小巴、九巴／龙运分发问 `tdenq@td.gov.hk`，铁路及轻铁问港铁开放数据团队。独立源可问城巴 `webmaster@citybus.com.hk`、屿巴 `info@nlb.com.hk`、电车 `enquiry@hktramways.com`、港九小轮 `info@hkkf.com.hk`。 [天文台政策](https://www.hko.gov.hk/en/privacy/policy.htm) · [九巴／龙运](https://data.gov.hk/en-data/dataset/hk-td-tis_21-etakmb) · [城巴](https://data.gov.hk/tc-data/dataset/ctb-eta-transport-realtime-eta) · [屿巴](https://data.gov.hk/en-data/dataset/nlb-bus-nlb-bus-service-v2) · [电车](https://data.gov.hk/en-data/dataset/hktramways-hktramways-tram-stops) · [港九小轮](https://data.gov.hk/en-data/dataset/hkkf-hkkfdata-hkkf-eta-data) |

## App Store Connect 问卷对照

| 类型 | 建议用途 | 关联用户 / 追踪 | 填写条件 |
| --- | --- | --- | --- |
| **Precise Location** | App Functionality | 生产 MapKit 路径无需填。若发现其他可申报路径，按实际关联证据填写，追踪按实际用途。 | Apple 自身处理和本机处理无需填。公共目的地、站点或码头座标本身不等于乘客位置。 |
| **Email Address、Name、Customer Support** | App Functionality | Yes / No | 支援或私隱来函可按发件者识别，政策列明一般支援邮件及相关附件在个案解决后最多保存 12 个月，法律另有要求除外。申报实际接收的字段。若支援流程例行收取可识别住址、照片或其他独立资料类型，分别核对 **Physical Address、Photos or Videos** 等实际类别。 |
| **Search History** | App Functionality，若用于分析再加 Analytics | 须证实去标识和不可重新关联才能填 No。对追踪先查用途。 | 本机历史无需填。若适用接收方保留可读取的地标搜索原文，申报 Search History；确为用户实际住址再核对 Physical Address。若只有即时处理或经证实属于独立且不适用的接收者，省略此项。 |
| **Product Interaction / Other Usage Data** | App Functionality 或 Analytics，按使用事实 | 按 IP、时间、Cookie、识别码及可合并性核对。追踪只在符合 Apple 定义时填 Yes。 | 仅在适用接收方保留能反映用户交通查询、页面或刷新行为的请求事件时勾选。公开线路、站点和语言参数本身不证明收集。 |
| **Coarse／Precise Location、Device ID、Other Diagnostic Data** | 系统维护用 App Functionality；用量统计按实加 Analytics | 按实际可关联性和用途 | 如适用方确实留存 IP 或网络日志，按如何使用映射。用来推断位置时按推断精度填写；作为装置识别或用于故障排查时评估相应类别。IP 留存本身无法决定类型。 |
| **Crash Data / Performance Data / Other Diagnostic Data**，及可能的反馈／联系字段 | 修复、性能及支持选 App Functionality；另作分析则加 Analytics | 聚合与逐条可识别报告分开判断。现有证据无追踪用途。 | 帐户负责人须确认是否通过 Xcode、App Analytics 或 TestFlight 实际取得及使用可读取的诊断／反馈、字段、粒度、是否仅属测试及保留范围。Apple 自收、营运者未取得的部分无需填。 [Apple TestFlight 反馈](https://developer.apple.com/help/app-store-connect/test-a-beta-version/view-tester-feedback/) · [App Analytics](https://developer.apple.com/app-store-connect/analytics/) |

## 查询邮件草稿与关闭条件

**主题：KongDaily iOS — 请求确认开放数据 API 的请求日志及留存**

> 您好，我们正在核对 KongDaily iOS 的 App Store 私隱申报。App 直接使用贵方的 `[接口路径]`，请求包含 `[上表字段]`。请问在完成即时响应后，网关、CDN 或后端是否仍可读取请求原文、IP、时间戳、User-Agent 或其他识别资料？如有，烦请说明各字段的保存期（含备份）、用途、可读取的机构或受托方、是否可与账户或装置关联，以及是否用于广告、与其他机构数据合并或交予数据经纪商。请同时说明 KongDaily 营运者是否可访问这些记录；若由其他团队负责，烦请告知联系渠道。书面回复或可引用的接口政策均可，谢谢。

如服务方确认留存但无法判定合作方适用性，向 [Apple Developer 的 App Store Connect 支援](https://developer.apple.com/support/app-store/) 提供接口角色、留存结论及支援邮件操作流程，请其确认问卷范围。同时由帐户负责人只读核对 App Privacy 现有答案、待发布草稿及实际可取得的诊断／反馈。以回函或明确适用条款逐项关闭缺口。设备网络记录可以补充接收域名及请求字段，无法替代服务端留存证据。本轮未发出查询。

## 政策一致性及最终门禁

匿名 `node website/build.cjs --check-live` 通过。官网双语正文、**v1.4／2026-12-10** 及联系地址与 Build 9 所用共享正文一致。v1.4 已披露 Apple 地图、本机功能、线上地标传输、官方接口可能取得连接资料、外部地图及支援邮件留存，与本轮申报建议一致。若后续确认新增接收方、资料用途或留存做法，按证据再核对政策与标签。 [繁中香港](https://kongdaily-site.vercel.app/privacy/) · [English](https://kongdaily-site.vercel.app/en/privacy/)

**剩余送审门禁**为适用服务端的留存与角色证据、运营者诊断及支援资料实际范围，以及 App Store Connect 私有问卷逐项确认。Build 9 的 Maps 清单、候选包及真机门禁已关闭。本轮仅新增本报告。
