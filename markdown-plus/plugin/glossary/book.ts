import type { Draft, Entry, State } from "./contract.ts";
import { urlOf } from "./links.ts";
export const initial: State = {
	revision: 3,
	entries: [
		{
			rev: 1,
			term: "shadcn/ui",
			aliases: ["shadcn"],
			definition: "把组件源码添加到自己的项目，允许直接编辑实现和样式。",
			feedback: [],
		},
		{
			rev: 2,
			term: "Astryx",
			aliases: [],
			definition: "Meta 开源的 React 设计系统，组件共享设计规范与主题。",
			feedback: [],
		},
		{
			rev: 3,
			term: "MDX",
			pronunciation: "M D X",
			links: [{ label: "官方文档", url: "https://mdxjs.com/docs/" }],
			aliases: [],
			definition: "一种可以在 Markdown 中写 JSX 的文档格式。这里仅支持声明式子集。",
			feedback: [],
		},
	],
};
export const key = (s: string) => s.trim().toLowerCase();
export const names = (t: Draft) => [t.term, ...t.aliases];
export function check(input: Draft, entries: readonly Entry[], except?: number) {
	if (input.aliases.length > 8) return "每个词条最多 8 个别名";
	for (const s of [input.translation, input.ipa, input.pronunciation]) {
		if (s !== undefined && (!s.trim() || /[\x00-\x1f\x7f]/.test(s)))
			return "译名、音标和朗读文本须为非空的单行文本";
	}
	for (const link of input.links ?? []) {
		if (!link.label.trim() || !urlOf(link.url)) return "请填写链接标题和完整的 HTTP 或 HTTPS 网址";
	}
	if (!input.definition.trim()) return "请填写释义";
	if (except === undefined && entries.length >= 300) return "术语库已达 300 条";
	const taken = new Set(
		entries
			.filter((e) => e.rev !== except)
			.flatMap(names)
			.map(key),
	);
	for (const value of names(input)) {
		if (/[<>{}]/.test(value)) return "术语和别名不支持尖括号和花括号";
		if (input.term !== value && /[,，]/.test(value)) return "别名不能含逗号";
		if (key(value).length > 64 || value.length > 64) return "术语和别名最多 64 个字符";
		if (!value.trim() || /[\x00-\x1f\x7f]/.test(value)) return "术语和别名不能为空或含换行";
		if (taken.has(key(value))) return "术语或别名已存在：" + value;
		taken.add(key(value));
	}
}
export type Change = Draft | { rev: number; note: string } | { rev: number } | (Draft & { rev: number });
// Unique revisions across the book, even after a removal and re-addition.
export function change(state: State, action: Change, fail: (why: string) => never): State {
	const before = "rev" in action ? state.entries.find((e) => e.rev === action.rev) : undefined;
	if ("rev" in action && !before) return fail("词条已更新，请重新打开");
	const rev = state.revision + 1;
	let next: Entry | undefined;
	if ("term" in action) {
		const why = check(action, state.entries, before?.rev);
		if (why) return fail(why);
		next = {
			rev,
			term: action.term.trim(),
			aliases: action.aliases.map((x) => x.trim()),
			definition: action.definition.trim(),
			...(action.translation ? { translation: action.translation.trim() } : {}),
			...(action.ipa ? { ipa: action.ipa.trim() } : {}),
			...(action.pronunciation ? { pronunciation: action.pronunciation.trim() } : {}),
			...(action.links?.length
				? { links: action.links.map(({ label, url }) => ({ label: label.trim(), url })) }
				: {}),
			feedback: [],
		};
	} else if ("note" in action && before) {
		if (!action.note.trim() || before.feedback.length >= 10) return fail("反馈为空或已达上限");
		next = { ...before, rev, feedback: [...before.feedback, action.note.trim()] };
	}
	const entries = state.entries.filter((e) => e.rev !== before?.rev);
	if (next) entries.unshift(next);
	return { revision: rev, entries };
}
