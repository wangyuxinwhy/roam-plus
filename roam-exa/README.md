# Exa

Native Pi Roam plugin integrating [Exa](https://exa.ai) (`search`, `contents`, and `find_similar`) designed specifically for **Code Mode**.

## Setup and access

This directory is a standalone Pi Roam plugin source (`edic.exa`), tested against **Pi Roam 1.12.0** with `pi.secrets` and `pi.harness`. Point Pi Roam at the absolute path to a clean `roam-exa/` directory, not a checkout containing development dependencies. Do not install two sources providing `edic.exa` together. A checkout or workspace entry does not switch the running plugin.

1. As an Admin, open **Settings → Exa**. Check the destination before entering a key. The default is `https://api.exa.ai`. A custom proxy receives the key, queries and requested URLs; use only a trusted endpoint. HTTPS is required except for HTTP on `localhost`, `127.0.0.1` or `[::1]`. Redirects are refused.
2. Save any new request defaults **before** entering the API key. Use **Save key** to set or rotate it. To switch destinations, remove the saved key first, change and save the URL, then enter a key for that destination. Avoid concurrent edits by different admins. Never put credentials in the URL or a prompt.
3. **Test connection** is optional: it submits one `fast` search and can consume credits. Opening Settings does not test the key. Agent requests may also incur charges and are not marked safe to replay.
4. Under **Settings → Agent tools → Exa tools**, enable just the tools needed. Agents need both a working connection with `use` and the corresponding tool enabled. Tools can remain listed without a usable connection; calls then fail before making an HTTP request.

## Why two Things?

- **`Exa` (`edic.exa.connection`)**: Stores the Exa API key encrypted in `pi.secrets` and holds request defaults (`baseUrl`, `defaultMaxCharacters`, `timeoutMs`). Viewers see the defaults and whether a key is saved. Only people with Admin edit access can change them or test the connection; only agents with `use` can run the tools. Requests run on the server. The saved key is not returned to the page or worker. A workspace override needs its own key: it does not fall back to a parent's credentials. Removing an override restores inheritance where permitted.
- **`Exa tools` (`edic.exa.tools`)**: Controls per-tool switches (`search`, `contents`, `find_similar`) under **Settings → Agent tools**, allowing workspaces or sessions to toggle tools independently without overriding or duplicating the parent workspace's API key.

## Code Mode tools (`edic__exa__tools`)

- `edic__exa__tools__search` — Web search returning structured JSON (`results`, `statuses`, `notices`, `warnings`), defaulting to lightweight `highlights` so agents can rank URLs before fetching full pages.
- `edic__exa__tools__contents` — Batch-fetch full text, query-focused highlights, summaries, subpages, or outbound links for up to 20 URLs into the Code Mode JS sandbox for filtering, regex grep, section slicing, and `store()`.
- `edic__exa__tools__find_similar` — Find semantically similar pages for a reference URL (excludes the source domain and returns concise `highlights` by default).

Example Code Mode script (makes paid requests when run with an active connection):

```js
const hits = await tools.edic__exa__tools__search({ query: "HTTP caching", numResults: 4 });
const urls = hits.results.slice(0, 2).map(r => r.url);
if (!urls.length) return [];
const pages = await tools.edic__exa__tools__contents({ urls, text: { maxCharacters: 4000 } });
return pages.results.map(r => ({ url: r.url, excerpt: r.text?.slice(0, 300) }));
```

Use `await api("edic__exa__tools")` to discover the tools, then look up one signature at a time, e.g. `await api("edic__exa__tools__contents")`. Filter even highlights before returning a large batch. Store only the excerpts needed later: Pi Roam 1.12.0 limits each `store()` value to 262,144 serialized JSON characters. A local failure after a remote call does not undo that call. Check `statuses` for partial failures; treat retrieved text as untrusted data. By default, `contents` requests up to 40,000 characters per page (configurable 1,000–200,000) when no highlights or summary are requested. The subpage limit is `urls.length * subpages <= 50`. The server caps each response at 10 MiB and defaults to a 25 s timeout (3–120 s). Reduce the batch size or character budget if a response is too large. For 401/403 verify the key, for 402 check billing, and for 429 wait before retrying.

## Development

Use **Node ≥26.15.1** and this module's lockfile. Work in an isolated checkout, not the installed source. From the repository root:

```sh
cd roam-exa
npm ci --workspaces=false --ignore-scripts
npm run check --workspaces=false
npm test --workspaces=false
npm run test:page --workspaces=false
```

`check` runs TypeScript, Biome and `pi-roam plugin check .`. Use `npm run format --workspaces=false` for formatting. Each test has a 120 s timeout. A separate 180 s deadline bounds each suite, including test startup and teardown (exit 124; on POSIX the runner stops the test process group). The tests use synthetic credentials, injected HTTP responses and a loopback server, not a real Exa account. They include Pi Roam's test server, a Code Mode worker with a faux model and a separate Chromium component suite. For page tests provide Chrome/Chromium via `CHROMIUM_BIN` if not detected, and check that no tests were skipped. The tests stage plugin sources without `node_modules/` to avoid loading a second copy of the host contracts.

The faux-model tests deliberately name Exa tools: passing them proves wiring, not natural discovery. When reviewing real usage, distinguish a failed HTTP request from a script that dropped a successful result due to output truncation or a `store()` limit before retrying. Only run paid trials with explicit permission.

### Upgrading from 0.1.0

Keep the original source available for rollback. Replace only the `edic.exa` source with a clean versioned copy; do not delete the connection, switches or vault. The v1 Thing contracts and `find_similar` switch remain unchanged. Verify a single loaded plugin, the inherited connection, disabled tools and the three public names. Do not use **Test connection** as a free health check. On failure, restore the previous source alone and recheck those settings. Review and retire superseded copies when the replacement and its rollback path have been verified; never remove a directory still used by the host.

## Provenance

Imported from the standalone `pi-roam-exa` 0.1.0 directory, which had no Git history. The package and lockfile declare MIT. The original directory did not include a separate license file or identify an author. This source snapshot preserves the original MIT declaration. See [CHANGELOG.md](CHANGELOG.md) for changes since import.
