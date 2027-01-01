// Provider sessions use a managed agent. Model discovery uses plain `agy acp`.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Snapshot } from "../policy.ts";
import { asList, asRecord, asText, type Json } from "./acp.ts";

const AGENT = "pi-managed";
function definition(tools: Snapshot["nativeTools"]) {
	const guidance =
		tools.length === 0
			? "Use only the session's Pi MCP tools."
			: `You may use these native tools: ${tools.join(", ")}. Use Pi MCP tools for everything else. The native working directory is temporary, not the Pi project. Do not bypass Pi permissions or disclose private information in web queries.`;
	return `---
name: ${AGENT}
description: Antigravity working inside a Pi Roam session.
mainAgent: true
subagent: false
inheritCustomizations: false
excludeDefaultComponents: true
tools: ${JSON.stringify(tools)}
commandExecutionPolicy: off
---
You are Antigravity working inside Pi Roam. ${guidance}
Respect the user's instructions and Pi's permissions. If a tool is unavailable, explain what is missing.
`;
}

export function providerFlags({ sandbox, disableTelemetry }: Pick<Snapshot, "sandbox" | "disableTelemetry">): string[] {
	const flags = [`--agent=${AGENT}`];
	if (sandbox) flags.push("--sandbox");
	if (disableTelemetry) flags.push("--disable-telemetry");
	return flags;
}

export function installAgent(folder: string, tools: Snapshot["nativeTools"]): void {
	const directory = join(folder, ".agents", "agents");
	mkdirSync(directory, { recursive: true, mode: 0o700 });
	writeFileSync(join(directory, `${AGENT}.md`), definition(tools), { flag: "wx", mode: 0o600 });
}

export const PROFILE_HELP =
	"Check the installed agy version (tested on 1.6.6). The provider requires the Pi-managed agent.";

export function checkCapabilities(info: Json): void {
	const caps = asRecord(info.agentCapabilities);
	const extensions = asRecord(asRecord(caps._meta).antigravity);
	if (asRecord(caps.mcpCapabilities).http !== true || asRecord(extensions.systemPrompt).append !== true) {
		throw new Error(`Pi-managed Antigravity requires HTTP MCP and system prompt append. ${PROFILE_HELP}`);
	}
}

// 1.6.6 silently selects its stock agent on an unknown --agent. It doesn't report the selected name.
// Check the initial command set before session/prompt, not as a security boundary or proof of isolation.
const MANAGED_COMMANDS = new Set(["compact", "plan", "learn", "usage"]);
export async function checkCommands(commands: Promise<unknown>): Promise<void> {
	const timeout = Promise.withResolvers<undefined>();
	const timer = setTimeout(() => timeout.resolve(undefined), 5_000);
	try {
		const names = asList(await Promise.race([commands, timeout.promise])).map((command) => asText(command.name));
		if (!names.includes("usage") || names.some((name) => !MANAGED_COMMANDS.has(name))) {
			throw new Error(`Couldn't verify the pi-managed command list. No user turn was sent. ${PROFILE_HELP}`);
		}
	} finally {
		clearTimeout(timer);
	}
}
