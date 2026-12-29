# dsh-workspace-status-lights

[中文](#中文) · [English](#english)

DeepSeek Harness 侧栏工作区运行徽标：**工作区折叠时也能一眼看到里面有没有会话在跑。**

---

## 中文

### 解决什么问题

侧栏工作区折叠后，里面的会话行不渲染——官方转圈、任何基于会话行 DOM 的方案全部失效，你完全看不出哪个工作区还有活儿在跑。本插件不依赖会话行 DOM，直接从客户端状态服务取权威数据：

- `sessions.list` 快照 → 每个会话回合是否执行中（Host 权威状态）
- `jobs.state` 名册 → 每个会话名下存活的后台任务（插件会把**所有会话**纳入 watch，官方只 watch 当前打开的会话）
- `workspaces.list` 快照 → 每个工作区包含哪些会话

三者相乘，把状态徽标画在工作区行（`data-row-key="workspace:<id>"`）右端，折叠/展开都可见。

### 状态与颜色

| 优先级 | 状态 | 徽标 | 触发条件 | 清除条件 |
|---|---|---|---|---|
| 1 | 会话执行中 | 🟢 绿 `● n`（圆点脉动） | 有会话的 agent 回合正在执行（含 subagent 编排期间） | 回合结束 |
| 2 | 后台任务运行中 | 🔵 蓝 `● n`（圆点脉动） | 会话空闲，但名下有存活的 jobs（status=running/stopping） | 任务结束 |
| 3 | 完成未读 | 🟣 浅紫 `● n`（圆点常亮，非警告色） | 上一拍在跑、这一拍停了、且你没打开它 | 打开会话，或再次运行 |
| — | 空闲已读 | 无徽标 | — | — |

同一工作区同时命中多种状态时，徽标按优先级只显示一种（数量对应该状态），悬浮提示合并列出全部，如：`1 个会话运行中 · 2 个后台任务 · 1 个完成未读`。

另外，**主会话空闲但名下有后台任务存活时**，官方转圈不会显示——本插件会在该会话行左端补一枚蓝色脉动小圆点，不与官方转圈 / session-bar 的橙标重复。

“完成未读”由插件自行记账并写入 localStorage，**刷新、重启 DSH 都不会丢**；会话被归档/删除时自动清账。

### 安装

```sh
dsh plugin add ./dsh-workspace-status-lights
```

或在插件市场 / `dsh-workspace-decor` 式的本地 bundle 安装流程里指向本仓库。安装后刷新一次 DSH 窗口即可。

### 自诊断

浏览器控制台里：

```js
__wsrunBadge.diag   // {items, statuses, rows, badged, jobs, lastError, ...}
__wsrunBadge.update()  // 手动触发一次重算
```

### 兼容性说明

- 数据通道：`workspaces` / `sessions` / `jobs` 客户端服务 + `uiSession.sessionStatus`（可选）。全部带兜底读取，某个服务读不到时对应能力降级，不会画花侧栏。
- 已在 DSH `0.4.0-alpha.1` 桌面端验证。行定位优先使用官方 `data-row-key`，无 key 的 fork 渲染器退化为标题匹配（同标题工作区可能误挂）。
- 插件未声明 `engines.dsh`；如遇加载失败请开 Issue 附上控制台日志。

### 已知限制

- 后台任务结束**不产生**橙色未读（任务的输出要去会话里的任务面板看）；橙色只对应“会话回合跑完没看”。
- 徽标目前纯展示不可点击；欢迎 PR 接 `uiWorkspace.openSession` 做“点击直达运行中会话”。
- 声明式 `inject` 特意未使用（版本间服务名若有出入会静默挂起），全部惰性解析。

## English

A DeepSeek Harness sidebar badge: **see at a glance whether a collapsed workspace still has work running inside.**

When a workspace is collapsed its session rows are not rendered, so spinners and any session-row-based detection go dark. This plugin instead multiplies three authoritative client-side sources — the sessions list (`running`), the background-job roster (`jobs.state`, watching **all** sessions, not just the open one), and each workspace's `sessionIds` — and paints a state badge on the workspace row (`data-row-key="workspace:<id>"`), visible collapsed or not.

| Priority | State | Badge | Cleared when |
|---|---|---|---|
| 1 | Agent turn running | 🟢 green `● n` (pulsing) | turn ends |
| 2 | Background job alive | 🔵 blue `● n` (pulsing) | job settles |
| 3 | Completed · unread | 🟣 light violet `● n` (solid, non-warning) | session opened, or runs again |
| — | Idle / read | no badge | — |

When several states apply, the badge shows the highest-priority one; the tooltip lists all (`1 running · 2 background jobs · 1 unread`). "Completed · unread" is bookkept by the plugin (was running last tick, stopped now, never opened), persisted in localStorage, and cleared on open/re-run/archive. It also paints a small pulsing blue dot on idle session rows that still have live background jobs — the one state the native spinner does not cover.

Install with `dsh plugin add ./dsh-workspace-status-lights`, then refresh the window. Diagnostics: `__wsrunBadge.diag` in the browser console. Verified on DSH `0.4.0-alpha.1` (desktop). No `engines.dsh` declared; open an issue with console logs if it fails to load.

MIT licensed. PRs welcome.
