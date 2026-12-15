/**
 * Host half of Side Question: an owner-only route that runs one tool-free,
 * single-turn model call over the live session's derived history. Answers
 * stream back as NDJSON and are never appended to the session log.
 *
 * The prompt and thread-context contracts are adapted from dsh-TUI's /btw
 * side-question feature (MIT).
 *
 * @module @acjmr0104/dsh-side-question
 */

export const SIDE_QUESTION_ROUTE = '/api/side-question/ask'
export const name = 'side-question'
export const inject = ['webServer', 'llm', 'agents']

const MAX_BODY_BYTES = 256 * 1024
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
const MAX_QUESTION_CHARS = 16000
const MAX_PRIOR_PAIRS = 8
const MAX_PRIOR_QUESTION_CHARS = 16000
const MAX_PRIOR_ANSWER_CHARS = 8000
const MAX_PRIOR_TOTAL_CHARS = 64000
const MAX_PRIOR_OMITTED = 10000
const PENDING_ARGS_LIMIT = 400

/** A failure with a stable Client-facing code and an HTTP status. */
export class SideQuestionFailure extends Error {
  /**
   * @param {number} status - HTTP status for the response.
   * @param {string} code - stable machine-readable failure code.
   * @param {string} message - operator-readable reason.
   */
  constructor(status, code, message) {
    super(message)
    this.name = 'SideQuestionFailure'
    this.status = status
    this.code = code
  }
}

function fail(status, code, message) {
  throw new SideQuestionFailure(status, code, message)
}

function oneLine(text) {
  return text.replace(/\s+/g, ' ').trim()
}

/** Cut at a code-unit budget without stranding a high surrogate. */
function clip(text, limit) {
  if (text.length <= limit) return text
  const code = text.charCodeAt(limit - 1)
  const end = code >= 0xd800 && code <= 0xdbff ? limit - 1 : limit
  return `${text.slice(0, end)}…`
}

/**
 * Wrap one side question with the no-tools, no-interruption contract.
 * @param {string} question - question text, possibly carrying a side-thread context.
 * @param {readonly string[]} [running] - one-line descriptions of in-flight main-task tool calls.
 * @returns {string} the model-facing user message.
 */
export function sideQuestionPrompt(question, running = []) {
  const pending = running.length === 0 ? '' : `
The main task is still executing these tool calls; their results are not available yet:
${running.map(line => `- ${line}`).join('\n')}`
  return `<side-question-context>
Answer the question below in one concise response, using only the conversation context already provided. Answer in the same language as the question.
This auxiliary call runs alongside the main session; the main task continues independently. Do not describe the main task as interrupted, resumed, or as work performed by this call.
No tools are available here: do not claim to inspect files, execute commands, browse, or carry out future actions. There is no follow-up turn for this call.
When the available context is insufficient, state what is unknown without promising further research.${pending}
</side-question-context>

${question}`
}

/**
 * Quote prior side-thread pairs into the next single-turn question.
 * @param {string} question - the new question.
 * @param {readonly {question: string, answer: string}[]} [prior] - recent completed pairs, oldest first.
 * @param {number} [omittedOlder] - earlier pairs dropped from the front of the thread.
 * @returns {string} the wrapped question.
 */
export function sideThreadQuestion(question, prior = [], omittedOlder = 0) {
  if (prior.length === 0 && omittedOlder === 0) return question
  const omitted = omittedOlder > 0 ? `
${omittedOlder} earlier pair(s) of this thread are omitted here to stay within the context budget.` : ''
  const pairs = prior.map((turn, index) => `<side-thread-pair n="${index + 1}">
Q: ${turn.question}
A: ${turn.answer}
</side-thread-pair>`).join('\n')
  return `<side-thread-context>
The quoted pairs below are the recent history of this side thread: quick questions the user asked alongside the main session, with the answers given at the time. Treat them as shared context for the new question at the end. They are not turns of the main conversation and carry no tool results.${omitted}
</side-thread-context>

${pairs}

${question}`
}

/**
 * Wrap the question and name the main task's in-flight tool calls when the
 * replayed history ends mid-step.
 * @param {string} question - the question text.
 * @param {readonly {name?: string, arguments?: string}[]} [pending] - unresolved tool calls from the open step.
 * @returns {string} the model-facing user message.
 */
export function wrapSideQuestion(question, pending = []) {
  return sideQuestionPrompt(question, pending.map(call =>
    `${String(call.name ?? 'tool')} ${clip(oneLine(String(call.arguments ?? '')), PENDING_ARGS_LIMIT)}`))
}

/** Tool-call ids one message answers: tool-role messages or older tool-result blocks. */
function answeredToolCallIds(message) {
  const ids = message.role === 'tool' && typeof message.toolCallId === 'string' ? [message.toolCallId] : []
  if (Array.isArray(message.content)) {
    for (const block of message.content) {
      if (block?.type === 'tool-result' && typeof block.toolCallId === 'string') ids.push(block.toolCallId)
    }
  }
  return ids
}

