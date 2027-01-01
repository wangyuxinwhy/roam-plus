# Installing Pi Roam MD+ on macOS

**An unpatched Pi Roam host is not supported.** MD+ needs both parts of the Transcript patch: the `AnswerBody` slot and its session and conversation scope. Installing Markdown+ alone does not add that API. This is an unofficial modification to the extracted runtime, not an update to the signed application.

Use only **Pi Roam 1.12.0, build 202612251826**, with Elanor Markdown **0.3.1**, installed at `/Applications/Pi Roam.app`. The tool also pins the distribution by the SHA-256 of its runtime `MANIFEST`. A different build with the same version number is not interchangeable. Use a local Node.js installation (`node`) and macOS's `/usr/bin/codesign` and `/usr/bin/patch`. Run `runtime.mjs` from `markdown-plus/` as the Mac user running Pi Roam, never with `sudo`. The release builder instead runs at the RoamPlus repository root.

This is a manual procedure for the Pi owner. The extracted runtime may serve more than one Pi under the same Mac account. The plugins run trusted code on the server, in workers and in browsers. Review `runtime.mjs`, `patches/` and `plugin/` before proceeding. Plan downtime with other users and let active agents finish.

## Before switching from the split package

This is a **local trial**, not an automatic upgrade. The consolidated reader now shares the existing package version `0.12.0` (Pi checks that the single-plugin artifact matches its package); identify the candidate by its commit, variant and artifact digest. A commit in the development tree does not deploy the candidate.

| Previous selection | Candidate | What changes |
| --- | --- | --- |
| Eight main plugins | Default: `edic.markdown` | Files, audio, images, Things, smart links, GitHub and Feishu are built in. Their seven former plugin IDs are no longer declared. |
| Nine including Glossary | Full: `edic.markdown` and `edic.glossary` | Same consolidation. Glossary remains a separate plugin requiring Markdown+; preserve its prior enabled or disabled state. |

**Only try this switch when all eight main plugins are enabled**, no outside plugin depends on a retired ID or registration, and no settings or access policies conflict. Check effective settings at every affected scope, including inherited restrictions. One switch cannot preserve a mix of allowed and disabled features. Check for older [CLI title lookup settings](smart-links.md) as well: an existing configuration can still authorize lookups. If a dependency or policy needs changing, resolve it explicitly and test again before switching. If unsure, keep the old source. Do not enable missing capabilities to make the upgrade pass.

## 1. Check the distribution without changing it

Confirm the app version and build in its About information or in `Contents/Info.plist` (`CFBundleShortVersionString` and `CFBundleVersion`). Then run:

```sh
node runtime.mjs test
```

`test` verifies the app signature, distribution, package versions, build and stock Transcript hashes. It uses **only the app's stock files and temporary copies** to exercise both patches, repeated application, exact reversal, rollback after a simulated write failure and refusal of unknown content. It works before first launch, with no extracted runtime or installed plugins. A `PASS` is not a test of the running server or UI.

If this is a new installation, start the matching Pi Roam app normally once to let it extract its runtime. Then check the copy on disk:

```sh
node runtime.mjs status
```

With no argument, the tool also runs `status` (read-only). Neither command installs anything. `status` reports **on-disk files**, not what the current server or browser has loaded:

| State | Meaning |
| --- | --- |
| `stock` | Original files. Expected for a fresh installation. |
| `AnswerBody` | Known intermediate patch. Not sufficient for MD+; `apply` can finish it. |
| `AnswerBody + scope` | Both patches present. No further patching needed. |

Stop on any error. Missing files, a different distribution, unexpected paths or an unknown mix of hashes are not instructions to create directories, edit the checksum lists or force a patch.

## 2. Make your own backup

Before any changes, record the state above. Keep a copy of the matching signed app and the entire `plugins/transcript/` directory from the extracted package, outside both the runtime and plugin roots. The package is at:

```text
~/Library/Application Support/Pi/runtime/5d384d0639b4986f419b418bb3c35e82244a4240e8e81b5ee20ff7b8df262ec0/pi-roam/node_modules/@earendil-works/pi-roam/
```

If replacing a previous installation, preserve the complete working artifact outside the development tree. Record its exact source, plugin IDs, settings, policies and any extra files. Keep it available through acceptance and the rollback window. Back up the Pi's data separately using your normal Pi backup procedure, including any glossary data you need. Verify that you can restore these backups. The tool does not make a persistent backup, and copying source files does not back up server data.

## 3. Patch the extracted runtime, then restart

If `status` is already `AnswerBody + scope` and the server is running that build, skip this step. Otherwise keep MD+ disabled during this step. In a maintenance window with no other runtime changes in progress, the owner can explicitly run:

```sh
node runtime.mjs apply
node runtime.mjs status
```

