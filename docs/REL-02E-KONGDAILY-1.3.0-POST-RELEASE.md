# REL-02E · KongDaily 1.3.0 正式发布后官网收尾

## 发布与执行范围

用户确认 Apple 审核通过，KongDaily **1.3.0（Build 6）于 2026-12-01 香港时间正式上线**。Apple 公开产品页亦显示 1.3.0；Build 6 依据用户发布确认，未登录 App Store Connect 查询内部构建记录。

开工分支 develop，HEAD `52525a28ffaab9ade1be7bc14e6cbb87a6644e21`，工作区干净。仅修改网站产品内容、相应文案测试与本报告；没有修改 App 功能、版本、Build Number、SQLite、依赖、EAS 配置或任何 Tag，没有 commit／push／merge／tag。

## 修改文件与双语内容

| 文件 | 修改 |
| --- | --- |
| `content/compliance.json` | 只更新 zh-HK／en 的 `home` 产品介绍；其他内容不变 |
| `scripts/test-release-1.3.0-copy.cjs` | 将原 Coming soon 断言改为正式上线断言，校验下载链接、隐私内容及日期不变 |
| `docs/REL-02E-KONGDAILY-1.3.0-POST-RELEASE.md` | 本报告、部署及公网证据、后续任务 |

- 繁中：“1.3.0 已於 2026-12-01 正式上架”；英文：“Version 1.3.0 was released on 2026-12-01”。
- 原预告 section 改为 `release-130`，删除已上线功能的「即將推出 / Coming soon」标记与当前版本 1.2.0 文案。
- 五种交通查询：巴士、港铁、轻铁、专线小巴、港九小轮。港九小轮四路线、码头、附近出发方向、计划开航及船舶抵达预报正式介绍；两种时间语义继续分开，不宣称实际开航或可登船时间。
- 最多四项首页置顶；产品介绍列明巴士、港铁、轻铁、港九小轮常用服务，铁路及渡轮方向收藏。**按本轮产品口径不宣传小巴收藏／首页置顶**，小巴只介绍路线、站点及到站预报查询。未更改任何已有 App 收藏实现。
- 保留并转为正式功能介绍：简繁混合中文搜索、首页下拉刷新、四个主要页面左右滑动、附近交通默认 300 米及 500 米／1 公里／2 公里直线距离、GPS／手动地标。
- 无香港电车或其他渡轮营办商的已开放宣传。未更改视觉框架或新增 App 功能。
- 既有网站此前没有 App Store 超链接；本次复用 section 的原链接渲染能力，在两语首页补上已核实的下载链接，没有改布局代码或使用来源不明的 App ID。

## 隐私政策保持不变

v1.2，原生效日 **2026-11-20**，最后修订日 **2026-11-30**。不因功能正式上线而修改政策日期。测试对比 HEAD 的 publication 对象及双语 privacy 对象完全相同；本次也在部署前保存线上政策 HTML 哈希，部署后匿名下载比对完全一致：

| 路径 | 部署前后相同的 SHA-256 |
| --- | --- |
| `/privacy/` | `1eb3c5361c486660d3e194f97e42b8362ae859a69501446155f5c6d5f80573d5` |
| `/en/privacy/` | `6001386909381b9c9dbed0cce2db010ef26bda474a868cce790c81299e876724` |

未修改隐私正文、来源／署名、运营者、联系方式、Support URL、release 审批机制或既有授权记录。历史审计报告保持原样。

## 本地验证

| 检查 | 结果 |
| --- | --- |
| 双语政策及上线文案测试 | PASS，`node --test scripts/test-compliance.cjs scripts/test-release-1.3.0-copy.cjs`：5/5 |
| 正式发布输入 | PASS，`node website/build.cjs --check-release` |
| 网站生产构建 | PASS，`node website/build.cjs --release` |
| 输出校验 | PASS，`node website/build.cjs --check-output website/dist/release`，16 files |
| 双语产品文案 | PASS，1.3.0、五种查询、四项置顶及已上线状态；无预告标记和电车宣传 |
| 政策一致性 | PASS，正文、元数据及公网完整 HTML 均不变 |
| `git diff --check` | PASS |

本轮网站文案范围不涉及 App 运行逻辑，未重复执行 App 全面回归、Hermes 或构建 iOS 包。初次新增测试曾将解析后的运营者姓名与原始模板占位符比较，已修正为原始 JSON 对比；最终 5/5 通过，未通过删除隐私校验来放行。

## Vercel Production 部署

