import { collect, type FacetSelf } from "@earendil-works/pi-roam/v1";
import {
	componentOf,
	Components,
	useComponent,
	useSheet,
	ImageIcon,
	RefreshIcon,
	MoreHorizIcon,
	Menu,
	DownloadIcon,
	DockToRightIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { Button, IconButton, ImageViewer } from "@earendil-works/elanor-react";
import type { ImageViewerItem } from "@earendil-works/elanor-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { PicturePresentation, Resource, type PlayerProps } from "../embed/contract.web.ts";
import { enhance, type ElementProps } from "../contract.web.ts";
import { SymbolIcon } from "../symbols.tsx";
import { DiagramReader } from "./diagram.tsx";
import { picture } from "./spec.ts";
import css from "./picture.module.css";
import overlay from "./overlay.module.css";

const auto = 16 * 1024 * 1024;
const formats = new Set([
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/gif",
	"image/avif",
	"image/bmp",
	"image/x-icon",
]);
type Picture = { src: string; width: number; height: number };
type Phase = "waiting" | "loading" | "large" | "failed" | "denied" | Picture;
function PictureBlock({ preview, label, path, caption, open, pending }: PlayerProps) {
	const frame = useRef<HTMLElement>(null);
	const latest = useRef(preview);
	useEffect(() => {
		latest.current = preview;
	}, [preview]);
	const [phase, show] = useState<Phase>("waiting");
	const [attempt, request] = useState({ count: 0, large: false });
	const file = path.split("/").at(-1)!;
	const side = useSessionSide();
	// Never request a file just because an answer is mounted or still streaming.
	useEffect(() => {
		const abort = new AbortController();
		const { signal } = abort;
		let src: string | undefined;
		function clean() {
			if (src) URL.revokeObjectURL(src);
			src = undefined;
		}
		async function fetchPicture() {
			show("loading");
			try {
				const result = await latest.current(attempt.large ? Infinity : auto);
				if (signal.aborted) return;
				if (!result) {
					show("denied");
					return;
				}
				if ("large" in result) {
					show("large");
					return;
				}
				const response = await fetch(result.url, {
					signal,
					cache: "no-store",
					mode: "same-origin",
					redirect: "error",
				});
				if (!response.ok) throw Error();
				// The live file may have been replaced since info() checked its size.
				if (!attempt.large && Number(response.headers.get("content-length")) > auto) {
					void response.body?.cancel().catch(() => {});
					show("large");
					return;
				}
				const blob = await response.blob();
				if (signal.aborted) return;
				if (!formats.has(blob.type)) throw Error();
				src = URL.createObjectURL(blob);
				const img = new Image();
				img.src = src;
				await img.decode();
				if (!signal.aborted) show({ src, width: img.naturalWidth, height: img.naturalHeight });
			} catch {
				clean();
				if (!signal.aborted) show("failed");
			}
		}
		let observer: IntersectionObserver | undefined;
		if (attempt.count) void fetchPicture();
		else if (typeof IntersectionObserver !== "undefined") {
			observer = new IntersectionObserver((entries) => {
				if (signal.aborted || !observer || !entries.some((e) => e.isIntersecting)) return;
				observer.disconnect();
				observer = undefined;
				void fetchPicture();
			});
			observer.observe(frame.current!);
		}
		return () => {
			abort.abort();
			observer?.disconnect();
			clean();
		};
	}, [attempt]);
	const pic = typeof phase === "object" ? phase : undefined;
	return (
		<figure className={css.picture} ref={frame} data-md-picture="">
			{pic ? (
				<Shown pic={pic} label={label} file={file} open={side ? open : undefined} />
			) : (
				<Button
					hierarchy="secondary"
					type="button"
					className={css.placeholder}
					disabled={pending || phase === "loading"}
					onClick={() => request((n) => ({ count: n.count + 1, large: phase === "large" }))}
					data-picture-load=""
				>
					{phase === "failed" || phase === "denied" ? <RefreshIcon /> : <ImageIcon />}
					{label} ·{" "}
					{phase === "failed" || phase === "denied"
						? "Retry"
						: phase === "large"
							? "Load image"
							: phase === "loading"
								? "Loading…"
								: "View image"}
				</Button>
			)}
			{pic && (label !== file || caption) && (
				<figcaption className={css.caption}>
					{label !== file && (
						<span className={css.title} dir="auto">
							{label}
						</span>
					)}
					{caption && (
						<span className={css.note} dir="auto">
							{caption}
						</span>
					)}
				</figcaption>
			)}
		</figure>
	);
}
function Shown({
	pic,
	label,
	file,
	open,
}: {
	pic: Picture;
	label: string;
	file: string;
	open: (() => void) | undefined;
}) {
	const sheet = useSheet();
	const [handle] = useState(() => ImageViewer.createHandle<ImageViewerItem>());
	const pictures = useMemo(() => [{ ...pic, alt: label, filename: file }], [pic, label, file]);
	const image = useRef<HTMLImageElement>(null);
	const [status, report] = useState("");
	useEffect(() => {
		if (status) {
			const t = setTimeout(() => report(""), 2200);
			return () => clearTimeout(t);
		}
	}, [status]);
	function save() {
		const a = document.createElement("a");
		a.href = pic.src;
		a.download = file;
		a.click();
	}
	async function copy() {
		const img = image.current;
		if (!img) return;
		try {
			const canvas = document.createElement("canvas");
			canvas.width = pic.width;
			canvas.height = pic.height;
			const ctx = canvas.getContext("2d");
			if (!ctx) throw Error();
			ctx.drawImage(img, 0, 0);
			const png = new Promise<Blob>((resolve, reject) =>
				canvas.toBlob((blob) => (blob ? resolve(blob) : reject()), "image/png"),
			);
			await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
			report("Image copied");
		} catch {
			report("Copy failed. Try downloading the image.");
		}
	}
	return (
		<>
			<div className={`${css.frame} ${overlay.host}`}>
				<ImageViewer.Trigger
					className={css.trigger}
					data-picture-view=""
					aria-label={"View full screen · " + label}
					handle={handle}
					index={0}
					pictures={pictures}
				>
					<img ref={image} src={pic.src} alt={label} width={pic.width} height={pic.height} decoding="async" />
				</ImageViewer.Trigger>
				<Menu.Root>
					<Menu.Trigger
						render={<IconButton hierarchy="secondary" />}
						aria-label={"More actions · " + label}
						title="More actions"
						className={overlay.more}
						data-picture-more=""
					>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end" sideOffset={4}>
							<Menu.Popup aria-label="Image options">
								{typeof ClipboardItem !== "undefined" &&
									typeof navigator.clipboard?.write === "function" &&
									pic.width * pic.height <= 24000000 && (
										<Menu.Item icon={<SymbolIcon name="ContentCopy" />} data-picture-copy="" onClick={copy}>
											Copy image
										</Menu.Item>
									)}
								{open && (
									<Menu.Item icon={<DockToRightIcon />} data-picture-open="" onClick={open}>
										Open in sidebar
									</Menu.Item>
								)}
								<Menu.Item icon={<DownloadIcon />} data-picture-save="" onClick={save}>
									Download image
								</Menu.Item>
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
				{status && (
					<span role="status" className={overlay.status}>
						{status}
					</span>
				)}
			</div>
			<ImageViewer.Root
				handle={handle}
				open={sheet.isOpen("image")}
				onOpenChange={(next) => (next ? sheet.open("image") : sheet.close())}
			>
				<ImageViewer.Popup zoom={{}} label={() => label} data-md-full="">
					<ImageViewer.Picture />
					<ImageViewer.Zoom aria-label="Zoom">
						<ImageViewer.ZoomOut aria-label="Zoom out" />
						<ImageViewer.ZoomLevel />
						<ImageViewer.ZoomIn aria-label="Zoom in" data-picture-zoom="" />
						<ImageViewer.ZoomReset aria-label="Fit to window" />
					</ImageViewer.Zoom>
					<ImageViewer.Close aria-label="Close" data-picture-close="" />
				</ImageViewer.Popup>
			</ImageViewer.Root>
		</>
	);
}
function ImageBlock({ attributes: { path, label, caption, mode }, scope }: ElementProps) {
	const View = useComponent(Resource);
	if (!View || !scope?.session || scope.conversation === undefined) return <span>{label}</span>;
	return (
		<View
			{...scope}
			path={path}
			mode={mode}
			label={label}
			caption={caption}
			viewer="pi.files.picture"
			Player={PictureBlock}
		/>
	);
}
export function registerImages(self: FacetSelf) {
	collect(self, Components, [componentOf(PicturePresentation, PictureBlock)]);
	enhance(self, { kind: "diagram", name: "Mermaid", component: DiagramReader });
	enhance(self, { ...picture, component: ImageBlock });
}
