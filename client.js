window.__ModuleLoader__.load({
  id: 'dsh-workspace-status-lights',
  factory(require) {
    /* ── 原理 ────────────────────────────────────────────────────────────────
     * 工作区折叠后里面的会话行不渲染，靠会话行 DOM 的方案都会失效。
     * 本插件从客户端状态服务取权威数据：
     *   sessions.list.getSnapshot().byId[id]  → 会话 running / retainedBy.mainView
     *   uiSession.sessionStatus（若可用）      → pendingInteraction（待审批/回答/评审）
     *   jobs.state 名册                        → 存活的后台任务（插件全量 watchRows）
     *   workspaces.list 快照                   → 工作区的 sessionIds
     * 工作区行右端画聚合徽标（图形 + 数量），会话行行首画同一套状态图形；
     * 会话行挂 data-wsl-sess 隐藏官方 StateDot（含跑完后的绿色“已完成”点），
     * 保证两级视觉语言完全一致。完成未读由插件自行记账并持久化。 */

    const WORKSPACE_PREFIX = 'workspace:'
    const SESSION_PREFIX = 'session:'
    const BADGE_ATTR = 'data-wsrun-badge'
    const STATE_ATTR = 'data-wsrun-state'
    const SESS_ATTR = 'data-wsl-sess'
    const LEGACY_SESS_ATTR = 'data-wsrun-session-job'
    const STYLE_ID = 'dsh-workspace-status-lights'
    const STYLE_VERSION = '9'
    const REFRESH_MS = 1000

    /* 四态视觉规范（会话行与工作区徽标共用），色系取行业最大公约数
     *（Tailwind 标准色阶 + GitHub Primer 语义色 + 交通灯惯例）：
     *   waiting 琥珀 amber-500 —— 圆形叹号徽章，呼吸明暗     （待审批/待回答，需关注）
     *   running 蓝   blue-500  —— 圆弧 spinner               （会话执行中，信息/进行中）
     *   jobs    青   cyan-500  —— 实心点 + 外扩波纹环        （后台任务，蓝族浅色支线）
     *   unread  浅紫 violet-300—— 实心点 + 细环，完全静止    （完成未读，Primer done 浅化） */
    const STATE_META = {
      waiting: { label: '等待你处理', unit: '个会话等你处理' },
      running: { label: '执行中', unit: '个会话运行中' },
      jobs: { label: '后台任务运行中', unit: '个后台任务在跑' },
      unread: { label: '完成未读', unit: '个完成未读' },
    }

    const CSS = `
/* ── 统一图形组件（两级共用，靠 currentColor 取色） ── */
.wsl-glyph{
  position:relative;
  width:14px;
  height:14px;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  flex:none;
}
.wsl-svg{width:12px;height:12px;display:block;overflow:visible;}

/* waiting：琥珀底 + 深棕叹号，呼吸明暗 */
.wsl-glyph[data-kind="waiting"]{color:#f59e0b;}
.wsl-glyph[data-kind="waiting"] .wsl-svg{
  animation:wsl-breathe 1.8s ease-in-out infinite;
  filter:drop-shadow(0 0 3px rgba(245,158,11,.35));
}

/* running：蓝色旋转环 */
.wsl-glyph[data-kind="running"]{color:#3b82f6;}
.wsl-glyph[data-kind="running"] .wsl-spin{
  animation:wsl-spin .85s linear infinite;
  transform-origin:50% 50%;
}

/* jobs：青色实心点 + 外扩波纹 */
.wsl-ripple{
  position:relative;
  width:6px;
  height:6px;
  border-radius:50%;
  background:#06b6d4;
}
.wsl-ripple::after{
  content:"";
  position:absolute;
  inset:0;
  border-radius:50%;
  border:1.5px solid #06b6d4;
  animation:wsl-ripple 1.8s cubic-bezier(.2,.6,.3,1) infinite;
}

/* unread：浅紫实心点 + 细环，静止（无动画） */
.wsl-unread-dot{
  width:7px;
  height:7px;
  border-radius:50%;
  background:#c4b5fd;
  box-shadow:0 0 0 2px rgba(196,181,253,.22);
}

@keyframes wsl-spin{to{transform:rotate(360deg)}}
@keyframes wsl-breathe{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.55;transform:scale(.88)}}
@keyframes wsl-ripple{0%{transform:scale(1);opacity:.85}100%{transform:scale(2.3);opacity:0}}

/* ── 工作区行右侧聚合徽标 ── */
.wsrun-badge{
  display:inline-flex;
  align-items:center;
  gap:4px;
  margin-left:auto;
  margin-right:8px;
  flex:none;
  height:18px;
  padding:0 6px 0 4px;
  border-radius:999px;
  font-size:10px;
  line-height:18px;
  font-variant-numeric:tabular-nums;
  cursor:default;
  user-select:none;
}
.wsrun-badge[data-kind="waiting"]{color:#fbbf24;background:rgba(245,158,11,.13);outline:1px solid rgba(245,158,11,.32);}
.wsrun-badge[data-kind="running"]{color:#60a5fa;background:rgba(59,130,246,.14);outline:1px solid rgba(59,130,246,.34);}
.wsrun-badge[data-kind="jobs"]{color:#22d3ee;background:rgba(6,182,212,.13);outline:1px solid rgba(6,182,212,.32);}
.wsrun-badge[data-kind="unread"]{color:#ddd6fe;background:rgba(196,181,253,.11);outline:1px solid rgba(196,181,253,.26);}

/* ── 会话行行首指示器：接管官方状态位，隐藏官方 StateDot（含完成绿点） ── */
[${SESS_ATTR}] [data-state]{display:none!important;}
.wsl-ind{
  display:inline-flex;
  align-items:center;
  justify-content:center;
  width:16px;
  height:16px;
  flex:none;
  align-self:center;
  cursor:default;
}
.wsl-ind > .wsl-glyph{margin:0;}

@media (prefers-reduced-motion:reduce){
  .wsl-glyph[data-kind="waiting"] .wsl-svg,
  .wsl-glyph[data-kind="running"] .wsl-spin,
  .wsl-ripple::after{animation:none}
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

    /* 完成未读记账：上一拍在跑、这一拍停了、且未打开 → 未读；
     * 打开（mainView>0）或再次运行才清除；localStorage 持久化。 */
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

    /* DSH 0.4.0-rc.1+：uiSession.pendingInteractions 是 {getSnapshot,subscribe}，
     * 快照为 Map<sessionId, kind|object>（approval / question / plan-review 等），
     * 有值即表示会话卡在待用户处理。 */
    const uiStatusSignals = (uiSession) => {
      const waiting = []
      let ok = false
      if (uiSession === null || uiSession === undefined) return { waiting, ok }
      try {
        const pending = uiSession.pendingInteractions
        if (pending !== null && pending !== undefined && typeof pending.getSnapshot === 'function') {
          const snap = pending.getSnapshot()
          if (snap !== null && snap !== undefined && typeof snap.forEach === 'function') {
            snap.forEach((value, id) => {
              if (value !== null && value !== undefined) waiting.push(id)
            })
            ok = true
          }
        }
      } catch (_) {}
      return { waiting, ok }
    }

    const reconcileStatus = (sessions, uiSession) => {
      const ui = uiStatusSignals(uiSession)
      const waitingIds = new Set(ui.waiting)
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
        if (prev === true && entry.isMain === false && !unreadStore.has(id)) {
          unreadStore.add(id)
          dirty = true
        }
        if (entry.isMain === true && unreadStore.delete(id)) dirty = true
      }
      for (const id of [...unreadStore]) {
        if (!host.has(id)) { unreadStore.delete(id); dirty = true }
      }
      if (dirty) saveUnread()
      const result = new Map()
      for (const [id, entry] of host) {
        result.set(id, { running: entry.running, unread: unreadStore.has(id), waiting: waitingIds.has(id) })
      }
      return { statuses: result, uiOk: ui.ok, waiting: waitingIds.size }
    }

    /* 单会话聚合 kind（与工作区同一套优先级） */
    const kindOfSession = (status, jobCount) => {
      if (status !== null && status !== undefined && status.waiting === true) return 'waiting'
      if (status !== null && status !== undefined && status.running === true) return 'running'
      if (jobCount > 0) return 'jobs'
      if (status !== null && status !== undefined && status.unread === true) return 'unread'
      return null
    }

    /* 构建/复用统一图形：只在 kind 变化时重建内部 DOM，避免打断 CSS 动画 */
    const ensureGlyph = (parent, kind) => {
      let glyph = parent.querySelector(':scope > .wsl-glyph')
      if (glyph === null) {
        glyph = document.createElement('span')
        glyph.className = 'wsl-glyph'
        glyph.setAttribute('aria-hidden', 'true')
        parent.prepend(glyph)
      }
      if (glyph.getAttribute('data-kind') === (kind || '')) return glyph
      if (kind === null || kind === undefined) {
        glyph.removeAttribute('data-kind')
        glyph.textContent = ''
        return glyph
      }
      glyph.setAttribute('data-kind', kind)
      if (kind === 'waiting') {
        glyph.innerHTML = '<svg class="wsl-svg" viewBox="0 0 12 12"><circle cx="6" cy="6" r="5" fill="currentColor"/><path d="M6 3.1v3.3" stroke="#3a2900" stroke-width="1.5" stroke-linecap="round"/><circle cx="6" cy="8.4" r=".85" fill="#3a2900"/></svg>'
      } else if (kind === 'running') {
        glyph.innerHTML = '<svg class="wsl-svg wsl-spin" viewBox="0 0 12 12"><circle cx="6" cy="6" r="4.2" fill="none" stroke="currentColor" stroke-opacity=".24" stroke-width="1.8"/><path d="M6 1.8A4.2 4.2 0 0 1 10.2 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>'
      } else if (kind === 'jobs') {
        glyph.innerHTML = '<span class="wsl-ripple"></span>'
      } else {
        glyph.innerHTML = '<span class="wsl-unread-dot"></span>'
      }
      return glyph
    }

    const collectWorkspaceRows = () => {
      const rows = []
      for (const row of document.querySelectorAll('[data-row-key]')) {
        const key = row.getAttribute('data-row-key') || ''
        if (key.startsWith(WORKSPACE_PREFIX)) rows.push({ row, key: key.slice(WORKSPACE_PREFIX.length) })
      }
      return rows
    }

    const ensureBadge = (row) => {
      let badge = row.querySelector('.wsrun-badge')
      if (badge === null) {
        badge = document.createElement('span')
        badge.className = 'wsrun-badge'
        const count = document.createElement('span')
        count.className = 'wsrun-count'
        badge.appendChild(count)
      }
      /* 位置：始终位于操作按钮组（新建会话 / 更多）左边；无操作按钮组时贴行尾。
       * 这样 hover 弹出按钮时按钮仍在默认最右端，徽标只是左移让位。 */
      const actions = row.querySelector(':scope > [class*="_rowActions"]')
      if (actions !== null) {
        if (badge.parentElement !== row || actions.previousElementSibling !== badge) {
          actions.parentElement.insertBefore(badge, actions)
        }
      } else if (badge.parentElement !== row || row.lastElementChild !== badge) {
        row.appendChild(badge)
      }
      return badge
    }

    const clearBadge = (row) => {
      if (row.hasAttribute(BADGE_ATTR)) row.removeAttribute(BADGE_ATTR)
      if (row.hasAttribute(STATE_ATTR)) row.removeAttribute(STATE_ATTR)
      for (const badge of row.querySelectorAll('.wsrun-badge')) badge.remove()
    }

    /* 会话行：接管行首状态位（空闲时放 16px 空占位，标题不跳动，官方绿点不出现） */
    const ensureSessionIndicator = (row) => {
      row.setAttribute(SESS_ATTR, '1')
      let ind = row.querySelector(':scope > .wsl-ind, [class*="_slot"] > .wsl-ind')
      const slot = row.querySelector(':scope > [class*="_slot"]')
      if (ind === null) {
        // 清掉旧版本残留的小圆点
        for (const stale of row.querySelectorAll('.wsrun-session-job, .wsrun-session-wait')) stale.remove()
        ind = document.createElement('span')
        ind.className = 'wsl-ind'
        if (slot !== null) slot.prepend(ind)
        else row.prepend(ind)
      } else {
        // React 重排后确保位置仍在行首（slot 内或行首第一个节点）
        const desiredParent = slot !== null ? slot : row
        if (ind.parentElement !== desiredParent || desiredParent.firstElementChild !== ind) {
          desiredParent.prepend(ind)
        }
      }
      return ind
    }

    const clearSessionIndicator = (row) => {
      if (row.hasAttribute(SESS_ATTR)) row.removeAttribute(SESS_ATTR)
      if (row.hasAttribute(LEGACY_SESS_ATTR)) row.removeAttribute(LEGACY_SESS_ATTR)
      for (const el of row.querySelectorAll('.wsl-ind, .wsrun-session-job, .wsrun-session-wait')) el.remove()
    }

    return {
      /* 惰性解析服务：避免服务名差异导致声明式 inject 静默挂起 */
      apply(ctx) {
        const resolve = (name) => {
          try {
            const service = typeof ctx.get === 'function' ? ctx.get(name) : null
            return service === undefined ? null : service
          } catch (_) {
            return null
          }
        }

        /* Cordis 服务代理的原始实例：uiSession.sessionStatus 这类字段通过代理读会
         * 触发“without inject”追踪报错（被兜底吞掉后永远读不到等待状态），
         * 取回 Symbol.for('cordis.original') 背后的真实实例即可正常读取快照。 */
        const rawOf = (service) => {
          if (service === null || service === undefined) return service
          try {
            const original = service[Symbol.for('cordis.original')]
            return original !== undefined ? original : service
          } catch (_) {
            return service
          }
        }

        const diag = { applyDone: false, updates: 0, items: 0, statuses: 0, rows: 0, withInfo: 0, badged: 0, jobs: 0, uiOk: false, waiting: 0, lastError: null }
        try { window.__wsrunBadge = { diag, update: () => update() } } catch (_) {}
        try { window.__wsStatusLights = { diag, update: () => update() } } catch (_) {}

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
            const uiSession = rawOf(resolve('uiSession'))
            const jobsService = resolve('jobs')
            const items = workspaceItems(workspaces)
            const reconciled = reconcileStatus(sessions, uiSession)
            const statuses = reconciled.statuses
            diag.uiOk = reconciled.uiOk
            diag.waiting = reconciled.waiting
            syncJobWatchers(items)
            const liveJobs = liveJobsBySession(jobsService)
            diag.items = items.length
            diag.statuses = statuses.size

            // ── 1. 会话行：统一四态图形，接管行首状态位 ──
            const sessionRows = []
            for (const row of document.querySelectorAll('[data-row-key]')) {
              const key = row.getAttribute('data-row-key') || ''
              if (key.startsWith(SESSION_PREFIX)) sessionRows.push({ row, id: key.slice(SESSION_PREFIX.length) })
            }
            for (const { row, id } of sessionRows) {
              const status = statuses.get(id)
              let kind = kindOfSession(status, liveJobs.get(id) || 0)
              /* 兜底：官方行内隐藏的 StateDot 仍带 data-state="warning"（审批/提问/评审），
               * 即使 uiSession 快照读取失败，展开的会话行也能正确显示为“等待你处理”。 */
              if (kind !== 'waiting' && row.querySelector('[data-state="warning"]') !== null) kind = 'waiting'
              const ind = ensureSessionIndicator(row)
              ensureGlyph(ind, kind)
              const title = kind === null ? '' : STATE_META[kind].label
              if (ind.getAttribute('title') !== title) ind.setAttribute('title', title)
            }

            // ── 2. 工作区行：同一套图形的聚合徽标 ──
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
                const kind = kindOfSession(status, jobCount)
                if (kind === 'waiting') { waiting += 1; if (jobCount > 0) jobs += jobCount }
                else if (kind === 'running') { running += 1; if (jobCount > 0) jobs += jobCount }
                else if (kind === 'jobs') jobs += 1
                else if (kind === 'unread') unread += 1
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
              const kind = info.waiting > 0 ? 'waiting'
                : info.running > 0 ? 'running'
                : info.jobs > 0 ? 'jobs' : 'unread'
              const total = kind === 'waiting' ? info.waiting
                : kind === 'running' ? info.running
                : kind === 'jobs' ? info.jobs : info.unread
              if (badge.getAttribute('data-kind') !== kind) badge.setAttribute('data-kind', kind)
              ensureGlyph(badge, kind)
              const countEl = badge.querySelector('.wsrun-count')
              if (countEl !== null && countEl.textContent !== `${total}`) countEl.textContent = `${total}`
              const parts = []
              if (info.waiting > 0) parts.push(`${info.waiting} 个会话等你处理`)
              if (info.running > 0) parts.push(`${info.running} 个会话运行中`)
              if (info.jobs > 0) parts.push(`${info.jobs} 个后台任务在跑`)
              if (info.unread > 0) parts.push(`${info.unread} 个完成未读`)
              const label = parts.join(' · ')
              if (badge.getAttribute('title') !== label) badge.setAttribute('title', label)
              badged.add(key)
            }
            diag.withInfo = withInfo.size
            diag.badged = badged.size

            if (!diag.applyDone) {
              diag.applyDone = true
              try { console.log('[workspace-status-lights] live:', JSON.stringify(diag)) } catch (_) {}
            }
            for (const { row, key } of rowsFound) {
              if (!withInfo.has(key)) clearBadge(row)
            }
          } catch (error) {
            diag.lastError = String(error)
          }
        }

        ctx.effect(() => {
          injectStyle()
          const disposers = []
          const workspaces = resolve('workspaces')
          const sessions = resolve('sessions')
          const uiSession = rawOf(resolve('uiSession'))
          const jobsService = resolve('jobs')
          const list = workspaces && workspaces.list
          if (list && typeof list.subscribe === 'function') disposers.push(list.subscribe(update))
          const sessionList = sessions && sessions.list
          if (sessionList && typeof sessionList.subscribe === 'function') disposers.push(sessionList.subscribe(update))
          const pendingSource = uiSession && uiSession.pendingInteractions
          if (pendingSource && typeof pendingSource.subscribe === 'function') disposers.push(pendingSource.subscribe(update))
          const jobsState = jobsService && jobsService.state
          if (jobsState && typeof jobsState.subscribe === 'function') disposers.push(jobsState.subscribe(update))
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
            for (const row of document.querySelectorAll(`[${SESS_ATTR}], [${LEGACY_SESS_ATTR}]`)) clearSessionIndicator(row)
            const style = document.getElementById(STYLE_ID)
            if (style !== null) style.remove()
          }
        }, 'workspace-status-lights: subscribe workspaces & session status')
      },
    }
  },
})
