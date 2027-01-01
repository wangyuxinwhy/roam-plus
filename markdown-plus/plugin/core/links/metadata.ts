import { method, obj, Server, str } from "@earendil-works/pi-roam/v1";
import { markdownPlugin } from "../plugin.ts";

export type Provider = "github" | "feishu";

// Per-provider remote. Only a sanitized title, never a credential or raw service response.
export function titleService(provider: Provider) {
	return markdownPlugin.remote(`${provider}-titles`, {
		version: 1,
		params: {},
		hostAddress: () => Server(),
		admission: obj({}),
		methods: { lookup: method(obj({ url: str({ max: 512 }) }), str({ max: 240 })) },
	});
}
