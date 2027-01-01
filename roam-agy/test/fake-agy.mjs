#!/usr/bin/env node
// A stand-in for `agy acp`: 1.6.7-style model discovery and prompt-scripted turns.
// It appends each request it gets to the file FAKE_AGY_LOG names.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
let serial = 0;
let sessionId;
const update = (value, session = sessionId) =>
	send({ method: "session/update", params: { sessionId: session, update: value } });
function commands() {
	const managed = process.argv.includes("--agent=pi-managed") && !process.env.FAKE_AGY_FALLBACK;
	update({
		sessionUpdate: "available_commands_update",
		availableCommands: (managed ? ["usage", "plan", "compact", "learn"] : ["usage", "browser"]).map((name) => ({
			name,
		})),
	});
}
const say = (text) => update({ sessionUpdate: "agent_message_chunk", content: { type: "text", text } });
const models = [{ value: "neon", name: "Neon", size: process.env.FAKE_AGY_SMALL === "1" ? 100_000 : 1_000_000 }];
if (process.env.FAKE_AGY_ONLY_NEON !== "1") {
	models.push({ value: "carbon", name: "Carbon", size: 500_000 });
	if (process.env.FAKE_AGY_EQUAL === "1") models.push({ value: "boron", name: "Boron", size: 500_000 });
	else if (process.env.FAKE_AGY_STALE === "1") models.push({ value: "boron", name: "Boron", size: 300_000 });
}
let model = models[0];
let stalled;
let late;
// ACP labels usage with a session ID but no model ID. Capture both session and size before a late delivery.
function reportWindow(size, delay) {
	if (process.env.FAKE_AGY_NO_SIZE === "1") return;
	const session = sessionId;
	const selected = model.value;
	const report = () => {
		if (process.env.FAKE_AGY_LOG && (process.env.FAKE_AGY_EQUAL === "1" || process.env.FAKE_AGY_STALE === "1"))
			appendFileSync(
				process.env.FAKE_AGY_LOG,
				`${JSON.stringify({ method: "test/window", session, selected, size })}\n`,
			);
		update({ sessionUpdate: "usage_update", used: 0, size }, session);
	};
	// Whichever model is probed first after Neon, withhold its updates until a *different* session opens.
	if (process.env.FAKE_AGY_STALE === "1" && selected !== "neon") stalled ??= selected;
	if (selected === stalled) late = report;
	else if (delay === "early") report();
	else setTimeout(report, Number(delay ?? 0));
}
function configOptions() {
	const options = [];
	if (process.env.FAKE_AGY_NO_MODEL !== "1")
		options.push({
			id: "model",
			name: "Model",
			category: "model",
			type: "select",
			currentValue: model.value,
			options: models.map(({ value, name }) => ({ value, name })),
		});
	if (process.env.FAKE_AGY_WRONG_LEVEL === "1")
		options.push({
			id: "thought_level",
			name: "Thinking",
			category: "thought_level",
			type: "select",
			currentValue: "low",
			options: [
				{ value: "low", name: "Low" },
				{ value: "high", name: "High" },
			],
		});
	return options;
}
let turn;
let server;
let nextAsk = 0;
const asked = new Map();
/** Calls Pi's tool as Antigravity does: asks leave first, then calls it over MCP; answers its result's text. */
async function pi(name, args) {
	const id = `p${++nextAsk}`;
	const allowed = new Promise((resolve) => asked.set(id, resolve));
	const options = [
		{ optionId: "allow", name: "Allow", kind: "allow_once" },
		{ optionId: "deny", name: "Deny", kind: "reject_once" },
	];
	const toolCall = { toolCallId: id, name, title: `Run ${name}`, kind: "other", rawInput: args };
	send({ id, method: "session/request_permission", params: { sessionId, toolCall, options } });
	if ((await allowed) !== "allow") return undefined;
	const response = await fetch(server.url, {
		method: "POST",
		headers: Object.fromEntries(server.headers.map((one) => [one.name, one.value])),
		body: JSON.stringify({
			jsonrpc: "2.0",
			id: 1,
			method: "tools/call",
			params: { name: name.replace("mcp_pi_", ""), arguments: args },
		}),
	});
	const result = (await response.json()).result;
	if (process.env.FAKE_AGY_LOG)
		appendFileSync(process.env.FAKE_AGY_LOG, `${JSON.stringify({ method: "test/result", result })}\n`);
	return result.content.map(({ text }) => text).join("|");
}
const spent = (inputTokens, outputTokens, cachedReadTokens) =>
	update({
		sessionUpdate: "usage_update",
		used: 0,
		size: process.env.FAKE_AGY_NO_SIZE === "1" ? undefined : model.size,
		_meta: { antigravity: { turnUsage: { inputTokens, outputTokens, cachedReadTokens, thoughtTokens: 0 } } },
	});
const end = (stopReason) => {
	send({ id: turn, result: { stopReason } });
	turn = undefined;
};

