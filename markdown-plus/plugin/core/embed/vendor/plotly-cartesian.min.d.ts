// Only the read-only viewer's surface of plotly.js-cartesian-dist-min.
export default function createPlotly(): {
	react(
		graph: HTMLDivElement,
		data: Record<string, unknown>[],
		layout: Record<string, unknown>,
		config: Record<string, unknown>,
	): Promise<unknown>;
	purge(graph: HTMLDivElement): void;
};
