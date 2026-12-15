# dsh-plugin

ACJMR0104 的 DeepSeek Harness 插件集合。

[English](README.md) | **简体中文**

## 插件

| 包 | 说明 | 状态 |
|---|---|---|
| [`@acjmr0104/dsh-session-tools`](packages/session-tools) | 在会话行菜单的 **归档 / 取消归档** 下方增加常驻的 **删除** 操作，带确认对话框。 | 适用于 DSH 0.3.x |
| [`@acjmr0104/dsh-side-question`](packages/side-question) | 在右侧边栏增加 **侧问** 入口：复用当前会话上下文做一次无工具、单轮回答，不打断主任务，也不写入会话历史。 | 适用于 DSH 0.3.x |

## 安装

### 从 npm 安装

```sh
dsh plugin --profile web add @acjmr0104/dsh-session-tools
```

然后在 **插件** 页面启用 **Session tools**，并刷新页面。

桌面版：打开 **插件 → 添加插件**，粘贴 `@acjmr0104/dsh-session-tools`，然后启用。

> `--profile web` 里的 `web` 是 profile 名称。桌面版通常是 `desktop`，请换成你实际使用的 profile。

### 从 GitHub 仓库安装（不需要 npm）

插件位于仓库子目录，所以 Git 安装需要同时固定 Release tag 和包目录：

```sh
dsh plugin --profile web add "git+https://github.com/ACJMR0104/dsh-plugin.git#session-tools-v0.1.1&path:/packages/session-tools"
```

也可以从 [Releases 页面](https://github.com/ACJMR0104/dsh-plugin/releases) 下载 `.tgz`。

桌面版同样在 **插件 → 添加插件** 中粘贴上面的 Git 地址或 `.tgz` 地址。

插件是纯 JavaScript，Git 安装不需要构建脚本，也不需要 `allowBuilds` 权限。

### 侧问

上面的命令安装的是 `session-tools`；侧问是单独的包：

```sh
dsh plugin --profile web add @acjmr0104/dsh-side-question
```

然后在 **插件** 页面启用 **侧问**，并刷新页面。

桌面版：**插件 → 添加插件** → 粘贴 `@acjmr0104/dsh-side-question`。

从 GitHub 安装（不需要 npm）：

```sh
dsh plugin --profile web add "git+https://github.com/ACJMR0104/dsh-plugin.git#side-question-v0.1.0&path:/packages/side-question"
```

打开右侧 Sidebar，点击添加/引导按钮，选择 **侧问** 即可使用。

## 仓库结构

```text
dsh-plugin/
├── packages/
│   ├── session-tools/    # @acjmr0104/dsh-session-tools
│   └── side-question/    # @acjmr0104/dsh-side-question
├── package.json          # 私有 monorepo 根
└── pnpm-workspace.yaml
```

## 开发

```sh
# 插件本身不需要安装任何依赖。
node --test packages/*/test/*.test.mjs

# 检查 npm 将发布的包内容。
cd packages/session-tools
npm pack --dry-run

cd ../side-question
npm pack --dry-run
```

## 安全说明

`session-tools` 会在明确确认后永久删除本地会话数据。它的 Host 路由仅限 owner 调用，并在删除前校验会话 id、JSONL 后端和会话目录结构。启用前请先阅读该包的 README。

`side-question` 会通过 owner-only 的 Host 路由把当前会话的派生历史和问题发送给当前会话所使用的模型供应商。它不传工具、不向会话日志追加任何事件，线程只保存在浏览器 tab 的内存中。启用前请先阅读该包的 README。

## 许可证

MIT
