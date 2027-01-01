import { Tooltip } from "@earendil-works/elanor-react";
import { OpenInNewIcon, useAction, useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState, type ReactNode } from "react";
import type { ProviderProps } from "./contract.web.ts";
import type { titleService } from "./metadata.ts";
import css from "./links.module.css";

type PreviewProps = ProviderProps & {
	service: ReturnType<typeof titleService>;
	lookup?: string | undefined;
	icon: ReactNode;
	site: string;
	summary: string;
};

// Shared view for the bundled providers. Others can render their own ProviderProps.
export function Preview(props: PreviewProps) {
	const { service, lookup, href, site, icon, summary } = props;
	const me = useMe();
	const [node, setNode] = useState<HTMLElement | null>(null);
	const [visible, setVisible] = useState(false);
	useEffect(() => {
		if (!node || !lookup || visible) return;
		const observer = new IntersectionObserver(([entry]) => {
			if (entry?.isIntersecting) setVisible(true);
		});
		observer.observe(node);
		return () => observer.disconnect();
	}, [node, lookup, visible]);
	const hold = useHeld(service, visible && lookup && me?.kind === "person" && me.owner ? {} : undefined, []);
	const api = hold.kind === "ready" ? hold.held.plain : undefined;
	const { overlap } = useAction(api);
	const [result, setResult] = useState<{ source: typeof api; url: string; title: string }>();
	useEffect(() => {
		if (!api || !lookup) return;
		let alive = true;
		void overlap((ctx) => api.lookup({ url: lookup }, ctx)).then((reply) => {
			if (alive && reply.kind === "done") setResult({ source: api, url: lookup, title: reply.value });
		});
		return () => {
			alive = false;
		};
	}, [api, overlap, lookup]);
	const title = api && result?.source === api && result.url === lookup ? result.title : "";
	const glyph = (
		<span className={css.icon} aria-hidden="true">
			{icon}
		</span>
	);
	const tooltip = [site, summary, title].filter(Boolean).join(" · ");
	if (props.mode === "inline")
		return (
			<Tooltip.Root>
				<Tooltip.Trigger render={<span ref={setNode} className={css.inline} data-md-link={site} />}>
					{glyph}
					{props.bare && title ? <bdi>{title}</bdi> : props.children}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Positioner sideOffset={6}>
						<Tooltip.Popup data-md-link-preview="">
							<span className={css.preview}>
								{title && <bdi>{title}</bdi>}
								<span>
									{site} · {summary}
								</span>
							</span>
						</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
		);
	return (
		<a
			ref={setNode}
			data-md-link-card={site}
			className={css.card}
			href={href}
			target="_blank"
			rel="noopener noreferrer"
			title={tooltip}
		>
			{glyph}
			<span className={css.content}>
				<bdi>{props.label || title || summary}</bdi>
				<small>
					{site} · {props.label || title ? summary : new URL(href).hostname}
				</small>
			</span>
			<OpenInNewIcon />
		</a>
	);
}
