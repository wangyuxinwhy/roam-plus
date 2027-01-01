# Smart links: local display, optional metadata

`edic.markdown` includes a reader for native HTTPS links and an explicit `LinkCard` element. Its built-in GitHub and Feishu/Lark adapters use the same [LinkProviders registry](../plugin/core/links/contract.web.ts) for both. Neither requires a separate plugin or a CLI for local display. No URL scheme is added to the host. Use normal Markdown inside prose; leave blank lines around a card:

```markdown
See [the design](https://example.feishu.cn/docx/Example123) and [the fix](https://github.com/owner/repo/pull/42).

https://github.com/owner/repo/pull/42

<LinkCard url="https://github.com/owner/repo/pull/42" label="Review the fix" />
```

- Local matching uses the parsed hostname. The native link still owns navigation, including its query and fragment. Code, unsupported sites and local paths are not rewritten. Hover shows the site's resource identity. Inline labels and formatting survive. Only a single text label equal to the URL can be replaced by a fetched title; the parser doesn't distinguish a bare URL from `[URL](URL)`.
- A card accepts an absolute HTTPS `url` (up to 512 characters; no credentials or non-default port) and optional `label`. It shows the supplied label, resolved title or a local identifier, in that order. An unrecognized site falls back to an ordinary link. A card is not an iframe, a snapshot or a request to fetch an arbitrary web page.
- GitHub supports PRs, issues and commits. Feishu and Lark recognize document, wiki, sheet, base, slide and file paths. Their links and cards use a generic document icon, not a site logo. Icons are drawn locally and may appear even for unrecognized paths on known sites. CLI availability and supported resource types can vary.

## Optional title lookup on a single-owner installation

**Off by default.** GitHub and Feishu title lookups are configured independently. Existing configuration files still apply after an upgrade: review them before switching, especially if an adapter was previously disabled. Read the [security notes](../SECURITY.md) before opting in. Rendering a visible link (including in history) can then run a read using the server machine's CLI account, not necessarily the browser login. Configure this **only** if that exact account is appropriate for the named Pi owner. Do not enable this for an untrusted/shared server. No general per-reader OAuth mapping is provided.

For each desired provider, on the Pi server make a private `~/.config/pi-roam-md-plus/` directory (0700). In it create a regular file owned by the server user, mode 0600. Replace every placeholder. Do not put secrets in the file. The paths must be absolute, trusted `gh` or `lark-cli` executables, usable in the server environment. The person is the Pi **person ID**, not a workspace, session, username or agent.

`github.json`:

```json
{"person":"PERSON_ID","cli":"/absolute/path/to/gh","allow":["owner/repo"]}
```

`feishu.json`:

```json
{"person":"PERSON_ID","cli":"/absolute/path/to/lark-cli","allow":["example.feishu.cn"]}
```

Each `allow` entry is exact (repository name including owner, or tenant hostname; no wildcards). In particular, a tenant hostname limits submitted URL shapes, not the permissions of your CLI account. An accessible wiki may resolve to a different underlying document. Verify which account is active before enabling or switching CLI profiles. Test on a non-sensitive item. To disable, remove the relevant file, then reload open pages to clear already rendered titles.

`admitOwner` and the server-side person check both apply. The server validates the resource independently, strips query and fragment before lookup, and calls `gh api --hostname github.com` or `lark-cli drive +inspect --as user` without a shell. The provider returns only a bounded plain-text title. Identical concurrent lookups share work for that reader. At most four different calls run per provider per active reader; additional calls, errors and timeouts fall back to local rendering. There is no persistent title cache or continuous watch for upstream permission changes. The normal answer copy action still copies the original Markdown.
