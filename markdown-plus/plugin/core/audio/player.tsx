import { Button, IconButton } from "@earendil-works/elanor-react";
import { CheckIcon, DockToRightIcon, DownloadIcon, MoreHorizIcon, Popover } from "@earendil-works/pi-roam/v1/web";
import { SymbolIcon } from "../symbols.tsx";

import { useLayoutEffect, useRef, useState } from "react";
import type { PlayerProps } from "../embed/contract.web.ts";
import css from "./player.module.css";

function clock(t: number) {
	const s = Math.max(0, Math.floor(t));
	return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
}
const rates = [0.75, 1, 1.25, 1.5, 2];
type Props = Omit<PlayerProps, "open" | "download"> & {
	open?: (() => void) | undefined;
	download?: (() => void) | undefined;
	knownDuration?: number;
};
export function Player({ label, path, pending, open, download, url, knownDuration = 0 }: Props) {
	const ref = useRef<HTMLAudioElement>(null);
	const [playing, playState] = useState(false),
		[failed, error] = useState(false),
		[loop, repeat] = useState(false),
		[rate, speed] = useState(1),
		[volume, level] = useState(1),
		[at, position] = useState(0),
		[duration, length] = useState(knownDuration);
	const [name, ...suffix] = label.split(/\s+·\s+/);
	const title = name && suffix.join(" · ") ? name : label;
	const sub = title === label ? "" : suffix.join(" · ");
	useLayoutEffect(() => {
		const a = ref.current;
		return () => {
			if (!a?.hasAttribute("src")) return;
			a.pause();
			a.removeAttribute("src");
			a.load();
		};
	}, []);
	function fail() {
		const a = ref.current;
		if (!a?.hasAttribute("src")) return;
		a.pause();
		a.removeAttribute("src");
		a.load();
		error(true);
		playState(false);
		position(0);
		length(knownDuration);
	}
	async function toggle() {
		const a = ref.current;
		if (!a) return;
		if (!a.paused) {
			a.pause();
			return;
		}
		error(false);
		if (!a.hasAttribute("src")) {
			const href = await url();
			if (!href || ref.current !== a) return;
			a.src = href;
			a.defaultPlaybackRate = rate;
			a.playbackRate = rate;
			if (at > 0) a.currentTime = at;
		}
		try {
			await a.play();
		} catch (e) {
			if (ref.current === a && !(e instanceof DOMException && e.name === "AbortError")) fail();
		}
	}
	return (
		<div className={css.player} data-md-audio="">
			<div className={css.row}>
				<div className={css.names} title={path}>
					<span className={css.title}>{title}</span>
					{sub && <span className={css.sub}>{sub}</span>}
				</div>
				<Popover.Root>
					<Popover.Trigger
						render={<IconButton hierarchy="tertiary" />}
						data-md-more=""
						aria-label={"More actions · " + title}
						title="More actions"
					>
						<MoreHorizIcon />
					</Popover.Trigger>
					<Popover.Portal>
						<Popover.Positioner align="end" side="bottom" sideOffset={5}>
							<Popover.Popup className={css.menu} data-md-options="" aria-label="Audio options">
								<label className={css.item}>
									<span>
										<SymbolIcon name="Speed" /> Playback speed
									</span>
									<select
										aria-label="Playback speed"
										value={rate}
										onChange={(e) => {
											const v = Number(e.currentTarget.value);
											speed(v);
											const a = ref.current;
											if (a) {
												a.defaultPlaybackRate = v;
												a.playbackRate = v;
											}
										}}
									>
										{rates.map((n) => (
											<option key={n} value={n}>
												{n}×
											</option>
										))}
									</select>
								</label>
								<Button
									hierarchy="tertiary"
									className={css.item}
									data-md-loop=""
									aria-pressed={loop}
									onClick={() => repeat((v) => !v)}
								>
									<span>
										<SymbolIcon name="Repeat" /> Loop
									</span>
									{loop && <CheckIcon />}
								</Button>
								<label className={css.item}>
									<span>
										<SymbolIcon name="VolumeUp" /> Volume
									</span>
									<input
										type="range"
										aria-label="Volume"
										min="0"
										max="1"
										step=".01"
										value={volume}
										onChange={(e) => {
											const v = e.currentTarget.valueAsNumber;
											level(v);
											if (ref.current) ref.current.volume = v;
										}}
									/>
								</label>
								{(open || download) && <hr />}
								{open && (
									<Popover.Close
										render={<Button hierarchy="tertiary" />}
										className={css.item}
										data-md-open=""
										onClick={open}
										disabled={pending}
									>
										<span>
											<DockToRightIcon /> Open in sidebar
										</span>
									</Popover.Close>
								)}
								{download && (
									<Popover.Close
										render={<Button hierarchy="tertiary" />}
										className={css.item}
										data-md-download=""
										onClick={download}
										disabled={pending}
									>
										<span>
											<DownloadIcon /> Download audio
										</span>
									</Popover.Close>
								)}
							</Popover.Popup>
						</Popover.Positioner>
					</Popover.Portal>
				</Popover.Root>
			</div>
			<div className={css.transport}>
				<IconButton
					density="default"
					hierarchy="secondary"
					className={css.play}
					data-md-play=""
					disabled={pending && !playing}
					title={playing ? "Pause" : "Play"}
					aria-label={(playing ? "Pause" : "Play") + " · " + title}
					onClick={toggle}
				>
					<SymbolIcon name={playing ? "Pause" : "PlayArrow"} />
				</IconButton>
				<div className={css.seek}>
					<div className={css.track}>
						<div style={{ width: (duration ? Math.min((at / duration) * 100, 100) : 0) + "%" }} />
					</div>
					<input
						aria-label="Seek"
						data-md-seek=""
						type="range"
						min={0}
						max={duration || 1}
						disabled={!duration}
						step={0.01}
						value={at}
						aria-valuetext={clock(at) + (duration ? " / " + clock(duration) : "")}
						onChange={(e) => {
							const a = ref.current,
								t = e.currentTarget.valueAsNumber;
							if (a?.hasAttribute("src")) a.currentTime = t;
							position(t);
						}}
						onKeyDown={(e) => {
							if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
							e.preventDefault();
							const t = Math.max(0, Math.min(duration, at + (e.key === "ArrowRight" ? 1 : -1)));
							const a = ref.current;
							if (a?.hasAttribute("src")) a.currentTime = t;
							position(t);
						}}
					/>
				</div>
				<span className={css.time}>
					{clock(at)}
					{duration > 0 && (
						<>
							<span>/</span>
							{clock(duration)}
						</>
					)}
				</span>
			</div>
			<audio
				ref={ref}
				hidden
				preload="none"
				loop={loop}
				aria-label={label}
				onDurationChange={(e) => {
					const n = e.currentTarget.duration;
					if (Number.isFinite(n) && n > 0) length(n);
				}}
				onTimeUpdate={(e) => position(e.currentTarget.currentTime)}
				onPlay={() => playState(true)}
				onPause={() => playState(false)}
				onEnded={() => playState(false)}
				onError={fail}
			/>
			{failed && <small role="alert">无法播放，请重试。</small>}
		</div>
	);
}
