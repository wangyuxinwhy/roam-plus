// Private layout for the built-in embeds. Not an element, registry or host API.
import { IconButton } from "@earendil-works/elanor-react";
import { Menu, MoreHorizIcon, RestartAltIcon, ExpandLessIcon, ExpandMoreIcon } from "@earendil-works/pi-roam/v1/web";
import { flushSync } from "react-dom";
import { useLayoutEffect, useEffect, useRef, useState, useId, type ReactNode } from "react";
import { anchorResize } from "./resize.ts";
import { SymbolIcon } from "./symbols.tsx";
import css from "./panel.module.css";

type Props = {
	icon: ReactNode;
	label: string;
	title: string;
	meta?: string | undefined;
	actions?: ReactNode;
	menu: ReactNode;
	children: ReactNode;
	height?: number | undefined;
	onCollapse?: () => void;
	copy: { value: string; label: string };
};
export function Panel({ icon, label, title, meta, actions, menu, children, height, onCollapse, copy }: Props) {
	const [closed, collapse] = useState(false);
	const [custom, resize] = useState<number>();
	const [notice, notify] = useState("");
	const [measured, measure] = useState(0);
	const body = useRef<HTMLDivElement>(null);
	const id = useId();
	const start = useRef<
		{ y: number; height: number; pointer: number; moved?: boolean; before: number | undefined } | undefined
	>(undefined);
	const current = custom ?? height;
	const anchor = useRef<ReturnType<typeof anchorResize>>(undefined);

	useLayoutEffect(() => () => anchor.current?.clear(), []);
	useEffect(() => {
		if (current !== undefined || closed || !body.current) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry) measure(Math.round(entry.contentRect.height));
		});
		observer.observe(body.current);
		return () => observer.disconnect();
	}, [current, closed]);
	useEffect(() => {
		if (notice) {
			const timer = setTimeout(() => notify(""), 1600);
			return () => clearTimeout(timer);
		}
	}, [notice]);
	function toggle() {
		anchor.current?.clear();
		if (!closed) onCollapse?.();
		collapse(!closed);
	}
	async function copyValue() {
		try {
			await navigator.clipboard.writeText(copy.value);
			notify("Copied");
		} catch {
			notify("Copy failed");
		}
	}
	function reset() {
		anchor.current?.clear();
		resize(undefined);
	}
	function change(h: number) {
		resize(Math.max(1, Math.min(4096, Math.round(h))));
	}
	function resizeAtGrip(h: number) {
		// Even a single fast move must commit before Transcript handles pointerup.
		flushSync(() => change(h));
		anchor.current?.restore();
	}
	const action = closed ? "Expand" : "Collapse";
	return (
		<section className={css.panel} data-md-panel="" aria-label={label}>
			<div className={css.header}>
				<button
					type="button"
					className={css.heading}
					onClick={toggle}
					aria-expanded={!closed}
					aria-controls={id}
					title={title}
					data-md-toggle=""
				>
					{icon}
					<bdi>{label}</bdi>
					{meta && meta !== label && <small>{meta}</small>}
				</button>
				{notice && <small role="status">{notice}</small>}
				{!closed && actions}
				<IconButton
					hierarchy="tertiary"
					aria-label={action}
					aria-controls={id}
					aria-expanded={!closed}
					title={action}
					onClick={toggle}
				>
					{closed ? <ExpandMoreIcon /> : <ExpandLessIcon />}
				</IconButton>
				<Menu.Root>
					<Menu.Trigger
						render={<IconButton hierarchy="tertiary" />}
						aria-label={"More actions · " + label}
						title="More actions"
						data-md-panel-menu=""
					>
						<MoreHorizIcon />
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="end">
							<Menu.Popup>
								{menu}
								<Menu.Item icon={<SymbolIcon name="ContentCopy" />} onClick={copyValue} data-md-copy-ref="">
									{copy.label}
								</Menu.Item>
								{custom !== undefined && (
									<Menu.Item icon={<RestartAltIcon />} onClick={reset} data-md-reset="">
										Reset height{height ? ` · ${height} px` : ""}
									</Menu.Item>
								)}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			</div>
			<div
				id={id}
				hidden={closed}
				ref={body}
				data-md-body=""
				className={css.body}
				style={{ height: current, maxHeight: current === undefined ? "min(55vh, 26rem)" : undefined }}
			>
				{children}
			</div>
			{!closed && (
				<div
					className={css.grip}
					role="separator"
					aria-label="Resize panel"
					aria-controls={id}
					aria-orientation="horizontal"
					tabIndex={0}
					aria-valuemin={0}
					aria-valuemax={4096}
					aria-valuenow={current ?? measured}
					aria-valuetext={current ? `${current} px` : "Auto"}
					title="Drag or use ↑ and ↓ to resize. Double-click to reset."
					onPointerDown={(e) => {
						if (e.button !== 0 || !e.isPrimary || !body.current) return;
						e.currentTarget.setPointerCapture(e.pointerId);

						start.current = {
							y: e.clientY,
							height: body.current.getBoundingClientRect().height,
							pointer: e.pointerId,
							before: custom,
						};
					}}
					onPointerMove={(e) => {
						const d = start.current;
						if (!d || d.pointer !== e.pointerId || !e.currentTarget.hasPointerCapture(e.pointerId) || !body.current)
							return;
						if (!d.moved) {
							if (e.clientY === d.y) return;
							d.moved = true;
							anchor.current = anchorResize(body.current);
						}
						resizeAtGrip(d.height + e.clientY - d.y);
					}}
					onLostPointerCapture={() => {
						if (start.current?.moved) anchor.current?.finish();
						start.current = undefined;
					}}
					onPointerCancel={() => {
						if (start.current?.moved) {
							anchor.current?.clear();
							resize(start.current.before);
						}
						start.current = undefined;
					}}
					onDoubleClick={reset}
					onKeyDown={(e) => {
						if (e.key === "Enter" || e.key === "Home") {
							e.preventDefault();
							reset();
						} else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
							e.preventDefault();
							if (!body.current) return;
							anchor.current = anchorResize(body.current);
							resizeAtGrip(
								body.current.getBoundingClientRect().height + (e.key === "ArrowDown" ? 1 : -1) * (e.shiftKey ? 80 : 24),
							);
							anchor.current?.finish();
						}
					}}
				/>
			)}
		</section>
	);
}
