import { collectedByKey, type FacetHost, type FacetSelf, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { element, enhance, type ElementProps, type LinkProps } from "../contract.web.ts";
import { LinkProviders, type LinkProvider } from "./contract.web.ts";
import { card, https } from "./spec.ts";

function useProvider(href: string) {
	const providers = useRegistry(LinkProviders);
	const url = https(href);
	if (url && providers)
		for (const { value } of providers.values()) {
			try {
				if (value.match(new URL(url))) return value.component;
			} catch {
				continue;
			}
		}
}
function Inline({ href, title, children }: LinkProps) {
	const Render = useProvider(href);
	if (!Render) return children;
	const only = Array.isArray(children) && children.length === 1 ? children[0] : children;
	return (
		<Render key={href} href={href} title={title} mode="inline" bare={only === href}>
			{children}
		</Render>
	);
}
function Card({ attributes: { url, label } }: ElementProps) {
	const Render = useProvider(url);
	return Render ? (
		<Render key={url} href={url} mode="card" label={label} />
	) : (
		<a href={url} target="_blank" rel="noopener noreferrer">
			{label || url}
		</a>
	);
}
export function registerLinks(host: FacetHost<PiRoamPrincipal>, self: FacetSelf) {
	host.serve(LinkProviders, {
		compose: (table, { report }) => collectedByKey<LinkProvider>(table, (p) => p.name, report),
	});
	enhance(self, { name: "SmartLink", kind: "link", match: (url) => url.protocol === "https:", component: Inline });
	element(self, { ...card, component: Card });
}
