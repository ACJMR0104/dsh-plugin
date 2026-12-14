import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { deleteSession } from '../index.js'

const ID = 'session-test-0001'

/** Create a temporary DSH home with one JSONL Session and its cache rows. */
async function fixture(id = ID) {
  const home = await mkdtemp(join(tmpdir(), 'dsh-session-tools-'))
  const project = join(home, 'sessions', '--D-test--')
  const sessionDir = join(project, id)
  await mkdir(sessionDir, { recursive: true })
  await writeFile(join(sessionDir, 'session.v4.jsonl'), '{"type":"header"}\n')
  const cacheDir = join(home, 'storages', 'session_projcache', 'sessions')
  await mkdir(cacheDir, { recursive: true })
  await writeFile(join(cacheDir, `${id}.json`), '{}')
  await writeFile(join(cacheDir, `${id}.json.bak.123`), '{}')
  process.env.DSH_HOME = home
  return { home, project, sessionDir, cacheDir }
}

/** A Host context double recording the cleanup calls the deletion makes. */
function context({ id = ID, sessionDir, liveAgent, status, locationKind = 'jsonl', cache = true, workspace = true } = {}) {
  const calls = []
  const workspaceEntity = {
    id: 'ws-1',
    sessionIds: [id],
    async detachSession(sessionId) { calls.push(['detach', sessionId]) },
  }
  return {
    calls,
    workspaceRegistry: {
      archivedSessionIds: cache ? [id] : [],
      pinnedSessionIds: cache ? [id] : [],
      list: () => workspace ? [workspaceEntity] : [],
      async unarchiveSession(sessionId) { calls.push(['unarchive', sessionId]) },
      async unpinSession(sessionId) { calls.push(['unpin', sessionId]) },
    },
    sessionPersistence: {
      async stat(sessionId) {
        if (status === 'missing') return undefined
        return { header: { id: sessionId }, location: { kind: locationKind, path: join(sessionDir, 'session.v4.jsonl') } }
      },
    },
    get(name) {
      if (name === 'agents' && liveAgent !== undefined) return { get: () => liveAgent }
      return undefined
    },
    emit(event, sessionId) { calls.push(['emit', event, sessionId]) },
    logger: { warn() {} },
  }
}

test('deletes the JSONL directory, cache rows, and registry records', async () => {
  const { home, sessionDir, cacheDir } = await fixture()
  const ctx = context({ sessionDir })
  try {
    const result = await deleteSession(ctx, ID)
    assert.equal(result.removedFiles, true)
    assert.equal(result.live, false)
    assert.equal(result.archived, true)
    await assert.rejects(stat(sessionDir), /ENOENT/)
    await assert.rejects(stat(join(cacheDir, `${ID}.json`)), /ENOENT/)
    await assert.rejects(stat(join(cacheDir, `${ID}.json.bak.123`)), /ENOENT/)
    assert.deepEqual(ctx.calls, [
      ['detach', ID],
      ['unarchive', ID],
      ['unpin', ID],
      ['emit', 'api-session/removed', ID],
    ])
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('stops a running Agent before deleting', async () => {
  const { home, sessionDir } = await fixture()
  const agent = {
    status: 'running',
    cancel(cause) {
      assert.equal(cause.kind, 'user')
      this.status = 'idle'
    },
    async whenIdle() {},
  }
  const ctx = context({ sessionDir, liveAgent: agent })
  try {
    const result = await deleteSession(ctx, ID)
    assert.equal(result.live, true)
    assert.equal(agent.status, 'idle')
    await assert.rejects(stat(sessionDir), /ENOENT/)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('refuses to delete while the Agent is still running', async () => {
  const { home, sessionDir } = await fixture()
  const agent = {
    status: 'running',
    cancel() {},
    async whenIdle() {},
  }
  const ctx = context({ sessionDir, liveAgent: agent })
  try {
    await assert.rejects(
      deleteSession(ctx, ID),
      error => error.code === 'session/running',
    )
    assert.ok((await stat(sessionDir)).isDirectory())
    assert.equal(ctx.calls.some(([kind]) => kind === 'emit'), false)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('rejects an unknown Session without touching anything', async () => {
  const { home } = await fixture()
  const ctx = context({ sessionDir: join(home, 'sessions', '--D-test--', 'missing'), status: 'missing', cache: false, workspace: false })
  try {
    await assert.rejects(
      deleteSession(ctx, 'session-missing'),
      error => error.code === 'session/not-found',
    )
    assert.equal(ctx.calls.length, 0)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('refuses a non-JSONL backend', async () => {
  const { home, sessionDir } = await fixture()
  const ctx = context({ sessionDir, locationKind: 'sqlite' })
  try {
    await assert.rejects(
      deleteSession(ctx, ID),
      error => error.code === 'session/unsupported',
    )
    assert.ok((await stat(sessionDir)).isDirectory())
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})

test('refuses an unsafe Session id', async () => {
  const ctx = context({ sessionDir: join(tmpdir(), 'unused') })
  await assert.rejects(
    deleteSession(ctx, '../outside'),
    error => error.code === 'session/invalid-id',
  )
})

test('refuses a directory that is not a Session directory', async () => {
  const { home, sessionDir } = await fixture()
  await rm(join(sessionDir, 'session.v4.jsonl'))
  await writeFile(join(sessionDir, 'other.txt'), 'x')
  const ctx = context({ sessionDir })
  try {
    await assert.rejects(
      deleteSession(ctx, ID),
      error => error.code === 'session/layout',
    )
    assert.ok((await stat(sessionDir)).isDirectory())
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
