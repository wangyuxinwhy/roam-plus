// Check before loading any Pi module: the test driver chooses its browser at import time.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { constants } from "node:fs";
import { access, cp, lstat, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { userInfo } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";

const [, , mode, source] = process.argv;
const upgrade = mode === "--upgrade";
assert(
	(!mode && process.argv.length === 2) || (upgrade && process.argv.length === 4 && isAbsolute(source)),
	"Usage: node test/run-page.mjs [--upgrade <absolute-path-to-old-source>]",
);

const shell = join(
	userInfo().homedir,
	"Library/Caches/ms-playwright/chromium_headless_shell-1243/chrome-headless-shell-mac-arm64/chrome-headless-shell",
);
assert.equal(process.platform, "darwin");
assert.equal(process.arch, "arm64");
assert.equal(process.env.CHROMIUM_BIN ?? shell, shell, "No other browser may run this test");
assert.equal(await realpath(shell), shell);
await access(shell, constants.X_OK);

// Re-audit on a Pi upgrade: no Chrome fallback with CHROMIUM_BIN; mkdtemp under TMPDIR,
// --user-data-dir, --use-mock-keychain and --password-store=basic on every launch.
const testing = import.meta.resolve("@earendil-works/pi-roam/v1/testing");
for (const [name, hash] of Object.entries({
	"chromium-path": "b3f15029a7901a30c8c98fd230e787f098358751cd049ad81bdfd061d7dd8155",
	browser: "e3f5a368cacb1dbf3b2b57c12a4a14916f713fc7377406866e572cd3fabc7216",
})) {
	const source = await readFile(new URL(`./testing/${name}.js`, testing));
	assert.equal(createHash("sha256").update(source).digest("hex"), hash, `Review Pi's ${name}.js before running`);
}

const dir = await mkdtemp("/private/tmp/lt-page-");
try {
	const home = join(dir, "home");
	await mkdir(home);
	const env = {
		PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
		HOME: home,
		TMPDIR: dir,
		CHROMIUM_BIN: shell,
		PI_ROAM_BROWSER_TESTS: "1",
		PI_ROAM_SHOTS: join(dir, "shots"),
	};
	if (upgrade) {
		// Never load a changing source tree. The packer checks the staged code, CSS and font manifest
		// against the known snapshot before the browser test can run either copy.
		const legacy = join(dir, "legacy");
		await mkdir(legacy);
		for (const name of [
			"plugin.json",
			"package.json",
			"plugin.ts",
			"contract.ts",
			"web.tsx",
			"server.ts",
			"typography.css",
			"fonts.css",
			"fonts",
		]) {
			await cp(join(source, name), join(legacy, name), {
				recursive: true,
				filter: async (path) => {
					const file = await lstat(path);
					if (name !== "fonts") return file.isFile();
					return (
						file.isDirectory() ||
						(file.isFile() && /^fonts\/[a-z0-9/-]+(?:\.woff2|-LICENSE\.txt)$/i.test(relative(source, path)))
					);
				},
			});
		}
		execFileSync(process.execPath, ["scripts/pack-upgrade.mjs", legacy, join(dir, "candidate")], {
			env,
			stdio: "inherit",
			timeout: 30_000,
		});
	}
	const child = spawn(
		process.execPath,
		[
			"--disable-warning=ExperimentalWarning",
			"--import",
			"@earendil-works/pi-roam/v1/testing/register",
			"--test",
			upgrade ? "test/upgrade.page.test.ts" : "test/page.test.ts",
		],
		{
			detached: true,
			stdio: "inherit",
			env,
		},
	);
	// The test closes its own server and browser. Bound even a hung startup or teardown.
	function stop() {
		if (!child.pid) return;
		try {
			process.kill(-child.pid, "SIGKILL");
		} catch (error) {
			if (error.code !== "ESRCH") throw error;
		}
	}
	for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.once(signal, stop);
	const deadline = setTimeout(stop, 120_000);
	try {
		const [status, signal] = await once(child, "exit");
		if (signal) throw new Error(`Page test interrupted or timed out (${signal})`);
		process.exitCode = status;
	} finally {
		clearTimeout(deadline);
		stop();
	}
} finally {
	await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}