Require `AnswerBody + scope`. The tool stages and verifies each patch on temporary files. It replaces only `plugins/transcript/contract.web.ts`, `plugins/transcript/answer-markdown.tsx` and `plugins/transcript/rows/answer-row.tsx` under the extracted package. It never writes to the signed app. Repeating `apply` in the final state is a no-op.

**After changing the runtime, manually restart the Pi Roam server before installing or enabling MD+.** Use **Restart** on the Plugins page when it is safe to interrupt service. The page's **Apply** button is not a substitute for restarting this build after editing the built-in Transcript. The script never restarts anything. Reconnect, reload the page and run `status` again. If the runtime reverted to `stock`, stop; do not install the plugins against it.

## 4. Build and install one folder source

From the **RoamPlus repository root**, use Node.js ≥ 26.15.1 and a reviewed, tested candidate commit. Set `RELEASES` to an existing private, absolute directory outside all checkouts and Pi's auto-discovery paths. Use real paths, not symlinks. The output directory must not exist yet.

```sh
rev=$(git rev-parse --verify 'HEAD^{commit}')
out="${RELEASES:?}/markdown-plus-$rev"
node scripts/release.mjs build markdown-plus "$rev" "$out"
node scripts/release.mjs verify "$out"
```

The default mirrors the [root manifest](../../package.json). To include Glossary, append `--all` to the **build** command instead, using a distinct output directory. That variant follows the [module manifest](../plugin/package.json). Inspect `manifest.json` beside `source/` for the commit, variant, plugin list and digest. Verify the selection against the table above. The builder reads committed files; a dirty checkout or a matching version string is not evidence of what was built. See [local release rules](../../docs/plugins/rules.md#本地版本交付).

**Install only the complete `source/` directory.** The implementation folders are required by Markdown+ but are not separate plugins. Never install the development tree, `core/` alone or both variants. Pi watches the installed directory in place: protect it from edits, keep it available and build a fresh artifact for every change.

Before replacing an existing source, rehearse the switch and rollback on isolated copies. Check that ordinary readers retain access and denied readers remain denied, including for inherited glossaries. Schedule a quiet window; removing and adding a source is not atomic. Remove only the old registration on the target Pi, not its files. Do not add a second source with the same plugin IDs.

With the **patched Pi running**, use **Plugins → Add plugin**, enter the absolute path to the new `source/`, choose **Look up**, verify names and requirements, then **Install**. Alternatively, if the CLI targets that Pi, use it **instead** of the UI:

```sh
pi-roam plugin install "$out/source"
```

Check that the target has one matching source, no pending delivery errors and the intended enabled plugins. Markdown+ needs Transcript, Sessions, Files and Things. Enable Markdown+ before Glossary if both should run. Compare the actual folder reported by Pi with the artifact using `node scripts/release.mjs verify "$out" "${INSTALLED_SOURCE:?}"` from the repository root. File equality alone does not establish that code is loaded.

In a test session, check an **assistant answer**, not a user message. Verify ordinary Markdown and callouts, an accessible picture or Plotly file, a denied reference, a live Thing and a local link card. Confirm that no CLI lookup occurs without authorization. If Glossary was selected, check the previous book and permissions, not just the starter entries. A successful build or installation is not user acceptance.

## Rollback and updates

- **Roll back a trial:** check which source is actually registered, remove the candidate registration if present and restore the preserved old artifact as the only source. Restore previous settings and verify loading, access, denials and the same sample answers. Reinstallation is not a data rollback. Restore compatible data from backup if needed. Do not overwrite either artifact or undo a working host patch just to switch plugin versions.
- **Stop the extension:** disable `edic.glossary` if present, then `edic.markdown`. Without a provider the patched slot falls back to built-in Markdown. Remove the registration before moving an installed folder. Retire an unused artifact only after acceptance and the rollback window, once no other installation depends on it.
- **Restore the stock host:** with Markdown+ and optional Glossary disabled or removed and the same signed app still installed, run `node runtime.mjs undo` from `markdown-plus/`. Require `stock` from `node runtime.mjs status`, then **manually restart the server** in a safe window and check `status` again. `undo` reverses either recognized patch state and does nothing on stock. It does not remove plugins, restore plugin data or reverse a glossary schema migration.
- **If a write fails:** each file is replaced by rename, not all three as one transaction. The tool tries to restore files it already replaced without overwriting a detected concurrent edit. A crash, disk error or concurrent change may leave an unknown state. Do not restart into a mixed set. Stop other writers, check `status`, and if needed restore the complete matching Transcript backup while the server is stopped. Verify the recorded state before restarting. Never copy files from a different build.
- **Before updating Pi Roam:** disable/remove MD+ and undo the patch while the matching app is still present. An update or runtime rebuild can replace the patched copy. The tool changes no update settings and does not automatically reapply anything. If the app has already changed, leave MD+ off and use the new distribution's stock runtime until a compatible patch has been reviewed and tested. Do not carry the old patch forward or postpone security updates for MD+.
