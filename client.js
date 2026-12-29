window.__ModuleLoader__.load({
  id: 'dsh-workspace-status-lights',
  factory(require) {
    /* ── 原理 ────────────────────────────────────────────────────────────────
     * 工作区折叠后，里面的会话行不渲染，靠猜 DOM 的方案行不通。
     * 本插件从客户端状态服务拿权威数据：
     *   sessions.list.getSnapshot().byId[id].running → 会话回合是否执行中（权威）
     *   jobs.state.getSnapshot().rows[sessionId]     → 该会话名下存活的后台任务
     *   workspaces.list.getSnapshot().items[]        → 每个工作区的 sessionIds
     * 三者相乘得到每个工作区的运行中/后台任务/未读数量，画到
     * div[data-row-key="workspace:<id>"] 行上。折叠与否无关紧要。
     * 另：uiSession.sessionStatus（若可用）补充官方的完成未读信号；
     *     “完成未读”由插件自行记账（上一拍在跑、这一拍停了、且未打开），
     *     localStorage 持久化，刷新不丢。 */

    const WORKSPACE_PREFIX = 'workspace:'
    const SESSION_PREFIX = 'session:'
    const BADGE_ATTR = 'data-wsrun-badge'
    const STATE_ATTR = 'data-wsrun-state'
    const SESSION_JOB_ATTR = 'data-wsrun-session-job'
    const STYLE_ID = 'dsh-workspace-status-lights'
    /* 样式带版本：HMR 只热换 JS 时，旧的 <style> 会残留导致新状态没有样式；
     * injectStyle 检测版本不符就整体替换。 */
    const STYLE_VERSION = '5'
    const SIDEBAR_SCOPE = '[class*="_sidebar"]'
    const REFRESH_MS = 1000

    const CSS = `
/* 徽标本体：贴在工作区行右端，折叠展开都可见 */
[${BADGE_ATTR}]{
  position:relative;
}
[${BADGE_ATTR}] .wsrun-badge{
  display:inline-flex;
  align-items:center;
  gap:3px;
  margin-left:auto;
  flex:none;
  height:16px;
  padding:0 6px;
  border-radius:999px;
  font-size:10px;
  line-height:16px;
  font-variant-numeric:tabular-nums;
  pointer-events:none;
}
.wsrun-badge .wsrun-dot{
  width:6px;
  height:6px;
  border-radius:50%;
  flex:none;
}
/* 绿 = 会话执行中（优先级最高） */
.wsrun-badge[data-kind="running"]{
  color:#6ee7b7;
  background:rgb(52 211 153 / .14);
  outline:1px solid rgb(52 211 153 / .35);
}
.wsrun-badge[data-kind="running"] .wsrun-dot{
  background:#34d399;
  animation:wsrun-pulse 1.6s ease-in-out infinite;
}
/* 蓝 = 后台任务运行中（会话回合已结束，jobs 仍在跑） */
.wsrun-badge[data-kind="jobs"]{
  color:#74c0fc;
  background:rgb(77 171 247 / .14);
  outline:1px solid rgb(77 171 247 / .35);
}
.wsrun-badge[data-kind="jobs"] .wsrun-dot{
  background:#4dabf7;
  animation:wsrun-pulse 1.6s ease-in-out infinite;
}
/* 橙 = 完成未读 */
/* 黄 = 等待你处理（待审批/待回答/待评审），优先级最高 */
.wsrun-badge[data-kind="waiting"]{
  color:#ffe066;
  background:rgb(252 196 25 / .15);
  outline:1px solid rgb(252 196 25 / .38);
}
.wsrun-badge[data-kind="waiting"] .wsrun-dot{
  background:#fcc419;
  animation:wsrun-pulse 1.6s ease-in-out infinite;
}
/* 浅紫 = 完成未读（平静的信息色，非警告） */
.wsrun-badge[data-kind="unread"]{
  color:#d0bfff;
  background:rgb(177 151 252 / .12);
  outline:1px solid rgb(177 151 252 / .30);
}
.wsrun-badge[data-kind="unread"] .wsrun-dot{
  background:#b197fc;
}
@keyframes wsrun-pulse{
  0%,100%{opacity:1}
  50%{opacity:.35}
}
/* 会话行级：等待处理=黄色小圆点；后台任务存活=蓝色小圆点（占行首空位，不挤标题） */
.wsrun-session-job{
  width:6px;
  height:6px;
  flex:none;
  align-self:center;
  border-radius:50%;
  background:#4dabf7;
  animation:wsrun-pulse 1.6s ease-in-out infinite;
}
.wsrun-session-wait{
  width:6px;
  height:6px;
  flex:none;
  align-self:center;
  border-radius:50%;
  background:#fcc419;
  animation:wsrun-pulse 1.6s ease-in-out infinite;
}
[${SESSION_JOB_ATTR}] [class*="_slot"]:empty + .wsrun-session-job{
  margin-left:0;
}
@media (prefers-reduced-motion:reduce){
  .wsrun-badge .wsrun-dot{animation:none}
}
`

    const injectStyle = () => {
      const existing = document.getElementById(STYLE_ID)
      if (existing !== null) {
        if (existing.dataset.version === STYLE_VERSION) return
        existing.remove()
      }
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.dataset.version = STYLE_VERSION
      style.textContent = CSS
      document.head.appendChild(style)
    }

    /* 快照读取全部带兜底：服务形态在版本间可能微调，读不到就当作空数据，
     * 徽标消失，而不是把侧栏画花。 */
    const workspaceItems = (workspaces) => {
      try {
        const store = workspaces && workspaces.list
        const snapshot = store && typeof store.getSnapshot === 'function' ? store.getSnapshot() : null
        const items = snapshot && Array.isArray(snapshot.items) ? snapshot.items : []
        return items.filter(item => item && typeof item.workspaceId === 'string' && item.workspaceId !== '')
      } catch (_) {
        return []
      }
    }

    /* “完成未读”记账：上一拍在跑、这一拍停了、且用户没打开过 → 未读；
     * 打开（mainView>0）或再次运行才清除；localStorage 持久化，刷新不丢。 */
    const UNREAD_KEY = 'dsh-workspace-status-lights:unread'
    const readJsonSet = (key) => {
      try {
        const raw = JSON.parse(window.localStorage.getItem(key) || '[]')
        return new Set(Array.isArray(raw) ? raw.filter(v => typeof v === 'string') : [])
      } catch (_) {
        return new Set()
      }
    }
    const unreadStore = readJsonSet(UNREAD_KEY)
    const saveUnread = () => {
      try { window.localStorage.setItem(UNREAD_KEY, JSON.stringify([...unreadStore])) } catch (_) {}
    }
    /* 上一拍的运行状态（undefined = 从未见过，不参与“刚停下”的判定） */
    const prevRunning = new Map()

    const hostStatusOf = (sessions) => {
      const result = new Map()
      try {
        const list = sessions && sessions.list
        const snapshot = list && typeof list.getSnapshot === 'function' ? list.getSnapshot() : null
        if (snapshot !== null && snapshot.byId !== null && snapshot.byId !== undefined) {
          for (const [id, row] of Object.entries(snapshot.byId)) {
            if (row === null || row === undefined) continue
            const retained = row.retainedBy
            const isMain = retained !== null && retained !== undefined && (retained.mainView ?? 0) > 0
            result.set(id, { running: row.running === true, isMain })
          }
        }
      } catch (_) {}
      return result
    }

    const uiUnreadOf = (uiSession) => {
      try {
        const source = uiSession && uiSession.sessionStatus
        const snapshot = source && typeof source.getSnapshot === 'function' ? source.getSnapshot() : null
        if (snapshot instanceof Map) {
          for (const [id, status] of snapshot) {
            if (status !== null && status !== undefined && status.completionUnread === true) unreadStore.add(id)
          }
        }
      } catch (_) {}
    }

    /* 等待你处理：sessionStatus 的 pendingInteraction 非空 = 卡在待审批/待回答/待评审 */
    const uiWaitingOf = (uiSession) => {
      const waiting = new Set()
      try {
        const source = uiSession && uiSession.sessionStatus
        const snapshot = source && typeof source.getSnapshot === 'function' ? source.getSnapshot() : null
        if (snapshot instanceof Map) {
          for (const [id, status] of snapshot) {
            if (status !== null && status !== undefined && status.pendingInteraction !== null && status.pendingInteraction !== undefined) waiting.add(id)
          }
        }
      } catch (_) {}
      return waiting
    }

    /* 每拍执行：对比 prevRunning 完成未读记账，返回 id → {running, unread, waiting} */
    const reconcileStatus = (sessions, uiSession) => {
      uiUnreadOf(uiSession)
      const waitingIds = uiWaitingOf(uiSession)
      const host = hostStatusOf(sessions)
      let dirty = false
      for (const [id, entry] of host) {
        const prev = prevRunning.get(id)
        if (entry.running === true) {
          if (prev !== true) prevRunning.set(id, true)
          if (unreadStore.delete(id)) dirty = true
          continue
        }
        prevRunning.set(id, false)
        /* 刚停下（上一拍确实在跑）且用户没在看 → 记未读 */
        if (prev === true && entry.isMain === false) {
          if (!unreadStore.has(id)) { unreadStore.add(id); dirty = true }
        }
        /* 用户打开了 → 已读 */
        if (entry.isMain === true && unreadStore.delete(id)) dirty = true
      }
      /* 会话已不存在（归档/删除）→ 清理记账 */
      for (const id of [...unreadStore]) {
        if (!host.has(id)) { unreadStore.delete(id); dirty = true }
      }
      if (dirty) saveUnread()
      const result = new Map()
      for (const [id, entry] of host) {
        result.set(id, { running: entry.running, unread: unreadStore.has(id), waiting: waitingIds.has(id) })
      }
      return result
    }

    /* 行的定位：官方渲染器给工作区行打了 data-row-key="workspace:<id>"；
     * 会话行是 session:<id>，不会误伤。fork 渲染器无 key 的场景退化为
     * 标题匹配（排除会话行），尽量兼容。 */
    const collectWorkspaceRows = () => {
      const rows = []
      for (const row of document.querySelectorAll(`[${SIDEBAR_SCOPE.slice(1, -1)}] [data-row-key], [data-row-key]`)) {
        const key = row.getAttribute('data-row-key') || ''
        if (key.startsWith(WORKSPACE_PREFIX)) rows.push({ row, key: key.slice(WORKSPACE_PREFIX.length) })
      }
      if (rows.length > 0) return rows
      // 退化路径：没有 key 时按标题找（标题文本 → 行元素）
      const byTitle = new Map()
      for (const row of document.querySelectorAll(`${SIDEBAR_SCOPE} [class*="_title"]`)) {
        const host = row.closest('div')
        const anchor = host && host.closest('[role="treeitem"], li, div')
        const target = anchor || row.parentElement
        if (target === null) continue
        if (target.getAttribute('data-row-key')?.startsWith(SESSION_PREFIX)) continue
        if (target.querySelector('[class*="_sessionRow"]') !== null) continue
        const text = (row.textContent || '').trim()
        if (text !== '' && !byTitle.has(text)) byTitle.set(text, target)
      }
      for (const [title, row] of byTitle) rows.push({ row, key: title })
      return rows
    }

    const ensureBadge = (row) => {
      let badge = row.querySelector('.wsrun-badge')
      if (badge === null) {
        badge = document.createElement('span')
        badge.className = 'wsrun-badge'
        badge.setAttribute('aria-hidden', 'true')
        const dot = document.createElement('span')
        dot.className = 'wsrun-dot'
        const count = document.createElement('span')
        count.className = 'wsrun-count'
        badge.appendChild(dot)
        badge.appendChild(count)
        row.appendChild(badge)
      }
      return badge
    }

    const clearBadge = (row) => {
      if (row.hasAttribute(BADGE_ATTR)) row.removeAttribute(BADGE_ATTR)
      if (row.hasAttribute(STATE_ATTR)) row.removeAttribute(STATE_ATTR)
      for (const badge of row.querySelectorAll('.wsrun-badge')) badge.remove()
    }

    return {
      /* 不用声明式 inject：万一服务名在宿主版本间有出入，声明式注入会让 apply
       * 永远 pending 且无报错；改成每次 update 惰性解析 + 容错，还便于自诊断。 */
      apply(ctx) {
        const resolve = (name) => {
          try {
            const service = typeof ctx.get === 'function' ? ctx.get(name) : null
            return service === undefined ? null : service
          } catch (_) {
            return null
          }
        }

        const diag = { applyDone: false, updates: 0, items: 0, statuses: 0, rows: 0, withInfo: 0, badged: 0, jobs: 0, lastError: null }
        try { window.__wsrunBadge = { diag, update: () => update() } } catch (_) {} // 兼容旧诊断入口
        try { window.__wsStatusLights = { diag, update: () => update() } } catch (_) {}

        /* 后台任务：jobs.state.rows 只包含“被 watch 的会话”的名册，官方只 watch
         * 当前打开的会话；这里把所有会话都 watch 起来，折叠的工作区才不会漏。 */
        const watchedJobs = new Map()
        const syncJobWatchers = (items) => {
          const jobsService = resolve('jobs')
          if (jobsService === null || typeof jobsService.watchRows !== 'function') return
          const wanted = new Set()
          for (const item of items) {
            const ids = Array.isArray(item.sessionIds) ? item.sessionIds : []
            for (const id of ids) if (typeof id === 'string' && id !== '') wanted.add(id)
          }
          for (const [id, dispose] of [...watchedJobs]) {
            if (!wanted.has(id)) { try { dispose() } catch (_) {} watchedJobs.delete(id) }
          }
          for (const id of wanted) {
            if (watchedJobs.has(id)) continue
            try { watchedJobs.set(id, jobsService.watchRows(id)) } catch (_) {}
          }
        }

        /* sessionId → 存活后台任务数（status 为 running/stopping） */
        const liveJobsBySession = (jobsService) => {
          const counts = new Map()
          try {
            const state = jobsService && jobsService.state
            const snapshot = state && typeof state.getSnapshot === 'function' ? state.getSnapshot() : null
            const rows = snapshot !== null && snapshot.rows !== null && snapshot.rows !== undefined ? snapshot.rows : {}
            for (const [sessionId, jobs] of Object.entries(rows)) {
              if (!Array.isArray(jobs)) continue
              let live = 0
              for (const job of jobs) {
                if (job !== null && job !== undefined && (job.status === 'running' || job.status === 'stopping')) live += 1
              }
              if (live > 0) counts.set(sessionId, live)
            }
            diag.jobs = counts.size
          } catch (_) {}
          return counts
        }

        const update = () => {
          try {
            diag.updates += 1
            injectStyle()
            const workspaces = resolve('workspaces')
            const sessions = resolve('sessions')
            const uiSession = resolve('uiSession')
            const jobsService = resolve('jobs')
            const items = workspaceItems(workspaces)
            const statuses = reconcileStatus(sessions, uiSession)
            syncJobWatchers(items)
            const liveJobs = liveJobsBySession(jobsService)
            diag.items = items.length
            diag.statuses = statuses.size
            if (items.length === 0) return

            // 工作区 → {waiting, running, jobs, unread}：黄=等你处理，绿=会话执行中，蓝=后台任务存活，橙=完成未读。
            const counts = new Map()
            for (const item of items) {
              let waiting = 0
              let running = 0
              let jobs = 0
              let unread = 0
              const ids = Array.isArray(item.sessionIds) ? item.sessionIds : []
              for (const id of ids) {
                const jobCount = liveJobs.get(id) || 0
                const status = statuses.get(id)
                const isWaiting = status !== undefined && status !== null && status.waiting === true
                const agentRunning = status !== undefined && status !== null && status.running === true
                if (isWaiting) { waiting += 1; if (jobCount > 0) jobs += jobCount; continue }
                if (agentRunning) {
                  running += 1
                  if (jobCount > 0) jobs += jobCount
                  continue
                }
                if (jobCount > 0) { jobs += 1; continue }
                if (status !== undefined && status !== null && status.unread === true) unread += 1
              }
              counts.set(item.workspaceId, { waiting, running, jobs, unread, title: typeof item.title === 'string' ? item.title : '' })
            }

            const rowsFound = collectWorkspaceRows()
            diag.rows = rowsFound.length
            const withInfo = new Set()
            const badged = new Set()
            for (const { row, key } of rowsFound) {
              const info = counts.get(key) || [...counts.values()].find(c => c.title === key)
              if (info === undefined) { clearBadge(row); continue }
              withInfo.add(key)
              if (info.waiting === 0 && info.running === 0 && info.jobs === 0 && info.unread === 0) { clearBadge(row); continue }
              row.setAttribute(BADGE_ATTR, '1')
              const badge = ensureBadge(row)
              /* 优先级：黄（等你处理）> 绿（会话执行中）> 蓝（后台任务）> 橙（完成未读） */
              const kind = info.waiting > 0 ? 'waiting'
                : info.running > 0 ? 'running'
                : info.jobs > 0 ? 'jobs' : 'unread'
              const total = kind === 'waiting' ? info.waiting
                : kind === 'running' ? info.running
                : kind === 'jobs' ? info.jobs : info.unread
              if (badge.getAttribute('data-kind') !== kind) badge.setAttribute('data-kind', kind)
              const countEl = badge.querySelector('.wsrun-count')
              const text = `${total}`
              if (countEl !== null && countEl.textContent !== text) countEl.textContent = text
              const parts = []
              if (info.waiting > 0) parts.push(`${info.waiting} 个会话等你处理`)
              if (info.running > 0) parts.push(`${info.running} 个会话运行中`)
              if (info.jobs > 0) parts.push(`${info.jobs} 个后台任务`)
              if (info.unread > 0) parts.push(`${info.unread} 个完成未读`)
              const label = parts.join(' · ')
              if (badge.getAttribute('title') !== label) badge.setAttribute('title', label)
              badged.add(key)
            }
            diag.withInfo = withInfo.size
            diag.badged = badged.size

            /* 会话行级补盲：主会话空闲但名下有存活后台任务时，官方转圈不显示，
             * 在会话行左端画一枚蓝色小圆点（绿色执行中/橙色未读交给官方转圈
             * 与 session-bar，不重复画）。 */
            for (const row of document.querySelectorAll(`[${SIDEBAR_SCOPE.slice(1, -1)}] [data-row-key], [data-row-key]`)) {
              const key = row.getAttribute('data-row-key') || ''
              if (!key.startsWith(SESSION_PREFIX)) continue
              const id = key.slice(SESSION_PREFIX.length)
              const status = statuses.get(id)
              const agentRunning = status !== undefined && status !== null && status.running === true
              const isWaiting = status !== undefined && status !== null && status.waiting === true
              const jobLive = (liveJobs.get(id) || 0) > 0
              if (!agentRunning && (isWaiting || jobLive)) {
                row.setAttribute(SESSION_JOB_ATTR, '1')
                const wantClass = isWaiting ? 'wsrun-session-wait' : 'wsrun-session-job'
                let dot = row.querySelector('.wsrun-session-job, .wsrun-session-wait')
                if (dot === null) {
                  dot = document.createElement('span')
                  dot.setAttribute('aria-hidden', 'true')
                  row.prepend(dot)
                }
                if (dot.className !== wantClass) {
                  dot.className = wantClass
                  dot.setAttribute('title', isWaiting ? '有会话在等你处理（待审批/待回答）' : '有后台任务在运行')
                }
              } else {
                row.removeAttribute(SESSION_JOB_ATTR)
                for (const dot of row.querySelectorAll('.wsrun-session-job, .wsrun-session-wait')) dot.remove()
              }
            }
            if (!diag.applyDone) {
              diag.applyDone = true
              try { console.log('[workspace-status-lights] live:', JSON.stringify(diag)) } catch (_) {}
            }
            // 工作区被删除后，行上残留的徽标清掉
            for (const { row, key } of rowsFound) {
              if (!withInfo.has(key)) clearBadge(row)
            }
          } catch (error) {
            diag.lastError = String(error)
          }
        }

        // 资源登记走 ctx.effect：插件卸载时 Cordis 自动调用清理函数。
        ctx.effect(() => {
          injectStyle()
          const disposers = []
          const workspaces = resolve('workspaces')
          const sessions = resolve('sessions')
          const uiSession = resolve('uiSession')
          const jobsService = resolve('jobs')
          const list = workspaces && workspaces.list
          if (list && typeof list.subscribe === 'function') disposers.push(list.subscribe(update))
          const sessionList = sessions && sessions.list
          if (sessionList && typeof sessionList.subscribe === 'function') disposers.push(sessionList.subscribe(update))
          const statusSource = uiSession && uiSession.sessionStatus
          if (statusSource && typeof statusSource.subscribe === 'function') disposers.push(statusSource.subscribe(update))
          const jobsState = jobsService && jobsService.state
          if (jobsState && typeof jobsState.subscribe === 'function') disposers.push(jobsState.subscribe(update))
          /* React 重渲染会冲掉我们插入的徽标/圆点，只靠轮询就会闪烁。
           * 加 DOM 观察器按帧去抖即时重画，轮询只留作兜底。 */
          let queued = false
          const schedule = () => {
            if (queued) return
            queued = true
            const run = () => { queued = false; update() }
            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run)
            else window.setTimeout(run, 60)
          }
          const root = document.body ?? document.documentElement
          const observer = root === null ? null : new MutationObserver(schedule)
          if (observer !== null) {
            observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-row-key', 'data-state'] })
            disposers.push(() => observer.disconnect())
          }
          const timer = window.setInterval(update, REFRESH_MS)
          update()
          return () => {
            window.clearInterval(timer)
            for (const dispose of disposers) { try { dispose() } catch (_) {} }
            for (const [, dispose] of watchedJobs) { try { dispose() } catch (_) {} }
            watchedJobs.clear()
            for (const row of document.querySelectorAll(`[${BADGE_ATTR}]`)) clearBadge(row)
            for (const row of document.querySelectorAll(`[${SESSION_JOB_ATTR}]`)) {
              row.removeAttribute(SESSION_JOB_ATTR)
              for (const dot of row.querySelectorAll('.wsrun-session-job, .wsrun-session-wait')) dot.remove()
            }
            const style = document.getElementById(STYLE_ID)
            if (style !== null) style.remove()
          }
        }, 'workspace-status-lights: subscribe workspaces & session status')
      },
    }
  },
})
