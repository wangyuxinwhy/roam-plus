import { collect, collectedByKey, defineFacet } from "@earendil-works/pi-roam/v1";
import {
	BoltIcon,
	Components,
	componentOf,
	ErrorIcon,
	InfoIcon,
	KeepIcon,
	PluginTexts,
	useRegistry,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { AnswerBody, type AnswerBodyProps } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	markdownComponents,
	MarkdownBlock,
	MarkdownRoot,
	useMarkdownBlockOpen,
	useMarkdownBlocks,
	type MarkdownComponents,
	type MarkdownElementProps,
	type MarkdownProps,
} from "@earendil-works/elanor-markdown/react";
import type { AllowedTags } from "@earendil-works/elanor-markdown/core";
import { Component, cloneElement, isValidElement, createContext, memo, use, useMemo, type ReactNode } from "react";
import { registerAudio } from "./audio/web.tsx";
import { registerFiles } from "./embed/web.tsx";
import { registerImages } from "./image/web.tsx";
import { registerThings } from "./thing/web.tsx";
import { registerLinks } from "./links/web.tsx";
import { registerGitHub } from "./links-github/web.tsx";
import { registerFeishu } from "./links-feishu/web.tsx";
import { pluginTexts } from "./plugin-texts.ts";
import { callout } from "./callout.ts";
import css from "./callout.module.css";
import { grouper, type Node } from "./blocks.ts";
import {
	Elements,
	Enhancements,
	type Enhancement,
	type TextEnhancement,
	type Definition,
	type Scope,
} from "./contract.web.ts";
import { transform } from "./inline.ts";
import { valid } from "./contract.ts";
import { permitted, type Catalog } from "./schema.ts";

class Boundary extends Component<{ children: ReactNode; fallback: ReactNode }> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	render() {
		return this.state.failed ? this.props.fallback : this.props.children;
	}
}

const InLink = createContext(false);
function explicit(def: Definition) {
	const Render = def.component;
	return function Explicit({ attributes, children }: MarkdownElementProps) {
		const linked = use(InLink),
			growing = useMarkdownBlockOpen();
		if (
			linked ||
			growing ||
			!Array.isArray(children) ||
			!children.length ||
			!children.every((word) => typeof word === "string") ||
			!valid(def, attributes)
		)
			return children;
		return (
			<Boundary fallback={children}>
				<Render attributes={attributes}>{children}</Render>
			</Boundary>
		);
	};
}

