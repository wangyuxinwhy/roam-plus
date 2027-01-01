// Only the child gets these variables. The launch snapshot is never passed to AGY.
import { SNAPSHOT_ENV } from "../policy.ts";

export function proxyPort(value: string | undefined): number {
	if (value === undefined || value.trim() === "inherit") return 0;
	const port = /^http:\/\/(?:127\.0\.0\.1|localhost):([1-9]\d{0,4})\/?$/.exec(value.trim())?.[1];
	if (!port || Number(port) > 65535)
		throw new Error("Invalid Antigravity proxy. Use http://127.0.0.1:PORT or inherit.");
	return Number(port);
}

export function agyEnvironment(port: number, parent: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
	const env = { ...parent };
	delete env[SNAPSHOT_ENV];
	delete env.PI_ANTIGRAVITY_PROXY;
	delete env.PI_ANTIGRAVITY_CONFIG;
	delete env.PI_ANTIGRAVITY_PROXY_FILE;
	if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid proxy port.");
	if (port !== 0) {
		const proxy = `http://127.0.0.1:${port}`;
		Object.assign(env, { HTTP_PROXY: proxy, HTTPS_PROXY: proxy, http_proxy: proxy, https_proxy: proxy });
	}
	const bypass = new Set(["localhost", "127.0.0.1", "::1"]);
	for (const list of [env.NO_PROXY, env.no_proxy]) {
		for (const entry of list?.split(",") ?? []) {
			if (entry.trim()) bypass.add(entry.trim());
		}
	}
	const local = [...bypass].join(",");
	return {
		...env,
		NO_PROXY: local,
		no_proxy: local,
	};
}
