/**
 * Client half of Session Tools: one Session-row menu action below Archive /
 * Unarchive, and the confirmation dialog that performs the permanent delete.
 *
 * The menu is contributed through the shared context-menu registry, so it
 * appears in the same popup as the built-in actions without replacing any
 * shipped UI. The dialog is rendered in `shell.overlay`, like the built-in
 * rename and archive confirmations.
 *
 * @module @acjmr0104/dsh-session-tools/client
 */
window.__ModuleLoader__.load({
  id: '@acjmr0104/dsh-session-tools',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    let createPortal
    try {
      createPortal = require('react-dom').createPortal
    } catch {
      createPortal = undefined
    }

    const NS = 'session-tools'
    const ICON_KEY = 'session-tools.delete'
    const DELETE_ROUTE = '/api/session-tools/delete'

    const zh = {
      'menu.delete': '删除会话',
      'menu.deleteArchived': '删除归档',
      'dialog.title': '删除会话',
      'dialog.titleArchived': '删除归档',
      'dialog.desc': '确定要删除会话「{title}」及其在本机上的所有文件吗？',
      'dialog.detail': '删除后无法恢复：该会话的对话记录和本地会话文件都会被移除。',
      'dialog.archived': '该会话当前已归档，删除后将无法再取消归档。',
      'dialog.cancel': '取消',
      'dialog.confirm': '确认删除',
      'dialog.deleting': '正在删除…',
      'dialog.close': '关闭',
      'error.notFound': '该会话已不存在，可能已被删除。',
      'error.running': '该会话仍在运行，请稍后重试。',
      'error.locked': '无法删除：会话文件仍被占用，请重启应用后重试。',
      'error.generic': '删除失败：{message}',
      'toast.deleted': '会话已删除',
      'toast.deletedArchived': '归档会话已删除',
      'toast.live': '会话已删除；运行中的应用可能在重启后才完全释放它。',
    }
    const en = {
      'menu.delete': 'Delete session',
      'menu.deleteArchived': 'Delete archived session',
      'dialog.title': 'Delete session',
      'dialog.titleArchived': 'Delete archived session',
      'dialog.desc': 'Delete the session "{title}" and all of its files on this computer?',
      'dialog.detail': 'This cannot be undone: the conversation record and the local session files are removed.',
      'dialog.archived': 'This session is archived; after deletion it cannot be unarchived.',
      'dialog.cancel': 'Cancel',
      'dialog.confirm': 'Delete',
      'dialog.deleting': 'Deleting…',
      'dialog.close': 'Close',
      'error.notFound': 'This session no longer exists; it may already have been deleted.',
      'error.running': 'This session is still stopping. Try again in a moment.',
      'error.locked': 'The session files are still in use. Restart the app and try again.',
      'error.generic': 'Delete failed: {message}',
      'toast.deleted': 'Session deleted',
      'toast.deletedArchived': 'Archived session deleted',
      'toast.live': 'Session deleted; the running app may release it fully after a restart.',
    }

    /** Pending confirmation request shared by the menu action and the overlay. */
    let pending = null
    const listeners = new Set()
    let clientCtx
    let t = key => key

    /** Publish one confirmation request (or null) to every overlay subscriber. */
    function publish(next) {
      pending = next
      for (const listener of listeners) listener()
    }

    /** React-compatible subscription over the pending request. */
    function subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }

    /** Stable snapshot accessor for useSyncExternalStore. */
    function snapshot() {
      return pending
    }

    /** Whether this Session currently owns the main conversation view. */
    function isMainView(sessionId) {
      try {
        const list = clientCtx.sessions.list.getSnapshot()
        return (list.byId?.[sessionId]?.retainedBy?.mainView ?? 0) > 0
      } catch {
        return false
      }
    }

    /** Show a menu/toast notice without assuming the context-menu toast API exists. */
    function notify(text, success) {
      try {
        clientCtx.contextMenus.notify(text, success)
      } catch {
        console.info(text)
      }
    }

    /** Translate a Host failure into localized dialog text. */
    function errorText(code, message) {
      if (code === 'session/not-found') return t('error.notFound')
      if (code === 'session/running') return t('error.running')
      if (code === 'session/locked' || code === 'session/unsupported') return t('error.locked')
      return t('error.generic', { message: message || String(code || '') })
    }

    /** Permanently delete one Session through the Host route. */
    async function deleteThroughHost(sessionId) {
      const response = await fetch(DELETE_ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok || payload?.ok !== true) {
        const error = new Error(payload?.message ?? `HTTP ${response.status}`)
        error.code = payload?.code
        throw error
      }
      return payload
    }

    /** Trash glyph used by the context-menu icon slot. */
    function TrashIcon() {
      return h('svg', {
        width: 16, height: 16, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': true,
      },
      h('path', {
        d: 'M3.2 4.4h9.6M6.4 4.4V3.2c0-.44.36-.8.8-.8h1.6c.44 0 .8.36.8.8v1.2M4.4 4.4l.55 8.1c.03.5.45.9.95.9h4.2c.5 0 .92-.4.95-.9l.55-8.1M6.6 6.8v4.2M9.4 6.8v4.2',
        stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    /** One confirmation dialog occurrence; state dies with the request key. */
    function DeleteDialog({ request }) {
      const dialogRef = React.useRef(null)
      const busyRef = React.useRef(false)
      const closeRef = React.useRef(() => {})
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')
      busyRef.current = busy

      const close = React.useCallback(() => {
        if (busyRef.current) return
        publish(null)
      }, [])
      closeRef.current = close

      React.useEffect(() => {
        const previous = document.activeElement
        const node = dialogRef.current
        const focusable = node === null ? [] : [...node.querySelectorAll('button:not([disabled])')]
        ;(focusable[focusable.length - 1] ?? node)?.focus()
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            closeRef.current()
            return
          }
          if (event.key !== 'Tab' || focusable.length === 0) return
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('keydown', onKeyDown, true)
          if (previous !== null && typeof previous.focus === 'function') previous.focus()
        }
      }, [])

      const confirm = async () => {
        if (busyRef.current) return
        setBusy(true)
        setError('')
        const wasMain = isMainView(request.sessionId)
        try {
          const outcome = await deleteThroughHost(request.sessionId)
          publish(null)
          if (wasMain) {
            try {
              clientCtx.layout.selectPanel(null)
            } catch {
              // The deleted row and its Conversation view handle a missing Session themselves.
            }
          }
          if (outcome?.archived === true) notify(t('toast.deletedArchived'), true)
          else if (outcome?.live === true) notify(t('toast.live'), true)
          else notify(t('toast.deleted'), true)
        } catch (reason) {
          setBusy(false)
          setError(errorText(reason?.code, reason instanceof Error ? reason.message : String(reason)))
        }
      }

      const title = request.archived ? t('dialog.titleArchived') : t('dialog.title')
      const card = h('div', {
        ref: dialogRef,
        className: 'dsh-st-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'dsh-st-title',
        tabIndex: -1,
      },
      h('div', { className: 'dsh-st-header' },
        h('h2', { id: 'dsh-st-title', className: 'dsh-st-title' }, title),
        h('button', {
          type: 'button', className: 'dsh-st-close', 'aria-label': t('dialog.close'),
          onClick: close, disabled: busy,
        }, '×')),
      h('div', { className: 'dsh-st-content' },
        h('p', { className: 'dsh-st-desc' }, t('dialog.desc', { title: request.title || request.sessionId })),
        h('p', { className: 'dsh-st-detail' }, t('dialog.detail')),
        request.archived ? h('p', { className: 'dsh-st-note' }, t('dialog.archived')) : null,
        error === '' ? null : h('p', { className: 'dsh-st-error', role: 'alert' }, error),
        busy ? h('p', { className: 'dsh-st-status', role: 'status' }, t('dialog.deleting')) : null),
      h('div', { className: 'dsh-st-footer' },
        h('button', {
          type: 'button', className: 'dsh-st-button', disabled: busy, onClick: close,
        }, t('dialog.cancel')),
        h('button', {
          type: 'button', className: 'dsh-st-button dsh-st-danger', disabled: busy, onClick: confirm,
        }, busy ? t('dialog.deleting') : t('dialog.confirm'))))

      const layer = h('div', { className: 'dsh-st-root' },
        h('div', {
          className: 'dsh-st-mask',
          'aria-hidden': 'true',
          onClick: () => { if (!busyRef.current) close() },
        }),
        card)

      return createPortal === undefined ? layer : createPortal(layer, document.body)
    }

    /** Frame-wide overlay entry: renders at most one confirmation. */
    function SessionToolsOverlay() {
      const request = React.useSyncExternalStore(subscribe, snapshot, snapshot)
      return h(React.Fragment, null,
        h('style', null, `
.dsh-st-root{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:max(24px,var(--dsh-frame-overlay-top,24px)) 24px;pointer-events:auto;box-sizing:border-box}
.dsh-st-mask{position:absolute;inset:var(--dsh-frame-chrome-top,0px) 0 0;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.32));backdrop-filter:var(--dsw-mask-blur,blur(4px))}
.dsh-st-dialog{position:relative;z-index:1;box-sizing:border-box;width:min(420px,100%);max-height:100%;overflow:auto;border:0;border-radius:var(--dsw-radius-panel,16px);background:var(--dsw-alias-bg-layer-2,#232324);box-shadow:var(--dsw-elevation-prominent,0 18px 48px rgba(0,0,0,.35));color:var(--dsw-alias-label-primary,#eee);outline:none;animation:dsh-st-in var(--ds-transition-duration,160ms) var(--ds-ease-in-out,ease)}
@keyframes dsh-st-in{from{opacity:0}to{opacity:1}}
@media(prefers-reduced-motion:reduce){.dsh-st-dialog{animation:none}}
.dsh-st-header{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:22px 24px 12px}
.dsh-st-title{margin:0;font-size:16px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary,#eee)}
.dsh-st-close{flex:none;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary,#aaa);font-size:18px;line-height:1;cursor:pointer}
.dsh-st-close:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16))}
.dsh-st-close:disabled{opacity:.4;cursor:not-allowed}
.dsh-st-content{padding:0 24px}
.dsh-st-desc{margin:0;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,#eee);overflow-wrap:anywhere}
.dsh-st-detail{margin:12px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary,#aaa);overflow-wrap:anywhere}
.dsh-st-note{margin:12px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-state-warn-primary,#e0a33e);overflow-wrap:anywhere}
.dsh-st-error{margin:12px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary,#f25a5a);overflow-wrap:anywhere}
.dsh-st-status{margin:12px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#aaa)}
.dsh-st-footer{display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:20px 24px 24px}
.dsh-st-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:36px;padding:0 14px;border:0;border-radius:var(--dsw-radius-md,10px);background:transparent;color:var(--dsw-alias-label-primary,#eee);font-size:14px;line-height:22px;cursor:pointer;box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) var(--dsw-alias-border-l3,rgba(128,128,128,.35))}
.dsh-st-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16))}
.dsh-st-button:disabled{cursor:not-allowed;opacity:.4}
.dsh-st-danger:not(:disabled){color:var(--dsw-alias-state-error-primary,#f25a5a)}
`),
        request === null ? null : h(DeleteDialog, { key: request.sessionId, request }))
    }

    return {
      inject: ['contextMenus', 'slots', 'locale', 'workspaces', 'sessions', 'layout'],
      apply(ctx) {
        clientCtx = ctx
        t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'session-tools: dictionaries')

        ctx.slots.inject('contextMenu.icon', function* () {
          yield ctx.slots.register({ name: 'contextMenu.icon', key: ICON_KEY }, TrashIcon)
        })

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay', id: 'session-tools.delete-dialog', order: 90,
        }, SessionToolsOverlay))

        // order 700 + afterContent places this below the built-in archive /
        // unarchive action (order 600, afterContent) in the shared menu footer.
        ctx.effect(() => ctx.contextMenus.register({
          id: 'session-tools.delete',
          target: 'session',
          order: 700,
          observe: () => [ctx.workspaces.list, ctx.locale],
          resolve(target) {
            const archived = ctx.workspaces.list.getSnapshot().archivedSessionIds.includes(target.sessionId)
            return [{
              id: 'delete',
              label: archived ? t('menu.deleteArchived') : t('menu.delete'),
              icon: { key: ICON_KEY },
              danger: true,
              separatorBefore: true,
              afterContent: true,
              run: () => {
                publish({
                  sessionId: target.sessionId,
                  title: target.displayTitle || String(target.sessionId),
                  archived,
                })
              },
            }]
          },
        }), 'session-tools: delete menu action')
      },
    }
  },
})
