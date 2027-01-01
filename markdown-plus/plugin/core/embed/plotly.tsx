import { useAction } from "@earendil-works/pi-roam/v1/web";
import type { FileViewerProps } from "@earendil-works/pi-roam/v1/web/files";
import { useLayoutEffect, useRef } from "react";
import { parseFigure, type Figure } from "./figure.ts";
import css from "./plotly.module.css";
import createPlotly from "./vendor/plotly-cartesian.min.js";

// Chord facets use static imports only. Initialize the bundled library on first valid use.
let cached: ReturnType<typeof createPlotly> | undefined;

// Opt out of Plotly's inline stylesheet during module initialization (Roam CSP).
// The scoped rules ship with the viewer; never replace another consumer's marker.
function library() {
	if (cached) return cached;
	const id = "plotly.js-style-global";
	const marker = document.getElementById(id) ? undefined : document.createElement("meta");
	if (marker) {
		marker.id = id;
		marker.className = "no-inline-styles";
		document.head.appendChild(marker);
	}
	try {
		cached = createPlotly();
		return cached;
	} finally {
		marker?.remove();
	}
}

function fields(value: unknown) {
	return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}
function layout(figure: Figure, width: number, height: number, color: string) {
	const given: Record<string, unknown> = structuredClone(figure.layout ?? {});
	const gridcolor = "rgba(127,139,151,0.22)";
	const result: Record<string, unknown> = {
		paper_bgcolor: "rgba(0,0,0,0)",
		plot_bgcolor: "rgba(0,0,0,0)",
		colorway: ["#278f84", "#e17c45", "#6486da", "#cb6593", "#aa8f34", "#9475ca"],
		...given,
		font: { family: "system-ui, sans-serif", size: 12, color, ...fields(given.font) },
		margin: { l: 44, r: 22, b: 42, t: given.title ? 56 : 12, ...fields(given.margin) },
		legend: { orientation: "h", y: -0.2, ...fields(given.legend) },
		modebar: { color, activecolor: color, bgcolor: "rgba(0,0,0,0)" },
		uirevision: "panel",
		autosize: false,
		width,
		height,
	};
	for (const key of ["xaxis", "yaxis", ...Object.keys(given).filter((key) => /^[xy]axis\d+$/.test(key))]) {
		result[key] = { automargin: true, gridcolor, zerolinecolor: gridcolor, ...fields(given[key]) };
	}
	return result;
}

function mount(
	frame: HTMLDivElement,
	figure: Figure,
	plotly: ReturnType<typeof createPlotly>,
	report: FileViewerProps["onStatus"],
) {
	// Each read owns a fresh target. Late work can never draw into its successor.
	const graph = document.createElement("div");
	graph.className = css.graph;
	frame.appendChild(graph);
	const config = {
		editable: false,
		typesetMath: false,
		showAxisRangeEntryBoxes: false,
		showSendToCloud: false,
		displaylogo: false,
		showTips: false,
		displayNotifier: false,
		displayModeBar: true,
		modeBarButtons: [["zoom2d", "pan2d", "resetScale2d"]],
		scrollZoom: figure.config?.scrollZoom === true,
	};
	let closed = false;
	let drawing = false;
	let previous = "";
	let pending: number | undefined;
	function schedule() {
		if (closed || pending !== undefined) return;
		pending = requestAnimationFrame(() => {
			pending = undefined;
			void draw();
		});
	}
	// Use explicit dimensions instead of a window listener or Plotly's delayed resize.
	// Coalesce drags, skip collapsed panels, and preserve local zoom and legend state.
	async function draw() {
		const { clientWidth: width, clientHeight: height } = graph;
		if (closed || drawing || !width || !height) return;
		const color = getComputedStyle(frame).color;
		const key = `${width}:${height}:${color}`;
		if (key === previous) return;
		previous = key;
		drawing = true;
		try {
			await plotly.react(graph, figure.data, layout(figure, width, height, color), config);
			if (closed) return;
			schedule(); // Recheck changes that arrived while Plotly was busy.
		} catch {
			if (!closed) {
				close();
				report({ kind: "failed", text: "无法绘制图表。" });
			}
		} finally {
			drawing = false;
			if (closed) plotly.purge(graph);
		}
	}
	const size = new ResizeObserver(schedule);
	size.observe(graph);
	const theme = new MutationObserver(schedule);
	theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme"] });
	const media = matchMedia("(prefers-color-scheme: dark)");
	media.addEventListener("change", schedule);
	schedule();
	function close() {
		if (closed) return;
		closed = true;
		size.disconnect();
		theme.disconnect();
		media.removeEventListener("change", schedule);
		if (pending !== undefined) cancelAnimationFrame(pending);
		graph.remove();
		if (previous && !drawing) plotly.purge(graph);
	}
	return close;
}

export function PlotlyView({ file, onStatus }: FileViewerProps) {
	const frame = useRef<HTMLDivElement>(null);
	const status = useRef(onStatus);
	useLayoutEffect(() => {
		status.current = onStatus;
	}, [onStatus]);
	const { overlap } = useAction();
	useLayoutEffect(() => {
		let active = true;
		let close: (() => void) | undefined;
		async function read() {
			const reply = await overlap((ctx) => file.text(ctx));
			if (!active) return;
			if (reply.kind !== "done" || reply.value === undefined) {
				status.current({ kind: "failed", text: "无法读取图表文件。" });
				return;
			}
			const figure = parseFigure(reply.value);
			if (!frame.current) return;
			const plotly = library();
			close = mount(frame.current, figure, plotly, (next) => status.current(next));
			// Files hides the viewer until "shown"; waiting for nonzero dimensions here would deadlock.
			status.current({ kind: "shown" });
		}
		status.current({ kind: "loading" });
		void read().catch(() => {
			if (active) status.current({ kind: "failed", text: "无法加载图表。" });
		});
		return () => {
			active = false;
			close?.();
		};
	}, [file, overlap]);
	return <div className={css.frame} ref={frame} data-md-plotly="" role="group" aria-label={`Plotly · ${file.name}`} />;
}
