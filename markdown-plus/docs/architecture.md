# How Markdown+ renders an answer

Markdown+ changes how Pi Roam displays an assistant answer, not the stored Markdown. The [Transcript patch](../patches/pi-roam-1.12.0.patch) adds the optional `AnswerBody` slot; the [scope patch](../patches/answer-scope.patch) supplies the session and conversation. Transcript keeps the wrapper, text context, copy, quote and actions. Without a provider, scope or answer ID, the patched host renders its own Markdown.

## One reader, optional Glossary

The [root selection](../../package.json) declares only [Markdown+](../plugin/core/plugin.json) (`edic.markdown`). The [full package](../plugin/package.json) also declares [Glossary](../plugin/glossary/plugin.json) (`edic.glossary`), which depends on Markdown+. Files, audio, images, Things, links and both site adapters live under `plugin/core/` and share the Markdown+ lifecycle and switch. They have no separate plugin identity. See [installation](installation.md) for the limits of upgrading a split installation.

- **Web:** [Markdown+](../plugin/core/web.tsx) owns the answer slot. `Enhancements` decorate native content: text (optional Glossary), links, diagrams and standalone resource references. `Elements` v2 registers explicit `File`, `Directory`, `Thing`, `LinkCard` and legacy `AudioPlayer` blocks; Glossary adds paired inline `Term`. Audio and Thing reuse their renderers for older messages. Audio and Image also supply compact presentations to File through Roam component tokens. The [LinkProviders registry](../plugin/core/links/contract.web.ts) serves both inline links and cards.
- **Server:** [Markdown+](../plugin/core/server.ts) registers GitHub and Feishu title services. This does not enable CLI access. The [reader](../plugin/core/links/reader.ts) checks the owner and the exact configured scope before running a CLI. See [Smart links](smart-links.md).
- **Worker:** [Markdown+](../plugin/core/worker.ts) contributes built-in syntax hints and collects static `Hints` into the agent's `markdown_plus` section. The built-in hints point to [one guide](../plugin/core/README.md) when the agent has Code Mode and can call the docs reader. Hints neither register renderers nor grant tools. [Glossary](../plugin/glossary/README.md) supplies its own guide and tools, not the contents of a book in the prompt.

## Rendering, streaming and fallback

1. [Core](../plugin/core/web.tsx) extends the host's Markdown components and allowed tags, retaining its URL transform. It filters definitions and groups settled and open blocks. [Classification](../plugin/core/blocks.ts) is cached by block identity for one catalog snapshot.
2. Unclaimed Markdown stays Markdown. While a block is growing, core defers inline annotations, link decoration, standalone enhancements and block elements **for that block**, not the whole answer. Open containers can temporarily wrap the remaining stream, up to six levels. Unpaired markers become literal code when writing ends.
3. [Inline matching](../plugin/core/inline.ts) works on plain text leaves, not across formatting boundaries. Core skips links and protects mention and file-reference runs. If a renderer throws, its boundary shows the original words, container children or literal block source. An error escaping those boundaries falls back to the host's `BuiltIn` renderer.

## Callouts

Core recognizes a GitHub alert marker only on the first line of a completed top-level quote. Unknown markers, empty bodies, link-reference labels and unquoted continuations keep the native quote. The body is a fresh Elanor block using the document’s reference definitions and task offset, not a second pass through Markdown+ elements. The existing Markdown root still controls safe URLs, inline formatting and mentions. A failed render falls back to the original quote. No tag, registry or live announcement is needed.

## Native diagrams

The `diagram` enhancement wraps the host's existing diagram component after its block settles. [Image](../plugin/core/image/diagram.tsx) observes only the local rendered figure, including replacement on width changes. Code fallback gets no drawing controls. The reader changes only this figure's width constraint, never the conversation column, layout direction or source. Full-screen inspection uses Elanor ImageViewer and Roam sheet history. Export starts with the host-checked SVG, not the Mermaid string.

## Workspace references and presentation

[File and Directory](../plugin/core/embed/workspace.tsx) are separate block elements. They start resolving on first visibility. File chooses from the host's `FileViewers`, using the compact audio or picture presentation where available. Source mode and line ranges render text directly with native code highlighting. Directory reads one `FolderListing` per expanded level and reuses File for the selected entry. Its depth option does not trigger recursive reads.

The shared [panel](../plugin/core/panel.tsx) is a private layout, not a tag or registry. It owns reader-local height and collapse state. A collapsed Thing keeps its native view mounted; a collapsed directory closes its selected preview. The header handles the resource, not the application's toolbar.

[Resize anchoring](../plugin/core/resize.ts) is specific to the 1.12 Transcript scroller. A resize keeps the panel top in viewport coordinates. At the end, shortening a panel can otherwise clamp the scroll position; the column temporarily reserves just the space still in view. Scrolling back or filling the space with new content releases it. Recheck this behavior against the host list implementation before porting to a new build.

## A file, not a second chart object

The [file reader](../plugin/core/embed/web.tsx) in `edic.markdown` registers a text-backed Plotly `FileViewer` for `.plotly`. Pi Files matches the final extension, so registering `json` would make a chart the default for unrelated files. Inside the answer the literal `view="plotly"` or `.plotly.json` selects the same viewer by its registered ID. No content sniffing and no arbitrary viewer IDs. `lines` and `source` win. Pi’s `FileShown` follows uploads but not arbitrary filesystem edits. For visible chart embeds only, ask it to refresh metadata about every five seconds. Pause for collapsed, offscreen, hidden or explicitly source-only views; remove the observer, listener and timer on unmount. `FileShown` changes remount the file by its modified time and size; this is not a permanent object ID or a version history.

Chord does not support dynamic imports in plugin scripts. The web facet includes the local Cartesian bundle via a static import, but does not initialize it until a valid Figure is opened. It owns its graph, resize and theme listeners. It disposes them on unmount, including when a read or draw finishes late. Read failures never turn into permission grants. A failed chart in a message returns to the normal source reader; native Files also offers its Text viewer.

## Whose permissions apply?

**Things.** [Thing](../plugin/core/thing/web.tsx) follows the reader's `ThingPlace` and `Locate` like the session side pane: try the home workspace first, then the session if home is not visible. Hidden and denied rows are not usable. The answer cannot nominate a different workspace. `useViewOrder` resolves the offered tab view; `HostedView` receives that view and its own local route state. A missing view does not open a Settings form inside prose. Nested embeds become links. The link or the embed menu opens the original via the session side pane, or normal navigation outside a session area. No Thing state is copied into the answer and no assistant-side credential is involved.

**Workspace files.** [Embed](../plugin/core/embed/web.tsx) uses the reader's Files access on the conversation's chosen machine. It checks the relative path and viewer extension, then requires an exact file match below the working folder. No other machine or folder is searched. Missing context or access yields a label or error. Files are live, not snapshots. Audio requests playback on demand; visible images can preview automatically, with a click required above 16 MiB.

**Optional Glossary.** The nearest visible book wins; books do not merge. [Book permissions](../plugin/glossary/v1.ts) separate reading (viewer), adding (participant) and creation (editor). Feedback is for human participants; editing and removal are for human editors. The [glossary worker](../plugin/glossary/worker.ts) separately exposes search and add. Adding to an inherited book requires `inherited: true` after explicit permission. Entries and feedback are data, not prompt instructions.
