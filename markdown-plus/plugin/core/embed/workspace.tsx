import { Button, CopyButton, IconButton } from "@earendil-works/elanor-react";
import { type Context, uuidv7, invalid, resolvedPath, pathBelow } from "@earendil-works/pi-roam/v1";
import { Files, FileShown, FolderListing, type FileEntry } from "@earendil-works/pi-roam/v1/files";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import {
	codeLanguage,
	CloseIcon,
	ExpandMoreIcon,
	CodeIcon,
	CodeText,
	DescriptionIcon,
	DockToRightIcon,
	DownloadIcon,
	FolderIcon,
	FolderOpenIcon,
	Menu,
	VisibilityIcon,
	useAction,
	useComponent,
	useHeld,
	useRegistry,
	type PlainAccess,
} from "@earendil-works/pi-roam/v1/web";
import {
	FilePane,
	FilesPane,
	FileViewers,
	type FileViewer,
	type ViewedFile,
	type ViewerStatus,
} from "@earendil-works/pi-roam/v1/web/files";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { ElementProps, Scope } from "../contract.web.ts";
import { Panel } from "../panel.tsx";
import { AudioPresentation, PicturePresentation, Resource } from "./contract.web.ts";
import { markdownPlugin } from "../plugin.ts";
import { panelLifetime } from "./lifetime.ts";
import { relative } from "./path.ts";
import { excerpt } from "./spec.ts";
import css from "./workspace.module.css";

const plotly = markdownPlugin.id("plotly");
type Input = ElementProps & { directory?: boolean };
type Target = Input & { scope: Scope; place: Location; full: string };
type Access = PlainAccess<typeof Files>;
type Shown = PlainAccess<typeof FileShown>;
const pending = <span className={css.note}>载入中…</span>;
const unavailable = (
	<span className={css.note} data-md-unavailable="">
		内容不可用，请检查路径或权限。
	</span>
);
export function Directory(props: ElementProps) {
	return <FileBlock {...props} directory />;
}
export function FileBlock(props: Input) {
	const { attributes, scope, directory } = props;
	const holder = useRef<HTMLDivElement>(null);
	const [visible, show] = useState(false);
	useEffect(() => {
		if (visible || !holder.current) return;
		const observer = new IntersectionObserver((entries) => {
			if (entries.some((e) => e.isIntersecting)) show(true);
		});
		observer.observe(holder.current);
		return () => observer.disconnect();
	}, [visible]);
	if (!scope) return unavailable;
	return (
		<div ref={holder} data-md-workspace={directory ? "directory" : "file"}>
			{visible ? (
				<Located {...props} scope={scope} />
			) : (
				<span className={css.note}>{attributes.label ?? attributes.path}</span>
			)}
		</div>
	);
}
function Located(props: Input & { scope: Scope }) {
	const { scope, attributes, directory } = props;
	const at = useConversationLocation(scope.session, scope.conversation);
	const place = at.kind === "ready" ? at.chosen : null;
	if (!place) return at.kind === "loading" ? pending : unavailable;
	const path = attributes.path;
	const root = directory && path === ".";
	const full = root ? place.folder : relative(path) && resolvedPath(place.folder, path);
	if (!full || (!root && !pathBelow(place.folder, full)?.length)) return unavailable;
	return (
		<Workspace
			key={JSON.stringify([scope.session, scope.conversation, place.machine, place.folder, attributes])}
			{...props}
			full={full}
			place={place}
		/>
	);
}
function Workspace(props: Target) {
	const { scope, place, directory, attributes } = props;
	const viewers = useRegistry(FileViewers);
	const Media = useComponent(Resource),
		audio = useComponent(AudioPresentation),
		image = useComponent(PicturePresentation);
	const { path, label = path.split("/").at(-1)!, lines, view } = attributes;
	const name = path.split("/").at(-1)!;
	const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
	let viewer: FileViewer | undefined;
	if (!directory && !lines && view !== "source" && name.includes(".") && ext && ext !== "svg") {
		viewer = view === "plotly" || /\.plotly\.json$/i.test(name)
			? viewers?.get(plotly)?.value
			: Array.from(viewers?.values() ?? []).find((v) => v.value.extensions.includes(ext))?.value;
	}
	const Compact =
		viewer?.viewer === "pi.files.sound" ? audio : viewer?.viewer === "pi.files.picture" ? image : undefined;
	if (Media && Compact && viewer) {
		return <Media {...scope} path={path} mode="embed" label={label} viewer={viewer.viewer} Player={Compact} />;
	}
	return <Checked {...props} viewer={viewer} />;
}
function Checked(props: Target & { viewer: FileViewer | undefined }) {
	const { place, scope, full, directory, viewer } = props;
	const params = { workspace: scope.session, machine: place.machine };
	const files = useHeld(Files, params, []);
	const shown = useHeld(FileShown, { ...params, path: full }, ["entry"]);
	if (files.kind === "loading" || shown.kind === "loading") return pending;
	if (files.kind !== "ready" || shown.kind !== "ready") return unavailable;
	const found = shown.held.data.entry;
	if (found.kind !== "found" || found.entry.path !== full || found.entry.kind !== (directory ? "directory" : "file"))
		return unavailable;
	const entry = found.entry;
	if (directory) return <Tree {...props} files={files.held.plain} />;
	return (
		<Document
			key={`${entry.modified}:${entry.size}`}
			{...props}
			viewer={viewer}
			shown={shown.held.plain}
			entry={entry}
			files={files.held.plain}
		/>
	);
}

