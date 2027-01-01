# Deployment and troubleshooting

## CLI and network

The plugin uses the Antigravity CLI installed on the Pi host. It has been tested with version 1.6.6.
If `agy` is not on Pi's `PATH`, set `PI_ANTIGRAVITY_COMMAND` to the executable path. Do not include arguments.

Model discovery and new sessions use the same network policy, in this order:

1. **Deployment override:** if `PI_ANTIGRAVITY_PROXY` is set, the saved port is ignored and the field is read-only.
   Use `inherit` to inherit the environment, or `http://127.0.0.1:PORT` for a local HTTP proxy.
2. **Saved port:** enter a number from 1 to 65535. The proxy must accept HTTP proxy requests on IPv4 loopback
   on the Pi host. A SOCKS-only listener, remote host or proxy URL with credentials is not supported here.
3. **No saved port:** inherit the environment. This does not necessarily mean a direct connection.

An explicit port sets both uppercase and lowercase `HTTP_PROXY` and `HTTPS_PROXY` for the plugin's CLI
processes only. In both modes, the plugin merges `NO_PROXY` and `no_proxy` and adds `localhost`, `127.0.0.1`
and `::1` so the local Pi tool connection bypasses the proxy. The plugin does not edit system network settings.

## Model discovery

In **Settings → Antigravity**, compare **Native**, **Default token limit**, the model's **Override** and
**Effective**. An override replaces the default, but cannot exceed the native window. For example, an
explicit 300000 on a model with a native 1048576 and a default of 262144 yields 300000. This is a budget
for Pi, not an increase in the CLI's capacity or the transport limit on an individual prompt.

If a window looks wrong, check those values before and after **Refresh models**. Refreshing does not
change your policy. Prior to 0.9.1, a missing first notification could appear as 200000 and a later one
could leave a model with its predecessor's size. The number alone does not prove who changed a setting.

An incomplete discovery can show a previously confirmed window for a still-listed model. Without one,
the provider omits that model rather than guessing. Check the CLI version, sign-in and network, then
refresh. If the CLI cannot report a size even after switching from a different capacity, increasing a
policy limit will not fix discovery. A fresh install or an upgrade from 0.9.0 has no saved measurements.

## Native tool selection

The managed agent starts in a temporary directory, not the Pi project. Its native tools are separate from
Pi's tools. This directory is not a security boundary. In particular, a command can have side effects beyond
what its name suggests. Only enable native tools for a provider whose users and workloads you trust.

| Setting | CLI identifier | Scope |
| --- | --- | --- |
| Search the web | `search_web` | Sends queries to the CLI's search service. |
| Read files | `read_file` | Reads files accessible to the CLI. |
| Edit files | `edit_file` | Changes existing files. |
| Write files | `write_file` | Can create, overwrite or append to files. |
| Run commands | `run_command` | Exposes shell commands without changing the CLI's command approval policy. |
| Manage background tasks | `manage_task` | Can inspect, signal or stop CLI tasks, not Pi tasks. |

These identifiers were checked with CLI 1.6.7. Selecting a tool does not automatically add related tools.
If a CLI version rejects a tool name, deselect it and start a new session. The provider does not fall back
to the CLI's default tool set.

## Conversation recovery

Antigravity CLI 1.6.7 was observed dropping text near 192,000 UTF-8 bytes in one ACP prompt. The provider
allows 190,000 bytes including an allowance for block separators, leaving room for CLI wrapping. This is a
conservative transport check, not a token estimate. It applies to new input and replay, not the full size
of a resumed conversation, the image payloads, or MCP tool results. Raising the model window cannot fix it.

If the provider stops before sending, shorten a large message. For a large history, compact it in Pi if
possible or use another provider to summarize it, then continue with that summary. Do not resend the same
oversized history. Compaction itself can hit the same input limit; if so, use a provider approved for
that conversation or start a fresh conversation with a short hand-written summary.

A failure before sending a prompt (for example, an unavailable thinking level) need not destroy a
matching idle checkpoint. Fix the selection and check which inputs Pi retained before continuing.
If a tool handoff fails, a tool may already have completed even though the CLI never received its result
or your follow-up. Verify the effect first. The provider does not automatically rerun the tool or mark
that handoff as a successful answer.

Saving only a context limit no longer invalidates a checkpoint written by 0.9.2 or later. A checkpoint
from 0.9.0–0.9.1 still requires the same settings revision on first resume, as does a rollback to either
version. An upgrade cannot restore a consumed or missing checkpoint.

The worker writes private, single-use resume metadata under `~/.cache/pi/edgardo.antigravity/v1/` on the
machine running Pi. Keep this directory private to the account (0700, files 0600 on Unix). No message text,
images, credentials or raw settings are stored there. Removing the cache while workers are stopped disables
recovery of those checkpoints; it does not delete Pi history or the CLI's own sessions. A partial answer,
unconfirmed stop, pending tool or native tool access prevents recovery from cancellation.

## Upgrading

