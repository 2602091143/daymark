# Daymark · 拾光日报

**在 DeepSeek Harness 里管理技能、跟踪 GitHub 项目，读一份按兴趣整理的技术日报。**

Daymark is a Windows plugin for DeepSeek Harness. Manage Agent skills, track GitHub releases, and browse a daily digest in one local dashboard. The interface is in Simplified Chinese.

[安装](#安装--installation) · [功能与配置](#功能与配置) · [English quick start](#english-quick-start) · [版本说明](RELEASE-NOTES.md) · [MIT](LICENSE)

![Daymark 日报页面，提供日期翻页、栏目导航和自动翻译](docs/daily.png)

| 页面 | 可以做什么 |
| --- | --- |
| 概览 | 查看调用趋势、失败记录和待处理更新 |
| 技能 | 扫描 GitHub 仓库或导入本地目录，查看路径、设置职责、预览更新和恢复已删除技能 |
| 分析 | 比较 7 天与 30 天的调用量、使用率和手动调用占比 |
| GitHub | 跟踪收藏项目的 Release，浏览热门仓库及主题推荐 |
| 资讯 | 翻阅近 7 天的日报，筛选 27 个预设来源，收藏文章并按需翻译 |

## 安装 / Installation

面向 Windows 用户。已在 DSH Web 0.2.2-rc.5 和 0.3.0-rc.2 上验证，保留对 0.2.1-rc.3 的兼容声明。自行构建需要 Node.js 24 或以上。

1. 从 [GitHub Releases](https://github.com/2602091143/daymark/releases) 下载 `dsh-skill-dashboard-0.3.2.tgz`，不要解压。保留原包名是为了兼容旧版安装。
2. 在下载目录打开 PowerShell。可先用 `Get-FileHash .\dsh-skill-dashboard-0.3.2.tgz -Algorithm SHA256` 对照发布页的校验值。
3. 根据使用的 DSH 界面选择一组命令。升级时建议先退出 DSH 并备份数据目录。

**桌面版**

```powershell
$package = (Resolve-Path '.\dsh-skill-dashboard-0.3.2.tgz').Path
dsh plugin --profile desktop add "file:$package"
```

重启桌面应用，在侧栏打开 **Daymark · 拾光日报**。

**Web 版**

```powershell
$package = (Resolve-Path '.\dsh-skill-dashboard-0.3.2.tgz').Path
dsh plugin --profile web add "file:$package"
dsh web
```

如果你安装了 Windows 桌面版且终端找不到 `dsh`，可在安装目录中用 `resources/runtime/cli/bin/dsh.cmd` 执行同样的命令。

从 DSH 打印的带授权参数的 URL 进入 Web 界面。在侧栏选择 **Daymark · 拾光日报**，或在同一个已登录的本地 DSH 地址打开 `/skill-dashboard`。

## 功能与配置

打开技能详情可查看和复制提供方公开的文件位置。托管技能支持确认删除，整个托管副本会移入本机 skill-dashboard/trash，保留统计和分类。进入「技能 → 回收站」恢复，遇到同名目录不会覆盖。回收站不会自动清理，外部技能需在原提供方删除。

### 工作台

每天首次载入面板默认打开日报，当天再次载入默认打开概览。从概览进入技能、分析、GitHub 和资讯。趋势按 UTC 日汇总，统计范围是当前清单内的技能身份，同一全局技能在多个工作区的使用会合计。职责缺省时按名称提供本地分类提示。相同职责提示仅比较手动设置的职责。资讯关键词、显示来源、收藏、目录和时间范围保存在当前浏览器站点中。来源选择仅影响展示。

只导入你信任的技能。技能包中可能包含脚本，请在确认更新前查看上游变更。

- **Skills**：留空跟随本进程最近的 Agent 工作目录，尚未观测时使用默认范围。填写工作区绝对路径查看该工作区。可导入本地目录或 GitHub 仓库下的 Skill 目录，为它设置职责、标签和适用时机。插件导入的 Skill 由插件自己的 provider 提供，可以停用、恢复和更新。其他 provider 提供的 Skill 仍可在面板中查看和编辑标签。
- **上游版本**：导入时填写 GitHub 仓库、Skill 子目录和分支、标签或 commit。留空会解析并跟踪默认分支。进入面板自动检查已启用的托管上游，结果缓存 6 小时，支持手动复查。可扫描仓库并勾选多个目录。更新检查对比该子目录的文件。确认更新前会显示文件清单和上游提交链接。如果有本地修改，当前内容会保留。经本插件从本地导入的 Skill 可以绑定与本地文件一致的上游提交。
- **使用统计**：支持 7 天和 30 天。通过 DSH 在模型步骤观察可用 Skill，记录工具成功加载和失败。手动调用通过 DSH 会话事件采集。在 0.2.1-rc.3 的真实 Agent 会话中，手动调用和模型工具调用都已通过本地模型测试。使用次数和使用会话数分别统计，至少 5 个可用会话且使用率不足 20% 时列为低频。
- **GitHub 收藏**：使用 GitHub OAuth App 的 Device Flow。部署者先在 GitHub OAuth App 中开启 Device Flow，并在启动 DSH 的 PowerShell 设置公开 Client ID。默认仅在当前进程保持授权。可勾选记住登录，以 Windows 当前用户 DPAPI 加密保存，退出登录会清除保存值。版本和已读状态在本地数据库按 GitHub 账号保存。
- **GitHub 热门和推荐**：热门来自 GitHub Trending 或 [GitHub Trending Today JSON Feed](https://githubtrending.today/feeds/)。推荐使用用户输入的 GitHub Topics，对近期仓库排序。
- **每日阅读**：27 个预设来源，按本地日期和七个栏目阅读，回看最近七天。头版按来源和栏目交错排列。打开自动刷新，缓存两小时。暂时不可用的来源沿用有效缓存，部分站点可能没有当日文章。
- **自动翻译**：在 GitHub 或资讯页开启，共用一个开关，默认关闭。启用后，可见英文标题、摘要和公开仓库简介会发给 MyMemory 公共翻译服务，可能被服务商保存且受配额限制。配置 DSH_SKILL_DASHBOARD_NEWS_API_KEY 后改用 DeepSeek，可能产生费用。每段最多发送 500 字节，较长文本显示节选。悬停查看原文。近 600 段译文缓存于浏览器。关闭后停止新请求，保留缓存。

```powershell
$env:DSH_SKILL_DASHBOARD_GITHUB_CLIENT_ID = 'your-public-client-id'
# 可选。在本机安全地设置 DSH_SKILL_DASHBOARD_NEWS_API_KEY。
dsh web
```

## 本地数据

本机 DSH 登录用户可访问面板。数据位于 `$DSH_HOME/skill-dashboard/`，或在未设置时位于 `~/.dsh/skill-dashboard/`，包括 SQLite 数据库和已导入的 Skill 文件。统计保存 Skill 标识、会话标识、调用标识、时间和结果。卸载插件通过 DSH 插件管理完成，本地数据目录可由用户单独备份和清理。

### 共享和隐私

打开工作台时会自动请求预设资讯源，并可能向 GitHub 查询已绑定技能的更新和账号收藏。筛选栏目不会阻止后台获取来源。退出 GitHub 不会清空本地收藏缓存。请勿把 DSH 登录链接、数据库、个人配置或令牌提交到仓库。GitHub 登录仅需配置公开 Client ID，不需要向插件提供 Client Secret。

## English quick start

Download the plugin tarball from Releases. Run the desktop or web PowerShell commands above in the download directory. Restart DSH and open **Daymark · 拾光日报**. Local skills work without GitHub login. For starred repositories, configure a GitHub OAuth App with Device Flow and set `DSH_SKILL_DASHBOARD_GITHUB_CLIENT_ID` before starting DSH. Translation is opt-in and uses MyMemory or a configured DeepSeek API key. Only import trusted skills.

## 开发

```powershell
node --test
npm pack
```

静态文件随包发布，插件没有运行时 npm 依赖。DSH 提供宿主技能、工具、认证和侧栏服务。

提交修改前请阅读 [贡献指南](CONTRIBUTING.md)。

## 许可证

MIT。
