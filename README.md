# dsh-workspace-status-lights

[中文](#中文) · [English](#english)

DeepSeek Harness 侧栏工作区与会话状态灯：**工作区折叠时也能一眼看到里面有没有会话在跑、在等你、还是跑完了没看。**

---

## 中文

### 解决什么问题

侧栏工作区折叠后，里面的会话行不渲染——官方转圈、任何基于会话行 DOM 的方案全部失效，你完全看不出哪个工作区还有活儿在跑。本插件不依赖会话行 DOM，直接读取官方客户端状态服务：

- `uiSession:sessionStatus`（`@deepseek-ai/dsh-client-ui-session-status`）→ 每个会话的 `running`、`pendingInteraction`、`completionUnread`、`completionFailed`；由宿主阅读记录驱动，连接同一宿主的前端共享已读/未读
- `jobs.state` 名册 → 每个会话名下存活的后台任务（插件会把**所有会话**纳入 `watchRows`，官方 UI 只 watch 当前打开的会话）
- `sessions.list.projectionsBySession[parent].values.subagentCatalog` → 父会话下仍在运行的子代理（与官方 `ui-workspace` 的 `runningChildCount` 同式）
- `workspaces.list` 快照 → 每个工作区包含哪些会话

四者相乘，把同一套状态灯画到工作区行右端（`data-row-key="workspace:<id>"`）和会话行行首，折叠/展开都可见。插件**不自建未读记账、不写 localStorage**，也未直接依赖 `uiSession.pendingInteractions`，全部复用 rc.1 官方状态表与投影。

### 统一状态语言（工作区行与会话行共用）

会话行行首与工作区行右侧徽标使用**同一套图形、颜色与动效**（工作区徽标多一个聚合数量），会话行行首状态位由本插件统一接管（官方 `StateDot` 的绿色 done 点不再出现，避免与执行中混淆）：

| 优先级 | 状态 | 图形与颜色（Tailwind / Primer 色阶） | 动效 | 触发条件 | 清除条件 |
|---|---|---|---|---|---|
| 1 | 等待你处理 | 🟡 琥珀圆形叹号 `#f59e0b`（amber-500，Primer attention） | 呼吸明暗（1.8s） | `pendingInteraction` 非空（待审批/待回答/待评审） | 处理完交互 |
| 2 | 会话执行中（running） | 🔵 蓝圆弧 spinner `#3b82f6`（blue-500，Primer accent） | 匀速旋转（0.85s） | `running === true`：会话**自己的 Agent 回合**在执行 | 回合结束 |
| 3 | 后台延续中（keeping） | 🩵 青点 + 外扩波纹 `#06b6d4`（cyan-500） | 波纹扩散（1.8s） | 父回合已结束，但派生的后台任务或独立 subagent 仍在跑 | 任务/子代理结束 |

`running` 与 `keeping` 分开：**running 只表示父会话自己的 Agent 在跑**（来自 `agent/status`），**keeping 表示父已退场、活儿还在延续**（后台任务 + `subagentCatalog` 中仍在运行的子代理）。按官方口径 `running` 优先于 `keeping`——父在等子时只显示蓝环，keeping 的活动数仍写入悬浮提示，不丢信息。
| 4 | 执行失败未读 | 🔴 红圆形叉号 `#ef4444`（red-500，Primer danger） | 静止 | `completionUnread && completionFailed` | 已读或再次运行 |
| 5 | 完成未读 | 🟣 浅紫实心点 + 细环 `#c4b5fd`（violet-300，Primer done 浅化） | **完全静止**（安静提醒） | `completionUnread === true` | 已读或再次运行 |
| — | 空闲已读 | 无（16px 透明占位，标题不跳动） | — | — | — |

设计原则：**形状比颜色先传达语义**——转圈=正在干、叹号=需要你、波纹=后台活着、叉号=失败、静止紫点=留了个结果。同一工作区命中多种状态时，徽标按优先级只显示最高的一种（数量对应该状态），悬浮提示合并列出全部。系统开启"减少动态效果"时所有动画自动关闭。

### 安装

```sh
dsh plugin add github:lingcSun/dsh-workspace-status-lights
```

安装后刷新一次 DSH 窗口即可。

### 自诊断

浏览器控制台里：

```js
__wsStatusLights.diag   // {uiOk, waiting, failed, unread, items, statuses, rows, badged, jobs, lastError}
__wsStatusLights.update()  // 手动触发一次重算
```

### 兼容性说明

- 面向 DSH `0.4.0-rc.1` 及之后：`uiSession:sessionStatus` 由 `@deepseek-ai/dsh-client-ui-session-status` 提供（Host 阅读记录 + `api-session/status` 事件 + pending interactions 的统一状态表）。
- 不再兼容 0.4.0-alpha.1 的 `uiSession.sessionStatus` 字段；旧版 `sessionStatus` / `pendingInteractions` 直读逻辑已移除。
- 行定位使用官方 `data-row-key="workspace:<id>"` / `"session:<id>"`。

### 已知限制

- 后台任务结束**不产生**未读标记（任务的输出要去会话里的任务面板看）；未读只对应“会话回合跑完没看”，与官方阅读记录一致。
- 徽标目前纯展示不可点击；欢迎 PR 接 `uiWorkspace.openSession` 做“点击直达运行中会话”。
- 声明式 `inject` 特意未使用（服务缺失时避免静默挂起），全部惰性解析；`dsh.client.inject` 仍声明 informational 依赖边。

## English

A DeepSeek Harness sidebar status light system: **see at a glance whether a collapsed workspace still has work running, waiting for you, or finished unread.**

When a workspace is collapsed its session rows are not rendered, so native spinners and any session-row-based detection go dark. This plugin reads official rc.1 client services only:

- `uiSession:sessionStatus` (`@deepseek-ai/dsh-client-ui-session-status`) → `running`, `pendingInteraction`, `completionUnread`, `completionFailed` per session, backed by Host reading records shared across frontends
- `jobs.state` roster → live background jobs (the plugin watches **all** sessions, not just the open one)
- `sessions.list.projectionsBySession[parent].values.subagentCatalog` → running child subagents (same derivation as official `ui-workspace`)
- `workspaces.list` snapshot → each workspace's `sessionIds`

No custom unread bookkeeping, no localStorage, and no direct dependency on `uiSession.pendingInteractions`.

Workspace badges (right end of each workspace row) and session-row indicators (leading seat) share **one visual language** — session leading status dots are owned by this plugin, replacing the native `StateDot`:

| Priority | State | Glyph & color | Motion | Cleared when |
|---|---|---|---|---|
| 1 | Waiting for you | 🟡 amber `!` badge `#f59e0b` | breathing (1.8s) | pending interaction resolved |
| 2 | Turn running | 🔵 blue arc spinner `#3b82f6` | spinning (0.85s) | turn ends |
| 3 | Background continuation (keeping) | 🩵 cyan dot + ripple `#06b6d4` | ripple (1.8s) | jobs / subagents settle |
| 4 | Failed · unread | 🔴 red `×` badge `#ef4444` | none | marked read, or runs again |
| 5 | Completed · unread | 🟣 soft violet dot `#c4b5fd` | **none** (quiet) | marked read, or runs again |
| — | Idle / read | empty 16px seat (no layout shift) | — | — |

Shape carries meaning before color; `running` (this session's own Agent turn) outranks `keeping` (spawned jobs / subagents still alive once the parent turn has ended), matching the official sidebar's precedence while keeping the keeping counts in the tooltip. Workspace badges aggregate counts and show the highest-priority state; hover tooltips list all. All animations respect `prefers-reduced-motion`.

Install with `dsh plugin add github:lingcSun/dsh-workspace-status-lights`, then refresh the window. Diagnostics: `__wsStatusLights.diag` in the browser console (`uiOk`/`waiting`/`failed`/`unread` confirm official status-table reads). Targets DSH `0.4.0-rc.1`+; the older alpha `uiSession.sessionStatus` field is not supported.

MIT licensed. PRs welcome.
