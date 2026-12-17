import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

import {
  SideQuestionFailure,
  normalizeRequest,
  openStepToolCallIds,
  prepareSideQuestion,
  runSideQuestion,
  sideQuestionPrompt,
  sideThreadQuestion,
  splitUnresolvedToolCalls,
  wrapSideQuestion,
} from '../index.js'

function fakeSession({ messages = [], events = [], header } = {}) {
  const calls = { append: 0 }
  return {
    id: 'session-1',
    messages,
    events,
    header,
    calls,
    deriveMessages() {
      return this.messages
    },
    snapshotEvents() {
      return this.events
    },
    requestHeader() {
      return this.header
    },
    append() {
      this.calls.append += 1
      throw new Error('side questions must not append session events')
    },
  }
}

function fakeContext(session, stream = async function* () {}) {
  const ctx = {
    agents: {
      get(id) {
        return id === session.id ? { session } : undefined
      },
    },
    llm: { stream },
    get(name) {
      if (name === 'agentDefaultModel') {
        return { currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-chat' }) }
      }
      if (name === 'agents') return ctx.agents
      if (name === 'llm') return ctx.llm
      return undefined
    },
  }
  return ctx
}

const header = {
  config: {
    provider: 'deepseek',
    model: 'deepseek-chat',
    reasoningEffort: 'high',
    temperature: 0.2,
    maxTokens: 1234,
    stop: ['STOP'],
  },
}

test('normalizeRequest validates ids, questions, and thread pairs', () => {
  const request = normalizeRequest({
    sessionId: 'session-1',
    question: '  what is happening?  ',
    prior: [{ question: 'q1', answer: 'a1' }],
    omittedOlder: 2,
  })
  assert.deepEqual(request, {
    sessionId: 'session-1',
    question: 'what is happening?',
    prior: [{ question: 'q1', answer: 'a1' }],
    omittedOlder: 2,
  })
  assert.throws(() => normalizeRequest({ sessionId: '../x', question: 'q' }), error =>
    error instanceof SideQuestionFailure && error.code === 'session/invalid-id')
  assert.throws(() => normalizeRequest({ sessionId: 'session-1', question: '   ' }), error =>
    error instanceof SideQuestionFailure && error.code === 'question/empty')
  assert.throws(() => normalizeRequest({
    sessionId: 'session-1',
    question: 'q',
    prior: Array.from({ length: 9 }, () => ({ question: 'q', answer: 'a' })),
  }), error => error instanceof SideQuestionFailure && error.code === 'thread/too-many')
  const clipped = normalizeRequest({
    sessionId: 'session-1',
    question: 'q',
    prior: [{ question: 'q', answer: 'a'.repeat(9000) }],
  })
  assert.equal(clipped.prior[0].answer.length, 8001)
  assert.equal(clipped.prior[0].answer.endsWith('…'), true)
})

test('sideThreadQuestion quotes prior pairs and omitted older turns', () => {
  assert.equal(sideThreadQuestion('next?'), 'next?')
  const text = sideThreadQuestion('next?', [
    { question: 'first?', answer: 'first answer' },
    { question: 'second?', answer: 'second answer' },
  ], 3)
  assert.match(text, /^<side-thread-context>/)
  assert.match(text, /3 earlier pair\(s\)/)
  assert.match(text, /<side-thread-pair n="1">\nQ: first\?\nA: first answer/)
  assert.match(text, /<side-thread-pair n="2">\nQ: second\?\nA: second answer/)
  assert.match(text, /next\?$/)
})

test('sideQuestionPrompt and wrapSideQuestion state the no-tools contract', () => {
  const prompt = sideQuestionPrompt('what is this?', ['bash {"command":"ls"}'])
  assert.match(prompt, /^<side-question-context>/)
  assert.match(prompt, /No tools are available here/)
  assert.match(prompt, /bash \{"command":"ls"\}/)
  assert.match(prompt, /what is this\?$/)

  const wrapped = wrapSideQuestion('q', [{
    name: 'bash',
    arguments: JSON.stringify({ command: 'echo ' + 'x'.repeat(900) }),
  }])
  assert.match(wrapped, /- bash \{"command":"echo /)
  assert.match(wrapped, /…/)
})

test('openStepToolCallIds tracks only the open step', () => {
  const call = (id, name) => ({ type: 'tool-call', id, name, arguments: '{}' })
  const events = [
    { type: 'turn/start', data: {} },
    { type: 'step/end', data: {} },
    { type: 'turn/start', data: {} },
    { type: 'assistant/message', data: { message: { content: [call('call-1', 'bash'), call('call-2', 'read')] } } },
    { type: 'tool/result', data: { message: { source: { callId: 'call-1' } } } },
    { type: 'step/end', data: {} },
  ]
  assert.deepEqual([...openStepToolCallIds(events)], [])
  const open = openStepToolCallIds(events.slice(0, 5))
  assert.deepEqual([...open], ['call-2'])
})

test('splitUnresolvedToolCalls removes unanswered calls and names running ones', () => {
  const messages = [
    { role: 'system', content: [{ type: 'text', text: 's' }] },
    { role: 'assistant', content: [{ type: 'tool-call', id: 'call-1', name: 'bash', arguments: '{}' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'keep' }, { type: 'tool-call', id: 'call-2', name: 'read', arguments: '{}' }] },
    { role: 'tool', toolCallId: 'call-1', content: [{ type: 'text', text: 'done' }] },
  ]
  const running = new Set(['call-1', 'call-2'])
  const split = splitUnresolvedToolCalls(messages, running)
  assert.equal(split.pending.length, 1)
  assert.equal(split.pending[0].id, 'call-2')
  assert.equal(split.messages.length, 4)
  assert.equal(split.messages.some(message => message.content?.some(block => block.id === 'call-2')), false)
  assert.deepEqual(split.messages[1], messages[1])
  assert.equal(split.messages[2].content[0].text, 'keep')
})

test('prepareSideQuestion builds a tool-free request without writing history', () => {
  const messages = [
    { role: 'system', content: [{ type: 'text', text: 'system' }] },
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'tool-call', id: 'call-1', name: 'bash', arguments: '{"command":"ls"}' }] },
  ]
  const events = [
    { type: 'turn/start', data: {} },
    { type: 'assistant/message', data: { message: { content: messages[2].content } } },
  ]
  const session = fakeSession({ messages, events, header })
  const ctx = fakeContext(session)
  const request = normalizeRequest({ sessionId: 'session-1', question: 'where are we?' })
  const signal = new AbortController().signal
  const { stream, options } = prepareSideQuestion(ctx, request, signal)
  assert.equal(typeof stream, 'function')
  assert.equal(options.provider, 'deepseek')
  assert.equal(options.model, 'deepseek-chat')
  assert.equal(options.reasoningEffort, 'high')
  assert.equal(options.temperature, 0.2)
  assert.equal(options.maxTokens, 1234)
  assert.deepEqual(options.stop, ['STOP'])
  assert.equal(options.sessionId, 'session-1')
  assert.equal(options.signal, signal)
  assert.equal(options.tools, undefined)
  assert.equal(options.toolHistory, undefined)
  assert.equal(options.messages.length, 3)
  assert.equal(options.messages.at(-1).role, 'user')
  const prompt = options.messages.at(-1).content[0].text
  assert.match(prompt, /^<side-question-context>/)
  assert.match(prompt, /bash \{"command":"ls"\}/)
  assert.match(prompt, /where are we\?$/)
  assert.equal(session.calls.append, 0)
})