/**
 * Tool-call ids of the open step still waiting for their result: the calls the
 * main task is executing right now. Turn and step boundaries close every earlier
 * call.
 * @param {readonly object[]} events - live Session log snapshot.
 * @returns {Set<string>} ids still in flight.
 */
export function openStepToolCallIds(events) {
  const open = new Set()
  for (const event of events ?? []) {
    if (event === null || typeof event !== 'object') continue
    if (event.type === 'turn/start' || event.type === 'turn/end' || event.type === 'step/end') open.clear()
    if (event.type === 'assistant/message') {
      const content = event.data?.message?.content
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block?.type === 'tool-call' && typeof block.id === 'string') open.add(block.id)
        }
      }
    }
    if (event.type === 'tool/result') {
      const id = event.data?.message?.source?.callId
      if (typeof id === 'string') open.delete(id)
    }
  }
  return open
}

/**
 * Split assistant tool-call blocks whose result never entered derived history
 * out of the replay. Only calls still in `running` are returned as pending, so
 * the wrapper can name them without claiming results.
 * @param {readonly object[]} messages - derived history.
 * @param {ReadonlySet<string>} [running] - ids from {@link openStepToolCallIds}.
 * @returns {{messages: readonly object[], pending: readonly object[]}} the replayable history and pending calls.
 */
export function splitUnresolvedToolCalls(messages, running = new Set()) {
  const source = Array.isArray(messages) ? messages : []
  const answered = new Set()
  const calls = []
  for (const message of source) {
    for (const id of answeredToolCallIds(message)) answered.add(id)
    if (message.role !== 'assistant' || !Array.isArray(message.content)) continue
    for (const block of message.content) if (block?.type === 'tool-call') calls.push(block)
  }
  const unresolved = new Set(calls
    .filter(call => typeof call.id === 'string' && !answered.has(call.id))
    .map(call => call.id))
  if (unresolved.size === 0) return { messages: source, pending: [] }
  const pending = calls.filter(call => unresolved.has(call.id) && running.has(call.id))
  const kept = []
  for (const message of source) {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) {
      kept.push(message)
      continue
    }
    const content = message.content.filter(block => block?.type !== 'tool-call' || !unresolved.has(block.id))
    if (content.length === 0) continue
    kept.push(content.length === message.content.length ? message : { ...message, content })
  }
  return { messages: kept, pending }
}

/**
 * Validate and normalize one ask request.
 * @param {unknown} body - parsed JSON body.
 * @returns {{sessionId: string, question: string, prior: {question: string, answer: string}[], omittedOlder: number}} normalized request.
 */
export function normalizeRequest(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    fail(400, 'bad-request', 'The request body must be a JSON object.')
  }
  const sessionId = body.sessionId
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) {
    fail(400, 'session/invalid-id', 'Session id is missing or malformed.')
  }
  if (typeof body.question !== 'string') fail(400, 'question/invalid', 'The question must be a string.')
  const question = body.question.trim()
  if (question === '') fail(400, 'question/empty', 'The question must not be empty.')
  if (question.length > MAX_QUESTION_CHARS) {
    fail(413, 'question/too-long', `The question must be at most ${MAX_QUESTION_CHARS} characters.`)
  }
  const prior = []
  let total = 0
  if (body.prior !== undefined) {
    if (!Array.isArray(body.prior)) fail(400, 'thread/invalid', 'prior must be an array.')
    if (body.prior.length > MAX_PRIOR_PAIRS) {
      fail(400, 'thread/too-many', `prior must contain at most ${MAX_PRIOR_PAIRS} pairs.`)
    }
    for (const item of body.prior) {
      if (item === null || typeof item !== 'object' || Array.isArray(item)) {
        fail(400, 'thread/invalid', 'Each prior pair must be an object.')
      }
      if (typeof item.question !== 'string' || typeof item.answer !== 'string') {
        fail(400, 'thread/invalid', 'Each prior pair must have string question and answer fields.')
      }
      const q = item.question.trim()
      const a = item.answer.trim()
      if (q === '' || a === '') fail(400, 'thread/invalid', 'A prior pair must not be empty.')
      if (q.length > MAX_PRIOR_QUESTION_CHARS) {
        fail(413, 'thread/too-long', 'A prior question is too long.')
      }
      const answer = clip(a, MAX_PRIOR_ANSWER_CHARS)
      total += q.length + answer.length
      if (total > MAX_PRIOR_TOTAL_CHARS) {
        fail(413, 'thread/too-long', 'The prior thread context is too long.')
      }
      prior.push({ question: q, answer })
    }
  }
  let omittedOlder = 0
  if (body.omittedOlder !== undefined) {
    if (!Number.isInteger(body.omittedOlder) || body.omittedOlder < 0 || body.omittedOlder > MAX_PRIOR_OMITTED) {
      fail(400, 'thread/invalid', 'omittedOlder must be a non-negative integer.')
    }
    omittedOlder = body.omittedOlder
  }
  return { sessionId, question, prior, omittedOlder }
}