// Viewer methods re-resolve through this reader's Files object, never a machine credential.
async function check(files: Access, path: string, kind: "directory" | "file", ctx: Context) {
	const entry = await files.info({ path }, ctx);
	if (entry.path !== path || entry.kind !== kind) throw invalid("args", "引用的内容不可用");
	return entry;
}
function viewed(files: Access, entry: Pick<FileEntry, "path" | "name" | "size">): ViewedFile {
	const { path, name, size } = entry;
	return {
		path,
		name,
		size,
		text: async (ctx) => {
			await check(files, path, "file", ctx);
			const data = await files.read({ path }, ctx);
			return data.kind === "text" ? data.text : undefined;
		},
		url: async (lasts, ctx) => {
			await check(files, path, "file", ctx);
			return (await files.download({ path, lasts: lasts === "day" ? "hour" : lasts }, ctx)).url;
		},
		page: async (ctx) => {
			await check(files, path, "file", ctx);
			return (await files.page({ path }, ctx)).url;
		},
	};
}
// useAction keeps Files alive until the reply; its context does not track unmount.
function usePanelAction(files: Access) {
	const action = useAction(files);
	const [panel] = useState(panelLifetime);
	useLayoutEffect(panel.mount, [panel]);
	function run<T>(read: (ctx: Context) => Promise<T>, apply: (value: T) => void) {
		void action.run((ctx) => panel.deliver(read(ctx), apply, ctx.abortSignal));
	}
	return { run, error: action.error };
}
// FileShown follows Pi uploads, not arbitrary edits by an external editor or agent.
// Ask for metadata only while the plot's panel body is on screen. Never queue refreshes.
function FollowPlot({ shown }: { shown: Shown }) {
	const marker = useRef<HTMLSpanElement>(null);
	const { overlap } = useAction(shown);
	useLayoutEffect(() => {
		const body = marker.current?.parentElement;
		if (!body) return;
		let active = true;
		let visible = false;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let busy = false;
		function schedule() {
			clearTimeout(timer);
			if (active && visible && !document.hidden && !busy) timer = setTimeout(refresh, 5000);
		}
		async function refresh() {
			if (!active || !visible || document.hidden) return;
			busy = true;
			await overlap((ctx) => shown.refresh({}, ctx));
			busy = false;
			schedule();
		}
		const observer = new IntersectionObserver(([entry]) => {
			visible = !!entry?.isIntersecting;
			schedule();
		});
		observer.observe(body);
		document.addEventListener("visibilitychange", schedule);
		return () => {
			active = false;
			clearTimeout(timer);
			observer.disconnect();
			document.removeEventListener("visibilitychange", schedule);
		};
	}, [overlap, shown]);
	return <span hidden ref={marker} />;
}
function Document({
	attributes: a,
	shown,
	entry,
	files,
	viewer,
	place,
}: Target & { entry: FileEntry; files: Access; viewer: FileViewer | undefined; shown: Shown }) {
	const side = useSessionSide();
	const action = usePanelAction(files);
	// A metadata refresh is not itself a file edit. Document is keyed by modified time and size.
	const { path, name, size } = entry;
	const file = useMemo(() => viewed(files, { path, name, size }), [files, path, name, size]);
	const [raw, source] = useState(false);
	const [failure, fail] = useState<string>();
	const [allowLarge, approve] = useState(false);
	const [copy, setCopy] = useState<string>();
	const large = entry.size > 16 * 1024 * 1024 && !allowLarge && viewer;
	const preview = viewer && !raw && !failure;
	const label = a.label || a.path;
	const meta = a.lines ? "L" + a.lines.replace("-", "–") : a.label ? entry.name : undefined;
	const download = () =>
		action.run(
			(ctx) => file.url("once", ctx),
			(url) => {
				const link = document.createElement("a");
				link.href = url;
				link.download = file.name;
				link.click();
			},
		);
	const open = () =>
		action.run(
			(ctx) => check(files, entry.path, "file", ctx),
			() => side?.open(FilePane, { machine: place.machine, path: entry.path }, { pending: true }),
		);
	const toggle = preview ? "Show source" : "Show preview";
	return (
		<Panel
			copy={{ value: a.path, label: "Copy relative path" }}
			label={label}
			title={a.path}
			icon={preview ? <DescriptionIcon /> : <CodeIcon />}
			meta={meta}
			height={a.height ? Number(a.height) : preview && viewer.viewer !== "pi.files.markdown" ? 360 : undefined}
			actions={
				<>
					{viewer?.holds === "text" && (
						<IconButton
							hierarchy="tertiary"
							title={toggle}
							aria-label={toggle}
							data-md-switch=""
							onClick={() => {
								fail(undefined);
								source(!!preview);
							}}
						>
							{preview ? <CodeIcon /> : <VisibilityIcon />}
						</IconButton>
					)}
					{copy !== undefined && !preview && (
						<CopyButton
							value={copy}
							aria-label={a.lines ? "Copy excerpt" : "Copy contents"}
							title={a.lines ? "Copy excerpt" : "Copy contents"}
							copiedLabel="Copied"
							errorLabel="Copy failed"
							data-md-copy-content=""
						/>
					)}
				</>
			}
			menu={
				<>
					{side && (
						<Menu.Item icon={<DockToRightIcon />} onClick={open} data-md-side="">
							Open in sidebar
						</Menu.Item>
					)}
					<Menu.Item icon={<DownloadIcon />} onClick={download}>
						Download file
					</Menu.Item>
				</>
			}
		>
			{action.error && unavailable}
			{viewer?.viewer === plotly && !raw && !large && <FollowPlot shown={shown} />}
			{failure && <span role="status" className={css.note}>{failure}</span>}
			{preview ? (
				large ? (
					<Button hierarchy="secondary" onClick={() => approve(true)}>
						<VisibilityIcon /> Load preview
					</Button>
				) : (
					<Native file={file} viewer={viewer} fail={fail} />
				)
			) : (
				<Source file={file} lines={a.lines} onText={setCopy} />
			)}
		</Panel>
	);
}
function Native({ file, viewer, fail }: { file: ViewedFile; viewer: FileViewer; fail: (reason: string) => void }) {
	const [status, report] = useState<ViewerStatus>({ kind: "loading" });
	useEffect(() => {
		if (status.kind === "failed" && viewer.viewer === plotly) fail(status.text || "Plotly preview unavailable");
	}, [fail, status, viewer]);
	const View = viewer.component;
	return (
		<div className={css.preview} data-md-viewer={viewer.viewer}>
			{status.kind === "loading" ? pending : status.kind === "failed" ? unavailable : null}
			<View file={file} onStatus={report} />
		</div>
	);
}
function Source({
	file,
	lines,
	onText,
}: {
	file: ViewedFile;
	lines: string | undefined;
	onText: (s: string | undefined) => void;
}) {
	const { overlap } = useAction();
	const [result, set] = useState<{ text: string; first: number } | string>();
	useEffect(() => {
		let active = true;
		void overlap((ctx) => file.text(ctx)).then((reply) => {
			if (!active) return;
			if (reply.kind !== "done") {
				set("文件不可用");
				return;
			}
			if (reply.value === undefined) {
				set("此文件无法以文本方式显示，可从菜单下载原件。");
				return;
			}
			const selected = excerpt(reply.value, lines);
			if (!selected) {
				set("所选行不在当前文件中。");
				return;
			}
			set(selected);
			onText(selected.text);
		});
		return () => {
			active = false;
			onText(undefined);
		};
	}, [file, lines, overlap, onText]);
	if (!result) return pending;
	if (typeof result === "string") return <span className={css.note}>{result}</span>;
	const { text, first } = result;
	const numbers = Array.from({ length: text.split("\n").length }, (_, i) => i + first).join("\n");
	return (
		<div className={css.code} data-md-source="">
			<pre aria-hidden="true" className={css.gutter}>
				{numbers}
			</pre>
			<pre data-selectable="" dir="ltr">
				<CodeText code={text} language={codeLanguage(file.name)} />
			</pre>
		</div>
	);
}

