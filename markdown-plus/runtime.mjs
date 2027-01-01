// Manual operator tool. Only apply and undo may write to the extracted runtime.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync as read,
	realpathSync,
	renameSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const command = process.argv[2] ?? "status";
assert.ok(
	process.argv.length <= 3 && ["status", "test", "apply", "undo"].includes(command),
	"Usage: node runtime.mjs [status | test | apply | undo]",
);
assert.equal(process.platform, "darwin", "Only the pinned macOS distribution is supported");

const app = "/Applications/Pi Roam.app";
const pin = "5d384d0639b4986f419b418bb3c35e82244a4240e8e81b5ee20ff7b8df262ec0";
const version = "1.12.0";
const build = "202612251826";
const files = [
	"plugins/transcript/contract.web.ts",
	"plugins/transcript/answer-markdown.tsx",
	"plugins/transcript/rows/answer-row.tsx",
];
const patches = fileURLToPath(new URL("./patches/", import.meta.url));
const hash = (b) => createHash("sha256").update(b).digest("hex");
const states = ["stock", "AnswerBody", "AnswerBody + scope"];
const sums = ["pi-roam-1.12.0.sha256", "patched.sha256", "scoped.sha256"].map((name) => {
	const table = new Map();
	for (const line of read(join(patches, name), "utf8").trim().split("\n")) {
		const [sum, file] = line.split("  ");
		assert.ok(files.includes(file) && !table.has(file) && /^[a-f0-9]{64}$/.test(sum), `Invalid ${name}`);
		table.set(file, sum);
	}
	assert.equal(table.size, files.length, `Incomplete ${name}`);
	return table;
});
const chain = ["pi-roam-1.12.0.patch", "answer-scope.patch"];

function checkedRoot(bundle) {
	assert.equal(hash(read(join(bundle, "MANIFEST"))), pin, "Different distribution");
	const root = join(bundle, "pi-roam/node_modules/@earendil-works/pi-roam");
	assert.equal(realpathSync(root), root, "Unexpected runtime path");
	assert.equal(JSON.parse(read(join(root, "package.json"))).version, version, "Different Pi Roam version");
	assert.equal(JSON.parse(read(join(root, "build.json"))).build, build, "Different Pi Roam build");
	assert.equal(JSON.parse(read(join(root, "../elanor-markdown/package.json"))).version, "0.3.1", "Different Elanor Markdown");
	return root;
}

function current(dir, i) {
	const path = join(dir, files[i]);
	assert.equal(realpathSync(path), path, "No symlink targets");
	return read(path);
}

function snapshot(dir) {
	const bytes = files.map((_, i) => current(dir, i));
	const hashes = bytes.map(hash);
	const state = sums.findIndex((table) => files.every((f, i) => hashes[i] === table.get(f)));
	assert.notEqual(state, -1, "Unrecognized or incomplete Transcript; refusing to write");
	return { state, bytes };
}

function withCopy(content, run) {
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "md-stage-")));
	try {
		for (const [i, file] of files.entries()) {
			const dest = join(temp, file);
			mkdirSync(dirname(dest), { recursive: true });
			writeFileSync(dest, content[i], { flag: "wx" });
		}
		return run(temp);
	} finally {
		rmSync(temp, { recursive: true, force: true });
	}
}

function replace(path, buf) {
	const part = path + "." + randomUUID() + ".tmp";
	try {
		writeFileSync(part, buf, { flag: "wx", mode: statSync(path).mode & 0o777 });
		renameSync(part, path);
	} catch (error) {
		rmSync(part, { force: true });
		throw error;
	}
}

function change(dir, desired, install = replace) {
	const before = snapshot(dir);
	if (before.state === desired) return;
	// patch never runs in the destination. Check the exact intermediate state in both directions.
	const after = withCopy(before.bytes, (temp) => {
		const step = desired > before.state ? 1 : -1;
		for (let state = before.state; state !== desired; state += step) {
			const patch = chain[Math.min(state, state + step)];
			execFileSync("/usr/bin/patch", ["-p1", "-F", "0", step > 0 ? "-N" : "-R", "-i", join(patches, patch)], {
				cwd: temp,
				stdio: "pipe",
			});
			assert.equal(snapshot(temp).state, state + step);
		}
		return snapshot(temp);
	});
	const changed = [];
	try {
		for (const i of files.keys()) {
			assert.ok(current(dir, i).equals(before.bytes[i]), "File edited concurrently");
			if (before.bytes[i].equals(after.bytes[i])) continue;
			install(join(dir, files[i]), after.bytes[i]);
			changed.push(i);
		}
		assert.equal(snapshot(dir).state, desired);
	} catch (error) {
		// Restore only our own writes. Try every file even if one cannot be restored.
		const errors = [error];
		for (const i of changed.reverse()) {
			try {
				assert.ok(current(dir, i).equals(after.bytes[i]), `Concurrent edit: ${files[i]}`);
				replace(join(dir, files[i]), before.bytes[i]);
			} catch (failure) {
				errors.push(failure);
			}
		}
		if (errors.length > 1) throw new AggregateError(errors, "Rollback incomplete; check your backup before restarting");
		throw error;
	}
}

function test(stock) {
	withCopy(stock, (temp) => {
		for (const desired of [1, 1, 2, 2, 1, 0, 2, 0, 0]) {
			change(temp, desired);
			assert.equal(snapshot(temp).state, desired);
		}
		assert.deepEqual(snapshot(temp).bytes, stock);
		// Fail the third replacement after two real renames in the disposable copy.
		const failThird = (path, bytes) => {
			if (path === join(temp, files[2])) throw new Error("Simulated write failure");
			replace(path, bytes);
		};
		assert.throws(() => change(temp, 2, failThird), /Simulated write failure/);
		assert.deepEqual(snapshot(temp).bytes, stock);
		writeFileSync(join(temp, files[2]), "mismatch");
		for (const desired of [2, 0]) {
			assert.throws(() => change(temp, desired), /refusing to write/);
			assert.deepEqual(files.map((_, i) => current(temp, i)), [stock[0], stock[1], Buffer.from("mismatch")]);
		}
	});
	console.log("PASS: idempotent patch, exact undo, rollback on write failure, refusal on drift");
}

execFileSync("/usr/bin/codesign", ["--verify", "--strict", app], { stdio: "pipe" });
const source = checkedRoot(join(app, "Contents/Resources/runtime"));
const stock = snapshot(source);
assert.equal(stock.state, 0, "Expected stock Transcript in Pi Roam.app");
if (command === "test") {
	test(stock.bytes);
} else {
	const runtime = join(homedir(), "Library/Application Support/Pi/runtime", pin);
	const root = checkedRoot(runtime);
	if (command === "apply") change(root, 2);
	if (command === "undo") change(root, 0);
	console.log(`Pi Roam ${version} (${build}):`, states[snapshot(root).state]);
}
