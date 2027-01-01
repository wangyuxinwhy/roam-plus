import { IconButton, ImageViewer, type ImageViewerItem } from "@earendil-works/elanor-react";
import { DownloadIcon, Menu, MoreHorizIcon, OpenInFullIcon, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { DiagramProps } from "../contract.web.ts";
import { SymbolIcon } from "../symbols.tsx";
import { drawing, png } from "./drawing.ts";
import css from "./diagram.module.css";
import overlay from "./overlay.module.css";

export function DiagramReader({ source, children }: DiagramProps) {
	const box = useRef<HTMLDivElement>(null);
	const [svg, setSvg] = useState<SVGSVGElement>();
	const [wide, setWide] = useState(false);
	const [original, showOriginal] = useState(false);
	const [handle] = useState(() => ImageViewer.createHandle<ImageViewerItem>());
	const sheet = useSheet();
	const url = useRef<string | null>(null);
	const more = useRef<HTMLButtonElement>(null);
	function release() {
		if (url.current) URL.revokeObjectURL(url.current);
		url.current = null;
	}
	const [status, notify] = useState("");
	const [busy, setBusy] = useState(false);
	const actual = wide && original;
	// Diagram may be loading, fall back to source, or replace its SVG when
	// refitting a column. Never render controls for a code block.
	useEffect(() => {
		const host = box.current;
		if (!host) return;
		function read() {
			const drawn = host?.querySelector<SVGSVGElement>(':scope > figure[data-state="drawn"] > svg');
			setSvg(drawn ?? undefined);
			setWide(!!drawn && drawn.viewBox.baseVal.width > drawn.parentElement!.clientWidth + 1);
		}
		const changes = new MutationObserver(read);
		changes.observe(host, { childList: true, subtree: true });
		const size = new ResizeObserver(read);
		size.observe(host);
		read();
		return () => {
			changes.disconnect();
			size.disconnect();
			release();
		};
	}, []);
	useEffect(() => {
		if (status) {
			const timer = setTimeout(() => notify(""), 2000);
			return () => clearTimeout(timer);
		}
	}, [status]);
	// Start with the same centre in view, not the far left of a wide tree.
	useLayoutEffect(() => {
		const figure = svg?.parentElement;
		if (!figure) return;
		figure.scrollLeft = actual ? (figure.scrollWidth - figure.clientWidth) / 2 : 0;
	}, [actual, svg]);
	function open() {
		if (!svg || !svg.isConnected || handle.isOpen) return;
		try {
			const { blob, width, height } = drawing(svg);
			release();
			const src = URL.createObjectURL(blob);
			url.current = src;
			handle.open(
				{
					pictures: [
						{
							src,
							width,
							height,
							alt: svg.querySelector("title")?.textContent || "Mermaid diagram",
							filename: "diagram.svg",
						},
					],
					index: 0,
				},
				svg,
			);
		} catch {
			notify("Preview unavailable");
		}
	}
	async function copy() {
		try {
			await navigator.clipboard.writeText(source);
			notify("Source copied");
		} catch {
			notify("Copy failed");
		}
	}
	async function save(format: "svg" | "png") {
		if (!svg?.isConnected || busy) return;
		setBusy(true);
		try {
			const image = drawing(svg);
			const file = format === "png" ? await png(image) : image.blob;
			if (!box.current) return;
			const a = document.createElement("a");
			a.href = URL.createObjectURL(file);
			a.download = `diagram.${format}`;
			try {
				a.click();
			} finally {
				setTimeout(() => URL.revokeObjectURL(a.href), 1500);
			}
		} catch {
			notify("Download failed");
		} finally {
			setBusy(false);
		}
	}
	return (
		<div className={`${css.diagram} ${overlay.surface}`} data-md-diagram="" data-wide={wide || undefined}>
			<div
				ref={box}
				className={css.canvas}
				data-actual={actual || undefined}
				onClick={(e) => {
					if (
						!svg ||
						e.defaultPrevented ||
						e.metaKey ||
						e.ctrlKey ||
						e.shiftKey ||
						e.altKey ||
						!(e.target instanceof Element) ||
						!svg.contains(e.target) ||
						e.target.closest("a") ||
						window.getSelection()?.isCollapsed === false
					)
						return;
					open();
				}}
			>
				{children}
			</div>
			{status && (
				<span role="status" className={overlay.status}>
					{status}
				</span>
			)}
			{/* Leave the full column to the native fitter; only the overlay follows the drawing. */}
			{svg && (
				<div
					className={`${css.rail} ${overlay.rail}`}
					style={{ "--drawing-width": `${svg.viewBox.baseVal.width}px` } as CSSProperties}
				>
					<Menu.Root>
						<Menu.Trigger
							render={<IconButton hierarchy="secondary" />}
							ref={more}
							className={overlay.more}
							title="More actions"
							aria-label="More actions"
							data-diagram-menu=""
						>
							<MoreHorizIcon />
						</Menu.Trigger>
						<Menu.Portal>
							<Menu.Positioner align="end" sideOffset={4}>
								<Menu.Popup aria-label="Diagram options">
									<Menu.Item icon={<OpenInFullIcon />} onClick={open} data-diagram-expand="">
										View full screen
									</Menu.Item>
									{wide && (
										<Menu.Item
											icon={<SymbolIcon name={actual ? "FitWidth" : "AspectRatio"} />}
											onClick={() => showOriginal(!actual)}
											data-diagram-size=""
										>
											{actual ? "Fit to width" : "Actual size"}
										</Menu.Item>
									)}
									<Menu.Item icon={<SymbolIcon name="ContentCopy" />} onClick={copy} data-diagram-copy="">
										Copy Mermaid source
									</Menu.Item>
									<Menu.Item icon={<DownloadIcon />} disabled={busy} onClick={() => save("svg")} data-diagram-svg="">
										Download SVG
									</Menu.Item>
									<Menu.Item icon={<DownloadIcon />} disabled={busy} onClick={() => save("png")} data-diagram-png="">
										Download PNG
									</Menu.Item>
								</Menu.Popup>
							</Menu.Positioner>
						</Menu.Portal>
					</Menu.Root>
				</div>
			)}
			<ImageViewer.Root
				handle={handle}
				finalFocus={() => more.current}
				open={sheet.isOpen("diagram")}
				onOpenChange={(next) => (next ? sheet.open("diagram", { ended: release }) : sheet.close())}
			>
				<ImageViewer.Popup zoom={{}} label={() => "Mermaid diagram"} data-diagram-full="">
					<ImageViewer.Picture />
					<ImageViewer.Zoom aria-label="Zoom">
						<ImageViewer.ZoomOut aria-label="Zoom out" />
						<ImageViewer.ZoomLevel />
						<ImageViewer.ZoomIn aria-label="Zoom in" data-diagram-zoom="" />
						<ImageViewer.ZoomReset aria-label="Fit to window" />
					</ImageViewer.Zoom>
					<ImageViewer.Close aria-label="Close" data-diagram-close="" />
				</ImageViewer.Popup>
			</ImageViewer.Root>
		</div>
	);
}
