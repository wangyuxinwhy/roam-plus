import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { linkProvider, type ProviderProps } from "../links/contract.web.ts";
import { Preview } from "../links/preview.tsx";
import { Titles } from "./titles.ts";
import { feishu, resource } from "./resource.ts";

const icon = (
	<svg
		viewBox="0 0 16 16"
		fill="none"
		stroke="currentColor"
		strokeWidth="1.4"
		strokeLinecap="round"
		strokeLinejoin="round"
		aria-hidden="true"
		focusable="false"
	>
		<path d="M9 1.5H4Q2.5 1.5 2.5 3v10q0 1.5 1.5 1.5h8q1.5 0 1.5-1.5V6ZM9 1.5V6h4.5" />
		<path d="M5.5 8.5h5M5.5 11h3" />
	</svg>
);

function Link(props: ProviderProps) {
	const r = resource(props.href);
	return (
		<Preview
			{...props}
			service={Titles}
			lookup={r?.url}
			site="飞书"
			icon={icon}
			summary={r?.summary || new URL(props.href).pathname}
		/>
	);
}

export function registerFeishu(self: FacetSelf) {
	linkProvider(self, { name: "feishu", match: feishu, component: Link });
}
