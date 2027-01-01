// A separate process bounds the whole test run, including registration, browser startup and teardown.
// Node's per-test timeout alone does not cover a stuck import or a worker that fails to exit.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const suiteTimeoutMs = 180_000;
const page = process.argv[2] === "--page";
const stage = page ? mkdtempSync(join(tmpdir(), "edic-exa-page-test-")) : undefined;

try {
	// Keep node_modules out of the staged plugin to avoid duplicate Chord contracts in the page build.
	if (stage) {
		for (const name of readdirSync(".")) {
			if (name === "test" || /^(plugin|package)\.json$|\.tsx?$/.test(name)) {
				cpSync(name, join(stage, name), { recursive: true });
			}
		}
	}
	const folder = join(stage ?? ".", "test");
	const files = readdirSync(folder)
		.filter((name) => name.endsWith(page ? ".test.tsx" : ".test.ts"))
		.map((name) => join(folder, name));
	if (!files.length) throw new Error(`No tests found in ${folder}`);

	const args = [
		"--disable-warning=ExperimentalWarning",
		"--import",
		"@earendil-works/pi-roam/v1/testing/register",
		"--test",
		"--test-timeout=120000",
		...(page ? ["--test-force-exit"] : []),
		...process.argv.slice(page ? 3 : 2),
		...files,
	];
	// On POSIX give the runner its own group so a deadline also stops its test workers.
	const grouped = process.platform !== "win32";
	const child = spawn(process.execPath, args, {
		detached: grouped,
		stdio: "inherit",
		env: page ? { ...process.env, NODE_PATH: resolve("node_modules") } : process.env,
	});
	const stop = () => {
		if (child.pid === undefined) return;
		try {
			process.kill(grouped ? -child.pid : child.pid, "SIGKILL");
		} catch (error) {
			if (error.code !== "ESRCH") throw error;
		}
	};
	const deadline = setTimeout(() => {
		console.error(`Exa test suite exceeded ${suiteTimeoutMs} ms`);
		process.exitCode = 124;
		stop();
	}, suiteTimeoutMs);
	process.once("SIGINT", stop);
	process.once("SIGTERM", stop);
	try {
		const [status] = await once(child, "exit");
		process.exitCode ??= status ?? 1;
	} finally {
		clearTimeout(deadline);
		process.off("SIGINT", stop);
		process.off("SIGTERM", stop);
	}
} finally {
	if (stage) rmSync(stage, { recursive: true, force: true });
}
