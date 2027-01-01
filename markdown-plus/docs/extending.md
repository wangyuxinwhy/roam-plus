# Extending Markdown+ from local source

Register trusted plugin code, not answer-supplied code. Declare the plugins you need in `requires`. The package exports `./contract`, `./contract.web`, `./contract.worker`, `./links` and `./embed`. Built-in readers use relative imports. Require `edic.markdown` for the readers, components and link providers; rebuild extensions against the current exports before migrating from the split package. Do not replace `AnswerBody`.

The earlier `edic.embed`, `edic.audio`, `edic.image`, `edic.thing`, `edic.links`, `edic.links.github` and `edic.links.feishu` plugins are not aliases. The Plotly viewer is now `edic.markdown.plotly`; the resource components, link-provider registry and per-site title lookups also belong to `edic.markdown`. Revisit explicit viewer IDs and old imports before switching. Ordinary message syntax, including `view="plotly"`, is unchanged.

## Reader enhancements

`enhance(self, definition)` contributes to `Enhancements` in [contract.web.ts](../plugin/core/contract.web.ts). It does **not** declare a tag. Names are unique per kind, case-insensitive.

- `text`: match ordinary text with `match(text)` yielding `{ start, end, attributes }` (end-exclusive JS string offsets). Earlier matches win, then longer ones. A reactive `live` component may supply a matcher via `children`. See [Glossary](../plugin/glossary/web.tsx). A text renderer receives the original words as children. No matching inside links or code.
- `link`: `match(url)` tests parsed HTTP(S) targets. The first match decorates the contents of the native anchor, not its destination. Return the original `children` on a miss; don't nest anchors or controls. For site support, prefer `linkProvider(self, { name, match, component })` in [Smart Links](../plugin/core/links/contract.web.ts). The same provider can handle `mode: "inline"` and `mode: "card"`. Providers choose their own types and UI. `Preview` is only a shared implementation for the two bundled sites.
- `diagram`: wrap Elanor's diagram slot. The first registered decorator receives `source` and the host rendering as `children`, including its source fallback. Never turn unchecked source into markup. See [DiagramReader](../plugin/core/image/diagram.tsx).
- `block`: `recognize(source)` sees single-line standalone Markdown links/images starting with `[` or `![` up to 1,024 characters. Return attributes or `undefined`. The first valid match wins. This adapter exists because local image targets and `thing://` can be lost to native sanitization. Never relax the host URL policy. See [image](../plugin/core/image/spec.ts). Use the registered `Resource` viewer and reader scope for workspace files. Do not overload image syntax for new component types.

## Explicit elements

`element(self, { ...spec, component })` contributes to `Elements` v2. The name is the tag. It is **not** a Markdown matcher. Use `kind: "block"` for a standalone self-closing tag, `container` for paired standalone markers, `inline` for a paired inline tag containing plain words. Only block/container renderers receive `scope`. See [File and Directory](../plugin/core/embed/web.tsx) and [block fixtures](../tests/blocks.mjs).

Pick a unique name. [Registration rules](../plugin/core/schema.ts) require 2–40 ASCII letters or digits starting with an uppercase letter, exclude reserved tags and allow at most 12 attribute names. Keys including `on*`, `src` and `href` are reserved. Attributes are nonblank strings, default 128 characters and at most 512. Unknown keys, braces, angle brackets and ASCII controls below 32 fail validation. A block's `id` is data: core removes one parser HTML namespace prefix. Use `values` or `validate` for semantic checks. Verify URLs separately and never spread arbitrary attributes onto DOM nodes.

## Worker hints and migration from 0.7

`Hints` remains independent. Advertise the syntax the agent should write, not automatic decoration or compatibility spellings. Use `describeElements` with an explicit example, or contribute a static usage line. Never interpolate user content, remote titles or book data.

The web registration API changed: replace `fromBlock` with a separate `kind: "block"` enhancement using `recognize`. Move `match`/`live` to `kind: "text"` enhancements. Replace `allowTag` by registering the explicit element separately. Rebuild and upgrade providers with core; the old registry contract is not interchangeable. Old **messages** need no migration: `![…](thing://…)` and `![…](file.wav)` still render via compatibility readers. These readers do not distinguish old from new messages.

## Visual language

Follow Pi Roam's `pi:page` (“The look”) and the surrounding Transcript. Start with an existing host pattern, not a separate Markdown+ theme.

- Reading enhancements inherit the prose and leave the native link in charge. Use Elanor UI typography and semantic tokens for the surrounding controls, secondary text, borders, focus and spacing. Leave a hosted Thing's own UI to its view.
- Prefer host controls (`IconButton`, `Button`, `Input`, `ImageViewer`) and Pi's `Menu` / `Popover` wrappers. Use the `/v1/web` icon for the **actual action**: `DockToRightIcon` for opening the side pane, `OpenInNewIcon` for a new tab. Brand marks identify services, not actions. Use original local artwork and record its provenance. See [notices](../THIRD_PARTY_NOTICES.md) for the small set of Elanor symbols missing from the 1.12 SDK.
- Reuse `FileCard` where a single truncated line works. For `LinkCard`, a commit subject or document title often **is** the content. Preserve its full text and wrap metadata below it, even at 390px. Keep one real anchor, one tab stop, and a decorative external-link icon. Do not make a second button for the same action.
- Check keyboard focus, touch, narrow layouts, light/dark themes, unavailable states and copy of the underlying answer. Don't put decorations in the Markdown or the agent hint.