test('prepareSideQuestion falls back to the default model and rejects missing sessions/models', () => {
  const session = fakeSession({ messages: [] })
  const ctx = fakeContext(session)
  const request = normalizeRequest({ sessionId: 'session-1', question: 'q' })
  const { options } = prepareSideQuestion(ctx, request)
  assert.equal(options.provider, 'deepseek')
  assert.equal(options.model, 'deepseek-chat')
  assert.equal(options.messages.length, 1)

  assert.throws(() => prepareSideQuestion(fakeContext(session, null), request), error =>
    error instanceof SideQuestionFailure && error.code === 'llm/unavailable')
  assert.throws(() => prepareSideQuestion({
    agents: { get: () => ({ session: fakeSession({ messages: [] }) }) },
    llm: { stream: async function* () {} },
    get: () => undefined,
  }, request), error => error instanceof SideQuestionFailure && error.code === 'model/unavailable')

  const missing = {
    agents: { get: () => undefined },
    llm: { stream: async function* () {} },
    get: () => undefined,
  }
  assert.throws(() => prepareSideQuestion(missing, request), error =>
    error instanceof SideQuestionFailure && error.code === 'session/not-live')
})

test('runSideQuestion streams text deltas and reports finish errors', async () => {
  const deltas = []
  async function* okStream() {
    yield { type: 'text-delta', index: 0, text: 'Hel' }
    yield { type: 'text-delta', index: 0, text: 'lo' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const ok = await runSideQuestion({
    stream: () => okStream(),
    options: {},
    onText: delta => deltas.push(delta),
  })
  assert.deepEqual(ok, { answer: 'Hello' })
  assert.deepEqual(deltas, ['Hel', 'lo'])

  async function* failedStream() {
    yield { type: 'finish', reason: { kind: 'error', failure: { message: 'provider down' } } }
  }
  const failed = await runSideQuestion({ stream: () => failedStream(), options: {} })
  assert.equal(failed.answer, null)
  assert.equal(failed.error, 'provider down')

  async function* abortedStream() {
    yield { type: 'text-delta', index: 0, text: 'partial' }
    yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'cancelled' } } }
  }
  const aborted = await runSideQuestion({ stream: () => abortedStream(), options: {} })
  assert.deepEqual(aborted, { answer: null, cancelled: true })
})