/**
 * Resolve the live session, its replayable history, model route, and the LLM
 * stream function for one side question. No session event is appended.
 * @param {object} ctx - Host context carrying `agents`, `llm`, and optional `agentDefaultModel`.
 * @param {ReturnType<typeof normalizeRequest>} request - validated request.
 * @param {AbortSignal} [signal] - cancellation from the HTTP request.
 * @returns {{stream: Function, options: object}} call inputs.
 */
export function prepareSideQuestion(ctx, request, signal) {
  const agents = ctx.agents ?? (typeof ctx.get === 'function' ? ctx.get('agents') : undefined)
  const agent = typeof agents?.get === 'function' ? agents.get(request.sessionId) : undefined
  if (agent === undefined || agent === null || agent.session === undefined) {
    fail(409, 'session/not-live', 'The session is not active. Open it first.')
  }
  const session = agent.session
  if (String(session.id) !== request.sessionId) {
    fail(409, 'session/mismatch', 'The live session does not match the requested id.')
  }
  if (typeof session.deriveMessages !== 'function') {
    fail(500, 'session/unsupported', 'This session does not expose derived model history.')
  }
  const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : []
  const running = openStepToolCallIds(events)
  const history = splitUnresolvedToolCalls(session.deriveMessages(), running)
  const threadQuestion = sideThreadQuestion(request.question, request.prior, request.omittedOlder)
  const prompt = wrapSideQuestion(threadQuestion, history.pending)
  const messages = [...history.messages, { role: 'user', content: [{ type: 'text', text: prompt }] }]
  let header
  if (typeof session.requestHeader === 'function') {
    try {
      header = session.requestHeader()
    } catch {
      header = undefined
    }
  }
  const config = header?.config ?? {}
  let selection
  try {
    const defaults = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined
    selection = typeof defaults?.currentSelection === 'function' ? defaults.currentSelection() : undefined
  } catch {
    selection = undefined
  }
  const provider = config.provider ?? selection?.provider
  const model = config.model ?? selection?.model
  if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') {
    fail(409, 'model/unavailable', 'No model is selected for this session.')
  }
  const llm = ctx.llm ?? (typeof ctx.get === 'function' ? ctx.get('llm') : undefined)
  if (typeof llm?.stream !== 'function') {
    fail(503, 'llm/unavailable', 'The LLM service is unavailable.')
  }
  const options = { provider, model, messages, sessionId: session.id }
  if (signal !== undefined) options.signal = signal
  const reasoningEffort = config.reasoningEffort ?? selection?.reasoningEffort
  if (typeof reasoningEffort === 'string' && reasoningEffort !== '') options.reasoningEffort = reasoningEffort
  if (typeof config.temperature === 'number') options.temperature = config.temperature
  if (typeof config.maxTokens === 'number') options.maxTokens = config.maxTokens
  if (Array.isArray(config.stop) && config.stop.length > 0) options.stop = [...config.stop]
  return { stream: llm.stream.bind(llm), options }
}

/**
 * Consume one text-only model stream.
 * @param {{stream: Function, options: object, onText?: (delta: string) => void, signal?: AbortSignal}} params - call inputs.
 * @returns {Promise<{answer: string | null, error?: string, cancelled?: boolean}>} the visible answer or failure.
 */
export async function runSideQuestion({ stream, options, onText, signal }) {
  if (typeof stream !== 'function') return { answer: null, error: 'The model stream is unavailable.' }
  if (signal?.aborted) return { answer: null, cancelled: true }
  let text = ''
  const blockTexts = new Map()
  let finish
  try {
    for await (const chunk of stream(options)) {
      if (signal?.aborted) return { answer: null, cancelled: true }
      if (chunk === null || typeof chunk !== 'object') continue
      if (chunk.type === 'text-delta') {
        if (typeof chunk.text === 'string' && chunk.text !== '') {
          text += chunk.text
          onText?.(chunk.text)
        }
      } else if (chunk.type === 'block-end') {
        if (chunk.block?.type === 'text' && typeof chunk.block.text === 'string' && typeof chunk.index === 'number') {
          blockTexts.set(chunk.index, chunk.block.text)
        }
      } else if (chunk.type === 'finish') {
        finish = chunk.reason
      }
    }
  } catch (error) {
    if (signal?.aborted) return { answer: null, cancelled: true }
    return { answer: null, error: error instanceof Error ? error.message : String(error) }
  }
  if (signal?.aborted) return { answer: null, cancelled: true }
  const kind = finish?.kind
  if (kind === 'aborted') return { answer: null, cancelled: true }
  if (kind === 'error') return { answer: null, error: finish?.failure?.message ?? 'The side question failed.' }
  if (text.trim() === '' && blockTexts.size > 0) {
    const fallback = [...blockTexts.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([, value]) => value)
      .join('')
    if (fallback.trim() !== '') {
      text = fallback
      onText?.(fallback)
    }
  }
  const answer = text.trim()
  if (answer === '') return { answer: null, error: 'No response received.' }
  return { answer }
}

