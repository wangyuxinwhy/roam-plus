import { collect, collectedByKey, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { CODEMODE_TOOL_NAME, defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { Hints, type Hint } from "./contract.worker.ts";
import { markdownPlugin } from "./plugin.ts";
const brief =
	"Markdown+ (MD+, MD Plus, Markdown Plus) enhances Pi Roam chat answers. " +
	"When asked to use it, render directly in chat; create a separate Markdown Document only if requested.\n" +
	"Use ordinary Markdown. Keep key facts in prose. " +
	"GitHub callouts: > [!NOTE] on its own line, then > text. Also TIP, IMPORTANT, WARNING, CAUTION.\n" +
	"Only use tags listed below. No JS or expressions. Omit MD+ in plain text, code, structured output and agent reports.";
const docsRead = "pi__docs__tools__read";

export default defineFacet((host, self) => {
	host.serve(Hints, {
		compose: (table, { report }) => collectedByKey<Hint>(table, (x) => x.name.toLowerCase(), report),
	});
	collect(self, Hints, [
		{
			name: "File",
			doc: "edic.markdown",
			usage:
				'Workspace, standalone: <File path="src/app.ts" lines="1-20" /> (lines optional, view="source" for raw text), <File path="outputs/file.wav" /> for audio, <File path="chart.json" view="plotly" /> for a local Plotly figure ({data, layout?}), <Directory path="src" /> for a browsable folder. Relative paths, optional label and height. Current files, not snapshots.',
		},
		{
			name: "WorkspacePicture",
			doc: "edic.markdown",
			usage:
				'For workspace images use a standalone paragraph: ![Title](outputs/image.png "Optional caption") to show, or [Open](outputs/image.png) to open. Relative paths only. No SVG or external URLs.',
		},
		{
			name: "LinkCard",
			doc: "edic.markdown",
			usage:
				'Use ordinary Markdown for links. For an explicit standalone resource card: <LinkCard url="https://..." /> (optional label). Unsupported sites fall back to a link.',
		},
		{
			name: "Thing",
			doc: "edic.markdown",
			usage:
				'Roam Things, standalone: [Title](thing://ID) opens the original. <Thing id="ID" /> embeds the live view (optional label, view and height="480"). Use the actual Thing ID. Not a snapshot.',
		},
	]);
	contribute(host, markdownPlugin.id("guide"), (part) => {
		const hints = part.registry(Hints);
		part.contribute(HarnessPlugins, [
			defineExtension({
				name: markdownPlugin.id("format"),
				sections: [
					section("markdown_plus", ({ agent }) => {
						const active = hints.value;
						if (!active?.size) return undefined;
						// Stable registry order and whole lines only. Only the local plugins' static
						// contributions are considered, never the history, workspace or DOM.
						const canRead =
							agent.tools.some((t) => t.name === CODEMODE_TOOL_NAME) &&
							agent.callable.some((t) => t.name === docsRead);
						const docs = new Set<string>();
						let text = brief;
						for (const {
							value: { usage, doc },
						} of active.values()) {
							if (text.length + 1 + usage.length > 1400) continue;
							text += "\n" + usage;
							if (canRead && docs.size < 4 && /^[a-z][a-z0-9.:-]{1,63}$/.test(doc)) docs.add(doc);
						}
						if (docs.size) text += "\nDetails if needed via " + docsRead + ": " + [...docs].join(", ");
						return text === brief ? undefined : text;
					}),
				],
			}),
		]);
	});
});
