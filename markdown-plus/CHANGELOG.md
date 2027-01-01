# Changes

## 0.12.0 — GitHub-style callouts

- Display NOTE, TIP, IMPORTANT, WARNING and CAUTION in completed top-level quotes with a title, icon and theme color. Keep the original Markdown for copy, quote and native fallback. No new tags, plugins or host changes.

## 0.11.1 — Recognize Markdown+ by name in chat

- Explain in agent hints that MD+, MD Plus and Markdown Plus mean rendering in the answer, not creating a separate Markdown Document.

## 0.11.0 — Read-only Plotly file views

- Show a local Figure JSON with `<File path="chart.json" view="plotly" />`. Recognize `*.plotly.json` in file and directory previews; register `.plotly` with the native Files pane. Keep ordinary JSON and line references as text.
- Render with a bundled Plotly.js Cartesian reader. Keep interaction in the view, follow file edits and fall back to source on invalid figures. No new Thing, agent tools, write access or Transcript patch.

## 0.10.4 — Release resources when readers close

- Ignore late folder checks instead of opening a sidebar after the directory view is gone.
- Clear the glossary pronunciation timer and detach speech callbacks on completion, failure, timeout or unmount. Do not cancel the page’s shared speech queue.

## 0.10.3 — Fix the hidden menu in WebKit

- Resolve diagram hover on the common parent of the SVG and the menu. In macOS WebKit, the previous cross-sibling selector could leave the button transparent and unclickable even while the SVG matched `:hover`.
- Add a native WKWebView regression probe for the rendered diagram and its bundled CSS. Run it with `MD_WEBKIT=1 ./test.sh`.

## 0.10.2 — Keep the diagram menu in reach

- Anchor **⋯** at the drawing’s right edge, not the column’s. Keep it in view when the top of a tall diagram scrolls away, and stop triggering it over unrelated whitespace.

## 0.10.1 — Keep diagrams free of toolbars

- Move all Mermaid actions into a single floating **⋯** menu, shared in style with pictures. It appears on hover or keyboard focus and remains available on touch screens. Click the drawing directly for full screen as before.

## 0.10.0 — Inspect Mermaid diagrams

- Enhance native Mermaid drawings in answers. Toggle actual size for a wide diagram or inspect it in the native full-screen viewer. Copy source or download a themed SVG or PNG on demand.
- Keep the original Mermaid direction, Transcript width, source fallback and stored answer. No new element, worker prompt, dependency or host patch.

## 0.9.1 — Keep the panel header in place while resizing

- Keep the bottom grip under the pointer while resizing File, Directory and Thing panels, including at the end of a conversation. Check screen positions during the drag and after release, not just the new height.
- Pair menu actions with icons and concise English labels. Distinguish copying a source excerpt from copying a path or link. Keep compact toolbar icons with English tooltips and accessible names.

## 0.9.0 — Workspace files, directories and resizable embeds

- Add standalone `File` and `Directory` blocks. Read numbered source excerpts, switch between text previews and source, or browse a folder and preview files in place. References use the current reader's Files access.
- Recommend `File` for audio. Retain `AudioPlayer` and older image-style audio without rewriting stored messages. Replace `audio/worker.ts` with `embed/worker.ts` when upgrading.
- Give Thing embeds an identity header, collapse control and resizable height. Open the original from **⋯**; ordinary Thing links still open directly. Shared layout is internal, not a new tag.
- No Transcript patch changes or new data collection.

## 0.8.2 — Audio spacing and Thing references

- Give the audio player even padding and reserve room for the seek thumb at both ends.
- Show the registered kind icon and localized kind name on visible Thing links instead of a pane action glyph. Keep the authored label, click target, embedded header and inaccessible placeholders intact.

## 0.8.1 — Roam-native controls and official marks

- Use Elanor controls and Roam popup wrappers for image, audio and glossary actions. Use host theme tokens across media, Thing states and links. Distinguish opening a pane from following an external link. Preserve full wrapping resource titles and a single real anchor on narrow screens.

- Replace the approximate Feishu icon with the Feishu Open Platform SVG artwork for both links and cards. GitHub continues to use the original Octicons mark. Both ship locally; rendering the icons makes no network requests.

## 0.8.0 — Reading enhancements and explicit elements

- Web API change: independent `Enhancements` and `Elements` v2 registries. [Migrate plugin code](docs/extending.md); the two host patches are unchanged.
- Prefer `<Thing id="…" />` and `<AudioPlayer path="…" />` for new embeds. Existing links, images and legacy audio/Thing references still work. No history rewriting.
- New Smart Links plugin and GitHub/Feishu providers: icons and hover details for ordinary links, `<LinkCard url="…" />` for explicit cards. Optional owner-bound metadata is disabled by default.

## 0.7.1 — Thing placeholders

- Unavailable embeds collapse to a small panel and links to a compact badge. Both keep only labels supplied in the answer, never a previously visible Thing name. Loading and missing views use the same styling.

## 0.7.0 — Live Thing embeds

- New `edic.thing` plugin: standalone `thing://` links, live embeds and `<Thing id="…" />` use native Roam views and reader access. No per-kind adaptation is required.
- Core 0.6.0 supports `allowTag: true` for Markdown block providers and restores data IDs before validation. Audio and Image remain Markdown-only. The agent guide accepts tags explicitly advertised by enabled providers.
- Same Pi Roam build and Transcript patches as 0.6.1. The new plugin is optional and does not depend on Glossary.

## 0.6.1 — Source preview

First standalone source snapshot. The version belongs to the package, not to each plugin.

- The core (0.5.1) adds inline annotations and standalone block renderers to assistant answers. The prototype Panel and Compare plugins are not included.
- Glossary (0.2.0) supports aliases, translations, pronunciation, reference links and reader feedback. It reads the earlier book format and migrates it to version 2; disabling a plugin is not a data rollback.
- Embed (0.2.0) resolves conversation-relative files with the reader's access. Audio (0.1.0) plays on demand. Image (0.1.0) previews visible images and supports fullscreen inspection.
- This snapshot targets a single macOS distribution of Pi Roam. It includes the two required Transcript diffs, hash checks and a manual rollback tool. No upstream changes or npm package are required from this project.

The in-app interface is primarily in Simplified Chinese. No diagram renderer or other experiments are bundled.
