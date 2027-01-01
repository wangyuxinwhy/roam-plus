# RoamPlus

Independent plugins for [Pi Roam](https://pi.dev/). Choose the plugin you want; you don't need to install a suite.

| Plugin | What it does | Guide | License |
| --- | --- | --- | --- |
| [Antigravity](roam-agy/) | Use Antigravity models in Pi Roam. | [Setup](roam-agy/README.md#get-started) · [Upgrade](roam-agy/OPERATIONS.md#upgrading) | [MIT](roam-agy/LICENSE) |
| [Roam Connect](roam-connect/) | Give external programs controlled access to Pi Roam. | [Setup](roam-connect/README.md#install-in-pi-roam) · [Permissions](roam-connect/plugins/pi-roam-connect/docs/permissions.md) | [MIT](roam-connect/LICENSE) |

## Install one plugin

This repository is the **source code**, not an install URL. Use the guide for the plugin you want. For a local install, extract a reviewed snapshot on the machine running Pi Roam, then open **Plugins → Add plugin** and enter the absolute path to `roam-agy/` or `roam-connect/`. Check the preview before installing. Plugins run trusted code on your server.

- Do not install a second copy of an existing plugin. Check its **Source** first and follow its upgrade guide. Keep the previous copy for rollback.
- **Check now** checks the installed source, not GitHub Releases. Local folders and pinned versions do not follow upstream releases. A Git branch follows its commits. For npm, the default follows `latest` when the server runtime includes npm.
- We are moving the projects here in stages. No RoamPlus npm package is announced here yet. Existing releases and the separate Roam Connect Node client remain at their original locations.

## 按需安装

RoamPlus 是多个独立插件的源码仓库。只需要一个插件时，请按上表查看该插件的安装说明。不要把这个仓库的网址当作整套插件的安装地址。在运行 Pi Roam 的机器上解压经过核对的源码快照，打开「插件 → 添加插件」，输入 `roam-agy/` 或 `roam-connect/` 的绝对路径，在预览中核对插件和依赖。

已安装旧版请先查看来源，按升级指引换源并保留回退副本，不要重复安装。原生「检查更新」以安装来源为单位，本地目录和固定版本不会跟随远端更新。各模块正分批迁入，独立 npm 安装入口尚未开放。

## Feedback

[Report a bug](https://github.com/wangyuxinwhy/roam-plus/issues) or [ask a question](https://github.com/wangyuxinwhy/roam-plus/discussions). Include the plugin name, Pi Roam version, operating system, installation method and a minimal example with synthetic data. Never post credentials, profiles, private conversations or documents. See [security reporting](SECURITY.md) for sensitive issues.
