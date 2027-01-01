# Contributing

Start with the [architecture](docs/architecture.md) and the [isolated test setup](docs/testing.md). Run tests on a disposable copy, not a working Pi server. Do not install npm dependencies inside the plugin source or publish the package.

- Prefer ordinary Markdown over new tags. Keep the underlying text useful on its own.
- Leave native links, mentions, copy, quote and unfinished blocks alone. A faulty or missing extension must not take down the answer.
- Match the host typography and both themes. Keep frequent actions visible; group secondary actions in a trailing **•••** menu, or omit the menu if empty.
- Use the current reader's access and the actual conversation location. Never convert a local path into an unrestricted URL.
- Include a focused regression test. For rendering changes, check streaming, reload, copy and missing-provider behavior. For resources, also test a denied reader and access revocation.
- Use synthetic fixtures only. Do not include instance configuration, account names, host paths, real logs or recordings. Explain the scenario and any compatibility constraints in the change description.

The two patch files are specific to one distribution. Preserve their original context and checksums. A new host build requires a separate compatibility review; do not relax the guards to make a test pass.
