# @acjmr0104/dsh-session-tools

Adds a permanent **Delete** action to every Session row's `…` menu, directly
below the built-in **Archive** / **Unarchive** action. The action asks for
confirmation, then removes the Session from DSH and from this computer.

## Requirements

- DeepSeek Harness `0.3.x` (the package declares `engines.dsh: ^0.3.0-rc.1`).
- A Web or Desktop profile. The Host needs `webServer`, `sessionPersistence`,
  and `workspaceRegistry`; the Client needs the workspace, context-menu, and
  layout plugins. Headless/SDK/ACP profiles do not mount this UI.
- The JSONL session-persistence backend. Other backends are refused instead of
  deleting a shared database file.

## Install

### npm

Not published to npm yet. Once it is:

```sh
dsh plugin --profile web add @acjmr0104/dsh-session-tools
```

Desktop: **Plugins → Add plugin** → paste `@acjmr0104/dsh-session-tools`.

Then enable **Session tools** in the Plugins page and refresh the page.

### GitHub (monorepo package)

Pin the release tag and name the package directory:

```sh
dsh plugin --profile web add "git+https://github.com/ACJMR0104/dsh-plugin.git#session-tools-v0.1.0&path:/packages/session-tools"
```

Or install a release tarball:

```sh
dsh plugin --profile web add "https://github.com/ACJMR0104/dsh-plugin/releases/download/session-tools-v0.1.0/acjmr0104-dsh-session-tools-0.1.0.tgz"
```

The package is plain JavaScript, so Git installs need neither a `prepare`
build nor a pnpm `allowBuilds` entry.

## What it does

- Archived Session: the menu shows **Delete archived session** under
  **Unarchive session**.
- Active Session: the menu shows **Delete session** under **Archive session**.
- Confirming removes:
  - the Session's JSONL log directory under `~/.dsh/sessions/<project>/<id>/`
    (or the configured session-persistence root),
  - its row in the projection cache under
    `~/.dsh/storages/session_projcache/sessions/`,
  - its workspace accounting, archive-set entry, and pin,
  - the row in every connected sidebar (through the same
    `api-session/removed` event the Host uses when a Session is disposed).
- A Session that is still running is asked to stop first; if it does not reach
  idle within 10 seconds the delete is refused and nothing is removed.

## Limitations

- Deletion is irreversible. Attachments are content-addressed and shared
  between Sessions, so they are intentionally left in place.
- A Session that is live in the running app can be removed from disk and from
  the UI, but its in-memory Agent is released only when the app restarts. The
  Client shows a corresponding notice after such a delete.
- Forked/subagent child Sessions have their own logs; deleting a parent does
  not delete its children.
- The action is owner-only. Non-owner peers do not see the HTTP route succeed.

## Uninstall

Disable or remove **Session tools** in **Plugins**, or:

```sh
dsh plugin --profile web remove @acjmr0104/dsh-session-tools
```

## Where it appears

`DeepSeek Harness → sidebar → any Session row → …`

## License

MIT
