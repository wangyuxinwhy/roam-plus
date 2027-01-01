import { execFile } from "node:child_process";
import { readFile, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { admitOwner } from "@earendil-works/pi-roam/v1/server";
import type { Provider, titleService } from "./metadata.ts";

export type Request = { scope: string; args: string[]; title: (data: unknown) => unknown };
function clean(value: unknown) {
	return typeof value === "string"
		? value
				.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, " ")
				.trim()
				.slice(0, 240)
		: "";
}
// No automatic access to a machine-wide login. The operator binds a single Pi owner
// to a CLI and exact repository/tenant scopes, independently for each provider.
async function lookup(provider: Provider, person: string, request: Request) {
	const path = join(homedir(), ".config", "pi-roam-md-plus", `${provider}.json`);
	const info = await lstat(path);
	if (!info.isFile() || info.uid !== process.getuid?.() || (info.mode & 0o077) !== 0 || info.size > 16384) return "";
	const config = JSON.parse(await readFile(path, "utf8"));
	if (
		!person ||
		config.person !== person ||
		!Array.isArray(config.allow) ||
		!config.allow.includes(request.scope) ||
		typeof config.cli !== "string" ||
		!isAbsolute(config.cli) ||
		basename(config.cli) !== (provider === "github" ? "gh" : "lark-cli")
	)
		return "";
	return new Promise<string>((resolve) => {
		const child = execFile(
			config.cli,
			request.args,
			{
				cwd: homedir(),
				timeout: 7000,
				maxBuffer: 256 * 1024,
				encoding: "utf8",
				env: { ...process.env, GH_PROMPT_DISABLED: "1" },
			},
			(error, stdout) => {
				if (error) return resolve("");
				try {
					resolve(clean(request.title(JSON.parse(stdout))));
				} catch {
					resolve("");
				}
			},
		);
		child.stdin?.end();
	});
}
export function serveTitles(
	host: FacetHost<PiRoamPrincipal>,
	titles: ReturnType<typeof titleService>,
	provider: Provider,
	requestFor: (url: string) => Request | undefined,
) {
	host.serve(
		titles,
		(_, principal) => {
			const pending = new Map<string, Promise<string>>();
			return {
				lookup: async ({ url }) => {
					if (principal.kind !== "person") return "";
					const request = requestFor(url);
					if (!request) return "";
					const key = JSON.stringify(request.args);
					const hit = pending.get(key);
					if (hit) return hit;
					if (pending.size >= 4) return "";
					const result = lookup(provider, principal.person, request)
						.catch(() => "")
						.finally(() => pending.delete(key));
					pending.set(key, result);
					return result;
				},
			};
		},
		{ admit: admitOwner, untraced: true },
	);
}