- Upgrading from 0.6 preserves the saved settings and starts with an empty native tool list.
- Wait for active turns to finish. The plugin retains the `edgardo.antigravity` identity. Do not install it
  alongside the upstream plugin.
- Check all workspaces, including archives, for standalone Antigravity conversations and saved conversation
  records. If any remain, keep the old installation until you have preserved the data you need. The provider
  does not display, convert or delete those records.
- On first use without saved settings, the server imports the 0.5 files `~/.config/pi/edgardo.antigravity.json`
  and `~/.config/pi/edgardo.antigravity.proxy`. Missing files use defaults. If an import fails, no partial
  policy takes effect. Correct the files and reload, or have a Pi owner explicitly save replacement settings.
- After a successful import or save, use Pi Settings. The old files remain available for rollback but are no
  longer read or updated. Reverting to the older plugin does not carry over subsequent settings changes.

### Provider identity: moving the source vs. changing the ID

**Keep `edgardo.antigravity` as the sole active plugin on Pi Roam 1.12.0.** Moving its source directory
does not change the provider. Renaming the plugin to `edic.antigravity` changes the Kind from
`edgardo.antigravity.provider` to `edic.antigravity.provider`. Pi derives a keyed Thing UUID from the Pi,
the full Kind name and the key (`antigravity`). A model choice names that UUID, not the display name,
the provider type (`antigravity`) or the API (`antigravity-acp`). A new provider can pass every fresh
install check while existing users lose their chosen model or previously excluded agents gain access.

The **plugin maintainer** must recheck this exception on a host upgrade or before an identity change.
Pi 1.12's public v1 APIs do not give this plugin an exhaustive migration path. A workspace archive
denies holds throughout its subtree; a move preview counts live references, not all stored choices.
Restoring an archive can resume work. Do not restore it just to scan it. See the host's `docs/data.md`
(names), `docs/things.md` (archive and removal) and `plugins/sessions/references.ts`.

Run `npm test --workspaces=false` here to reproduce these cases without a live account:

- `test/provider-identity.test.ts` switches one test Pi between server registrations. A person
  denied access to the original Thing can read the new dashboard. The original denial and policy
  return on rollback. This tests a specific Share rule, not all grants or invitations.
- `test/session-identity.test.ts` uses Pi's fake providers. When the original leaves scope, a second
  provider offering the same model does not repair the project default or the saved choices in a
  restored session. Changing the main choice does not update the subagent.
- `test/provider.test.ts` copies a checkpoint to a different cache path. The worker replays rather
  than resuming from the copy. Returning to the original path with unchanged history can still resume.

Retire the exception only after a supported identity mapping or a complete, authorized rebind **and its
rollback** pass in an isolated Pi with synthetic old data. The following are release gates, not a live
migration command:

1. Account for defaults at each scope (including locked file choices by UUID or Kind/key), session
   defaults, every conversation, active and archived subagents, archived workspaces, and external
   callers. Preserve model ID, thinking, explicit choices, inheritance and unrelated providers. A
   main conversation write also changes the session default; clearing a subagent's choice can copy
   that default. Compare stored choices, not just the model shown by the picker. Never rewrite history.
2. With the Pi owner, preserve provider policy and prompt-cache settings separately. Check revisions
   on both sides; neither old configuration files nor deployment overrides represent the saved policy.
   Do not copy CLI credentials. Compare Share grants, extra ticks, denials, invitations, inherited
   access and visibility switches **before** serving the replacement. Test an allowed and an excluded
   caller. A new global provider may grant agents use at Viewer. Don't enable it first and fix access later.
3. Drain calls and stop the old source before starting the replacement. Never run both or delete the old
   Thing. Keep resume files separate by identity; do not copy or replay single-use pointers. Test cold
   start, including an oversized replay, and verify an existing session, a subagent and a new session
   after reload. Stop if any reference, authorization or usable history cannot be preserved.
4. Rehearse reversal with writes fenced: stop the replacement, restore the original registration and
   reverse only the recorded changes. Recheck the original UUID, choices, grants and settings. Without
   a complete inventory and a reversible write path, stay on the original identity. Do not edit Pi's
   database. At the end of the rollback window, the operator must verify no remaining consumers before
   retiring the unused source and its private resume files with workers stopped. Keep shared CLI sign-in,
   unrelated caches and historical records intact.

## If something looks wrong

| Symptom | What to check |
| --- | --- |
| Empty or outdated model list | Check `agy login` on the Pi host and the effective proxy, then refresh. A failed refresh can leave the last successful list visible. |
| Proxy field is locked | Check the deployment override and the displayed effective value. An invalid override blocks new launches rather than falling back to another network. |
| Settings are read-only | Open the provider at Pi scope as a Pi owner. Pi's built-in model refresh uses the provider's separate manage permission. |
| A save conflicts | Reload the saved settings, review the other changes and reapply your edits. |
| A session still uses the previous proxy | Start a new Pi session. Waiting for an idle process to exit does not change its session's policy. |
| The CLI cannot verify the managed agent | Check CLI compatibility. The provider will not retry a user prompt with the default agent. |
