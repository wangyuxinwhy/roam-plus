# Third-party notices

The lake illustration in [tests/lake.png](tests/lake.png) was created for this project and is included under the project [MIT license](LICENSE). The audio tests synthesize silent PCM at runtime. [The preview](docs/preview.png) combines crops of the plugin UI from a disposable Pi Roam test instance with sample data. [Workspace](docs/workspace.png) and [Smart links](docs/smart-links.png) are cropped from the synthetic examples in `tests/workspace.mjs` and `tests/links.mjs` on an isolated Pi Roam instance. Files, directories, repository and tenant examples, and CLI responses are fixtures. Smart links includes the GitHub mark noted below. No third-party audio, font files or runtime binaries are bundled.

## Pi Roam

The two `.patch` files in [patches/](patches/) contain excerpts from
[Pi Roam's Transcript plugin](https://github.com/earendil-works/pi/tree/6549fef836a13f6e9e8a073761c809616e5dd19a/apps/roam/plugins/transcript)
by Earendil Inc. They add an optional answer-body slot, a fallback to the native renderer
and the session/conversation scope. The patch target is the **distributed build**
specified in [Installation](docs/installation.md), not a Git checkout. This repository
does not redistribute the Pi Roam runtime or its dependencies.

[Pi license](https://github.com/earendil-works/pi/blob/6549fef836a13f6e9e8a073761c809616e5dd19a/LICENSE):

```text
MIT License

Copyright (c) 2026 Earendil Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Material Symbols

The ten unchanged SVG paths in `plugin/core/symbols.tsx` are from Google Material Symbols Outlined via `@earendil-works/elanor-icons-react` 0.1.0. Copyright Google LLC. Adapted to an inline React renderer. See the [license](plugin/core/material/LICENSE), [notice](plugin/core/material/NOTICE) and [upstream revision](plugin/core/material/provenance.json).

## Document icon

The generic folded-page glyph for Feishu and Lark links and cards is an original drawing in `plugin/core/links-feishu/web.tsx`, included under the project [MIT license](LICENSE). It is not the service's logo.

## GitHub mark

[Octicons mark-github-16](https://github.com/primer/octicons/blob/29e4a4b83fd280f6bb05ac903e5ea36aa80001b7/icons/mark-github-16.svg), embedded in `plugin/core/links-github/web.tsx`. Used only to identify links to GitHub. No endorsement is implied, and no trademark rights are granted.

```text
MIT License

Copyright (c) 2026 GitHub Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Plotly.js Cartesian

[Plotly.js](https://github.com/plotly/plotly.js/tree/v4.4.0) © Plotly, Inc., MIT.
[License](plugin/core/embed/vendor/plotly-LICENSE). The [local browser build](plugin/core/embed/vendor/plotly-cartesian.min.js)
retains the upstream notices at its end. Its source is `plotly-cartesian.min.js` from
[`plotly.js-cartesian-dist-min@4.4.0`](https://registry.npmjs.org/plotly.js-cartesian-dist-min/-/plotly.js-cartesian-dist-min-4.4.0.tgz),
SHA-256 `c03ea1ed31c355708859875005af6d23de1ada4571be948b5ff1c7e2c10ed8b7` before adaptation.
The distributed copy replaces the UMD wrapper and `window.Plotly` assignment with a lazily invoked ES module factory,
and omits consumption/deletion of the page's shared `window.PlotlyLocales` queue. There is no CDN dependency.

**Ship both `plotly-LICENSE` and [plotly-THIRD-PARTY.txt](plugin/core/embed/vendor/plotly-THIRD-PARTY.txt) with the viewer.**
The second file includes the licenses and credits for bundled code, including `ieee754@1.2.1`
(BSD-3-Clause, Fair Oaks Labs, Inc.). The short comments in the minified file are not a substitute.

For an upgrade, compare the pristine minified file with the one in the corresponding `plotly.js`
npm archive. Inventory the `// node_modules/…` file markers in its unminified Cartesian sibling,
not just the comments at the end of the minified file or the entire dependency list of Plotly.
Resolve those paths against the release tag's `package-lock.json`, verify the archives against
`integrity`, and review their license files, embedded credits and Plotly's own copied sources.
Update the notices and the offline checks in `tests/plotly-figure.mjs` together. Recheck CSP,
reapply only the boundary changes above, and verify the viewer in a disposable Pi.
