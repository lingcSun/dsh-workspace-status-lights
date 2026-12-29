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

### 统一状态语言（工作区行与会话行共用）

会话行行首与工作区行右侧徽标使用**同一套图形、颜色与动效**（工作区徽标多一个聚合数量），会话行行首状态位由本插件统一接管（官方"已完成"绿点不再出现，避免与执行中混淆）：

| 优先级 | 状态 | 图形与颜色（Tailwind / Primer 色阶） | 动效 | 触发条件 | 清除条件 |
|---|---|---|---|---|---|
| 1 | 等待你处理 | 🟡 琥珀圆形叹号 `#f59e0b`（amber-500，Primer attention） | 呼吸明暗（1.8s） | 卡在待审批 / 待回答 / 待评审 | 处理完审批/问题 |
| 2 | 会话执行中 | 🔵 蓝圆弧 spinner `#3b82f6`（blue-500，Primer accent） | 匀速旋转（0.85s） | 有会话回合正在执行（含 subagent 编排） | 回合结束 |
| 3 | 后台任务运行中 | 🩵 青点 + 外扩波纹 `#06b6d4`（cyan-500） | 波纹扩散（1.8s） | 会话空闲，但名下有存活 jobs（running/stopping） | 任务结束 |
| 4 | 完成未读 | 🟣 浅紫实心点 + 细环 `#c4b5fd`（violet-300，Primer done 浅化） | **完全静止**（安静提醒） | 跑完且你没打开看 | 打开会话，或再次运行 |
| — | 空闲已读 | 无（16px 透明占位，标题不跳动） | — | — | — |

设计原则：**形状比颜色先传达语义**——转圈=正在干、叹号=需要你、波纹=后台活着、静止紫点=留了个结果。运动中的状态都在动，只有"完成未读"完全静止。同一工作区命中多种状态时，徽标按优先级只显示最高的一种（数量对应该状态），悬浮提示合并列出全部。

“完成未读”由插件自行记账并写入 localStorage，**刷新、重启 DSH 都不会丢**；会话被归档/删除时自动清账。系统开启"减少动态效果"时所有动画自动关闭。

### 安装

```sh
dsh plugin add github:lingcSun/dsh-workspace-status-lights
```

安装后刷新一次 DSH 窗口即可。

### 自诊断

浏览器控制台里：

```js
__wsrunBadge.diag   // {items, statuses, rows, badged, jobs, lastError, ...}
__wsrunBadge.update()  // 手动触发一次重算
```

### 兼容性说明

- 数据通道：`workspaces` / `sessions` / `jobs` 客户端服务 + `uiSession.pendingInteractions`（待审批/待回答/待评审）。全部带兜底读取，某个服务读不到时对应能力降级，不会画花侧栏。
- 已针对 DSH `0.4.0-rc.1` 验证（`uiSession.pendingInteractions` 可观察快照）。行定位使用官方 `data-row-key`。旧版 0.4.0-alpha.1 的 `sessionStatus` 接口不再兼容。
- 插件未声明 `engines.dsh`；如遇加载失败请开 Issue 附上控制台日志。

### 已知限制

- 后台任务结束**不产生**未读标记（任务的输出要去会话里的任务面板看）；未读只对应“会话回合跑完没看”。
- 徽标目前纯展示不可点击；欢迎 PR 接 `uiWorkspace.openSession` 做“点击直达运行中会话”。
- 声明式 `inject` 特意未使用（版本间服务名若有出入会静默挂起），全部惰性解析。

## English

A DeepSeek Harness sidebar badge: **see at a glance whether a collapsed workspace still has work running inside.**

When a workspace is collapsed its session rows are not rendered, so spinners and any session-row-based detection go dark. This plugin instead multiplies three authoritative client-side sources — the sessions list (`running`), the background-job roster (`jobs.state`, watching **all** sessions, not just the open one), and each workspace's `sessionIds` — and paints a state badge on the workspace row (`data-row-key="workspace:<id>"`), visible collapsed or not.

Workspace badges (right end of each workspace row) and session-row indicators (leading seat) share **one visual language** — session leading status dots are owned by this plugin, replacing the native "completed" green dot:

| Priority | State | Glyph & color | Motion | Cleared when |
|---|---|---|---|---|
| 1 | Waiting for you | 🟡 amber `!` badge `#f59e0b` (amber-500) | breathing (1.8s) | approval/question answered |
| 2 | Turn running | 🔵 blue arc spinner `#3b82f6` (blue-500) | spinning (0.85s) | turn ends |
| 3 | Background job alive | 🩵 cyan dot + ripple `#06b6d4` (cyan-500) | ripple (1.8s) | job settles |
| 4 | Completed · unread | 🟣 soft violet dot `#c4b5fd` (violet-300) | **none** (quiet) | session opened, or runs again |
| — | Idle / read | empty 16px seat (no layout shift) | — | — |

Shape carries meaning before color (spinning = working, `!` = needs you, ripple = background alive, still violet dot = result waiting). Workspace badges aggregate counts and show the highest-priority state; hover tooltips list all.

"Completed · unread" is bookkept by the plugin (was running last tick, stopped now, never opened), persisted in localStorage, and cleared on open/re-run/archive. All animations respect `prefers-reduced-motion`.

Install with `dsh plugin add github:lingcSun/dsh-workspace-status-lights`, then refresh the window. Diagnostics: `__wsStatusLights.diag` in the browser console (`uiOk`/`waiting` confirm pending-interaction detection). Verified on DSH `0.4.0-rc.1` (desktop); the older `uiSession.sessionStatus` API is not supported.

MIT licensed. PRs welcome.
