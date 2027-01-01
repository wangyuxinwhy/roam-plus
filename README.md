# RoamPlus

Independent plugins for [Pi Roam](https://pi.dev/). Choose the plugin you want; you don't need to install a suite.

| Plugin | What it does | Guide | License |
| --- | --- | --- | --- |
| [Antigravity](roam-agy/) | Use Antigravity models in Pi Roam. | [Setup](roam-agy/README.md#get-started) · [Upgrade](roam-agy/OPERATIONS.md#upgrading) | [MIT](roam-agy/LICENSE) |
| [Roam Connect](roam-connect/) | Give external programs controlled access to Pi Roam. | [Setup](roam-connect/README.md#install-in-pi-roam) · [Permissions](roam-connect/plugins/pi-roam-connect/docs/permissions.md) | [MIT](roam-connect/LICENSE) |
| [Markdown+](markdown-plus/) · **trial** | Preview files, media, links and Things in an answer. | [Compatibility and required patch](markdown-plus/docs/installation.md) · [中文](markdown-plus/README.zh-CN.md) | [MIT](markdown-plus/LICENSE) · [Notices](markdown-plus/THIRD_PARTY_NOTICES.md) |
| [Bash+](bash-plus/) · **experiment** | Let long shell commands run in the background. | [Isolated testing](bash-plus/README.md#隔离验证) | [Source available](bash-plus/plugin/package.json) |
| [Exa](roam-exa/) | Search the web and read pages in Code Mode. | [Setup and usage costs](roam-exa/README.md#setup-and-access) | [MIT](roam-exa/package.json) |
| [Edic Typography](roam-typography/) | Customize fonts and spacing in Preferences. | [Setup and upgrades](roam-typography/README.md#独立安装升级与回退) | [Source available](roam-typography/package.json) |

## Install one plugin

**Markdown+ is a local trial, not a stock Pi Roam plugin.** It requires a manual Transcript patch for Pi Roam 1.12.0 on macOS, build `202612251826`. See the [installation guide](markdown-plus/docs/installation.md). The default artifact contains Markdown+ alone. Glossary is optional.

This repository is **source code**, not an install URL. Follow each plugin's guide. For a local install of Antigravity, Roam Connect, Exa or Typography, extract a reviewed snapshot on the machine running Pi Roam. Open **Plugins → Add plugin** and enter the absolute path to `roam-agy/`, `roam-connect/`, `roam-exa/` or `roam-typography/`. Check the preview before installing. Plugins run trusted code on your server.

- **Exa** requires your own API key. Testing the connection and using tools may incur charges.
- **Typography** includes no fonts. If upgrading from a version that supplied fonts, read the migration instructions before replacing it.
- **Bash+** is for isolated testing. Removing it can interrupt commands and discard unread results. Completion notifications can start another model turn.

- Do not install a second copy of an existing plugin. Check its **Source** first and follow its upgrade guide. Keep the previous copy for rollback.
- **Check now** checks the installed source, not GitHub Releases. Local folders and pinned versions do not follow upstream releases. A Git branch follows its commits. For npm, the default follows `latest` when the server runtime includes npm.
- The npm packages are not published yet. Existing releases and the separate Roam Connect Node client remain at their original locations.

## 按需安装

RoamPlus 是多个独立插件的源码仓库。只需要一个插件时，请按上表查看该插件的安装说明。不要把这个仓库的网址当作整套插件的安装地址。安装 Antigravity、Roam Connect、Exa 或 Typography 时，在运行 Pi Roam 的机器上解压经过核对的源码快照，打开「插件 → 添加插件」，输入对应模块目录的绝对路径，在预览中核对插件和依赖。

Exa 测试连接和调用工具都可能计费。Typography 不含字体，旧用户请先看升级说明。Bash+ 仅供隔离实验，移除时可能中断命令并丢失未读结果。

**Markdown+ 为源码试用版**，需要 Pi Roam 1.12.0 的指定 macOS 构建 `202612251826` 和手动安装的 Transcript 补丁。请按[安装说明](markdown-plus/docs/installation.md)构建默认单插件版或含可选术语库的完整版本。

已安装旧版请先查看来源，按升级指引换源并保留回退副本，不要重复安装。原生「检查更新」以安装来源为单位，本地目录和固定版本不会跟随远端更新。独立 npm 安装入口尚未开放。

## Build from source

Use a Git checkout and Node.js ≥ 26.15.1. The root manifest selects only Markdown+ for local builds. It is not a catalog or an installation shortcut. [Local builds and npm packaging](docs/plugins/rules.md) are separate from publication.

## Licenses

Licenses apply per module. See the respective notices and manifests above. Public visibility alone does not grant a redistribution license. Bash+ and Typography retain their existing `UNLICENSED` metadata.

[CI](.github/workflows/ci.yml) checks pull requests and pushes to `main`. [Release one plugin](.github/workflows/release.yml) is a separate, manually dispatched workflow. It defaults to a preview; merging code never publishes a package. See [release instructions](docs/plugins/rules.md#release-one-plugin).

## Feedback

[Report a bug](https://github.com/wangyuxinwhy/roam-plus/issues) or [ask a question](https://github.com/wangyuxinwhy/roam-plus/discussions). Include the plugin name, Pi Roam version, operating system, installation method and a minimal example with synthetic data. Never post credentials, profiles, private conversations or documents. See [security reporting](SECURITY.md) for sensitive issues.
