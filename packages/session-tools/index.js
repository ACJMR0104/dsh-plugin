/**
 * Host half of Session Tools: one owner-only HTTP route that permanently
 * deletes a Session's durable log, its projection-cache row, and the
 * workspace/archive/pin records that still point at it.
 *
 * The route is registered as an effect so uninstalling the bundle removes it.
 * The Client half owns the menu action and the confirmation dialog.
 *
 * @module @acjmr0104/dsh-session-tools
 */

import { readdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/** Owner-only POST endpoint called by the Client menu action. */
export const DELETE_ROUTE = '/api/session-tools/delete'
/** Bounded request body: the route accepts one short Session id. */
const MAX_BODY_BYTES = 16 * 1024
/** Session ids are opaque safe tokens; reject anything that could name a path. */
const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/
/** How long a running Session may take to stop before the delete is refused. */
const STOP_TIMEOUT_MS = 10_000

export const name = 'session-tools'
export const inject = ['webServer', 'sessionPersistence', 'workspaceRegistry']

/** A failure with a stable Client-facing code and an HTTP status. */
class DeleteFailure extends Error {
  /**
   * @param {number} status - HTTP status for the response.
   * @param {string} code - stable machine-readable failure code.
   * @param {string} message - operator-readable reason.
   */
  constructor(status, code, message) {
    super(message)
    this.name = 'DeleteFailure'
    this.status = status
    this.code = code
  }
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

/** Resolve the DSH home with the same precedence the harness uses. */
function dshHome() {
  const configured = process.env.DSH_HOME?.trim()
  return configured === undefined || configured === '' ? join(homedir(), '.dsh') : configured
}

/** Stop a running Agent and wait, bounded, for the driver to reach idle. */
async function stopRunningAgent(agent) {
  try {
    agent.cancel({ kind: 'user' })
  } catch {
    // Cancellation is best-effort; the pending activity still decides below.
  }
  let timer
  try {
    await Promise.race([
      Promise.resolve(agent.whenIdle()).catch(() => {}),
      new Promise((resolve) => { timer = setTimeout(resolve, STOP_TIMEOUT_MS) }),
    ])
  } finally {
    clearTimeout(timer)
  }
  return agent.status !== 'running'
}

/** Remove this Session's projection-cache files without failing the delete. */
async function removeProjectionCache(sessionId, warnings) {
  const directory = join(dshHome(), 'storages', 'session_projcache', 'sessions')
  const prefix = `${sessionId}.json`
  let names
  try {
    names = await readdir(directory)
  } catch {
    return
  }
  for (const entry of names) {
    if (entry !== prefix && !entry.startsWith(`${prefix}.bak.`)) continue
    try {
      await rm(join(directory, entry), { force: true })
    } catch (error) {
      warnings.push(`projection cache "${entry}" was not removed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

/**
 * Delete one Session and everything the harness stores for it.
 *
 * File deletion happens before registry cleanup: if the log cannot be removed
 * (for example a locked backend), the Session stays visible and recoverable.
 *
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context carrying the services.
 * @param {string} sessionId - requested Session id.
 * @returns {Promise<{live: boolean, removedFiles: boolean, warnings: string[]}>} outcome.
 */
export async function deleteSession(ctx, sessionId) {
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) {
    throw new DeleteFailure(400, 'session/invalid-id', 'Session id is missing or malformed.')
  }

  const registry = ctx.workspaceRegistry
  const agents = ctx.get('agents')
  const live = agents?.get(sessionId)
  let snapshot
  try {
    snapshot = await ctx.sessionPersistence.stat(sessionId)
  } catch (error) {
    throw new DeleteFailure(
      500,
      'session/stat-failed',
      `Could not inspect the Session log: ${error instanceof Error ? error.message : String(error)}`,
    )
  }

  const archived = registry.archivedSessionIds.includes(sessionId)
  const pinned = registry.pinnedSessionIds.includes(sessionId)
  const accounted = registry.list().some(workspace => workspace.sessionIds.includes(sessionId))
  if (snapshot === undefined && live === undefined && !archived && !pinned && !accounted) {
    throw new DeleteFailure(404, 'session/not-found', 'No Session, archive entry, or workspace account holds this id.')
  }

  if (live !== undefined && live.status === 'running') {
    if (!await stopRunningAgent(live)) {
      throw new DeleteFailure(409, 'session/running', 'The Session is still stopping. Try again in a moment.')
    }
  }

  let removedFiles = false
  const location = snapshot?.location
  if (location !== undefined) {
    if (location.kind !== 'jsonl') {
      throw new DeleteFailure(
        409,
        'session/unsupported',
        `This Session is stored by the "${String(location.kind)}" backend; only JSONL session directories can be deleted.`,
      )
    }
    const directory = dirname(location.path)
    let names
    try {
      names = await readdir(directory)
    } catch (error) {
      // A concurrent external cleanup may already have removed the directory.
      if (error?.code !== 'ENOENT') {
        throw new DeleteFailure(
          500,
          'session/locked',
          `Could not read the Session directory: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    }
    if (names !== undefined && !names.some(entry => entry.startsWith('session.'))) {
      throw new DeleteFailure(500, 'session/layout', 'The stored Session path does not look like a session directory.')
    }
    try {
      await rm(directory, { recursive: true, force: true })
      removedFiles = true
    } catch (error) {
      throw new DeleteFailure(
        409,
        'session/locked',
        `Could not delete the Session files: ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  const warnings = []
  for (const workspace of registry.list()) {
    if (!workspace.sessionIds.includes(sessionId)) continue
    try {
      await workspace.detachSession(sessionId)
    } catch (error) {
      warnings.push(`workspace account was not updated: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  try {
    await registry.unarchiveSession(sessionId)
  } catch (error) {
    warnings.push(`archive record was not removed: ${error instanceof Error ? error.message : String(error)}`)
  }
  try {
    await registry.unpinSession(sessionId)
  } catch (error) {
    warnings.push(`pin record was not removed: ${error instanceof Error ? error.message : String(error)}`)
  }

  await removeProjectionCache(sessionId, warnings)
  // Reconcile the SQLite query index in the background; it also self-heals on
  // its next listing, so a failure here never blocks the user's delete.
  const query = ctx.get('sessionQuery')
  if (query !== undefined) void Promise.resolve(query.listSessions()).catch(() => {})

  // Remove the row from every connected Client exactly as a disposed Session
  // does. This is what makes the sidebar update without a page reload.
  ctx.emit('api-session/removed', sessionId)

  for (const warning of warnings) {
    ctx.logger?.warn?.(`session-tools: ${warning}`)
  }
  return { live: live !== undefined, archived, removedFiles, warnings }
}

/**
 * Register the owner-only delete route for this plugin's lifetime.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host plugin context.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    auth: 'required',
    path: DELETE_ROUTE,
    handler: async (req, res, peer) => {
      if (peer?.principal.kind !== 'owner') {
        sendJson(res, 403, { ok: false, code: 'forbidden', message: 'Owner access is required.' })
        return
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST')
        sendJson(res, 405, { ok: false, code: 'method-not-allowed', message: 'Use POST.' })
        return
      }
      const essence = String(req.headers['content-type']).split(';', 1)[0]?.trim().toLowerCase()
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
      try {
        const outcome = await deleteSession(ctx, body?.sessionId)
        sendJson(res, 200, { ok: true, ...outcome })
      } catch (error) {
        if (error instanceof DeleteFailure) {
          sendJson(res, error.status, { ok: false, code: error.code, message: error.message })
          return
        }
        ctx.logger?.warn?.('session-tools: unexpected delete failure', error)
        sendJson(res, 500, {
          ok: false,
          code: 'session/delete-failed',
          message: error instanceof Error ? error.message : String(error),
        })
      }
    },
  }), `session-tools: POST ${DELETE_ROUTE}`)
}
