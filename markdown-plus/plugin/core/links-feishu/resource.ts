import { https } from "../links/spec.ts";
import type { Request } from "../links/reader.ts";

export function feishu(url: URL) {
	return /(^|\.)(feishu\.cn|larksuite\.com|larkoffice\.com)$/.test(url.hostname);
}
const kinds = new Map([
	["docx", "文档"],
	["docs", "文档"],
	["wiki", "知识库"],
	["sheets", "表格"],
	["base", "多维表格"],
	["slides", "幻灯片"],
	["file", "文件"],
]);
export function resource(href: string) {
	const url = https(href);
	if (!url || !feishu(url)) return;
	const parts = /^\/([a-z]+)\/[a-zA-Z0-9_-]{1,128}\/?$/.exec(url.pathname);
	const kind = parts && kinds.get(parts[1]);
	if (!kind) return;
	return { scope: url.hostname, url: url.origin + url.pathname, summary: `${kind} · ${url.hostname}` };
}
export function request(href: string): Request | undefined {
	const r = resource(href);
	if (!r) return;
	return {
		scope: r.scope,
		args: ["drive", "+inspect", "--as", "user", "--format", "json", "--url", r.url],
		title: (value) => {
			if (!value || typeof value !== "object" || !("ok" in value) || value.ok !== true || !("data" in value)) return;
			if ("identity" in value && value.identity !== "user") return;
			const data = value.data;
			return data && typeof data === "object" && "title" in data ? data.title : undefined;
		},
	};
}
