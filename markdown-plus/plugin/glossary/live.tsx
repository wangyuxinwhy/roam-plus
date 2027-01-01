import { Card } from "./card.tsx";
import { idOf, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { plugin, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { useSessionSide, type SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { Popover } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import type { ElementProps, LiveProps } from "../core/contract.web.ts";
import { Book, type State, type Entry } from "./contract.ts";
import { initial, key } from "./book.ts";
import { compile } from "./match.ts";
import css from "./book.module.css";
export const pane = plugin("edic.glossary").sidePart<undefined>("editor");
type Focus = { mode: "edit" | "feedback"; entry: Entry };
function signal<T>(value: T) {
	const watchers = new Set<() => void>();
	return {
		read: () => value,
		subscribe: (f: () => void) => {
			watchers.add(f);
			return () => {
				watchers.delete(f);
			};
		},
		publish: (next: T) => {
			if (value === next) return;
			value = next;
			for (const f of watchers) f();
		},
	};
}
const defaults = compile(initial);
function channel() {
	return { index: signal(defaults), focus: signal<Focus | undefined>(undefined) };
}
const areas = new WeakMap<SessionSide, ReturnType<typeof channel>>();
const detached = channel();
export function useChannel() {
	const side = useSessionSide();
	if (!side) return detached;
	let current = areas.get(side);
	if (!current) areas.set(side, (current = channel()));
	return current;
}
export function useHere(workspace: WorkspaceId) {
	const things = useThings(workspace, { kind: Book });
	const row = things.kind === "ready" ? things.rows.findLast((x) => !x.hidden) : undefined;
	const id = row ? idOf(Book, row) : undefined;
	const result = useThing(Book, workspace, id, ["book"]);
	const held = result.kind === "ready" ? result.held : undefined;
	const ready = things.kind === "ready" && (!row || !!held);
	return { ready, held, id, above: !!row && row.from !== null };
}
// One native hold per session area, not a server subscription per paragraph.
export function Follow({ session }: { session: SessionId }) {
	const { held } = useHere(session);
	const { index } = useChannel();
	const state: State | undefined = held?.data.book;
	const value = useMemo(() => (state ? compile(state) : defaults), [state]);
	useLayoutEffect(() => {
		index.publish(value);
		return () => index.publish(defaults);
	}, [value, index]);
	return null;
}
function useIndex() {
	const { index } = useChannel();
	return useSyncExternalStore(index.subscribe, index.read, index.read);
}
export function Live({ children }: LiveProps) {
	return children(useIndex().match);
}
export function Term({ children, attributes }: ElementProps) {
	const current = useIndex().entries.get(key(attributes.ref ?? ""));
	const side = useSessionSide(),
		{ focus } = useChannel();
	if (!current) return children;
	return (
		<Popover.Root>
			<Popover.Trigger
				data-plus-term={key(attributes.ref)}
				className={css.term}
				openOnHover
				delay={180}
				closeDelay={240}
			>
				{children}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner className={css.float} side="top" sideOffset={8}>
					<Card
						entry={current}
						act={
							side
								? (mode) => {
										focus.publish({ entry: current, mode });
										side.open(pane);
									}
								: undefined
						}
					/>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
