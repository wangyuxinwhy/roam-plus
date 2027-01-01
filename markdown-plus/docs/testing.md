# Running the Markdown+ regression suite

Run from `markdown-plus/`, as a regular macOS user:

```sh
./test.sh
```

You do **not** need to install the plugins, patch your own runtime, start Pi, sign in, supply an API key or open a browser. Run the script rather than individual `tests/*.mjs` files: it creates the directory layout used by the host's testing APIs and the plugin's TypeScript configuration.

## Requirements

- The **stock Pi Roam 1.12.0 macOS app, build 202612251826**, with Elanor Markdown 0.3.1 and its bundled Node 26. The default path is `/Applications/Pi Roam.app`. A source checkout, an extracted user runtime or a different release is not a substitute.
- TypeScript's `tsc` executable on `PATH` (tested with **6.0.3**). The runner uses the app's Node, not your shell's Node. No `npm install` in this repository is required.
- A recent desktop Google Chrome or Chromium with headless mode and WAV playback. The default is `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. The test processes must be allowed to bind local ports.
- macOS Bash and command-line utilities including `cp -cR`, `shasum`, `patch` and BSD `sed`. Allow space under `/private/tmp` for a copy of the bundled `node_modules`, test servers and browser profiles.

To point **only the test runner** at applications in different locations, set `PI_ROAM_APP` to the absolute path of the matching `.app` and `CHROMIUM_BIN` to an executable, not a profile, URL or debugging port. For example:

```sh
CHROMIUM_BIN='/Applications/Chromium.app/Contents/MacOS/Chromium' ./test.sh
```

## Isolation

The runner checks the stock runtime manifest, package versions, build and Transcript hashes. It copies the dependencies, `plugin/` and `tests/` into a fresh private directory and rejects symlinks in those copies. It patches **only the copy** and checks the expected hashes after each patch. The last two browser tests slow the copied faux model provider to exercise partially written answers. A final check verifies the original Transcript hashes.

Test subprocesses get a clean environment with a temporary `HOME` and `TMPDIR`. Pi Roam's `openPage` launches a new headless browser with a temporary profile and a random loopback debugging port. It does not connect to an existing browser. On macOS, use a dedicated headless Chromium executable via `CHROMIUM_BIN` when available. Preserve the stock driver's `--use-mock-keychain` and `--password-store=basic` for any separate probes as well: an isolated `HOME` and browser profile alone are not enough. Stop if the system prompts for a keychain; do not change it. Test servers have their own stores, test identities and scripted model responses. Worker removal, reload and restart happen inside this test harness only. This is not an OS sandbox: run only trusted code and binaries.

The suite uses the illustration in `tests/lake.png` and generates **silent** mono PCM WAV files in temporary workspaces. Speech synthesis and clipboard writes are stubbed in the test page. Downloads go into the temporary workspaces. The script removes its test directory on exit and does not write screenshots or test output into the checkout.

## Optional native WebKit probe

Run `MD_WEBKIT=1 ./test.sh` on macOS with the Command Line Tools and a graphical login. The Mermaid test also replays a synthetic drawing and the compiled overlay styles in a temporary, offscreen `WKWebView`. The test sends local drag-move events to that view to exercise WebKit’s CSS `:hover` handling without moving the system cursor. It checks the SVG, the trigger and the empty space separately, including both opacity and pointer hit testing. This complements Chromium interaction tests; it does not drive the installed app or test all of Pi in WebKit.

## Coverage

| Surface | Checks |
| --- | --- |
| Package and Markdown | TypeScript, Pi's `plugin check`, incremental parsing, nested blocks, malformed input, missing providers, matcher failures, media dispatch and path exclusions. |
| Glossary | Aliases, collisions, roles, concurrent updates, stale revisions, SQLite v1 → v2 migration and reopen, live upgrade, tool and editor changes, feedback, safe links, speech callback and timer cleanup, hover typography, inheritance and session isolation. |
| Agent guidance | Scripted main and subagent conversations, tool availability, removal and restoration of the Markdown+ worker, restart and glossary lookup without adding entries to the prompt. |
| Transcript | Patched host without Markdown+, `edic.markdown` alone (including LinkCard) and with optional `edic.glossary`. All five callouts, native quote fallback, streaming, native lists, reload, verbatim copy and quote. |
| Smart links | HTTPS checks, native labels and navigation, bare URLs, hover, explicit cards, copy and isolated fake CLIs. No real credentials or external requests. |
| Thing | One native Markdown document embedded twice (Markdown and tag), side-pane link, explicit view and height, pointer and keyboard resizing, header and grip coordinates during drag and after release both in history and at the end, collapse without remounting, menu and double-click reset, unavailable views and IDs, live updates, copy, reload, grant, revocation and deletion. Unavailable panels and badges retain only labels in the answer. No external chart plugin required. |
| Mermaid | Repeated hover across the drawing and whitespace, menu position after scrolling, focus and touch menu visibility, no toolbar or layout shift, native baseline vs enhanced wide diagram, source fallback, horizontal containment, full-screen zoom and drag, Escape, copy, SVG and PNG exports, rejection of a modified diagram and 390px dark mode. |
| File and Directory | Action icons and labels, source ranges and clipboard, Markdown viewer and raw source, sandboxed HTML frame, on-demand folder expansion, late sidebar results after unmount, inline preview, symlink refusal, raw answer copy, live permission changes. |
| Plotly | Explicit and suffix-based file selection, JSON source and excerpts, invalid figures and external resource refusal, local legend interaction, external edits and reader access revocation. |
| Media | `File` audio plus both historical spellings. Real image decoding, caption layout, zoom, viewport and large-file loading, audio state across stream completion, playback controls, HTTP range requests, original-byte downloads and native Files views. Missing files, symlinks, retry and live access revocation for both media types. |

Success ends with `PASS: Markdown+ regression suite; stock Transcript checksums unchanged.` The first failure stops the run. If a version or checksum fails, verify the app build and use an unmodified distribution; do not change the expected hashes. To keep a private log outside the repository:

```sh
log=$(mktemp /private/tmp/mdplus-log.XXXXXXXX)
echo "$log"
./test.sh > "$log" 2>&1
```

Review logs for local paths before sharing.

The source suite does not establish that an existing split installation can switch to the bundled plugin. Separately [rehearse the upgrade and rollback](installation.md#before-switching-from-the-split-package) with the actual artifact selections and synthetic data. Check both permitted and denied readers and any existing CLI configuration.

The suite does not test installation on a running server, other host versions, remote devices, real model providers or every media codec. The separate `node runtime.mjs test` command checks the patch and rollback procedure on temporary files; see [Installation](installation.md).
