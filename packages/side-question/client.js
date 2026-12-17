/**
 * Client half of Side Question: registers a right-Sidebar page type and renders
 * one ephemeral side-question thread. The thread lives only in this component;
 * the Host route streams the answer and never appends to the session log.
 *
 * @module @acjmr0104/dsh-side-question/client
 */
window.__ModuleLoader__.load({
  id: '@acjmr0104/dsh-side-question',
  factory(require) {
    const React = require('react')
    const MarkdownText = require('@deepseek-ai/dsh-client-ui-primitives').MarkdownText
    const h = React.createElement
    const NS = 'side-question'
    const TAB_ID = '@acjmr0104/dsh-side-question'
    const KIND = 'side-question'
    const ROUTE = '/api/side-question/ask'
    const MAX_PRIOR_TURNS = 4
    const MAX_ANSWER_CHARS = 8000
    const MAX_CONTEXT_CHARS = 24000

    const zh = {
      'tab.title': '侧问',
      'guide.title': '侧问',
      'guide.description': '不打断主任务地快速提问，不写入会话历史',
      'head.meta': '不打断主任务 · 不写入会话历史',
      'empty.title': '问一句就走',
      'empty.desc': '侧问复用当前会话上下文，只做一次无工具回答，不写入会话历史。',
      'role.you': '你',
      'role.side': '侧问',
      'status.thinking': '正在回答…',
      'status.cancelled': '已取消',
      'status.failed': '侧问失败',
      'input.placeholder': '问一个不打断主线的问题…',
      'input.hint': 'Enter 发送 · Shift+Enter 换行',
      'action.ask': '提问',
      'action.stop': '停止',
      'action.newTopic': '新话题',
      'error.emptyQuestion': '请输入问题。',
      'error.busy': '上一个侧问还在回答。',
      'error.noSession': '当前没有打开的会话。',
      'error.notLive': '当前会话尚未激活，请先打开它。',
      'error.noModel': '当前会话没有可用的模型。',
      'error.llm': 'LLM 服务不可用。',
      'error.generic': '侧问失败：{message}',
    }
    const en = {
      'tab.title': 'Side question',
      'guide.title': 'Side question',
      'guide.description': 'Ask quickly without interrupting the main task or writing session history',
      'head.meta': 'Does not interrupt the main task · Does not write session history',
      'empty.title': 'Ask and move on',
      'empty.desc': 'Side questions reuse the current session context for one tool-free answer and never enter the session history.',
      'role.you': 'You',
      'role.side': 'Side question',
      'status.thinking': 'Answering…',
      'status.cancelled': 'Cancelled',
      'status.failed': 'Side question failed',
      'input.placeholder': 'Ask a question without interrupting the main task…',
      'input.hint': 'Enter sends · Shift+Enter adds a line',
      'action.ask': 'Ask',
      'action.stop': 'Stop',
      'action.newTopic': 'New topic',
      'error.emptyQuestion': 'Enter a question.',
      'error.busy': 'The previous side question is still answering.',
      'error.noSession': 'No session is open.',
      'error.notLive': 'This session is not active. Open it first.',
      'error.noModel': 'No model is available for this session.',
      'error.llm': 'The LLM service is unavailable.',
      'error.generic': 'Side question failed: {message}',
    }

    let t = key => key

    function clip(text, limit) {
      if (text.length <= limit) return text
      const code = text.charCodeAt(limit - 1)
      const end = code >= 0xd800 && code <= 0xdbff ? limit - 1 : limit
      return `${text.slice(0, end)}…`
    }

    function selectPrior(turns) {
      const completed = turns.filter(turn => turn.phase === 'completed')
      const recent = completed.slice(-MAX_PRIOR_TURNS)
      const accepted = []
      let used = 0
      for (let index = recent.length - 1; index >= 0; index -= 1) {
        const turn = recent[index]
        const answer = clip(turn.answer, MAX_ANSWER_CHARS)
        const size = turn.question.length + answer.length
        if (accepted.length > 0 && used + size > MAX_CONTEXT_CHARS) break
        accepted.unshift({ question: turn.question, answer })
        used += size
      }
      return { prior: accepted, omittedOlder: completed.length - accepted.length }
    }

    function errorText(code, message) {
      if (code === 'session/not-live' || code === 'session/mismatch') return t('error.notLive')
      if (code === 'model/unavailable') return t('error.noModel')
      if (code === 'llm/unavailable') return t('error.llm')
      return t('error.generic', { message: message || String(code || '') })
    }

    function SideQuestionIcon({ size, className, ...rest } = {}) {
      const pixel = size ?? 16
      return h('svg', {
        xmlns: 'http://www.w3.org/2000/svg',
        width: pixel,
        height: pixel,
        viewBox: '0 0 16 16',
        fill: 'none',
        className,
        'aria-hidden': true,
        ...rest,
      },
      h('path', {
        d: 'M2.4 2.8h11.2c.66 0 1.2.54 1.2 1.2v6.2c0 .66-.54 1.2-1.2 1.2H7.4L3.8 13.7v-2.3H2.4c-.66 0-1.2-.54-1.2-1.2V4c0-.66.54-1.2 1.2-1.2Z',
        stroke: 'currentColor',
        strokeWidth: 1.2,
        strokeLinejoin: 'round',
      }),
      h('path', {
        d: 'M8 5.2c0-.9.8-1.5 1.7-1.5.95 0 1.6.6 1.6 1.4 0 .7-.4 1.1-.95 1.4-.45.25-.6.5-.6 1',
        stroke: 'currentColor',
        strokeWidth: 1.2,
        strokeLinecap: 'round',
      }),
      h('circle', { cx: 9.8, cy: 10.3, r: 0.7, fill: 'currentColor' }))
    }

    const CSS = `
.sq-root{display:flex;flex-direction:column;width:100%;height:100%;min-width:0;min-height:0;box-sizing:border-box;color:var(--dsw-alias-label-primary,#e8e8e8);background:transparent;font-size:13px;line-height:1.5}
.sq-root *,.sq-root *::before,.sq-root *::after{box-sizing:border-box}
.sq-meta{flex:none;padding:8px 14px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-secondary,#a8a8a8);border-bottom:1px solid var(--dsw-alias-border-l3,rgba(128,128,128,.22))}
.sq-scroll{flex:1;min-height:0;overflow:auto;padding:12px 14px}
.sq-empty{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:20px 12px;text-align:center;color:var(--dsw-alias-label-secondary,#a8a8a8)}
.sq-empty svg{opacity:.75}
.sq-empty-title{font-size:14px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary,#e8e8e8)}
.sq-empty-desc{max-width:260px;font-size:12px;line-height:1.6;overflow-wrap:anywhere}
.sq-turns{display:flex;flex-direction:column;gap:16px}
.sq-turn{display:flex;flex-direction:column;gap:8px}
.sq-question{display:flex;flex-direction:column;gap:4px;align-items:flex-end}
.sq-answer-block{display:flex;flex-direction:column;gap:4px;align-items:stretch}
.sq-role{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#888)}
.sq-question-text{max-width:100%;padding:8px 10px;border-radius:12px;background:rgba(128,128,128,.14);color:var(--dsw-alias-label-primary,#e8e8e8);white-space:pre-wrap;overflow-wrap:anywhere}
.sq-answer-text{min-width:0;overflow-wrap:anywhere}
.sq-status{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#a8a8a8)}
.sq-turn-error{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary,#f25a5a);white-space:pre-wrap;overflow-wrap:anywhere}
.sq-composer{flex:none;display:flex;flex-direction:column;gap:8px;padding:10px 12px 12px;border-top:1px solid var(--dsw-alias-border-l3,rgba(128,128,128,.22))}
.sq-input{width:100%;min-height:40px;max-height:140px;resize:none;padding:8px 10px;border:1px solid var(--dsw-alias-border-l3,rgba(128,128,128,.35));border-radius:10px;background:rgba(128,128,128,.08);color:var(--dsw-alias-label-primary,#e8e8e8);font:inherit;line-height:1.5;outline:none}
.sq-input:focus{border-color:rgba(128,128,128,.6)}
.sq-actions{display:flex;align-items:center;gap:8px}
.sq-spacer{flex:1}
.sq-button{height:30px;padding:0 10px;border:1px solid var(--dsw-alias-border-l3,rgba(128,128,128,.35));border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,#e8e8e8);font:inherit;font-size:12px;line-height:28px;cursor:pointer}
.sq-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16))}
.sq-button:disabled{opacity:.4;cursor:not-allowed}
.sq-ghost{border-color:transparent;color:var(--dsw-alias-label-secondary,#a8a8a8)}
.sq-primary{border-color:rgba(128,128,128,.55)}
.sq-hint{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#888)}
.sq-error{font-size:12px;line-height:18px;color:var(--dsw-alias-state-error-primary,#f25a5a);white-space:pre-wrap;overflow-wrap:anywhere}
.sq-root button:focus-visible,.sq-root textarea:focus-visible{outline:2px solid var(--dsw-alias-state-info-primary,#4b6fff);outline-offset:1px}
`

    function SideQuestionPanel({ sessionId, useTabInfo }) {
      const tabInfo = useTabInfo()
      const tab = tabInfo?.tab
      const [turns, setTurns] = React.useState([])
      const [draft, setDraft] = React.useState('')
      const [error, setError] = React.useState('')
      const generationRef = React.useRef(0)
      const activeRef = React.useRef(null)
      const scrollRef = React.useRef(null)
      const inputRef = React.useRef(null)
      const busy = turns.some(turn => turn.phase === 'running')
      const markdownLabels = React.useMemo(() => ({
        code: {
          copyLabel: t('copy'),
          copiedLabel: t('copied'),
          toolbarLabels: {
            codeLabel: t('codeBlock.title'),
            wrapLabel: t('codeBlock.wrap'),
            unwrapLabel: t('codeBlock.unwrap'),
          },
        },
        footnotes: t('markdown.footnotes'),
      }), [
        t('copy'),
        t('copied'),
        t('codeBlock.title'),
        t('codeBlock.wrap'),
        t('codeBlock.unwrap'),
        t('markdown.footnotes'),
      ])

      React.useEffect(() => {
        generationRef.current += 1
        const active = activeRef.current
        activeRef.current = null
        active?.controller.abort()
        setTurns([])
        setDraft('')
        setError('')
        return () => {
          generationRef.current += 1
          const current = activeRef.current
          activeRef.current = null
          current?.controller.abort()
        }
      }, [sessionId])

      React.useEffect(() => {
        const signal = tab?.signal
        if (!signal) return undefined
        const onAbort = () => {
          generationRef.current += 1
          const active = activeRef.current
          activeRef.current = null
          active?.controller.abort()
        }
        if (signal.aborted) onAbort()
        else signal.addEventListener('abort', onAbort, { once: true })
        return () => signal.removeEventListener('abort', onAbort)
      }, [tab?.signal])

      React.useEffect(() => {
        const el = scrollRef.current
        if (!el) return
        if (el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight
      }, [turns])

      React.useEffect(() => {
        const el = inputRef.current
        if (!el) return
        el.style.height = 'auto'
        el.style.height = `${Math.max(Math.min(el.scrollHeight, 140), 40)}px`
      }, [draft])

      const stop = () => {
        const active = activeRef.current
        if (active === null) {
          if (busy) {
            generationRef.current += 1
            setTurns(prev => prev.map(turn => turn.phase === 'running' ? { ...turn, phase: 'cancelled' } : turn))
          }
          setError('')
          return
        }
        generationRef.current += 1
        activeRef.current = null
        active.controller.abort()
        setTurns(prev => prev.map(turn => turn.id === active.turnId && turn.phase === 'running' ? { ...turn, phase: 'cancelled' } : turn))
        setError('')
      }

      const newTopic = () => {
        generationRef.current += 1
        const active = activeRef.current
        activeRef.current = null
        active?.controller.abort()
        setTurns([])
        setDraft('')
        setError('')
      }

      const ask = async () => {
        const question = draft.trim()
        if (question === '') {
          setError(t('error.emptyQuestion'))
          return
        }
        if (busy || activeRef.current !== null) {
          setError(t('error.busy'))
          return
        }
        if (typeof sessionId !== 'string' || sessionId === '') {
          setError(t('error.noSession'))
          return
        }
        setError('')
        const prior = selectPrior(turns)
        const generation = generationRef.current
        const turnId = `side-question-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
        setDraft('')
        setTurns(prev => [...prev, { id: turnId, question, answer: '', phase: 'running' }])
        const controller = new AbortController()
        activeRef.current = { turnId, controller }
        const update = updater => {
          if (generation !== generationRef.current) return
          setTurns(prev => prev.map(turn => turn.id === turnId ? updater(turn) : turn))
        }
        try {
          const response = await fetch(ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              sessionId,
              question,
              prior: prior.prior,
              omittedOlder: prior.omittedOlder,
            }),
            signal: controller.signal,
          })
          if (!response.ok) {
            let payload = null
            try {
              payload = await response.json()
            } catch {
              payload = null
            }
            update(turn => ({
              ...turn,
              phase: 'failed',
              error: errorText(payload?.code, payload?.message ?? `HTTP ${response.status}`),
            }))
            return
          }
          if (response.body === null) {
            update(turn => ({ ...turn, phase: 'failed', error: errorText(undefined, 'Streaming is unavailable.') }))
            return
          }
          const reader = response.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          let terminal = false
          while (true) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += decoder.decode(value, { stream: true })
            let newline
            while ((newline = buffer.indexOf('\n')) !== -1) {
              const line = buffer.slice(0, newline).trim()
              buffer = buffer.slice(newline + 1)
              if (line === '') continue
              let event
              try {
                event = JSON.parse(line)
              } catch {
                continue
              }
              if (generation !== generationRef.current) return
              if (event.type === 'delta' && typeof event.text === 'string') {
                update(turn => turn.phase === 'running' ? { ...turn, answer: turn.answer + event.text } : turn)
              } else if (event.type === 'done') {
                terminal = true
                update(turn => ({
                  ...turn,
                  phase: 'completed',
                  answer: typeof event.answer === 'string' ? event.answer : turn.answer,
                }))
              } else if (event.type === 'error') {
                terminal = true
                update(turn => ({ ...turn, phase: 'failed', error: errorText(event.code, event.message) }))
              } else if (event.type === 'cancelled') {
                terminal = true
                update(turn => ({ ...turn, phase: 'cancelled' }))
              }
            }
          }
          if (!terminal) {
            update(turn => turn.phase === 'running'
              ? { ...turn, phase: 'failed', error: errorText(undefined, 'The response ended without a final answer.') }
              : turn)
          }
        } catch (reason) {
          if (generation !== generationRef.current) return
          if (controller.signal.aborted) {
            update(turn => turn.phase === 'running' ? { ...turn, phase: 'cancelled' } : turn)
          } else {
            update(turn => ({
              ...turn,
              phase: 'failed',
              error: errorText(reason?.code, reason instanceof Error ? reason.message : String(reason)),
            }))
          }
        } finally {
          if (generation === generationRef.current) {
            if (activeRef.current?.controller === controller) activeRef.current = null
            update(turn => turn.phase === 'running'
              ? { ...turn, phase: 'failed', error: turn.error ?? errorText(undefined, 'The response ended without a final answer.') }
              : turn)
          }
        }
      }

      const runAsk = () => {
        void ask().catch(reason => {
          setError(errorText(reason?.code, reason instanceof Error ? reason.message : String(reason)))
        })
      }

      const onKeyDown = event => {
        if (event.key !== 'Enter' || event.shiftKey) return
        if (event.nativeEvent?.isComposing || event.isComposing) return
        event.preventDefault()
        if (busy) setError(t('error.busy'))
        else runAsk()
      }

      const renderTurn = turn => h('div', { key: turn.id, className: 'sq-turn' },
        h('div', { className: 'sq-question' },
          h('div', { className: 'sq-role' }, t('role.you')),
          h('div', { className: 'sq-question-text' }, turn.question)),
        h('div', { className: 'sq-answer-block' },
          h('div', { className: 'sq-role' }, t('role.side')),
          turn.answer !== ''
            ? h('div', { className: 'sq-answer-text' },
              h(MarkdownText, {
                text: turn.answer,
                streaming: turn.phase === 'running',
                labels: markdownLabels,
              }))
            : null,
          turn.phase === 'running' ? h('div', { className: 'sq-status', role: 'status' }, t('status.thinking')) : null,
          turn.phase === 'cancelled' ? h('div', { className: 'sq-status' }, t('status.cancelled')) : null,
          turn.phase === 'failed'
            ? h('div', { className: 'sq-turn-error', role: 'alert' }, turn.error || t('status.failed'))
            : null))

      return h('div', { className: 'sq-root' },
        h('style', null, CSS),
        h('div', { className: 'sq-meta' }, t('head.meta')),
        h('div', { className: 'sq-scroll', ref: scrollRef },
          turns.length === 0
            ? h('div', { className: 'sq-empty' },
              h(SideQuestionIcon, { size: 28 }),
              h('div', { className: 'sq-empty-title' }, t('empty.title')),
              h('div', { className: 'sq-empty-desc' }, t('empty.desc')))
            : h('div', { className: 'sq-turns' }, turns.map(renderTurn))),
        h('div', { className: 'sq-composer' },
          error !== '' ? h('div', { className: 'sq-error', role: 'alert' }, error) : null,
          h('textarea', {
            ref: inputRef,
            className: 'sq-input',
            value: draft,
            rows: 2,
            placeholder: t('input.placeholder'),
            'aria-label': t('input.placeholder'),
            onChange: event => {
              setDraft(event.target.value)
              if (error !== '') setError('')
            },
            onKeyDown,
          }),
          h('div', { className: 'sq-actions' },
            h('button', {
              type: 'button',
              className: 'sq-button sq-ghost',
              onClick: newTopic,
              disabled: turns.length === 0 && !busy,
            }, t('action.newTopic')),
            h('div', { className: 'sq-spacer' }),
            busy
              ? h('button', { type: 'button', className: 'sq-button', onClick: stop }, t('action.stop'))
              : null,
            h('button', {
              type: 'button',
              className: 'sq-button sq-primary',
              onClick: runAsk,
              disabled: busy || draft.trim() === '',
            }, t('action.ask'))),
          h('div', { className: 'sq-hint' }, t('input.hint'))))
    }

    return {
      inject: ['slots', 'locale', 'sidebarRight'],
      apply(ctx) {
        t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'side-question: dictionaries')
        ctx.inject(['sidebarRightTabs'], scope => {
          scope.effect(() => scope.sidebarRightTabs.register({
            id: TAB_ID,
            kind: KIND,
            multiple: true,
            keepMounted: true,
            title: () => t('tab.title'),
            guide: [{
              id: 'side-question',
              order: 22,
              title: () => t('guide.title'),
              description: () => t('guide.description'),
              icon: SideQuestionIcon,
            }],
          }), 'side-question: tab type')
          scope.effect(() => scope.slots.inject('sidebar.right.pane.tab', () => scope.slots.register({
            name: 'sidebar.right.pane.tab',
            key: TAB_ID,
          }, SideQuestionPanel)), 'side-question: tab body')
        })
      },
    }
  },
})
