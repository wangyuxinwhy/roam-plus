import { collect, type FacetSelf, type TableItem } from "@earendil-works/pi-roam/v1";
import type { ComponentType, ReactNode } from "react";
import type { AnswerBodyProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { markdownPlugin } from "./plugin.ts";
import type { Attributes, ElementSpec, InlineMatch, Rule } from "./contract.ts";

export type Scope = Pick<AnswerBodyProps, "session" | "conversation">;
export type ElementProps = { scope?: Scope; attributes: Attributes; children?: ReactNode };
type Renderer = { component: ComponentType<ElementProps> };

// The only registry that can introduce syntax into an answer.
export type Definition = ElementSpec & Renderer;
export const Elements = markdownPlugin.registry<readonly Definition[], ReadonlyMap<string, TableItem<Definition>>>(
	"answer-elements",
	{ version: 2 },
);
export function element(self: FacetSelf, definition: Definition) {
	collect(self, Elements, [definition]);
}

// Enhancements never add names or attributes to the parser's allowed tags.
export type Matcher = (text: string) => Iterable<InlineMatch>;
export type LiveProps = { children: (match: Matcher) => ReactNode };
export type TextEnhancement = Rule & Renderer & { kind: "text"; match?: Matcher; live?: ComponentType<LiveProps> };
export type BlockEnhancement = Rule &
	Renderer & {
		kind: "block";
		/** One standalone Markdown link or image. Local targets are lost after URL sanitization. */
		recognize: (source: string) => Attributes | undefined;
	};
export type LinkProps = { href: string; title: string | null; children: ReactNode };
export type LinkEnhancement = {
	name: string;
	kind: "link";
	match: (url: URL) => boolean;
	/** Decorate the contents only: the native link still owns navigation. */
	component: ComponentType<LinkProps>;
};
export type DiagramProps = { source: string; children: ReactNode };
export type DiagramEnhancement = {
	name: string;
	kind: "diagram";
	/** Wrap the host's checked drawing, including its source-code fallback. */
	component: ComponentType<DiagramProps>;
};
export type Enhancement = BlockEnhancement | TextEnhancement | LinkEnhancement | DiagramEnhancement;
export const Enhancements = markdownPlugin.registry<
	readonly Enhancement[],
	ReadonlyMap<string, TableItem<Enhancement>>
>("answer-enhancements", { version: 1 });
export function enhance(self: FacetSelf, enhancement: Enhancement) {
	collect(self, Enhancements, [enhancement]);
}
