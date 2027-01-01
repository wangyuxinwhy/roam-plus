# RoamPlus · Building plugins

## 本地版本交付

**合并只改变源码。** 让 Pi 指向仓库外固定版本的安装目录，而不是开发树、分支、可变软链接或临时工作树。每个模块独立交付；要替换的是一份完整来源，包括它提供的插件集合，不是几个刚改过的文件。同一个 Markdown+ 提交可以产出含或不含术语库的两种制品，不能只凭版本号区分。

**本机试用不等于对外发布。** 需要用户验收时，直接从 worktree 已提交的本地分支构建独立候选，不必先合入 `main`。用提交和制品摘要标识试用内容，保留可回退的旧版。反馈有修改就换新候选；用户明确验收后再定正式版本、打发布标签并按授权发布 GitHub Release。发布前核对最终制品与验收候选的差异，若行为或安装范围变了，重新验证并请用户确认受影响的部分。

用 Node.js ≥ 26.15.1 从仓库根构建。下面假设已审阅并验证当前提交；`RELEASES` 是仓库外已存在的私有目录，`INSTALLED_SOURCE` 是要比较的来源路径。使用无符号链接的真实路径。

```sh
rev=$(git rev-parse --verify 'HEAD^{commit}')
out="${RELEASES:?}/roam-agy-$rev"
node scripts/release.mjs build roam-agy "$rev" "$out"
node scripts/release.mjs verify "$out"
# 只读比较 Pi 报告的实际目录；不按目录名猜版本
node scripts/release.mjs verify "$out" "${INSTALLED_SOURCE:?}"
```

- 模块名用[清单](../../README.md)中的顶层目录名。Markdown+ 默认取该提交根清单，只有明确需要整包时追加 `--all`。其余模块使用各自独立源。不要顺便扩装插件或更改启停选择。
- 只把新目录里的 `source/` 交给 Pi。旁边的 `manifest.json` 记录提交、变体、包和插件版本、依赖、文件及树摘要。核验比对文件名和内容，不证明来源可信、权限正确或已经加载。已有独立源可直接比较，不为换目录名重装。发现差异，先说明实际组合，不能编辑旧清单冒充新版。
- **切换前**，核对实际来源、各层生效的开关、依赖和宿主构建及补丁。合并或移除插件 ID 时，先查谁仍依赖旧 ID（`neededBy`），以及新开关能否保留原来的限制。不能保留就先不切：Pi 1.12.0 中，即使依赖已经缺失，使用方仍可能显示 `loaded`。用候选的副本演练原版本升级与回退，重点验证有状态的任务、身份、用户数据与拒绝权限。运行源仍是开发树时，先固定完整旧版，不能等合并改了文件再把当前目录当回退。若旧目录含未提交改动或额外资源，不能假定 Git 能还原它。
- **切换和验收**，只切目标来源，同 ID 单活。定向移除再安装并非原子操作，先处理实际在途工作。核对宿主交付范围、唯一来源、启停与加载状态、页面错误和关键行为，再比对实际目录。失败先查实际状态，再恢复可兼容的旧制品和必要数据，复验同一行为。不能把重装当成数据回滚。
- **退役**，在用目录不就地改写；新版本验收后仅保留仍被引用或有明确回退用途的副本。回退窗口结束且没有依赖时，清除自己创建的过期制品及其清单。

**反例：重新检查不等于升级。** 在 Pi Roam 1.12.0 的隔离副本中，仅改 Markdown+ 的 `package.json` 版本就使 8 项都进入 `needs_install`。单项 `Check again` 即使返回 `applied` 也未清除它；还原文件后还出现过插件全部 `loaded` 但来源仍为 `failed`。所以分别查来源、加载和真实功能，不为修正版本号原地改包。

**反例：只换路径也会中断任务。** 在原版 Pi Roam 1.12.0 隔离环境中，将 Bash+ 0.1.0 的同一份代码从目录 A 换到 B 再换回。即使 Worker PID 不变、两次交付都成功，移除旧源仍终止了运行中的命令，清掉了尚未投递的通知和内存结果。回退只能恢复后续接单能力。切换前要能防止新任务进入，确认存量命令、结果和通知已处理；仅看当前会话的列表或 Worker 状态不够。缺少这一条件时，应隔离开发，不能直接改在用路径。

## Build an npm tarball locally

With Node.js ≥ 26.15.1, npm, Git and tar, run these commands at the repository root. `RELEASES` must be an existing private directory outside any checkout. The output folder must be new. Use a reviewed commit, not a moving ref.