按本轮用户明确授权部署；沿用既有登录 `lennyzhu`、现有 `homeypaw/kongdaily-site` 项目及原正式域名，没有创建新项目或影响其他 App 网站。使用 [Vercel deployments-cicd 技能](/Users/zhushunli/.codex/plugins/cache/openai-curated-remote/vercel/0.54.1/skills/deployments-cicd/SKILL.md)。

| 项目 | 实际值 |
| --- | --- |
| Project ID | `prj_yDBRUuUSfMvkDr6qwLGt55lU352D` |
| Team ID | `team_9K1ZOehVf8MJNL1jYmhjcHAd` |
| Deployment ID | `dpl_5HMYXLer9mJHW4pXKizFEfpXMPTe` |
| Deployment URL | https://kongdaily-site-6gb4ops71-homeypaw.vercel.app |
| 正式域名 | https://kongdaily-site.vercel.app |
| 环境／状态 | Production / READY |
| Ready 时间（香港） | 2026-12-01 19:09:56.866 |
| 公网检查完成（香港） | 2026-12-01 19:10:18.939 |
| 别名证据 | 以正式域名查询返回本次 ID，alias 包含原正式域名，aliasError 为 null |

既有根目录 `.`、Node 22.x、构建 `node website/build.cjs --release`、输出 `website/dist/release` 未变。使用现有 CLI 65.14.0 内置 JS 路径：

```sh
PATH=/Users/zhushunli/.nvm/versions/node/v22.13.0/bin:$PATH VERCEL_VC_NATIVE=1 /Users/zhushunli/.npm/_npx/67eb4586ca667318/node_modules/.bin/vercel deploy --prod --project prj_yDBRUuUSfMvkDr6qwLGt55lU352D --scope homeypaw
```

部署来自本地未提交的网站源文件。Vercel Git SHA 元数据是开工 HEAD，并不代表这次修改已经提交 Git。没有执行 Git 写操作。

## 公网验证及下载链接

**PASS：正式域名部署与公网验证通过。** 使用原有 `verifyPublishedWebsite` 对正式域名发出匿名请求；不是仅检查本地或临时 Deployment URL。

- `/`、`/en/`：200，完整 HTML 与正式输出一致，1.3.0 上线；无 1.2.0 当前版本、Coming soon、即將推出、电车开放宣传；下载链接存在。
- `/privacy/`、`/en/privacy/`：200，完整 HTML 哈希与部署前相同。
- `/support/`、`/en/support/`：200，与现有正式输出一致，联系方式／语言互换／隐私链接保留。
- 双语图片署名、7 张允许发布图片、样式、308 跳转及预期 404 校验通过，共 **25 项既有公网检查**。未批准发布的西九图片保持预期 404，并非页面损坏。

两条下载链接均实际 GET 检查：

| 页面 | 下载链接／结果 |
| --- | --- |
| 繁中首页 | https://apps.apple.com/hk/app/kongdaily/id6837312302 → 200，KongDaily 香港交通生活，含 1.3.0 |
| 英文首页 | https://apps.apple.com/hk/app/kongdaily/id6837312302?l=en-GB → 200，KongDaily Hong Kong Transit，含 1.3.0 |

Apple 初次命令行访问曾返回 429，未绕过访问限制；随后正常重查两语均 200，重定向仍保持官方域名和 App ID `6837312302`，不是其他 App。公开页面读取亦确认 [App Store 1.3.0](https://apps.apple.com/hk/app/kongdaily/id6837312302)。未修改 App Store Connect 资料。

证据日志：`/tmp/rel02e-tests.log`、`/tmp/rel02e-deploy.log`、`/tmp/rel02e-before.json`、`/tmp/rel02e-public-result.json`。没有为纯静态官网新增日志／监控服务，没有进行实际 iPhone 点击下载或重新安装验收；不把 HTTP 检查写成设备验收。

## 后续版本待办（仅记录，未实施）

1. 香港电车正式接入。
2. 专线小巴收藏及首页置顶。
3. 附近交通非阻塞定位优化：**REL-02D-FIX2 暂不实施**，等待更多真实用户反馈和测试证据。
4. 多型号 iPhone 定位性能验证，不仅凭设备型号推断性能原因。
5. 天气 UV 指数。
6. 分区温度。

这些任务不属于本轮正式官网功能宣传。没有新增功能、提前合并 main 或操作正式发布 Tag。

## Git 交付

当前待提交文件为上述三项：`content/compliance.json`、`scripts/test-release-1.3.0-copy.cjs`、本报告。全部由用户确认后手动提交。建议提交信息：

```text
docs(website): announce KongDaily 1.3.0 release
```

本轮完成后停止，不执行任何构建 App、送审或 Git 发布操作。
