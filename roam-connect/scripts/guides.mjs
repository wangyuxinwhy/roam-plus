// The plugin and the portable skill use the same guides and runnable examples.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const docs = "plugins/pi-roam-connect/docs";
const skill = "skills/pi-roam-connect";
const read = (path) => readFileSync(path, "utf8");
function emit(path, contents) {
	if (process.argv.includes("--check")) {
		if (read(path) !== contents) throw Error(`${path} is stale. Run npm run docs.`);
	} else writeFileSync(path, contents);
}
// The plugin loader cannot import outside its root and the package ships independently.
emit("plugins/pi-roam-connect/privacy.ts", read("packages/connect/privacy.ts"));
const fence = "```";
let examples = `# Runnable TypeScript examples

Save each program under the heading's filename in your ESM project. Install the client as described in edic.roam.connect:bootstrap and set PI_ROAM_CONNECT_PROFILE to the approved name. Watchers also need document-diff.ts in the same folder. Do not import the test harness.
`;
for (const [file, usage] of [
	["whoami", "node whoami.ts"],
	["read-document", "node read-document.ts DOCUMENT_ID"],
	["document-diff", "Shared helper for both watchers."],
	["document-watch", "node document-watch.ts DOCUMENT_ID — Viewer; Ctrl+C stops the watcher."],
	[
		"document-watch-directed",
		"node document-watch-directed.ts DOCUMENT_ID SESSION_ID CONVERSATION_ID — Viewer on the document and Participant on the Agent thing; sends once. Confirm the destination before running.",
	],
]) {
	examples += `\n## ${file}.ts\n\n${usage}\n\n${fence}ts\n${read(`examples/${file}.ts`)}${fence}\n`;
}
emit(`${docs}/examples.md`, examples);
const bootstrap = read(`${docs}/bootstrap.md`);
const { version } = JSON.parse(read("packages/connect/package.json"));
if (!bootstrap.includes(`/download/v${version}/pi-roam-connect-${version}.tgz`))
	throw Error("Check the client URL in bootstrap.md");
const preamble = `---
name: pi-roam-connect
description: Build standalone TypeScript programs for Pi Roam. Use for live Chord subscriptions, document watchers, agent notifications and approved local profiles, not one-off Pi edits.
---

`;
const index = `## Further reading

Read the relevant file relative to this skill:

- [Runnable examples](references/examples.md)
- [Find contracts and addresses](references/discovery.md)
- [Scopes, subscriptions and delivery](references/programming.md)
- [Roles, credential storage and revocation](references/permissions.md)
`;
if (!process.argv.includes("--check")) mkdirSync(`${skill}/references`, { recursive: true });
emit(`${skill}/SKILL.md`, preamble + bootstrap.split("## Next\n")[0] + index);
for (const topic of ["discovery", "permissions", "programming", "examples"]) {
	emit(
		`${skill}/references/${topic}.md`,
		read(`${docs}/${topic}.md`).replace("edic.roam.connect:bootstrap", "../SKILL.md"),
	);
}
