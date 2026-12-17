# @acjmr0104/dsh-side-question

A **Side question** tab for the DeepSeek Harness right Sidebar. It reuses the
current session's context for one tool-free, single-turn model call, streams the
answer into an in-memory thread, and never interrupts the main task or appends to
the session log.

The prompt and thread contract are inspired by the `/btw` side question in
[ccch1mneyyy/dsh-TUI](https://github.com/ccch1mneyyy/dsh-TUI) (MIT).

## Requirements

- DeepSeek Harness `0.3.x` (the package declares `engines.dsh: ^0.3.0-rc.1`).
- A Desktop or Web profile with the right Sidebar (`sidebarRight` /
  `sidebarRightTabs`) and the `llm` and `agents` Host services.
- A live, open Session. Side questions do not create or resume Sessions.

## Install

From npm:

```sh
dsh plugin --profile web add @acjmr0104/dsh-side-question
```

Desktop: **Plugins → Add plugin** → paste `@acjmr0104/dsh-side-question`.

## Use

1. Open the right Sidebar.
2. Use the Sidebar's add/guide control and choose **Side question** (侧问).
3. Ask a question. `Enter` sends; `Shift+Enter` adds a newline.
4. Follow-ups quote recent completed pairs. **Stop** cancels the current answer;
   **New topic** clears the thread.
5. Use the right Sidebar's add control and choose **Side question** again to
   open another tab. Each Side question tab keeps its own thread.

The tab is one of the right Sidebar's tab types. Opening it adds a side-question
panel for the Session that owns the right Sidebar.

## What it does

- Replays the live Session's derived history, including its system prompt and
  current model route.
- Removes tool-call blocks whose results have not reached the derived history
  yet, so a side question can be asked while the main task is mid-step; those
  in-flight calls are named in the prompt as not yet available.
- Calls `llm.stream` without a `tools` field, with the current provider/model
  configuration, and streams text deltas back over an owner-only NDJSON route.
- Renders answers as Markdown, including headings, lists, tables, links, and
  code blocks, while the question itself stays plain text.
- Never appends a Session event. The answer is not in the Session history and is
  not included in the main Session's token accounting.
- Keeps a follow-up thread in the browser tab's memory. Each follow-up carries
  the last four completed pairs within 24,000 characters, with each prior answer
  clipped to 8,000 characters; older pairs are counted as omitted.
- Supports multiple independent Side question tabs in the same Session. Each
  tab owns its own thread, draft, and in-flight answer.
- Lets the main task keep running. The side call does not cancel, pause, or
  resume the main Agent.

## Limitations

- The thread lives in the browser tab's memory. Closing the tab, reloading the
  page, or restarting the app clears it. Nothing is saved in Local Storage.
- Only live Sessions are supported; an unloaded Session reports that it is not
  active. A completely blank Session may need a model selection or a first
  message before a side question can run.
- The current version has no "send to chat" action, no whole-answer copy button,
  and no dedicated menu or keyboard command; it is opened from the right
  Sidebar's guide. Rendered code blocks keep the shared Markdown copy control.
- The full derived history is sent to the model. Very long Sessions can hit the
  provider's context limit; use the main Session's compaction first.
- The side call is a separate model request and is billed by the provider even
  though it does not enter the main Session's token accounting.
- The call does not create a forked Session or adapt initiator-keyed
  compression proxies; it replays the derived history directly.
- The tab body is kept mounted while hidden so an in-flight answer can finish;
  closing the tab or unloading the plugin aborts its request.

## Security

The Host route is owner-only and validates the Session id, question size, and
thread-pair sizes before doing any work. It passes no tools, so the side call
cannot inspect files, run commands, browse, or modify anything. It never writes
to the Session log. The question and conversation context are still sent to the
model provider selected for the current Session, exactly as a normal model call
would be.

## Development

```sh
node --test test/*.test.mjs
npm pack --dry-run
```

## License

MIT
