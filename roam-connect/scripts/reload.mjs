// Opt-in: only a disposable Pi, Chrome and a test worker. No live plugin changes.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { hotSwapProbe } from "@earendil-works/pi-roam/v1/testing";

// The probe needs another marked facet for one final apply after Connect is removed.
const control = mkdtempSync(join(tmpdir(), "connect-control-"));
try {
	writeFileSync(
		join(control, "plugin.json"),
		JSON.stringify({ name: "connect-test-control", version: "0.0.0", title: "Control", description: "Test only" }),
	);
	writeFileSync(
		join(control, "server.ts"),
		'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
	);
	const folder = "pi-roam-connect";
	const report = await hotSwapProbe(
		{ lane: "idle", plugins: [resolve("plugins", folder), control], applies: 2, remove: [folder] },
		ctx,
	);
	assert.deepEqual([...report.retained, ...report.applyFailures], [], report.text);
	// Pi Roam 1.12 reports these marks by the copied folder, not the manifest ID.
	const marked = report.marked.filter((id) => id.startsWith(`${folder}/`)).sort();
	assert.deepEqual(
		marked,
		["server", "web", "worker"].map((kind) => `${folder}/${kind}`),
	);
	console.log("Two reloads and removal passed:", marked.join(", "));
} finally {
	rmSync(control, { recursive: true, force: true });
}