```sh
node --test scripts/*.test.mjs
rev=$(git rev-parse --verify 'HEAD^{commit}')
node scripts/pack-npm.mjs markdown-plus "$rev" "${RELEASES:?}/markdown-$rev"
node scripts/pack-npm.mjs glossary "$rev" "${RELEASES:?}/glossary-$rev"
node scripts/pack-npm.mjs roam-agy "$rev" "${RELEASES:?}/antigravity-$rev"
node scripts/pack-npm.mjs roam-connect "$rev" "${RELEASES:?}/connect-$rev"
node scripts/pack-npm.mjs roam-exa "$rev" "${RELEASES:?}/exa-$rev"
# Private packages for local testing only:
node scripts/pack-npm.mjs bash-plus "$rev" "${RELEASES:?}/bash-$rev"
node scripts/pack-npm.mjs roam-typography "$rev" "${RELEASES:?}/typography-$rev"
```

Each command builds one independent npm source. The package names are proposed, not installation instructions. `pack-npm.mjs` stages an explicit file list, runs `npm pack` offline without lifecycle scripts and checks every tar member. Compare `manifest.json`, licenses, plugin identity, Pi peer and tarball digest against the reviewed release before testing the archive in isolation. It neither signs nor publishes packages. Do not publish the development workspace or the separate Connect client by mistake.

**Markdown+ and Glossary:** the npm targets are separate, unlike a local `--all` folder. Both require the [exact patched host](../../markdown-plus/docs/installation.md). Install and enable Markdown+ first. Remove Glossary first. A missing prerequisite can leave Glossary listed as loaded without working annotations. Its small copy of the shared contracts and icons contains no second reader. For a registry change, check old Markdown+ with new Glossary and new Markdown+ with old Glossary before updating the pinned contract digests.

The Markdown+ and Glossary tarballs link to the exact source commit. Keep that commit fixed when reproducing a reviewed artifact: a different commit can change the README and therefore the tarball digest, even with no plugin code changes.

Pi Roam checks updates per installed source. A version of the desktop application without npm in its server runtime cannot install an `npm:` source just because your shell can run npm. A local source is not a workaround for automatic updates.

## Release one plugin

[Check plugins](../../.github/workflows/ci.yml) runs on pull requests and pushes to `main` without publishing credentials. It also runs on the exact commit selected for delivery. Linux checks do **not** exercise the patched macOS desktop, real user data or credentials. Confirm the relevant installation, upgrade, permissions and rollback behavior separately. Obtain user acceptance where required before versioning or releasing.

1. Select **Actions → Release one plugin → Run workflow**, branch `main`, one product and **preview**. Download the candidate archive and `manifest.json` from that run. Review its contents and test the actual package. Preview creates neither a tag nor an npm version. Bash+ and Edic Typography are private candidates, not publishable packages.
2. After approval, select **release** for that product on the same `main` commit. Copy the accepted preview’s `commit:sha256` approval line and enter user-facing release notes. A changed digest requires a fresh review. The workflow checks the digest, runs CI, and passes the same artifact to the publish job. No branch push, PR or tag alone can trigger publication.
3. The `npm` environment allows only the `main` branch. Use [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/) on GitHub-hosted runners: owner `wangyuxinwhy`, repository `roam-plus`, workflow `release.yml`, environment `npm`, allow **npm publish**. Configure this per package. Do not add a long-lived npm token to Actions. The publish job gets an OIDC identity, not repository write access.
4. Only after npm reports the matching SHA-512 integrity does a separate job create a GitHub Release, with the module tag (e.g. `antigravity-v1.2.3`), exact `.tgz` and manifest. A retry can finish archiving an identical published version. A different tarball at the same version, a conflicting tag or a proposed downgrade stops the release. If the tag already exists, stop. Compare its commit and the hashes of both assets with this run. Only an exact match counts as complete. For an incomplete draft or a tag without a release, verify the target, then finish that draft or attach the original artifacts to the verified tag manually. Never move a published tag.

**First publication:** npm requires an existing package to configure a trusted publisher. For an approved first release, a maintainer with scope permissions and 2FA must publish the reviewed `.tgz` from the preview in a clean directory using `npm publish ./<archive>.tgz --access public --ignore-scripts --registry=https://registry.npmjs.org/`. Check the public integrity, then dispatch **release** on the same commit to archive those exact bytes. Set up the trusted publisher before the next version; npm requires a first successful trusted publish within two days of creating a new trust configuration. An npm login on a development machine does not authenticate a GitHub runner.
