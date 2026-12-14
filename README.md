# dsh-plugin

ACJMR0104's DeepSeek Harness plugins.

## Plugins

| Package | Description | Status |
|---|---|---|
| [`@acjmr0104/dsh-session-tools`](packages/session-tools) | Adds a permanent **Delete** action below Archive / Unarchive in the Session row menu, with a confirmation dialog. | Works on DSH 0.3.x |

## Install

### From npm

```sh
dsh plugin --profile web add @acjmr0104/dsh-session-tools
```

Then enable **Session tools** in **Plugins**, and refresh the page.

Desktop users: open **Plugins → Add plugin** and paste
`@acjmr0104/dsh-session-tools`, then enable it.

### From this GitHub repository (no npm)

The plugin lives in a subdirectory, so a Git install pins both the commit and
the package directory:

```sh
dsh plugin --profile web add "git+https://github.com/ACJMR0104/dsh-plugin.git#<40-char-commit>&path:/packages/session-tools"
```

You can also download the `.tgz` from a GitHub Release and install it:

```sh
dsh plugin --profile web add "/absolute/path/to/acjmr0104-dsh-session-tools-0.1.0.tgz"
```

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
