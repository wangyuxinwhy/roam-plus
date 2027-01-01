import type { ElementSpec } from "../core/contract.ts";
export const termSpec: ElementSpec = {
	name: "Term",
	kind: "inline",
	schema: { ref: { max: 64 } },
};