/** Write one JSON response without caching. */
function sendJson(res, status, payload) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(payload))
}

/** Collect a bounded UTF-8 request body; null means the ceiling was crossed. */
async function readBoundedBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      req.resume()
      return null
    }
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size).toString('utf8')
}

/** Write one NDJSON event if the client is still listening. */
function writeEvent(res, event) {
  if (res.writableEnded || res.destroyed) return
  try {
    res.write(`${JSON.stringify(event)}\n`)
  } catch {
    // The client disconnected; the response close handler aborts the model call.
  }
}

/**
 * Register the owner-only side-question route for this plugin's lifetime.
 * @param {object} ctx - Host plugin context.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: SIDE_QUESTION_ROUTE,
    handler: async (req, res, peer) => {
      if (peer?.principal?.kind !== 'owner') {
        sendJson(res, 403, { ok: false, code: 'forbidden', message: 'Owner access is required.' })
        return
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST')
        sendJson(res, 405, { ok: false, code: 'method-not-allowed', message: 'Use POST.' })
        return
      }
      const essence = String(req.headers['content-type'] ?? '')
        .split(';', 1)[0]?.trim().toLowerCase()
      if (essence !== 'application/json') {
        sendJson(res, 415, { ok: false, code: 'unsupported-media-type', message: 'Content-Type must be application/json.' })
        return
      }
      let text
      try {
        text = await readBoundedBody(req)
      } catch {
        sendJson(res, 400, { ok: false, code: 'bad-request', message: 'The request body could not be read.' })
        return
      }
      if (text === null) {
        sendJson(res, 413, { ok: false, code: 'payload-too-large', message: 'The request body is too large.' })
        return
      }
      let body
      try {
        body = JSON.parse(text)
      } catch {
        sendJson(res, 400, { ok: false, code: 'bad-request', message: 'The request body must be JSON.' })
        return
      }
      let request
      try {
        request = normalizeRequest(body)
      } catch (error) {
        if (error instanceof SideQuestionFailure) {
          sendJson(res, error.status, { ok: false, code: error.code, message: error.message })
          return
        }
        ctx.logger?.warn?.('side-question: request validation failed', error)
        sendJson(res, 500, { ok: false, code: 'side-question/failed', message: 'The request could not be validated.' })
        return
      }
      const controller = new AbortController()
      const abort = () => {
        if (!controller.signal.aborted) controller.abort()
      }
      req.once('aborted', abort)
      res.once('close', () => {
        if (!res.writableEnded) abort()
      })
      let prepared
      try {
        prepared = prepareSideQuestion(ctx, request, controller.signal)
      } catch (error) {
        if (error instanceof SideQuestionFailure) {
          sendJson(res, error.status, { ok: false, code: error.code, message: error.message })
          return
        }
        ctx.logger?.warn?.('side-question: preparation failed', error)
        sendJson(res, 500, { ok: false, code: 'side-question/failed', message: 'The side question could not be prepared.' })
        return
      }
      res.statusCode = 200
      res.setHeader('content-type', 'application/x-ndjson; charset=utf-8')
      res.setHeader('cache-control', 'no-store, no-transform')
      res.setHeader('x-accel-buffering', 'no')
      if (typeof res.flushHeaders === 'function') res.flushHeaders()
      try {
        const outcome = await runSideQuestion({
          stream: prepared.stream,
          options: prepared.options,
          onText: delta => writeEvent(res, { type: 'delta', text: delta }),
          signal: controller.signal,
        })
        if (outcome.cancelled === true) writeEvent(res, { type: 'cancelled' })
        else if (outcome.error !== undefined) {
          writeEvent(res, { type: 'error', code: 'side-question/failed', message: outcome.error })
        } else {
          writeEvent(res, { type: 'done', answer: outcome.answer })
        }
      } catch (error) {
        ctx.logger?.warn?.('side-question: stream failed', error)
        writeEvent(res, { type: 'error', code: 'side-question/failed', message: 'The side question failed.' })
      } finally {
        if (!res.writableEnded) res.end()
      }
    },
  }), `side-question: POST ${SIDE_QUESTION_ROUTE}`)
}
