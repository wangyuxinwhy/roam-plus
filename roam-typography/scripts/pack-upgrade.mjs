// A local, optional deployment copy. Never import or execute the old source or edit either input tree.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFile, lstat, mkdir, readdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const [, , source, destination] = process.argv;
assert(
	source && destination && isAbsolute(source) && isAbsolute(destination),
	"Usage: node scripts/pack-upgrade.mjs <absolute-path-to-old-source> <new-absolute-directory>",
);
const old = await realpath(source);
const plugin = fileURLToPath(new URL("../", import.meta.url));
const output = join(await realpath(dirname(destination)), basename(destination));
for (const root of [old, plugin])
	assert(relative(root, output).startsWith("../"), "Output must be outside the source trees");

const sha = (data) => createHash("sha256").update(data).digest("hex");
const read = async (path) => {
	const file = join(old, path);
	assert((await lstat(file)).isFile() && (await realpath(file)) === file, `Unexpected source: ${path}`);
	return readFile(file);
};
// Two 0.1.0 sources can mean different things. Only this revision defines the import offered here.
const snapshot = {
	"web.tsx": "d5e24bef77bba09b0f85d8edeacf18254dc53a1b95e1af15febf54d5e10b68d4",
	"typography.css": "3eaa11ca3b5f842a595102d2f266d5800c7b6699ab1a5ccc05110a0a523e7e50",
	"contract.ts": "bc353071bdbd82ba5087b096968212ae5806b8b14a52e127d4433ae897a87932",
	"plugin.ts": "6a637ca5c22eaf673a2623bf63219f749d7ced2c5c6afb892faa57a53ce6a1b2",
	"server.ts": "07a5d791b19cdb708e2325a8b7c7fda7dcb1bba527bc7c5ab4a5ecaca53ffaf0",
	"plugin.json": "c9c3ee8ab5dc3aee096fff6fd479bb50c659ec1d317714736dea65a001c31a67",
	"package.json": "d8e0d08d4e85a96cf8833fcd9ffeb628d15444fc2fb0e2dc1a84a2eb82cbd1fd",
};
for (const [file, expected] of Object.entries(snapshot))
	assert.equal(sha(await read(file)), expected, `Unknown 0.1.0 source: ${file}`);
const css = await read("fonts.css");
assert.equal(sha(css), "c68f201e2f6cabcf5bf15bf18cb5d2f4ede0136124dfa5a07e1d4e5467c1a61f", "Unexpected fonts.css");
const fonts = join(old, "fonts");
assert((await lstat(fonts)).isDirectory());
const assets = new Map();
for (const entry of await readdir(fonts, { recursive: true, withFileTypes: true })) {
	if (entry.isDirectory()) continue;
	const file = relative(old, join(entry.parentPath, entry.name));
	assert(entry.isFile() && /^fonts\/[a-z0-9/-]+(?:\.woff2|-LICENSE\.txt)$/i.test(file), `Unexpected asset: ${file}`);
	assets.set(file, await read(file));
}
const list = [...assets.keys()]
	.sort()
	.map((file) => `${sha(assets.get(file))}  ${file}\n`)
	.join("");
assert.equal(
	sha(list),
	"a153e27219320bfe95d343adefb07114b6c1b496ca287e70b7d8e9846a9d6ab1",
	"Unexpected fonts or OFL notices",
);
await mkdir(output, { mode: 0o700 });
try {
	for (const file of [
		"README.md",
		"package.json",
		"tsconfig.json",
		"plugin.json",
		"plugin.ts",
		"contract.ts",
		"server.ts",
		"web.tsx",
		"fonts.ts",
		"messages.ts",
		"typography.css",
	]) {
		await copyFile(join(plugin, file), join(output, file));
	}
	for (const [file, bytes] of assets) {
		await mkdir(dirname(join(output, file)), { recursive: true });
		await writeFile(join(output, file), bytes);
	}
	await writeFile(join(output, "fonts.css"), css);
	await writeFile(
		join(output, "snapshot.ts"),
		`import "./fonts.css";
import type { Legacy } from "./contract.ts";
// Explicit import only. The old source's active look, not a default or a personal record.
export const snapshot: Legacy | null = {
	mode: "on", ui: "mdx", chat: "mdx", docs: "mdx", code: "mdx", size: 15.5, leading: 1.75, spacing: 0,
};
`,
	);
} catch (error) {
	await rm(output, { recursive: true, force: true });
	throw error;
}
