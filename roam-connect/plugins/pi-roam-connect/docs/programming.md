# Program with native Chord objects

`pi-roam-connect` authenticates one Node host. It does not wrap individual Pi plugins, replay writes or supervise the process.

## Scoped operation

`await withRoam(options, async ctx => { … })` runs once after the remote `Me` is bound. `ctx.get` acquires a reference for this root scope. Do not return a reference and use it after the callback. Return plain results. For long work, await its completion inside the callback.

## Own the host

```ts
import { BACKGROUND_CONTEXT as base, Me } from "@earendil-works/pi-roam/v1";
import { connect } from "pi-roam-connect";

const host = await connect();
try {
  const ref = await host.get(Me, {}, base);
  try { console.log(ref.me.value.kind); }
  finally { ref.release(); }
} finally {
  await host.close(base);
}
```

Both entry points accept `profile`, or an explicit `{url, token}` pair from a trusted credential provider, never both. With no explicit source, set `PI_ROAM_CONNECT_PROFILE`. Native local `facets` may be loaded at connection time. This does not make the program routable from Pi.

## Observe and cancel

Acquire `watch = await member.watch(ctx)` before reading a baseline. `watch.start` does not deliver the initial value. Events may fold together. Document `text` is a collaboration log; use `readText({}, ctx)` for Markdown. Presence can change the log without changing the text. A trailing debounce must invalidate stale reads as well as timers.

Observe `watch.closed` and clean up with `watch.stop()` in `finally`. A thrown listener terminates that watch. Link loss closes the host. A supplied AbortSignal cancels Chord work, not arbitrary external promises. If reconnecting, explicitly rebuild subscriptions and reconcile the baseline. Never assume every offline edit was delivered.

## Handle failures

`ConnectionError.code` distinguishes `invalid_profile`, `identity_mismatch`, `authentication_failed` (HTTP 401/403), `connection_refused`, `connection_failed` (including an unavailable `Me` during setup), `connection_lost` and `facet_load_failed`. An established connection closing is not proof of revocation. Recheck reachability and identity separately. `withRoam` reports a lost connection when the scope exits; a caller abort retains its own reason. With `connect`, observe native reference state or `watch.closed` and track intentional shutdown yourself. Treat an unexpected end as failure, not a clean exit. Do not log credentials. Facet setup runs before authentication completes: keep setup declarative and do application work in the authenticated scope.

## Message an agent

Acquire `AgentConversation` with an explicit session and conversation. Require `send`, then call `submit({parts: [text], to: "agent", whenBusy: "followUp", requestId}, ctx)`. Preserve a logical event's request ID across retries. A successful submission is not confirmation of a model reply. Both `followUp` and `steer` can wake an idle agent and incur costs. Use a bounded example first. Do not feed an agent's own writes back to itself unattended. Prefix data with a fixed label and treat it as untrusted, even if the sender is a Person.