test('runSideQuestion falls back to completed text blocks when no deltas arrive', async () => {
  async function* blocks() {
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'fallback' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const result = await runSideQuestion({ stream: () => blocks(), options: {} })
  assert.deepEqual(result, { answer: 'fallback' })
})

/**
 * Load the browser client in a VM with just enough React and Cordis surface to
 * inspect the answer tree without a browser.
 */
function loadClientWithTurn(turn) {
  const MarkdownText = function MarkdownText() {}
  const states = [[turn], '', '']
  let stateIndex = 0
  let registration
  let slotComponent
  const React = {
    createElement(type, props, ...children) {
      return { type, props: { ...(props ?? {}), children } }
    },
    useState(initial) {
      const value = stateIndex < states.length ? states[stateIndex] : initial
      stateIndex += 1
      return [value, () => {}]
    },
    useRef(initial) {
      return { current: initial }
    },
    useEffect() {},
    useMemo(factory) {
      return factory()
    },
  }
  const t = key => key
  const dispose = () => {}
  let tabType
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  runInNewContext(source, {
    window: { __ModuleLoader__: { load(value) { registration = value } } },
    console,
  })
  const plugin = registration.factory(specifier => {
    if (specifier === 'react') return React
    if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return { MarkdownText }
    throw new Error(`unexpected require: ${specifier}`)
  })
  const scope = {
    effect(callback) {
      callback()
      return dispose
    },
    sidebarRightTabs: {
      register(options) {
        tabType = options
        return dispose
      },
    },
    slots: {
      inject(_name, callback) {
        callback()
      },
      register(_options, component) {
        slotComponent = component
        return dispose
      },
    },
  }
  plugin.apply({
    locale: {
      bind() { return t },
      register() { return dispose },
    },
    effect(callback) {
      callback()
      return dispose
    },
    inject(_names, callback) {
      callback(scope)
    },
  })
  stateIndex = 0
  return {
    tree: slotComponent({
      sessionId: 'session-1',
      useTabInfo: () => ({ tab: { signal: undefined } }),
    }),
    MarkdownText,
    tabType,
  }
}

function elements(node, result = []) {
  if (Array.isArray(node)) {
    for (const child of node) elements(child, result)
    return result
  }
  if (node === null || typeof node !== 'object') return result
  result.push(node)
  elements(node.props?.children, result)
  return result
}

test('client renders completed and streaming answers with MarkdownText', () => {
  const completed = loadClientWithTurn({
    id: 'turn-1',
    question: '**Question**',
    answer: '**Bold answer**',
    phase: 'completed',
  })
  const answer = elements(completed.tree).find(node => node.type === completed.MarkdownText)
  assert.ok(answer)
  assert.equal(answer.props.text, '**Bold answer**')
  assert.equal(answer.props.streaming, false)
  assert.equal(answer.props.labels.code.copyLabel, 'copy')
  assert.equal(answer.props.labels.code.copiedLabel, 'copied')
  assert.equal(answer.props.labels.code.toolbarLabels.codeLabel, 'codeBlock.title')
  assert.equal(answer.props.labels.code.toolbarLabels.wrapLabel, 'codeBlock.wrap')
  assert.equal(answer.props.labels.code.toolbarLabels.unwrapLabel, 'codeBlock.unwrap')
  assert.equal(answer.props.labels.footnotes, 'markdown.footnotes')

  const question = elements(completed.tree).find(node => node.props?.className === 'sq-question-text')
  assert.deepEqual(question.props.children, ['**Question**'])
  const answerBox = elements(completed.tree).find(node => node.props?.className === 'sq-answer-text')
  assert.equal(answerBox.props.children[0], answer)

  const streaming = loadClientWithTurn({
    id: 'turn-2',
    question: 'q',
    answer: '**Partial',
    phase: 'running',
  })
  const partial = elements(streaming.tree).find(node => node.type === streaming.MarkdownText)
  assert.ok(partial)
  assert.equal(partial.props.streaming, true)
  assert.equal(partial.props.text, '**Partial')
})

test('client tab type allows multiple independent Side question tabs', () => {
  const client = loadClientWithTurn({
    id: 'turn-multiple',
    question: 'q',
    answer: 'a',
    phase: 'completed',
  })
  assert.equal(client.tabType.id, '@acjmr0104/dsh-side-question')
  assert.equal(client.tabType.kind, 'side-question')
  assert.equal(client.tabType.multiple, true)
})