function extend(
	host: MarkdownProps["components"],
	catalog: Catalog,
	readers: readonly Enhancement[],
): Partial<MarkdownComponents> {
	const Paragraph = host?.paragraph ?? markdownComponents.paragraph;
	const Diagram = host?.diagram ?? markdownComponents.diagram;
	const DecorateDiagram = readers.find((r) => r.kind === "diagram")?.component;
	const Link = host?.link ?? markdownComponents.link;
	const elements = { ...host?.elements };
	for (const [name, def] of catalog) if (def.kind === "inline") elements[name] = explicit(def);
	const text = readers.filter((r) => r.kind === "text");
	const annotations = new Map(text.map((r) => [r.name.toLowerCase(), r.component]));
	const rules = text.filter((r) => !r.live && r.match),
		live = text.filter((r) => r.live);
	const links = readers.filter((r) => r.kind === "link");
	function decorate(href: string, title: string | null, words: ReactNode) {
		if (!/^https?:\/\//i.test(href)) return words;
		for (const rule of links) {
			try {
				if (!rule.match(new URL(href))) continue;
			} catch {
				continue;
			}
			const Decorate = rule.component;
			return (
				<Boundary key={href} fallback={words}>
					<Decorate href={href} title={title}>
						{words}
					</Decorate>
				</Boundary>
			);
		}
		return words;
	}
	function annotate(value: ReactNode, rules: TextEnhancement[]): ReactNode {
		if (Array.isArray(value)) return value.map((child) => annotate(child, rules));
		if (isValidElement<{ children: ReactNode }>(value) && value.type === "span" && value.key === "together")
			return cloneElement(value, {}, annotate(value.props.children, rules));
		if (typeof value !== "string" || !rules.length) return value;
		const nodes = transform(value, rules);
		if (!nodes.some((n) => n.type === "element")) return value;
		return nodes.map((node, i) => {
			if (node.type !== "element") return node.type === "text" ? node.value : null;
			const words = node.children.map((n) => (n.type === "text" ? n.value : null));
			const Inline = annotations.get(node.name);
			return Inline ? (
				<Boundary key={i} fallback={words}>
					<Inline attributes={node.attributes}>{words}</Inline>
				</Boundary>
			) : (
				words
			);
		});
	}
	// Live sources subscribe inside the existing block, not in the renderer registry.
	function watch(value: ReactNode, index = 0, active = rules): ReactNode {
		const def = live[index],
			Source = def?.live;
		if (!Source) return annotate(value, active);
		return (
			<Boundary fallback={value}>
				<Source>{(match) => watch(value, index + 1, [...active, { ...def, match }])}</Source>
			</Boundary>
		);
	}
	function content(value: ReactNode, growing: boolean, linked: boolean) {
		if (growing || linked || (!live.length && !rules.length)) return value;
		// Leave mention runs contiguous for Pi's own path/chip matching.
		const pieces = [value].flat(3);
		if (
			pieces.some((x) =>
				typeof x === "string"
					? x.includes("@")
					: isValidElement(x) && (x.type === host?.mention || x.type === host?.fileReference),
			)
		)
			return value;
		return watch(value);
	}
	function wrap<P extends { children: ReactNode }>(Part: React.ComponentType<P>) {
		return function Augmented(props: P) {
			const growing = useMarkdownBlockOpen(),
				linked = use(InLink);
			return <Part {...props}>{content(props.children, growing, linked)}</Part>;
		};
	}
	return {
		...host,
		elements,
		diagram: function EnhancedDiagram(props) {
			const growing = useMarkdownBlockOpen();
			const native = <Diagram {...props} />;
			if (growing || !DecorateDiagram) return native;
			return (
				<Boundary key={props.source} fallback={native}>
					<DecorateDiagram source={props.source}>{native}</DecorateDiagram>
				</Boundary>
			);
		},
		link: function EnhancedLink(props) {
			const growing = useMarkdownBlockOpen();
			const words =
				!growing && props.target.kind === "web"
					? decorate(props.target.href, props.title, props.children)
					: props.children;
			return (
				<InLink value={true}>
					<Link {...props}>{words}</Link>
				</InLink>
			);
		},
		paragraph: wrap(Paragraph),
		heading: wrap(host?.heading ?? markdownComponents.heading),
		strong: wrap(host?.strong ?? markdownComponents.strong),
		emphasis: wrap(host?.emphasis ?? markdownComponents.emphasis),
		listItem: wrap(host?.listItem ?? markdownComponents.listItem),
		tableCell: wrap(host?.tableCell ?? markdownComponents.tableCell),
	};
}
const callouts = {
	NOTE: ["Note", InfoIcon],
	TIP: ["Tip", BoltIcon],
	IMPORTANT: ["Important", KeepIcon],
	WARNING: ["Warning", WarningIcon],
	CAUTION: ["Caution", ErrorIcon],
} as const;
const Quote = memo(function Quote({ block }: Pick<Node, "block">) {
	const match = callout(block);
	if (!match) return <MarkdownBlock block={block} />;
	const [title, Icon] = callouts[match.kind];
	return (
		<div role="note" className={css.callout} data-md-callout={match.kind}>
			<div className={css.title} lang="en">
				<Icon aria-hidden="true" />
				{title}
			</div>
			<MarkdownBlock block={match.body} />
		</div>
	);
});
function draw(nodes: Node[], growing: unknown, scope: Scope): ReactNode {
	return nodes.map((node) => {
		const { block } = node,
			key = block.start;
		const native = <MarkdownBlock key={key} block={block} open={block === growing} />;
		if (node.kind === "normal" && block !== growing && /^ {0,3}>/.test(block.source)) {
			return (
				<Boundary key={key} fallback={native}>
					<Quote block={block} />
				</Boundary>
			);
		}
		if (node.kind === "enhancement") {
			const Render = node.def.component;
			return block === growing ? (
				native
			) : (
				<Boundary key={key} fallback={native}>
					<Render scope={scope} attributes={node.attributes} />
				</Boundary>
			);
		}
		if (node.kind === "normal" || (node.kind === "element" && node.def.kind === "block" && block === growing))
			return native;
		if (node.kind !== "element") return <code key={key}>{block.source.trimEnd()}</code>;
		const Render = node.def.component;
		const children = node.children ? draw(node.children, growing, scope) : undefined;
		return (
			<Boundary key={key} fallback={children ?? <code>{block.source.trimEnd()}</code>}>
				<Render scope={scope} attributes={node.attributes}>
					{children}
				</Render>
			</Boundary>
		);
	});
}
function Body({
	text,
	writing,
	group,
	scope,
}: Pick<MarkdownProps, "text" | "writing"> & { scope: Scope; group: ReturnType<typeof grouper> }) {
	const { settled, open, growing } = useMarkdownBlocks(text, { writing });
	return draw(group([...settled, ...open], writing), growing, scope);
}
function Enhanced({ markdown, session, conversation }: AnswerBodyProps) {
	const { text, writing, ...options } = markdown;
	const registry = useRegistry(Elements);
	const catalog = useMemo(
		() =>
			new Map(
				Array.from(registry ?? [], ([name, { value }]) => [name, value] as const).filter(([, def]) => permitted(def)),
			),
		[registry],
	);
	const enhancements = useRegistry(Enhancements);
	const readers = useMemo(() => Array.from(enhancements?.values() ?? [], ({ value }) => value), [enhancements]);
	const group = useMemo(
		() =>
			grouper(
				catalog,
				readers.filter((r) => r.kind === "block"),
			),
		[catalog, readers],
	);
	const tags = useMemo(() => {
		const additions: Record<string, string[]> = {};
		for (const [tag, def] of catalog) if (def.kind === "inline") additions[tag] = Object.keys(def.schema);
		return Object.assign({}, options.allowedTags, additions) satisfies AllowedTags;
	}, [catalog, options.allowedTags]);
	const components = useMemo(
		() => extend(options.components, catalog, readers),
		[catalog, readers, options.components],
	);
	return (
		<MarkdownRoot {...options} components={components} allowedTags={tags}>
			<Body scope={{ session, conversation }} text={text} writing={writing} group={group} />
		</MarkdownRoot>
	);
}
function Answer(props: AnswerBodyProps) {
	const { BuiltIn, markdown } = props;
	return (
		<Boundary fallback={<BuiltIn {...markdown} />}>
			<Enhanced {...props} />
		</Boundary>
	);
}
export default defineFacet((host, self) => {
	self.contribute(PluginTexts, pluginTexts);
	host.serve(Elements, {
		compose: (table, { report }) => collectedByKey<Definition>(table, (def) => def.name.toLowerCase(), report),
	});
	host.serve(Enhancements, {
		compose: (table, { report }) =>
			collectedByKey<Enhancement>(table, (def) => `${def.kind}:${def.name.toLowerCase()}`, report),
	});
	collect(self, Components, [componentOf(AnswerBody, Answer)]);
	registerFiles(self);
	registerAudio(self);
	registerImages(self);
	registerThings(self);
	registerLinks(host, self);
	registerGitHub(self);
	registerFeishu(self);
});
