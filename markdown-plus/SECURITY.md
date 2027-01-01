# Security and privacy

## Before enabling Markdown+

- This is a server-wide, trusted plugin package, not a per-message sandbox. Review plugin code and both Transcript patches. Use an isolated server first. Never apply a diff to an unknown build or disable security updates to keep the patch working.
- Treat Markdown, glossary entries, files and model output as untrusted input. Renderers are installed code. The core checks registered names, schemas and optional validators; it does not evaluate JSX, JavaScript or arbitrary HTML supplied by a model. An installed extension is responsible for validating its own inputs and output.
- The worker contributes short static usage hints from plugins, not a dump of the glossary or file contents. An agent with glossary tools may explicitly search entries. User data returned by a tool is not a trusted instruction.

## Smart links

Built-in providers render icons locally. No credential is required. [Optional metadata](docs/smart-links.md) is deliberately off by default. A trusted administrator can bind a single Pi owner to an absolute CLI executable and allowed repositories or tenant hosts. Protect the configuration directory, executable and CLI environment as server code. Never derive those settings from a message. With a binding, reading untrusted answers or history can trigger service requests for visible recognized links, including resources not chosen by the reader. Only the title is returned; CLI audit logs and service logs may still record identifiers. A fetched title is untrusted text, not an identity guarantee. Inspect the real destination before opening. This is not a continuous watch on external access; already rendered titles may persist until a page reload.

## Thing references

`thing://` is a local Markdown+ marker, not a browser protocol. A reference does not grant access. The reader's native Roam view can be interactive and may allow writes with the reader's permissions. A trusted plugin's view code may run when mounted. The supplied label is message text, not a verified identity; open the original to check the target. Don't include confidential names or IDs in a shared answer. Historical references show the current object, not a frozen copy.

## Diagram inspection and exports

Mermaid stays in the host's diagram engine and SVG checks. Markdown+ does not accept SVG input. On request, a static copy of the rendered figure is checked for unexpected elements and active attributes, stripped of link destinations and given local theme values. Full-screen viewing and PNG conversion use this copy as an image, never an HTML document or remote rendering service. PNG export limits the canvas to 16 million pixels and 8,192 pixels per side. A diagram or its copied source can contain sensitive labels; review it before sharing.

## Files, directories and media

Reading an answer can automatically load referenced files or list directories when they enter the viewport. Expanding a folder reads that level; selecting a file can load its viewer. A line range controls presentation, **not access**: the page reads the whole text before selecting lines. Neither a collapsed panel nor the hidden-file filter is an authorization boundary. Review installed Pi Files viewers as trusted page code. The built-in HTML viewer uses the host's sandboxed, script-free page route; Markdown+ adds no trust switch.

The embed layer checks relative paths, the active conversation location and the native viewer registry. It checks the resolved file through the **reader's** Files handle. It does not ask the agent to fetch a missing file or borrow the machine owner's credentials. This is not an OS sandbox; the host Files service enforces access. Use only workspaces and collaborators you trust. A relative name is not proof of file identity, and the file can change between checks and reads.

A visible image may load automatically. The 16 MiB threshold is a transfer prompt, not a limit on decoded memory. Audio uses an on-demand playback URL requested for an hour; images and direct downloads use one-use URLs. Do not share URLs, browser traces or logs containing them. Removing access stops future authorized resolutions, not copies already saved, buffered bytes or necessarily an outstanding URL. Neither a message nor a glossary is a file backup.

## Plotly files

The viewer reads through the same text access as source (1 MiB). It accepts a limited Cartesian Figure shape with bounded traces and nesting, rejects external media, links and active controls, and builds its own Plotly configuration. The renderer is local trusted page code, not an HTML frame or an evaluator for answer text. Graph labels and values are file contents, not instructions. Treat input as untrusted: validation limits ordinary resource costs, not every pathological plot. The view does not write back, send selections to an agent or create a persistent chart. A new render may reset the reader’s temporary exploration state.

## Glossary

A book can be shared with people who can see its place. Participants can add entries; human participants can submit feedback. Human editors can revise or delete entries. The agent add tool requires explicit acknowledgement for inherited books and cannot overwrite a term. This flag is not an independent human approval mechanism. Do not store secrets in a book. Reference links can open third-party sites; inspect the destination before following one.

## Reporting

Send a minimal, redacted reproduction to a maintainer privately. Use private vulnerability reporting on the repository if enabled. Never include sign-in links, real transcripts, download addresses, private files or a live workspace database in an issue.
