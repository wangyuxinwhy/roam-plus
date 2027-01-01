import { https } from "../links/spec.ts";
import type { Request } from "../links/reader.ts";

export function github(url: URL) {
	return url.hostname === "github.com";
}
export function resource(href: string) {
	const url = https(href);
	if (!url || !github(url)) return;
	const parts = /^\/([\w-]+)\/([\w.-]+)\/(pull|issues|commit)\/([\da-fA-F]+)\/?$/.exec(url.pathname);
	if (!parts) return;
	const [, owner, repo, kind, id] = parts;
	const commit = kind === "commit";
	if (!(commit ? /^[0-9a-fA-F]{7,40}$/ : /^[1-9]\d{0,9}$/).test(id)) return;
	const scope = `${owner}/${repo}`;
	const type = commit ? "commits" : kind === "pull" ? "pulls" : "issues";
	return {
		scope,
		url: url.origin + url.pathname,
		type,
		id,
		summary: `${scope} · ${commit ? id.slice(0, 7) : `${kind === "pull" ? "PR" : "Issue"} #${id}`}`,
	};
}
export function request(href: string): Request | undefined {
	const r = resource(href);
	if (!r) return;
	return {
		scope: r.scope,
		args: [
			"api",
			"--hostname",
			"github.com",
			`repos/${r.scope}/${r.type}/${r.id}`,
			"--jq",
			r.type === "commits" ? '{title: (.commit.message | split("\\n")[0])}' : "{title: .title}",
		],
		title: (data) => (data && typeof data === "object" && "title" in data ? data.title : undefined),
	};
}
