import { Translations, collect, type FacetSelf, resolvedPath, pathBelow, invalid, type Context } from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import {
	componentOf,
	Components,
	useAction,
	useHeld,
	useRegistry,
	type PlainAccess,
} from "@earendil-works/pi-roam/v1/web";
import { FilePane, FileViewers, fileViewer } from "@earendil-works/pi-roam/v1/web/files";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { useRef, useLayoutEffect } from "react";
import { Resource, type ResourceProps } from "./contract.web.ts";
import { relative } from "./path.ts";
import { element } from "../contract.web.ts";
import { file, directory } from "./spec.ts";
import { markdownPlugin } from "../plugin.ts";
import { PlotlyView } from "./plotly.tsx";
import { FileBlock, Directory } from "./workspace.tsx";
import css from "./embed.module.css";
function InChat(props: ResourceProps) {
	const at = useConversationLocation(props.session, props.conversation);
	const place = at.kind === "ready" ? at.chosen : null;
	const viewers = useRegistry(FileViewers);
	const viewer = viewers?.get(props.viewer)?.value;
	const suffix = props.path.split(".").at(-1)?.toLowerCase() ?? "";
	if (!place || !relative(props.path) || !viewer?.extensions.includes(suffix)) return <span>{props.label}</span>;
	return (
		<WithLocation
			key={JSON.stringify([props.session, props.conversation, place.machine, place.folder, props.path])}
			{...props}
			place={place}
		/>
	);
}
type Located = ResourceProps & { place: Location };
function WithLocation(props: Located) {
	const held = useHeld(Files, { workspace: props.session, machine: props.place.machine }, []);
	if (held.kind !== "ready")
		return (
			<span>
				{props.label}
				{held.kind === "loading" ? "" : " · 文件不可用"}
			</span>
		);
	return <Resolved {...props} files={held.held.plain} />;
}
function Resolved({
	place,
	path,
	label,
	caption,
	mode,
	Player,
	files,
}: Located & { files: PlainAccess<typeof Files> }) {
	const side = useSessionSide(),
		action = useAction(files),
		here = useRef(true);
	useLayoutEffect(() => {
		here.current = true;
		return () => {
			here.current = false;
		};
	}, []);
	// Fail closed on ambiguous names or redirected paths. No suffix search or machine fallback.
	async function resolve(ctx: Context) {
		const full = resolvedPath(place.folder, path);
		if (!full || !pathBelow(place.folder, full)?.length) throw invalid("args", "文件不在当前工作目录内");
		const entry = await files.info({ path: full }, ctx);
		if (entry.kind !== "file" || entry.path !== full) throw invalid("args", "无法直接访问此文件");
		return entry;
	}
	async function address(lasts: "once" | "hour", ctx: Context) {
		const entry = await resolve(ctx);
		return (await files.download({ path: entry.path, lasts }, ctx)).url;
	}
	const url = async () => {
		const result = await action.run((ctx) => address("hour", ctx));
		return here.current && result.kind === "done" ? result.value : undefined;
	};
	const preview = async (limit: number) => {
		const result = await action.run(async (ctx) => {
			const entry = await resolve(ctx);
			if (entry.size > limit) return { large: true } as const;
			return await files.download({ path: entry.path, lasts: "once" }, ctx);
		});
		return here.current && result.kind === "done" ? result.value : undefined;
	};
	const download = () =>
		void action.run(async (ctx) => {
			const href = await address("once", ctx);
			if (!here.current) return;
			const a = document.createElement("a");
			a.download = path.split("/").at(-1)!;
			a.href = href;
			a.click();
		});
	const open = () =>
		void action.run(async (ctx) => {
			const entry = await resolve(ctx);
			if (here.current) side?.open(FilePane, { machine: place.machine, path: entry.path });
		});
	return (
		<div className={css.resource}>
			{mode === "link" ? (
				side ? (
					<button className={css.link} type="button" title={path} data-md-file="" onClick={open}>
						{label}
					</button>
				) : (
					label
				)
			) : (
				<Player
					path={path}
					label={label}
					caption={caption}
					preview={preview}
					pending={action.pending}
					url={url}
					download={download}
					open={open}
				/>
			)}
			{action.error && <small role="alert">文件不可用，请检查路径或权限。</small>}
		</div>
	);
}
const messages = markdownPlugin.messages({ en: { plotly: "Plotly" } });
export function registerFiles(self: FacetSelf) {
	self.contribute(Translations, messages.translations);
	// Pi Files matches only the final extension. Never claim every JSON file.
	fileViewer(self, {
		viewer: markdownPlugin.id("plotly"),
		title: messages.message("plotly"),
		extensions: ["plotly"],
		holds: "text",
		component: PlotlyView,
	});
	collect(self, Components, [componentOf(Resource, InChat)]);
	element(self, { ...file, component: FileBlock });
	element(self, { ...directory, component: Directory });
}