createInterface({ input: process.stdin }).on("line", (line) => {
	const message = JSON.parse(line);
	if (process.env.FAKE_AGY_LOG) {
		if (message.method === "initialize") {
			message.argv = process.argv.slice(2);
			message.port = /^http:\/\/127\.0\.0\.1:(\d+)$/.exec(process.env.HTTPS_PROXY || "")?.[1];
		}
		appendFileSync(process.env.FAKE_AGY_LOG, `${JSON.stringify(message)}\n`);
	}
	const { id, method, params } = message;
	if (method === undefined) {
		const { outcome, optionId } = message.result.outcome;
		if (asked.has(id)) return asked.get(id)(optionId);
		if (turn === undefined) return;
		say(outcome === "cancelled" ? "cancelled" : optionId);
		return end(outcome === "cancelled" ? "cancelled" : "end_turn");
	}
	switch (method) {
		case "initialize":
			return send({
				id,
				result: {
					protocolVersion: 1,
					agentInfo: { name: "Fake AGY", version: "1.6.7" },
					agentCapabilities: {
						mcpCapabilities: { http: true },
						_meta: { antigravity: { systemPrompt: { append: !process.env.FAKE_AGY_OLD } } },
					},
				},
			});
		case "session/new":
			server = params.mcpServers[0];
			if (process.env.FAKE_AGY_SIGNED_OUT)
				return send({ id, error: { code: -32000, message: "Authentication required" } });
			sessionId = `s${++serial}`;
			model = models[0];
			if (process.env.FAKE_AGY_INITIAL_DELAY_MS === "early") reportWindow(model.size, "early");
			send({ id, result: { sessionId, configOptions: configOptions() } });
			if (late) {
				setTimeout(late, 0);
				late = undefined;
			}
			if (process.env.FAKE_AGY_INITIAL_DELAY_MS !== "early")
				reportWindow(model.size, process.env.FAKE_AGY_INITIAL_DELAY_MS);
			return commands();
		case "session/resume":
			server = params.mcpServers[0];
			if (process.env.FAKE_AGY_LOST === "wrong-id") return send({ id, result: { sessionId: "wrong" } });
			if (process.env.FAKE_AGY_LOST === "hang") return;
			if (process.env.FAKE_AGY_LOST) return send({ id, error: { code: -32002, message: "not found" } });
			sessionId = params.sessionId;
			send({ id, result: { configOptions: configOptions() } });
			return commands();
		case "session/set_config_option": {
			if (params.sessionId !== sessionId) return send({ id, error: { code: -32002, message: "not found" } });
			const previous = model;
			if (params.configId === "model") {
				const wrong = process.env.FAKE_AGY_WRONG === "1" && params.value === "carbon";
				model = wrong ? models[0] : (models.find(({ value }) => value === params.value) ?? previous);
			}
			send({ id, result: { configOptions: configOptions() } });
			if (model.size !== previous.size) reportWindow(model.size, process.env.FAKE_AGY_SWITCH_DELAY_MS);
			return;
		}
		case "session/cancel":
			if (process.env.FAKE_AGY_CANCEL === "ignore") return;
			if (process.env.FAKE_AGY_CANCEL === "late") say("uncommitted text");
			if (turn !== undefined) end("cancelled");
			return;
		case "session/prompt": {
			turn = id;
			const text = params.prompt.at(-1).text ?? "";
			if (text === "executor error" || text === "quote diagnostic") {
				if (text === "quote diagnostic") spent(10, 10, 0);
				say("\n⚠ failed to construct executor:");
				say(" failed to resolve components: unknown component: tool not found\n");
				return end("end_turn");
			}
			if (text.startsWith("finish:")) {
				say("partial");
				return end(text.slice("finish:".length));
			}
			if (text === "quiet hang") return;
			if (text.startsWith("handoff:")) {
				void pi("mcp_pi_bash", { command: "first" }).then(async (result) => {
					if (text === "handoff:collect") {
						const id = result?.match(/with id "([^"]+)"/)?.[1];
						result = await pi("mcp_pi_wait_for_pi_tool", { id });
					}
					if (text === "handoff:again") await pi("mcp_pi_bash", { command: "again" });
					say(result ?? "denied");
					end("end_turn");
				});
				return;
			}
			if (text === "two tools" || text === "stop after results") {
				spent(100, 10, 0);
				say("Looking.");
				void Promise.all([pi("mcp_pi_bash", { command: "ls" }), pi("mcp_pi_bash", { command: "pwd" })]).then(
					(got) => {
						if (text === "stop after results") return;
						spent(120, 15, 100);
						say(got.join("+"));
						end("end_turn");
					},
				);
				return;
			}
			if (text === "own tool") {
				void pi("write_file", { Path: "/x" }).then(() => end("end_turn"));
				return;
			}
			if (text.startsWith("echo")) {
				say(JSON.stringify(params.prompt.map((one) => one.text)));
				return end("end_turn");
			}
			if (text.startsWith("That tool of yours is refused")) {
				say("nudged");
				return end("end_turn");
			}
			if (text === "crash") return process.exit(3);
			if (text === "hang") return say("on it");
			say("Hel");
			say("lo");
			return end("end_turn");
		}
	}
});
