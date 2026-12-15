# dsh-plugin

ACJMR0104's DeepSeek Harness plugins.

**English** | [简体中文](README.zh-CN.md)

## Plugins

| Package | Description | Status |
|---|---|---|
| [`@acjmr0104/dsh-session-tools`](packages/session-tools) | Adds a permanent **Delete** action below Archive / Unarchive in the Session row menu, with a confirmation dialog. | Works on DSH 0.3.x |
| [`@acjmr0104/dsh-side-question`](packages/side-question) | Adds a **Side question** tab to the right Sidebar: one tool-free, single-turn answer from the current session context, without interrupting the main task or writing session history. | Works on DSH 0.3.x |

## Install

### From npm

```sh
dsh plugin --profile web add @acjmr0104/dsh-session-tools
```

Then enable **Session tools** in **Plugins**, and refresh the page.

Desktop users: open **Plugins → Add plugin** and paste
`@acjmr0104/dsh-session-tools`, then enable it.

> `web` in `--profile web` is the profile name. The desktop app usually uses
> `desktop`; replace it with your profile.

### From this GitHub repository (no npm)

The plugin lives in a subdirectory, so a Git install pins both the release tag
and the package directory:

```sh
dsh plugin --profile web add "git+https://github.com/ACJMR0104/dsh-plugin.git#session-tools-v0.1.1&path:/packages/session-tools"
```

You can also download the `.tgz` from the
[Releases page](https://github.com/ACJMR0104/dsh-plugin/releases).

Desktop app: open **Plugins → Add plugin** and paste the same Git or tarball
URL.

The plugin is plain JavaScript, so a Git install needs no build script and no
`allowBuilds` permission.

### Side question

The commands above install `session-tools`. The side-question package is
installed separately:

```sh
dsh plugin --profile web add @acjmr0104/dsh-side-question
```

Then enable **Side question** in **Plugins**, and refresh the page.

Desktop: **Plugins → Add plugin** → paste `@acjmr0104/dsh-side-question`.

From this GitHub repository (no npm):

```sh
dsh plugin --profile web add "git+https://github.com/ACJMR0104/dsh-plugin.git#side-question-v0.1.0&path:/packages/side-question"
```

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
