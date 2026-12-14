# dsh-plugin

ACJMR0104's DeepSeek Harness plugins.

**English** | [简体中文](README.zh-CN.md)

## Plugins

| Package | Description | Status |
|---|---|---|
| [`@acjmr0104/dsh-session-tools`](packages/session-tools) | Adds a permanent **Delete** action below Archive / Unarchive in the Session row menu, with a confirmation dialog. | Works on DSH 0.3.x |

## Install

### From npm

Not published to npm yet. Once it is:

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
dsh plugin --profile web add "git+https://github.com/ACJMR0104/dsh-plugin.git#session-tools-v0.1.0&path:/packages/session-tools"
```

You can also install the release tarball directly:

```sh
dsh plugin --profile web add "https://github.com/ACJMR0104/dsh-plugin/releases/download/session-tools-v0.1.0/acjmr0104-dsh-session-tools-0.1.0.tgz"
```

Desktop app: open **Plugins → Add plugin** and paste the same Git or tarball
URL.

The plugin is plain JavaScript, so a Git install needs no build script and no
`allowBuilds` permission.

## Repository layout

```text
dsh-plugin/
├── packages/
│   └── session-tools/    # @acjmr0104/dsh-session-tools
├── package.json          # private monorepo root
└── pnpm-workspace.yaml
```

## Development

```sh
# No dependencies are needed for the plugins themselves.
node --test packages/session-tools/test/*.test.mjs

# Check the package that npm would publish.
cd packages/session-tools
npm pack --dry-run
```

## Security

`session-tools` permanently deletes local Session data after an explicit
confirmation. Its Host route is owner-only and validates the Session id, the
JSONL backend, and the session-directory layout before removing anything.
Read the package README before enabling it.

## License

MIT
