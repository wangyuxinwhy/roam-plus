import { type FacetSelf, ThingPlace, type SessionId, type ThingId, type ViewId } from "@earendil-works/pi-roam/v1";
import {
	Menu,
	DockToRightIcon,
	OpenInFullIcon,
	HostedView,
	locatedThing,
	useHeld,
	useKindIcon,
	useNames,
	useLinks,
	useLocate,
	type Target,
} from "@earendil-works/pi-roam/v1/web";
import { useViewOrder } from "@earendil-works/pi-roam/v1/web/kit";
import { useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { createContext, use, useState } from "react";
import { element, enhance, type ElementProps } from "../contract.web.ts";
import { thingReference, spec } from "./spec.ts";
import { SymbolIcon } from "../symbols.tsx";
import { Panel } from "../panel.tsx";
import css from "./thing.module.css";

const Inside = createContext(false);
type Subject = Extract<Target, { kind: "thing" }>;

// Like the session's side pane: follow the home first, then a session grant if
// home isn't visible. A network error isn't a reason to try another scope.
function usePlace(session: SessionId, thing: ThingId) {
	const place = useHeld(ThingPlace, { thing }, ["workspace"]);
	const home = place.kind === "ready" ? place.held.data.workspace : undefined;
	const there = useLocate(home ? { kind: "thing", workspace: home, thing } : undefined);
	const row = locatedThing(there);
	const refused = there.kind !== "loading" && there.kind !== "failed" && (!row?.letIn || row.hidden);
	const local = place.kind === "unavailable" || (place.kind === "ready" && (!home || refused));
	const here = useLocate(local ? { kind: "thing", workspace: session, thing } : undefined);
	const located = local ? here : there;
	if (place.kind === "failed") return;
	if (place.kind === "loading" || located.kind === "loading") return "loading";
	const visible = locatedThing(located);
	const workspace = local ? session : home;
	if (workspace && visible?.letIn && !visible.hidden) return { workspace, name: visible.name, kind: visible.kind };
}

const messages = { loading: "加载中…", unavailable: "引用的内容不可用", missingView: "视图不可用" };

// Only the answer's own label may outlive access to the target.
function Placeholder({
	state,
	variant,
	label,
}: {
	state: keyof typeof messages;
	variant: "badge" | "panel" | "inset";
	label?: string;
}) {
	return (
		<div
			className={`${css.status} ${css[variant]}`}
			data-md-thing-status={state}
			data-md-thing-unavailable={state === "unavailable" ? "" : undefined}
		>
			<SymbolIcon name={state === "loading" ? "Schedule" : "LinkOff"} />
			<span>
				{label && (
					<>
						<bdi>{label}</bdi> ·{" "}
					</>
				)}
				{messages[state]}
			</span>
		</div>
	);
}

function Live({ target, view }: { target: Subject; view?: ViewId }) {
	const pick = useViewOrder(target, { where: "tab", asked: view });
	const [piece, setPiece] = useState<readonly string[]>([]);
	if (pick.kind === "loading") return <Placeholder state="loading" variant="inset" />;
	// A kind without a view can still open in the side pane. Never substitute a
	// management/settings screen for an absent or unoffered view inside prose.
	if (pick.kind !== "view" || (view && view !== pick.shown.entry.id))
		return <Placeholder state="missingView" variant="inset" />;
	return (
		<div className={css.frame} data-md-thing-view={pick.shown.entry.id}>
			<Inside value={true}>
				<HostedView target={target} view={pick.shown.entry.id} piece={piece} onPiece={setPiece} />
			</Inside>
		</div>
	);
}

function Reference({ session, attributes }: { session: SessionId; attributes: ElementProps["attributes"] }) {
	const thing = attributes.id as ThingId;
	const view = attributes.view as ViewId | undefined;
	const at = usePlace(session, thing);
	const side = useSessionSide();
	const links = useLinks();
	const kindIcon = useKindIcon();
	const names = useNames();
	const link = use(Inside) || attributes.mode === "link";
	if (!at || at === "loading")
		return <Placeholder state={at ?? "unavailable"} variant={link ? "badge" : "panel"} label={attributes.label} />;
	const target: Subject = { kind: "thing", workspace: at.workspace, thing };
	const open = () => (side ? side.open(thing) : links.open(target));
	const Icon = kindIcon(at.kind);
	const kind = names.kind(at.kind);
	const title = names.thing(at.kind, at.name);
	const label = attributes.label || title;
	if (link) {
		return (
			<div className={css.link} data-md-thing={thing}>
				<button
					type="button"
					className={css.open}
					title={title}
					onClick={open}
					data-md-thing-open=""
					data-md-thing-link=""
				>
					<Icon aria-hidden="true" />
					<span dir="auto">{label}</span>
					{label !== kind && (
						<small data-md-thing-kind="" dir="auto">
							{kind}
						</small>
					)}
				</button>
			</div>
		);
	}
	return (
		<div data-md-thing={thing}>
			<Panel
				key={`${at.workspace}:${thing}:${view ?? ""}`}
				icon={<Icon />}
				label={label}
				title={title}
				meta={kind}
				height={Number(attributes.height ?? 420)}
				copy={{ value: `thing://${thing}`, label: "Copy link" }}
				menu={
					<Menu.Item icon={side ? <DockToRightIcon /> : <OpenInFullIcon />} onClick={open} data-md-thing-open="">
						{side ? "Open in sidebar" : "Open original"}
					</Menu.Item>
				}
			>
				<Live target={target} view={view} />
			</Panel>
		</div>
	);
}

function ThingEmbed({ scope, attributes }: ElementProps) {
	if (!scope?.session)
		return (
			<Placeholder
				state="unavailable"
				variant={attributes.mode === "link" ? "badge" : "panel"}
				label={attributes.label}
			/>
		);
	return <Reference session={scope.session} attributes={attributes} />;
}

export function registerThings(self: FacetSelf) {
	element(self, { ...spec, component: ThingEmbed });
	enhance(self, { ...thingReference, component: ThingEmbed });
}
