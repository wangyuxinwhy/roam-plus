# Roam Connect

Write a TypeScript program that watches a live Pi Roam document and wakes an agent when the text changes. Run it with Node, under its own identity, without building a plugin for each program.

**[Install the plugin](#install-in-pi-roam)** · [Use the client](#use-the-typescript-client) · [Examples](examples) · [Permissions](plugins/pi-roam-connect/docs/permissions.md)

## Install in Pi Roam

For **Pi Roam 1.12.0** and **Node.js 26.15.1+**. Local profiles are for a trusted, single-user machine. The plugin runs server code with access to your Pi. Review the source before installing.

**Local module and plugin: 0.3.0. Node client: 0.2.0.** Already installed? Follow [Upgrade and rollback](plugins/pi-roam-connect/docs/operations.md) first. For v0.1.0, [migrate the old identity separately](#upgrading-from-v010).

Use the absolute path to the **module root** (the directory containing the module’s `package.json` and `plugins/`) in a reviewed, versioned local release. Supply that path in **Plugins → Add plugin** or replace the example path below:

```sh
pi-roam plugin install /absolute/path/to/releases/roam-connect/0.3.0-COMMIT
```

The RoamPlus root does not install Roam Connect. Do not overwrite the standalone checkout or install two sources for `edic.roam.connect`. Check **Settings → Agent tools** and run `return await api("edic__roam__connect__tools")` in Code Mode. In a session with Work on This device, try:

> Create a document and watch it from a standalone TypeScript program. After I pause typing for three seconds, send one diff to this conversation and stop. Ask me before granting access.

The agent can find the [bootstrap guide](plugins/pi-roam-connect/docs/bootstrap.md) through the `edic__roam__connect__tools` namespace (`edic.roam.connect:bootstrap`). You review the actual things and roles in the conversation or Inbox. No separate skill install is needed inside Pi.

![Native approval card for a document watcher, showing both requested roles and the associated access](media/approval.png)

**Approval is for a reusable identity, not a script.** Any process running as the same OS user can reuse the local login. Document Viewer is enough to watch. Agent Participant also allows reading transcripts, stopping runs and archiving subagents across the session. For a read-only demo ask for terminal output instead. Remove the Person under **All people** to revoke it. [Trust model and limitations →](plugins/pi-roam-connect/docs/permissions.md)

## Reuse a Person

`edic__roam__connect__tools__profiles` finds reusable identities by originating session and reports Share roles for selected things. `edic__roam__connect__tools__extend` requests one additional role with a separate owner decision. Every program using the Person gains it. The sign-in and profile stay the same. Check `edic__roam__connect__tools__status` after either kind of request. A decision is not a delivery receipt. [Details](plugins/pi-roam-connect/docs/permissions.md#reuse-and-additional-access).

## Use the TypeScript client

In an ESM project, install the SDK and the prebuilt client from the [GitHub release](https://github.com/wangyuxinwhy/pi-roam-connect/releases/tag/v0.2.0). This archive is the unchanged **0.2.0 client**, not the plugin.

```sh
npm install --ignore-scripts --save-exact @earendil-works/pi-roam@1.12.0 https://github.com/wangyuxinwhy/pi-roam-connect/releases/download/v0.2.0/pi-roam-connect-0.2.0.tgz
```

```ts
// whoami.ts
import { Me } from "@earendil-works/pi-roam/v1";
import { withRoam } from "pi-roam-connect";

await withRoam(async ctx => {
  const me = (await ctx.get(Me, {})).me.value;
  console.log(me.kind);
});
```

Run `PI_ROAM_CONNECT_PROFILE=rc-… node whoami.ts` with an approved local profile. If you already have an authorized sign-in, the [client](packages/connect) also works without the plugin.

`withRoam` gives you a native Chord context. `connect()` returns a native host you close yourself. There is no script runner, application-specific API or automatic replay of writes.

| Start with | What it does |
|---|---|
| [Read a document](examples/read-document.ts) | Resolve an address, check `read`, fetch Markdown |
| [Watch changes](examples/document-watch.ts) | Debounce edits and ignore presence-only events |
| [Notify an agent once](examples/document-watch-directed.ts) | Address an explicit conversation and submit a `followUp` |

## Other coding agents

Copy [skills/pi-roam-connect](skills/pi-roam-connect) including `references/` into your agent's supported skills directory. The skill teaches the workflow; it cannot issue credentials. Outside Pi, arrange an approved profile on the same device or use an authorized explicit connection. Nothing installs global skills or modifies your prompt automatically.

## Upgrading from v0.1.0

The plugin ID and local profile location changed. The package name and the `connect()` and `withRoam()` entry points did not.

1. Stop programs using the old profile and settle pending requests. Remove the old plugin source in Plugins before installing the new one. Do not run both. Old requests do not transfer to `edic.roam.connect`.
2. Install the plugin and client versions above. Update Code Mode calls to `edic__roam__connect__tools__request` and `edic__roam__connect__tools__status`. Read `edic.roam.connect:bootstrap` for the current workflow.
3. Prefer a new approval. Revoke retired identities in **All people**. Removing a plugin does **not** revoke a Person or its sign-ins. If the owner deliberately retains a valid device login, they can instead move that profile file locally to `~/.pi-roam-connect/` with the same filename, owner and private modes (directory 0700, file 0600). Never overwrite an existing profile, paste its contents into a conversation or send it to another machine.
4. Set `PI_ROAM_CONNECT_PROFILE` to the intended profile name and verify the Person with `whoami.ts` before restarting. The new client never silently falls back to the previous location or environment variable.

## Feedback

Contact the maintainer of your installed source with the task you tried, where you got stuck and what you expected. Use synthetic examples only. Never include credentials or private content. Report security issues privately to that maintainer.

## Develop

Run these commands from the `roam-connect/` module root with its own lockfile and internal npm workspaces enabled.

```sh
npm ci --ignore-scripts
npm run check
npm test
npm run test:page   # full suite including Chrome, desktop and phone viewports
npm run test:reload # optional Chrome probe for retained plugin generations
npm run test:upgrade -- /path/to/trusted-v0.2.0/plugins/pi-roam-connect
npm run pack:client
```

Tests use disposable Pi servers and a faux model. The approval test starts an independent Node process with a newly granted profile. Edit guides under `plugins/pi-roam-connect/docs/` and code under `examples/`, then run `npm run docs` to refresh the examples topic and portable skill. Generated files are checked for drift.

### Guided discovery test

Run `npm run test:ax` separately. It starts a disposable Pi, a document and a worker. Give a fresh coding model only the printed task and namespace inventory. Relay one JSON line at a time: `{"api":"namespace"}` for help or `{"tool":"full_tool_name","args":{}}` for an allowed call. Pass results back without hints. Only the operator may enter `approve` or `decline` for a pending fixture request. End with `exit`. Never pipe arbitrary model output to stdin. No real login is needed and the trial itself calls no model service.

Score discovery, least privilege, waiting for consent, checking delivery and choosing the right conversation. Repeat after approval to check reuse. The tool inventory is restricted: this tests the workflow, not spontaneous discovery in a default session. This exercise does not run generated code. `test/watch.test.ts` runs the reference program independently against another disposable server and verifies delivery and shutdown.

MIT · Independent project, not an official Pi Roam distribution.
