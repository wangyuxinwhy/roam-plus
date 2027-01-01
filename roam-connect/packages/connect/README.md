# pi-roam-connect

Use native Chord objects from a standalone Node program. Requires Node 26.15.1+, ESM and the `@earendil-works/pi-roam@1.12.0` peer. [Install and request access](https://github.com/wangyuxinwhy/roam-plus/tree/main/roam-connect#readme).

```ts
import { withRoam } from "pi-roam-connect";
import { Me } from "@earendil-works/pi-roam/v1";

await withRoam(async ctx => {
  const me = await ctx.get(Me, {});
  console.log(me.me.value.kind);
});
```

`withRoam(fn)` or `withRoam(options, fn)` runs once inside a native root scope, releases references and closes the host on exit. For long-lived work call `const host = await connect(options)` instead. Release explicit references and `await host.close(BACKGROUND_CONTEXT)` in `finally`.

- Choose `{profile}` or set `PI_ROAM_CONNECT_PROFILE` to a local profile name. The plugin stores a plaintext login under `~/.pi-roam-connect/`; any process with that OS identity can use it. Never print it. Use only on a trusted single-user machine whose loopback port belongs to Pi.
- Alternatively pass `{url, token}` together (`wss://host/chord` or loopback `ws://`). Obtain the token securely from an authorized source, not a chat or an Owner link. No plugin required for this mode.
- Both accept an AbortSignal as `signal` and native local `facets`. Connection loss closes the host. There is no transparent reconnect or replay of callbacks or methods.

Use `error instanceof ConnectionError` and `error.code` for connection failures. Inspect native Chord errors separately. Abort keeps the caller's reason. Never retry a write just because the transport closed. Facet setup is declarative and can run before authentication; the callback cannot.
