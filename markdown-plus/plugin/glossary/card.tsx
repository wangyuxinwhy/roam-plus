import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { IconButton } from "@earendil-works/elanor-react";
import { EditIcon, ChatBubbleIcon, OpenInNewIcon, Popover } from "@earendil-works/pi-roam/v1/web";
import { SymbolIcon } from "../core/symbols.tsx";
import type { Entry } from "./contract.ts";
import { inline, urlOf } from "./links.ts";
import css from "./book.module.css";
function Voice({ text }: { text: string }) {
	const [status, set] = useState("idle"),
		current = useRef<(() => void) | null>(null);
	useEffect(() => {
		window.speechSynthesis?.getVoices();
	}, []);
	useLayoutEffect(() => () => current.current?.(), []);
	function play() {
		const synth = window.speechSynthesis;
		if (!synth || !window.SpeechSynthesisUtterance) {
			set("missing");
			return;
		}
		if (current.current) return;
		// No remote TTS fallback and no global cancel: the page may be reading something else.
		const voices = synth.getVoices().filter((v) => v.localService && /^en[-_]/i.test(v.lang));
		const voice = voices.find((v) => /^en[-_]US/i.test(v.lang)) ?? voices[0];
		if (!voice) {
			set("missing");
			return;
		}
		const utter = new SpeechSynthesisUtterance(text);
		utter.voice = voice;
		utter.lang = voice.lang;
		utter.rate = 0.86;
		const finish = (next?: string) => {
			if (current.current !== finish) return;
			current.current = null;
			window.clearTimeout(timer);
			utter.onend = utter.onerror = null;
			if (next) set(next);
		};
		current.current = finish;
		set("speaking");
		utter.onend = () => finish("idle");
		utter.onerror = () => finish("missing");
		// A voice may finish synchronously or never report completion.
		const timer = window.setTimeout(() => finish("idle"), 15000);
		try {
			synth.speak(utter);
		} catch {
			finish("missing");
		}
	}
	return (
		<>
			<IconButton
				hierarchy="tertiary"
				type="button"
				data-gloss-voice=""
				aria-label={"朗读 " + text}
				aria-busy={status === "speaking"}
				title={"朗读 " + text}
				className={css.icon}
				onClick={play}
			>
				<SymbolIcon name="VolumeUp" />
			</IconButton>
			{status === "missing" && <small role="status">本机英语语音不可用</small>}
		</>
	);
}
function Link({ label, url, external = false }: { label: string; url: string; external?: boolean }) {
	const href = urlOf(url);
	if (!href) return label;
	return (
		<a href={href} target="_blank" rel="noopener noreferrer" title={href}>
			{label}
			{external && <OpenInNewIcon />}
		</a>
	);
}
export function Description({ text }: { text: string }) {
	return <>{inline(text).map((piece, i) => (typeof piece === "string" ? piece : <Link key={i} {...piece} />))}</>;
}
export function Card({ entry, act }: { entry: Entry; act?: ((mode: "edit" | "feedback") => void) | undefined }) {
	const { term, translation, ipa, pronunciation, definition, links } = entry;
	return (
		<Popover.Popup className={css.tip} data-gloss-tip="">
			<div className={css.cap}>
				<div className={css.names}>
					<Popover.Title className={css.title}>{term}</Popover.Title>
					{translation && <small>{translation}</small>}
					{!ipa && pronunciation && <Voice text={pronunciation} />}
				</div>
				{act && (
					<div className={css.actions}>
						{(["edit", "feedback"] as const).map((mode) => {
							const label = mode === "edit" ? "查看 / 修订" : "反馈";
							return (
								<Popover.Close
									render={<IconButton hierarchy="tertiary" />}
									key={mode}
									aria-label={label}
									title={label}
									className={css.icon}
									data-gloss-action={mode}
									onClick={() => act(mode)}
								>
									{mode === "edit" ? <EditIcon /> : <ChatBubbleIcon />}
								</Popover.Close>
							);
						})}
					</div>
				)}
			</div>
			{ipa && (
				<div className={css.phonetic}>
					<span lang="en">{ipa}</span>
					<Voice text={pronunciation || term} />
				</div>
			)}
			<Popover.Description className={css.description}>
				<Description text={definition} />
			</Popover.Description>
			{!!links?.length && (
				<div className={css.references}>
					{links.map((item, i) => (
						<Link key={i} {...item} external />
					))}
				</div>
			)}
		</Popover.Popup>
	);
}
