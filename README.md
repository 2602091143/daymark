# Daymark · 拾光日报

**每天从一份简报开始。读技术头条，跟踪收藏仓库的版本，检查 Agent 技能。**

Daymark is a Windows plugin for DeepSeek Harness. Manage Agent skills, track GitHub releases, and browse a daily digest in one local dashboard. The interface is in Simplified Chinese.

[下载 v0.6.0](https://github.com/2602091143/daymark/releases/tag/v0.6.0) · [安装](#安装--installation) · [功能与配置](#功能与配置) · [English quick start](#english-quick-start) · [版本说明](RELEASE-NOTES.md) · [MIT](LICENSE)

![Daymark 简报首页](docs/brief.png)

[GitHub 收藏动态（演示数据）](docs/github.png) · [项目发现](docs/trending.png) · [技能](docs/skills.png) · [分析](docs/analysis.png) · [概览](docs/overview.png) · [资讯](docs/daily.png) · [设置](docs/settings.png)

| 页面 | 可以做什么 |
| --- | --- |
| 简报 | 阅读近 48 小时的头条与延伸阅读，查看未读版本和项目推荐 |
| 设置 | 管理兴趣、翻译、AI、简报缓存和版本信息 |
| 概览 | 查看调用趋势、失败记录和待处理更新 |
| 技能 | 扫描 GitHub 仓库或导入本地目录，查看路径、设置职责、预览更新和恢复已删除技能 |
| 分析 | 比较 7 天与 30 天的调用量、使用率和手动调用占比 |
| GitHub | 阅读版本动态、管理收藏分组、查看每日和每周热门项目与本地推荐 |
| 资讯 | 翻阅近 7 天的日报，筛选 37 个预设来源，收藏文章并按需翻译 |

## 安装 / Installation

面向 Windows 用户。已在 DSH Web 0.2.2-rc.5、0.3.0-rc.2 和 0.3.0-rc.4 上验证，保留对 0.2.1-rc.3 的兼容声明。自行构建需要 Node.js 24 或以上。

1. 下载 [dsh-skill-dashboard-0.6.0.tgz](https://github.com/2602091143/daymark/releases/download/v0.6.0/dsh-skill-dashboard-0.6.0.tgz)，不要解压。保留原包名是为了兼容旧版安装。
2. 在下载目录打开 PowerShell。可先用 `Get-FileHash .\dsh-skill-dashboard-0.6.0.tgz -Algorithm SHA256` 对照 [SHA256SUMS.txt](https://github.com/2602091143/daymark/releases/download/v0.6.0/SHA256SUMS.txt)。
3. 根据使用的 DSH 界面选择一组命令。升级时建议先退出 DSH 并备份数据目录。

**桌面版**

```powershell
$package = (Resolve-Path '.\dsh-skill-dashboard-0.6.0.tgz').Path
dsh plugin --profile desktop add "file:$package"
```

重启桌面应用，在侧栏打开 **Daymark · 拾光日报**。

**Web 版**

```powershell
$package = (Resolve-Path '.\dsh-skill-dashboard-0.6.0.tgz').Path
dsh plugin --profile web add "file:$package"
dsh web
```

如果你安装了 Windows 桌面版且终端找不到 `dsh`，可在安装目录中用 `resources/runtime/cli/bin/dsh.cmd` 执行同样的命令。

从 DSH 打印的带授权参数的 URL 进入 Web 界面。在侧栏选择 **Daymark · 拾光日报**，或在同一个已登录的本地 DSH 地址打开 `/skill-dashboard`。

## 功能与配置

打开技能详情可查看和复制提供方公开的文件位置。托管技能支持确认删除，整个托管副本会移入本机 skill-dashboard/trash，保留统计和分类。进入「技能 → 回收站」恢复，遇到同名目录不会覆盖。回收站不会自动清理，外部技能需在原提供方删除。

### 工作台

每天打开先恢复本期内容，再获取公开资讯。窗口可见时每小时检查一次。后到的重点消息出现在「今日增补」中，最多三条，不改写原简报和阅读进度。当天首次升级若已生成简报，可手动重新生成。

- 切换「官方发布」「行业人物」「开源前沿」「社区热议」「深度阅读」「中文精选」和「综合资讯」，也可再用主题筛选。默认看近 48 小时，「深度阅读」放宽至近 7 天。按日阅读以本地时区为准。
- 打开「来源状态」检查入口，区分没有新文章、请求超时、返回普通网页和上游更新延迟。X 作者动态、部分技术播客及团队博客经 [Follow Builders](https://github.com/zarazhangrui/follow-builders) 公开数据文件更新。获取失败时可能改由 GitHub API 读取同一文件。上游按批发布，存在延迟和缺漏。官方公告、开发者博客、中文资讯、项目版本和社区还会独立获取。
- 在「来源状态」可只重试失败的来源，查看最近一次获取使用的网络和限流恢复时间。遇到连接失败会尝试重连一次或读取同一文件的官方备用接口。GitHub API 限流期间，原始文件入口仍可独立更新。点击原文后能否访问由浏览器网络决定。
- 在支持的 Windows 运行时（Node.js 24.5 及以上），如果进程没有显式 HTTP 或 HTTPS 代理变量，Daymark 会检测 Windows 已启用的手动代理，仅采用指向本机回环地址的 HTTP(S) 代理。用于公开资讯、GitHub 收藏和版本查询、热榜与搜索，代理可看到目的站点。不会改动系统设置、保存代理地址或执行 PAC 脚本。收藏与搜索使用 GitHub API，已登录时凭据只随请求发往 api.github.com，不转发至其他站点。登录授权和翻译仍走原网络。要停用此检测，可在启动 DSH 之前设置 `DSH_DAYMARK_NEWS_PROXY=off`。其他情况沿用运行时默认网络。
- 部分热门 Hacker News 讨论通过 Algolia 读取少量公开评论，保留出处。X 只保留简短摘录与原文链接，不缓存完整帖子或播客逐字稿。部分播客链接直接打开音频。个人发言不代表官方结论。
- 同一链接、相同长标题及部分可以识别的项目版本合并展示。可点击原文或社区讨论核对。作者和来源会分散排序，同一来源每期最多入选两条，内容不足时允许少于 8 篇。
- 「与我有关」在浏览器内匹配 GitHub 项目、技能名称与标签，仅为阅读线索。匹配结果、私人收藏和技能清单都不会作为简报摘要输入。历史简报不显示实时匹配。


入选依据包括社区评论、多个来源、发布时间、兴趣关键词和更新类词语。仅有评论数时热度信号有限，标题相近也可能误合并。点击文章可查看原文。

每个 DSH 数据目录共享一份简报，保留最近 30 个自然日内已经生成的期次。历史记录保存文章和已读状态，侧栏的 GitHub 动态与技能提醒实时读取。更改订阅后可手动重新生成。清空简报不会删除独立的资讯缓存或收藏。

### 可选的 AI 功能

默认使用本地排序。若需 AI 摘要，请在启动 DSH 前通过本机环境变量配置 `DSH_SKILL_DASHBOARD_NEWS_API_KEY`，在设置中开启并重新生成。默认调用 DeepSeek 的 `deepseek-flash`，摘要与分类模型可通过 `DAYMARK_MODEL` 指定。密钥不进入浏览器。启用后会把入选文章标题和摘录发给 DeepSeek，可能间接反映兴趣并产生费用。模型评分占最终排序的 30%，既有摘要可复用。模型出错时保留普通简报。AI 摘要可能有误，请核对来源。

技能分类建议需逐次确认。仅发送选中技能名称和最多 600 字符的描述。生成结果只填入空白字段，用户保存后才写入。私有技能描述也可能含有敏感信息，发送前请检查。GitHub 推荐在本地排除已同步的收藏与隐藏的项目，可在设置中恢复。

### 使用分析

趋势按 UTC 日汇总，统计范围是当前清单内的技能身份，同一全局技能在多个工作区的使用会合计。职责缺省时按名称提供本地分类提示。相同职责提示仅比较手动设置的职责。资讯关键词、显示来源、收藏、目录和时间范围保存在当前浏览器站点中。停用后该窗口的正常刷新跳过该来源。已生成的简报和手动收藏不受影响，其他使用同一数据目录的窗口可能采用不同的选择。

只导入你信任的技能。技能包中可能包含脚本，请在确认更新前查看上游变更。

- **Skills**：留空跟随本进程最近的 Agent 工作目录，尚未观测时使用默认范围。填写工作区绝对路径查看该工作区。可导入本地目录或 GitHub 仓库下的 Skill 目录，为它设置职责、标签和适用时机。插件导入的 Skill 由插件自己的 provider 提供，可以停用、恢复和更新。其他 provider 提供的 Skill 仍可在面板中查看和编辑标签。
- **上游版本**：导入时填写 GitHub 仓库、Skill 子目录和分支、标签或 commit。留空会解析并跟踪默认分支。进入面板自动检查已启用的托管上游，结果缓存 6 小时，支持手动复查。可扫描仓库并勾选多个目录。更新检查对比该子目录的文件。确认更新前会显示文件清单和上游提交链接。如果有本地修改，当前内容会保留。经本插件从本地导入的 Skill 可以绑定与本地文件一致的上游提交。
- **使用统计**：支持 7 天和 30 天。通过 DSH 在模型步骤观察可用 Skill，记录工具成功加载和失败。手动调用通过 DSH 会话事件采集。在 0.2.1-rc.3 的真实 Agent 会话中，手动调用和模型工具调用都已通过本地模型测试。使用次数和使用会话数分别统计，至少 5 个可用会话且使用率不足 20% 时列为低频。
- **GitHub 收藏**：使用 GitHub OAuth App 的 Device Flow。部署者先在 GitHub OAuth App 中开启 Device Flow，并在启动 DSH 的 PowerShell 设置公开 Client ID。Windows 首次授权默认勾选「在此 Windows 账户记住登录」，凭据由当前用户的 DPAPI 加密。共用电脑可取消勾选，仅在本次 DSH 进程登录。插件会保留上次授权时的勾选偏好。其他系统仅支持本次登录。主动退出会清除已保存的登录。
- **发现项目**。日榜、周榜和期间新增 Star 来自 [GitHub Trending](https://github.com/trending)。日榜不可用时尝试 [GitHub Trending Today JSON Feed](https://githubtrending.today/feeds/)，没有增长数据会省略该项。潜力新星按总 Star 数筛选近 30 天新建的公开仓库。
- **每日阅读**。共 37 个预设入口。正常缓存一小时，存在来源故障时，30 分钟后再次打开可重试。可手动刷新。暂时不可用的来源沿用七天内的有效缓存，部分站点可能没有当日文章。
- **自动翻译**：在 GitHub 或资讯页开启，共用一个开关，默认关闭。启用后，可见英文标题、摘要、评论摘录和公开仓库简介、公开版本摘录会发给 MyMemory 公共翻译服务，可能被服务商保存且受配额限制。配置 DSH_SKILL_DASHBOARD_NEWS_API_KEY 后改用 DeepSeek，可能产生费用。每段最多发送 500 字节，较长文本显示节选。悬停查看原文。近 600 段译文缓存于浏览器。关闭后停止新请求，保留缓存。

```powershell
$env:DSH_SKILL_DASHBOARD_GITHUB_CLIENT_ID = 'your-public-client-id'
# 可选。在本机安全地设置 DSH_SKILL_DASHBOARD_NEWS_API_KEY。
dsh web
```

### GitHub 每日阅读

- **收藏动态**。打开先看未读，按发布时间倒序排列。第一次同步建立基线，可在「近 7 天」回看。支持原文节选、版本比较、稍后读及标记已读。简报中的未读提示与这里共用状态。
- **我的收藏**。可搜索简介、仓库名和主题，按语言、主题及分组筛选，按最近推送、最新发布、Star 数量和名称排序。重点关注、静默、分组和预发布开关按仓库保存在本地账号缓存，不影响 GitHub 上的 Star 或 Watch。静默只隐藏未读提醒，取消静默后可查看。取消 Star 后下次成功同步会移除该项目和相关本地记录。
- **预发布版**。默认只提醒正式版。仓库只有测试版本时可从「仅预发布」中选择开启，或直接打开「版本记录」查看。
- **更新内容**。默认截取说明中的关键行，自动标注兼容性、修复或新功能等线索。标签是基于关键词的阅读提示，请以发布原文为准。每条说明最多保存 3,500 字符，点击版本号可查看全文。已使用旧版翻译功能的用户可单独确认「启用版本摘录翻译」。私有仓库文本不会提交翻译。
- **获取范围**。每次读取仓库最近 12 条公开可见的 Release，必要时再检查最新正式版。保留最近 12 条和最新正式版，未读及近七天记录最多延伸到最近 30 条，稍后读单独保留。短时间内高频发布可能有遗漏。推送时间作为活跃度参考，普通提交和 Issue 不会生成版本提醒。
- **为你推荐**。GitHub 搜索只使用填写的主题与固定的公开筛选条件。浏览器按公开收藏、兴趣与启用的技能标签匹配并显示推荐理由。没有匹配时展示近期新项目。隐藏的项目可恢复。今日推荐在高分候选中按本地日期轮换，新增数据和偏好变化可能改变结果。
- **更新节奏**。热榜和搜索缓存一小时，手动刷新保留 30 秒的缓存窗口。遇到 GitHub 限流按提示等待，重新打开面板后可继续同步。

### GitHub 同步与重试

打开面板先恢复账号和该账号的本地收藏。缓存满一小时后在后台同步，也可以手动点击「同步」。网络超时、服务暂时不可用或限流时，仍可查看缓存。网络恢复后点击「重试」即可。只有 GitHub 返回凭据无效时，插件才会清除该次授权并提示重新登录。无法读取 Windows 登录记录或 GitHub 应用配置变化时会单独提示，并保留原记录。

## 本地数据

本机 DSH 登录用户可访问面板。数据位于 `$DSH_HOME/skill-dashboard/`，或在未设置时位于 `~/.dsh/skill-dashboard/`，包括 SQLite 数据库和已导入的 Skill 文件。统计保存 Skill 标识、会话标识、调用标识、时间和结果。卸载插件通过 DSH 插件管理完成，本地数据目录可由用户单独备份和清理。

### 共享和隐私

打开工作台时会自动请求预设资讯源，并可能向 GitHub 查询已绑定技能的更新和账号收藏。切换栏目不会停用来源，请通过订阅设置停用。退出 GitHub 不会清空本地收藏缓存。请勿把 DSH 登录链接、数据库、个人配置或令牌提交到仓库。GitHub 登录仅需配置公开 Client ID，不需要向插件提供 Client Secret。

## English quick start

Download the plugin tarball from Releases. Run the desktop or web PowerShell commands above in the download directory. Restart DSH and open **Daymark · 拾光日报**. Local skills work without GitHub login. For starred repositories, configure a GitHub OAuth App with Device Flow and set `DSH_SKILL_DASHBOARD_GITHUB_CLIENT_ID` before starting DSH. On Windows, “Remember login” is checked by default on first sign-in. Clear the checkbox for a session-only login. The dashboard displays per-account cached stars while refreshing and retains the session during network failures. Translation is opt-in and uses MyMemory or a configured DeepSeek API key. Only import trusted skills.

## 开发

```powershell
node --test
npm pack
```

静态文件随包发布，插件没有运行时 npm 依赖。DSH 提供宿主技能、工具、认证和侧栏服务。

提交修改前请阅读 [贡献指南](CONTRIBUTING.md)。

## 许可证

MIT。
