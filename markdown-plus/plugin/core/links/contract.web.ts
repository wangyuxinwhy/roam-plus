import { collect, type FacetSelf, type TableItem } from "@earendil-works/pi-roam/v1";
import type { ComponentType, ReactNode } from "react";
import { markdownPlugin } from "../plugin.ts";

export type Presentation =
	| { mode: "inline"; children: ReactNode; bare: boolean; title: string | null }
	| { mode: "card"; label?: string };
export type ProviderProps = Presentation & { href: string };
export type LinkProvider = {
	name: string;
	match: (url: URL) => boolean;
	component: ComponentType<ProviderProps>;
};
export const LinkProviders = markdownPlugin.registry<
	readonly LinkProvider[],
	ReadonlyMap<string, TableItem<LinkProvider>>
>("link-providers", { version: 1 });
export function linkProvider(self: FacetSelf, provider: LinkProvider) {
	collect(self, LinkProviders, [provider]);
}
