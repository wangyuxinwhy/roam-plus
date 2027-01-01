# Changelog

## [0.1.1]

- Declare the similarity verb as `find-similar`. The public Code Mode name `edic__exa__tools__find_similar`, saved `find_similar` switch and v1 contracts stay unchanged.
- Guide agents to read one tool at a time and filter large responses before returning or storing excerpts.
- Integrate the standalone 0.1.0 source in RoamPlus without changing plugin, Thing, storage or Code Mode identities. Fix duplicate English and Simplified Chinese settings messages.
- Require removal of the saved key before switching endpoints, reject HTTP redirects and credentialed page URLs, and clear stale key drafts after endpoint changes.
- Preserve sanitized API diagnostics across the server/worker link, redact direct key echoes in successful responses, and reject missing result arrays and invalid calendar dates.
- Extend local regression coverage for overrides, disabled connections, secret retirement, HTTP handling and the settings page. Bound the entire test run as well as individual tests.

## [0.1.0]

- Initial release of `edic.exa` for Pi Roam `1.12.0`:
  - `ExaConnectionKind` (`edic.exa.connection`) with `pi.secrets` vaulted API key, request defaults, and manual connection testing.
  - `ExaToolsKind` (`edic.exa.tools`) with `search`, `contents`, and `find_similar` behind Code Mode (`edic__exa__tools`).
  - Zero third-party runtime dependencies using Node native `fetch` with bounded response reading and error classification.
