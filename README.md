# dsh-plugin

ACJMR0104's DeepSeek Harness plugins.

**English** | [简体中文](README.zh-CN.md)

## Plugins

| Package | Description | Status |
|---|---|---|
| [`@acjmr0104/dsh-session-tools`](packages/session-tools) | Adds a permanent **Delete** action below Archive / Unarchive in the Session row menu, with a confirmation dialog. | Works on DSH 0.3.x |
| [`@acjmr0104/dsh-side-question`](packages/side-question) | Adds a **Side question** tab to the right Sidebar: one tool-free, single-turn Markdown answer from the current session context, without interrupting the main task or writing session history. | Works on DSH 0.3.x |

## Install

### Session tools

```sh
dsh plugin --profile web add @acjmr0104/dsh-session-tools
```

Then enable **Session tools** in **Plugins**, and refresh the page.

Desktop users: open **Plugins → Add plugin** and paste
`@acjmr0104/dsh-session-tools`, then enable it.

> `web` in `--profile web` is the profile name. The desktop app usually uses
> `desktop`; replace it with your profile.

### Side question

The commands above install `session-tools`. The side-question package is
installed separately:

```sh
dsh plugin --profile web add @acjmr0104/dsh-side-question
```

Then enable **Side question** in **Plugins**, and refresh the page.

Desktop: **Plugins → Add plugin** → paste `@acjmr0104/dsh-side-question`.

Open the right Sidebar, use its add/guide control, and choose **Side question**.

## Repository layout

```text
dsh-plugin/
├── packages/
│   ├── session-tools/    # @acjmr0104/dsh-session-tools
│   └── side-question/    # @acjmr0104/dsh-side-question
├── package.json          # private monorepo root
└── pnpm-workspace.yaml
```

## Development

```sh
# No dependencies are needed for the plugins themselves.
node --test packages/*/test/*.test.mjs

# Check the packages that npm would publish.
cd packages/session-tools
npm pack --dry-run

cd ../side-question
npm pack --dry-run
```

## Security

`session-tools` permanently deletes local Session data after an explicit
confirmation. Its Host route is owner-only and validates the Session id, the
JSONL backend, and the session-directory layout before removing anything.
Read the package README before enabling it.

`side-question` sends the current session's derived history and the question
to the session's model provider through an owner-only Host route. It passes no
tools, never appends to the session log, and keeps the thread only in the
browser tab's memory. Read the package README before enabling it.

## License

MIT