type FolderProps = Target & { files: Access };
function Tree(props: FolderProps) {
	const { attributes: a, place, scope, full, files } = props;
	const side = useSessionSide(),
		action = usePanelAction(files);
	const [selected, choose] = useState<string>();
	const open = () =>
		action.run(
			(ctx) => check(files, full, "directory", ctx),
			() =>
				side?.open(
					FilesPane,
					{ conversation: scope.conversation, spot: { machine: place.machine, path: full } },
					{ pending: true },
				),
		);
	return (
		<>
			<Panel
				onCollapse={() => choose(undefined)}
				copy={{ value: a.path, label: "Copy relative path" }}
				label={a.label ?? a.path}
				title={a.path}
				icon={<FolderIcon />}
				meta="目录"
				height={a.height ? Number(a.height) : undefined}
				menu={
					<>
						{side && (
							<Menu.Item icon={<DockToRightIcon />} onClick={open}>
								Open in sidebar
							</Menu.Item>
						)}
					</>
				}
			>
				{action.error && unavailable}
				<div className={css.tree}>
					<Listing {...props} path={full} depth={1} selected={selected} choose={choose} />
				</div>
			</Panel>
			{selected && (
				<div className={css.selection}>
					<Button hierarchy="tertiary" onClick={() => choose(undefined)}>
						<CloseIcon /> Close preview
					</Button>
					<FileBlock key={selected} attributes={{ path: selected }} scope={scope} />
				</div>
			)}
		</>
	);
}
type Level = FolderProps & {
	path: string;
	depth: number;
	selected: string | undefined;
	choose: (path: string | undefined) => void;
};
function Listing(props: Level) {
	const { path, place, scope } = props;
	const [screen] = useState(() => uuidv7());
	const listing = useHeld(
		FolderListing,
		{ workspace: scope.session, machine: place.machine, path, folders: false, hidden: false, screen },
		["entries", "status"],
	);
	const api = listing.kind === "ready" ? listing.held.plain : undefined;
	const action = useAction(api);
	if (listing.kind === "loading") return pending;
	if (listing.kind !== "ready" || !api) return unavailable;
	const { status, entries } = listing.held.data;
	if (status.kind === "failed") return unavailable;
	return (
		<>
			{entries.rows.length === 0 ? (
				status.kind === "reading" ? (
					pending
				) : (
					<span className={css.note}>空目录</span>
				)
			) : null}
			{entries.rows.map((row) => (
				<Row {...props} entry={row} key={row.path} />
			))}
			{entries.moreAfter && (
				<Button
					hierarchy="tertiary"
					disabled={action.pending}
					onClick={() => void action.run((ctx) => api.more({}, ctx))}
				>
					<ExpandMoreIcon /> Show more
				</Button>
			)}
			{action.error && unavailable}
		</>
	);
}
function Row(props: Level & { entry: FileEntry }) {
	const { entry, attributes: a, depth, selected, choose, place } = props;
	const [expanded, show] = useState(false);
	const dir = entry.kind === "directory";
	const rel = pathBelow(place.folder, entry.path)?.join("/");
	const disabled = !rel || !relative(rel) || entry.kind === "symlink" || (dir && depth >= Number(a.depth ?? 64));
	return (
		<div>
			<button
				type="button"
				className={css.row}
				disabled={disabled}
				title={rel}
				data-md-entry={entry.name}
				aria-expanded={dir ? expanded : undefined}
				aria-pressed={!dir ? selected === rel : undefined}
				onClick={() => (dir ? show(!expanded) : choose(selected === rel ? undefined : rel))}
			>
				{dir ? expanded ? <FolderOpenIcon /> : <FolderIcon /> : <DescriptionIcon />}
				<bdi>{entry.name}</bdi>
			</button>
			{expanded && dir && !disabled && (
				<div className={css.nested}>
					<Branch {...props} path={entry.path} depth={depth + 1} />
				</div>
			)}
		</div>
	);
}
function Branch(props: Level) {
	const { scope, place, path } = props;
	const shown = useHeld(FileShown, { workspace: scope.session, machine: place.machine, path }, ["entry"]);
	if (shown.kind === "loading") return pending;
	if (shown.kind !== "ready") return unavailable;
	const item = shown.held.data.entry;
	return item.kind === "found" && item.entry.kind === "directory" && item.entry.path === path ? (
		<Listing {...props} />
	) : (
		unavailable
	);
}
