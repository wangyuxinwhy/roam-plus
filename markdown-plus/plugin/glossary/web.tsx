import { defineFacet, Translations, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	MenuBookIcon,
	thingPage,
	type ThingViewProps,
	useAction,
	useMakeIn,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useState, useSyncExternalStore } from "react";
import { element, enhance } from "../core/contract.web.ts";
import { termSpec } from "./spec.ts";
import { Follow, Live, pane, Term, useChannel, useHere } from "./live.tsx";
import { Book, View, type Entry } from "./contract.ts";
import { messages } from "./messages.ts";
import { key, names, initial, check } from "./book.ts";
import css from "./book.module.css";

import { inline } from "./links.ts";
import { AddIcon, CloseSmallIcon, ArrowBackIcon } from "@earendil-works/pi-roam/v1/web";
import { Button, IconButton, Input, TextArea } from "@earendil-works/elanor-react";
import { Description } from "./card.tsx";
function References({ entry, allowed }: { entry: Entry | undefined; allowed: boolean }) {
	const [rows, update] = useState(() => entry?.links?.map((item, i) => ({ ...item, id: i })) ?? []);
	function add() {
		update((old) => [...old, { label: "", url: "", id: (old.at(-1)?.id ?? -1) + 1 }]);
	}
	if (!allowed && !rows.length) return null;
	return (
		<div className={css.refs}>
			<div className={css.row}>
				参考链接
				{allowed && rows.length < 4 && (
					<IconButton hierarchy="tertiary" type="button" aria-label="添加链接" title="添加链接" onClick={add}>
						<AddIcon />
					</IconButton>
				)}
			</div>
			{rows.map(({ label, url, id }) => (
				<div className={css.linkrow} key={id}>
					<Input
						aria-label="链接标题"
						maxLength={32}
						placeholder="标题"
						name="linkLabel"
						required
						readOnly={!allowed}
						defaultValue={label}
					/>
					<Input
						aria-label="网址"
						maxLength={1024}
						placeholder="https://"
						type="url"
						name="linkUrl"
						required
						readOnly={!allowed}
						defaultValue={url}
					/>
					{allowed && (
						<IconButton
							hierarchy="tertiary"
							type="button"
							aria-label="移除链接"
							title="移除链接"
							onClick={() => update((old) => old.filter((t) => t.id !== id))}
						>
							<CloseSmallIcon />
						</IconButton>
					)}
				</div>
			))}
		</div>
	);
}
type Held = ThingViewProps<typeof Book, ["book"]>["held"];
type Mode = { mode: "edit" | "feedback"; entry: Entry } | { mode: "add"; entry?: undefined };
function Editor({
	workspace,
	held,
	above = false,
	side = false,
}: {
	workspace: WorkspaceId;
	held?: Held;
	above?: boolean;
	side?: boolean;
}) {
	const { focus } = useChannel();
	const request = useSyncExternalStore(focus.subscribe, focus.read, focus.read);
	const [selected, select] = useState<Mode>();
	const [query, search] = useState("");
	const [error, setError] = useState("");
	const [confirm, ask] = useState(false);
	const { entries } = held?.data.book ?? initial;
	const place = useWorkspace(!held ? workspace : undefined, ["makes"]);
	const create = !held && place.kind === "ready" && place.held.data.makes.includes(Book.name);
	const make = useMakeIn();
	const action = useAction();
	const canAdd = create || !!held?.can.addTerms,
		canEdit = create || !!held?.can.manage,
		canReport = create || !!held?.can.feedback;
	function show(next?: Mode) {
		ask(false);
		setError("");
		select(next);
	}
	useEffect(() => {
		if (request && side) {
			const current = entries.find((t) => t.rev === request.entry.rev && t.term === request.entry.term);
			if (current) show({ ...request, entry: current });
			focus.publish(undefined);
		}
	}, [request, focus, side, entries]);
	const entry = selected?.entry;
	const rows = entries.filter((t) => [...names(t), t.translation ?? ""].some((x) => key(x).includes(key(query))));
	const changed = entry && !entries.some((e) => e.rev === entry.rev);
	const feedback = selected?.mode === "feedback";
	const allowed = feedback ? canReport : entry ? canEdit : canAdd;
	const rev = entry?.rev;
	const busy = action.pending;
	async function save(data: FormData) {
		if (!allowed || busy || changed) return;
		const get = (k: string) => String(data.get(k) ?? "").trim();
		const urls = data.getAll("linkUrl");
		const links = data
			.getAll("linkLabel")
			.map((label, i) => ({ label: String(label).trim(), url: String(urls[i] ?? "").trim() }));
		const first = {
			...(get("translation") ? { translation: get("translation") } : {}),
			...(get("ipa") ? { ipa: get("ipa") } : {}),
			...(get("pronunciation") ? { pronunciation: get("pronunciation") } : {}),
			...(links.length ? { links } : {}),
			term: get("term"),
			definition: get("definition"),
			aliases: get("aliases")
				.split(/[,，\n]/)
				.map((x) => x.trim())
				.filter(Boolean),
		};
		const why = feedback ? (!get("note") ? "请写下反馈" : undefined) : check(first, entries, rev);
		if (why) {
			setError(why);
			return;
		}
		const result = await action.run(async (ctx) => {
			if (feedback && rev) {
				const suggestion = { rev, note: get("note") };
				if (held) await held.can.feedback!.suggest(suggestion, ctx);
				else await make(workspace, Book, { name: "本会话词条", input: { feedback: suggestion } }, ctx);
			} else if (!held)
				await make(workspace, Book, { name: "本会话词条", input: { first, ...(rev ? { replace: rev } : {}) } }, ctx);
			else if (rev) await held.can.manage!.edit({ ...first, rev }, ctx);
			else await held.can.addTerms!.add(first, ctx);
		});
		if (result.kind === "done") {
			show();
			search("");
		} else if (result.kind === "failed") setError(result.error);
	}
	async function remove() {
		if (!canEdit || !rev || changed || busy) return;
		const result = await action.run(async (ctx) => {
			if (held) await held.can.manage!.remove({ rev }, ctx);
			else await make(workspace, Book, { name: "本会话词条", input: { omit: rev } }, ctx);
		});
		if (result.kind === "done") show();
		else if (result.kind === "failed") setError(result.error);
	}
	return (
		<div className={css.page} data-glossary="">
			<div className={css.row}>
				<strong>
					{above ? "上级共享" : side ? "当前会话" : "术语库"} · {entries.length} 条
				</strong>
				{selected ? (
					<Button hierarchy="tertiary" iconStart={<ArrowBackIcon />} onClick={() => show()} disabled={busy}>
						返回
					</Button>
				) : (
					canAdd && (
						<Button iconStart={<AddIcon />} data-gloss-add="" onClick={() => show({ mode: "add" })}>
							添加
						</Button>
					)
				)}
			</div>
			{selected ? (
				<form
					className={css.form}
					key={selected.mode + ":" + rev}
					onSubmit={(e) => {
						e.preventDefault();
						void save(new FormData(e.currentTarget));
					}}
				>
					{feedback ? (
						<>
							<strong>{entry?.term}</strong>
							<div className={css.meaning}>
								<Description text={entry?.definition ?? ""} />
							</div>
							<label>
								反馈
								<TextArea name="note" required maxLength={360} rows={4} placeholder="哪里不准确？" />
							</label>
						</>
					) : (
						<>
							<label>
								术语
								<Input name="term" required readOnly={!allowed} defaultValue={entry?.term} maxLength={64} />
							</label>
							<div className={css.fields}>
								<label>
									中文译名
									<Input
										name="translation"
										readOnly={!allowed}
										maxLength={80}
										defaultValue={entry?.translation}
										placeholder="可选"
									/>
								</label>
								<label>
									匹配别名
									<Input
										name="aliases"
										readOnly={!allowed}
										defaultValue={entry?.aliases.join("，")}
										placeholder="逗号分隔"
									/>
								</label>
								<label>
									音标
									<Input name="ipa" readOnly={!allowed} defaultValue={entry?.ipa} maxLength={80} placeholder="/…/" />
								</label>
								<label>
									朗读文本
									<Input
										name="pronunciation"
										readOnly={!allowed}
										defaultValue={entry?.pronunciation}
										maxLength={80}
										placeholder="例如 M D X"
									/>
								</label>
							</div>
							<label>
								介绍
								<TextArea
									name="definition"
									readOnly={!allowed}
									required
									defaultValue={entry?.definition}
									rows={4}
									maxLength={1200}
								/>
								<small>支持网址和 [文字](https://…)</small>
							</label>
							<References entry={entry} allowed={allowed} />
							{entry?.feedback.length ? (
								<div className={css.notes}>
									<strong>读者反馈</strong>
									{entry.feedback.map((n, i) => (
										<div key={i}>{n}</div>
									))}
								</div>
							) : null}
						</>
					)}
					{changed ? (
						<p role="alert">词条有更新，请返回后重新打开。</p>
					) : allowed ? (
						<div className={css.row}>
							<Button type="submit" data-gloss-save="" disabled={busy}>
								{feedback ? "提交反馈" : entry?.feedback.length ? "保存并解决反馈" : "保存"}
							</Button>
							{entry && canEdit && !feedback && (
								<Button
									type="button"
									data-gloss-remove=""
									hierarchy="tertiary"
									semantic="negative"
									disabled={busy}
									onClick={() => (confirm ? void remove() : ask(true))}
								>
									{confirm ? "确认删除" : "删除"}
								</Button>
							)}
						</div>
					) : (
						<small>当前权限仅可查看</small>
					)}
					{error && <p role="alert">{error}</p>}
				</form>
			) : (
				<>
					<Input
						type="text"
						role="searchbox"
						placeholder="搜索术语、译名或别名"
						aria-label="搜索术语、译名或别名"
						value={query}
						onChange={(e) => search(e.target.value)}
					/>
					{rows.map((t) => (
						<button
							className={css.item}
							key={t.rev}
							data-gloss-entry={t.term}
							onClick={() => show({ mode: "edit", entry: t })}
						>
							<span>
								<strong>{t.term}</strong> {[t.translation, ...t.aliases].filter(Boolean).join(" · ")}
								{t.feedback.length > 0 && <em> · {t.feedback.length} 条反馈</em>}
							</span>
							<span>{inline(t.definition).map((x) => (typeof x === "string" ? x : x.label))}</span>
						</button>
					))}
					{!rows.length && <small>没有找到术语</small>}
				</>
			)}
		</div>
	);
}
function Pane({ session }: { session: WorkspaceId }) {
	const { held, ready, above, id } = useHere(session);
	return ready ? <Editor side key={id ?? session} workspace={session} held={held} above={above} /> : null;
}
function BookView({ workspace, held }: ThingViewProps<typeof Book, ["book"]>) {
	return <Editor workspace={workspace} held={held} />;
}
export default defineFacet((_, self) => {
	const title = messages.message("title");
	self.contribute(Translations, messages.translations);
	thingPage(self, Book, {
		title,
		icon: MenuBookIcon,
		views: [{ id: View, title, area: "main", read: ["book"], component: BookView }],
	});
	self.contribute(SessionParts, [
		sidePart({ token: pane, title, icon: MenuBookIcon, component: Pane, commands: Follow }),
	]);
	enhance(self, { ...termSpec, kind: "text", live: Live, component: Term });
	// Keep explicit references in earlier answers independent of automatic matching.
	element(self, { ...termSpec, component: Term });
});
