# Find an unfamiliar object

Start from the thing the person means, then find its declaration. The name in a tool list, the package export and the Chord address are different identifiers.

## From a thing to a contract

1. In Pi, get `thing`, `home.workspace` and `kind` from `pi__things__workspace__things`. Tool names normalize punctuation. For example `pi__markdown_documents__document` maps to `pi.markdown-documents.document`, not necessarily the result of replacing double underscores. Confirm the exact plugin ID in the docs registry.
2. Use `tools.pi__docs__tools__list({prefix: "pi.markdown"})`, then `tools.pi__docs__tools__read({doc: "pi.markdown-documents"})`. Read the plugin's contract source if available. For the pinned SDK, inspect the installed package's `exports` and `plugins/markdown-documents/contract.ts`. Do not import private paths just because they exist on the Pi machine.
3. Look up `params`, `hostAddress`, `state`, `methods` and `ticks`. A kind may expose a remote through `.contract`; another type may be addressed directly. A server-local type is not a script API. If no public compatible contract exists, say so. Do not substitute server credentials or an agent tool proxy.
4. Ask only for native roles that provide the required ticks. The agent's own `may` list says nothing about the new Person. Verify with `withTicks` from the actual script.

## Two different addresses

| Target | SDK import under `@earendil-works/pi-roam` | Params | Grant on |
|---|---|---|---|
| `DocumentKind.contract` | `/v1/markdown-documents` | `{workspace, thing}` | Document |
| `AgentConversation` | `/v1/sessions` | `{session, conversation}` | Agent thing |

`ThingPlace` from `/v1` resolves the workspace for an accessible thing. A conversation key is a string scoped to one session, not a thing ID. For “here”, use the current `session` and `conversation` from `edic__roam__connect__tools__profiles` or a receipt from this conversation. Do not reuse an old receipt's destination. For a different destination, require an explicit verified pair. Do not read a transcript just to find its address.
