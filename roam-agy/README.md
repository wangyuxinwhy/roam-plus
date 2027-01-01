# Antigravity

Use the models available to your Antigravity account in Pi Roam sessions and subagents.
Choose a model in Pi's usual picker and keep using Pi's history, tools and permissions.
The Antigravity CLI handles sign-in and inference. Your account's usage limits apply.

## Get started

1. Install the [Antigravity CLI](https://antigravity.google/docs/getting-started) on the machine running Pi.
   Make sure Pi can find `agy`, then run `agy login` there.
2. In Pi Roam, install the directory containing Antigravity's `plugin.json` as a local plugin.
   In RoamPlus, select `roam-agy/`, **not the monorepo root**. In the standalone Antigravity repository,
   select the repository root.
3. Open **Settings → Antigravity** at Pi scope. Check the model list, then select a model in a Pi session.

**Replacing an older plugin?** Do not install both copies side by side. This provider does not open or
migrate standalone Antigravity conversations, including archived ones. Check the
[upgrade guide](OPERATIONS.md#upgrading) before replacing an installation. Regular Pi sessions are separate.

## Settings

A Pi owner can change these settings. **Refresh models** checks which models the CLI offers without
sending a prompt. A successful refresh does not guarantee that a particular model will answer.
If discovery is incomplete, Pi can use the last confirmed native window for a model the CLI still lists.
A model without a confirmed window is omitted until discovery succeeds. [Troubleshooting](OPERATIONS.md#model-discovery).

| Setting | What to choose | When it takes effect |
| --- | --- | --- |
| Network | Leave the port blank to inherit the host environment, or enter a local HTTP proxy port. This only affects Antigravity processes started by the plugin. | Save, refresh the model list and start a new session. |
| Context | Set a default token limit, or leave it blank for native capacity. A per-model limit replaces the default. Clear it to inherit the default. Pi caps the result at native capacity. | The next time Pi looks up the model. No refresh required. |
| Native Antigravity tools | Enable only the built-in tools you want. All are off by default. This does not change the tools you configure in Pi. | New provider sessions, including subagents. |
| Runtime | Adjust the terminal sandbox, telemetry, idle time and how long to wait for tool results. A longer-running tool can continue after the wait interval. | New sessions. Resuming a session keeps its previous settings. |

Context limits guide Pi's use of history. They do not change the model's capacity or interrupt a running turn.
The CLI's terminal sandbox does not restrict Pi tools. The CLI may also initialize other locally configured MCP servers.

### Conversation history

Pi decides which messages to keep or summarize. When possible the provider resumes the CLI session and
sends only new messages, even after an idle worker exits or a clean stop. Resuming does not restart the
cancelled task. Changing just the context limit preserves new checkpoints across worker restarts.
A local cache holds session identifiers and verification metadata, not a copy of the chat.

If Pi's history has changed, the provider may need to send that history again. The CLI can silently discard
the end of a large input, including your newest instruction. The provider therefore stops **before sending**
if a single prompt exceeds its [safe text budget](OPERATIONS.md#conversation-recovery). This is separate
from the model's context window. It does not cap tool replies: Antigravity may show the model a preview
of a long result and save the full output in a local file. Reading it requires a tool with access.

Change models or thinking levels **between** turns. If you switch while the CLI is waiting for Pi tool
results, the provider stops rather than giving the old model new instructions under the new model's name.
If a tool result wasn't collected, check what the tool already did before continuing. Don't rerun it blindly.

### Native tools

Under **Native Antigravity tools**, a Pi owner can independently select web search, file reading, editing,
writing, command execution and background task management. Save and start a new session. Leave all switches
off if you want to use only Pi tools, including any search service already configured in Pi.

**This is a provider-wide choice.** Native operations may run outside Pi's tool approvals and task history.
The plugin does not automatically approve actions that need additional permission. A tool being visible
therefore does not guarantee every action will succeed. Turning it off does not revoke an existing session's
access; end that session if you need to stop it.

See [deployment and troubleshooting](OPERATIONS.md) for managed settings, upgrades and connection problems,
or [architecture](ARCHITECTURE.md) for how Pi and Antigravity share responsibility.

## Inspired by

**Inspired by and derived from [Edgardo Yoliani's Antigravity plugin](https://github.com/Yoliani/pi-roam-stack/tree/4b94cf662e390f33c0e958b3e97b8acba5768ce9/plugins/pi-roam-antigravity)**
in [Yoliani/pi-roam-stack](https://github.com/Yoliani/pi-roam-stack). This independent fork adapts its ACP transport,
MCP bridge, session and transcript handling, provider registration and tests. It retains the
[original MIT license and copyright notice](LICENSE). The approach to holding tool calls open was inspired by
[Rahul Arya's pi-antigravity](https://github.com/Rahularya01/pi-antigravity).

This plugin is independent of Google. Review [Antigravity's terms](https://antigravity.google/terms/) before use.
