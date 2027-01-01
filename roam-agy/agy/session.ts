// One of Pi's conversations in Antigravity: its `agy acp` process and session, the bridge with Pi's tools, and the
// turn under way. A turn is Antigravity's whole loop. Pi asks for it in pieces: a piece ends where Antigravity calls
// Pi's tools (the calls stay open), and Pi's next request, with their results, goes on with the same turn.

import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Message } from "@earendil-works/pi-roam/v1/worker";
import { received, type Snapshot } from "../policy.ts";
import { AcpError, AcpProcess, asList, asRecord, asText, initialize, type Json, NOT_FOUND } from "./acp.ts";
import { type BridgeCall, type BridgedTool, type BridgeResult, SERVER, ToolBridge, WAIT_TOOL } from "./bridge.ts";
import { optionOf } from "./model.ts";
import { checkCapabilities, checkCommands, installAgent, PROFILE_HELP, providerFlags } from "./profile.ts";
import { type Checkpoint, instructions, promptFor } from "./transcript.ts";

/** Tokens of one model call, or of all calls of a turn so far. */
export type Tokens = {
	readonly input: number;
	readonly output: number;
	readonly cached: number;
	readonly thought: number;
};

/** What a turn tells, in order. */
export type TurnEvent =
	| { readonly kind: "text"; readonly text: string }
	| { readonly kind: "thought"; readonly text: string }
	| { readonly kind: "usage"; readonly tokens: Tokens }
	| { readonly kind: "call"; readonly call: BridgeCall }
	| { readonly kind: "done"; readonly reason: string }
	| { readonly kind: "failed"; readonly error: Error };

export type TurnSettings = {
	readonly model: string;
	readonly level: string | undefined;
	readonly tools: readonly BridgedTool[];
	readonly system: string;
};

/** How long `agy` stays with nothing asked of it, and with a call open. */
const OPEN_MS = 60 * 60_000;
/** How often a turn that ended because its own tool was refused is sent on. */
const NUDGES_MAX = 3;
const NUDGE =
	`That tool of yours is refused here. Do it with the "${SERVER}" MCP tools instead, or, if they can't, answer ` +
	"without it. Don't mention this note.";
const UNDELIVERED =
	"Antigravity ended before all Pi tool results were collected. Results or follow-ups were not delivered. Check completed work before continuing.";
const NO_TOKENS: Tokens = { input: 0, output: 0, cached: 0, thought: 0 };

/** Only a missing session at open (before any prompt) permits a cold retry. */
export class MissingSession extends Error {}

type Selection = "model" | "thought_level";

function confirmSelection(options: unknown, category: Selection, value: string): void {
	if (optionOf(options, category)?.value !== value) {
		const label = category === "model" ? "model" : "thinking level";
		throw new Error(
			`Antigravity didn't confirm the requested ${label} (${value}). Refresh its models and try again.`,
		);
	}
}

export class AntigravitySession {
	// A tool handoff matches Pi's next request, but isn't an idle CLI conversation.
	#boundary: { kind: "idle" | "tools"; last: Checkpoint } | undefined;
	/** A per-open delimiter so ordinary tool output cannot predict Pi's follow-up marker. */
	readonly followUpTag = `pi_update_${randomUUID()}`;
	readonly #launch: Snapshot;
	readonly #folder: string;
	readonly #closed: () => void;
	#agy: AcpProcess | undefined;
	#bridge: ToolBridge | undefined;
	#id = "";
	#options: unknown;
	#offered = "";
	#events: TurnEvent[] = [];
	/** The calls Pi was told of. */
	readonly #handed = new Set<string>();
	#wake: (() => void) | undefined;
	#running = false;
	#selection: Pick<TurnSettings, "model" | "level"> | undefined;
	#turnDone: Promise<void> | undefined;
	#partial = false;
	#cancelled = false;
	#refused = false;
	#counted = NO_TOKENS;
	#diagnostic = "";
	#timer: NodeJS.Timeout | undefined;

	/** `closed` hears that the session can't go on: a later request starts another. */
	constructor(closed: () => void, launch: string | undefined) {
		this.#launch = received(launch);
		this.#folder = mkdtempSync(join(tmpdir(), "pi-antigravity-"));
		this.#closed = closed;
		try {
			installAgent(this.#folder, this.#launch.nativeTools);
		} catch (error) {
			rmSync(this.#folder, { recursive: true, force: true });
			throw error;
		}
	}

	/** An ACP replacement for the same logical turn must not pick up new settings. */
	get launchSnapshot(): string {
		return JSON.stringify(this.#launch);
	}

	get id(): string {
		return this.#id;
	}

	get last(): Checkpoint | undefined {
		return this.#boundary?.last;
	}

	get handoff(): boolean {
		return this.#boundary?.kind === "tools";
	}

	get idle() {
		return this.#boundary?.kind === "idle" ? { sessionId: this.#id, last: this.#boundary.last } : undefined;
	}

	restore(pointer: { sessionId: string; last: Checkpoint }): void {
		this.#id = pointer.sessionId;
		this.#boundary = { kind: "idle", last: pointer.last };
	}

	/** Whether a turn is under way (maybe waiting for Pi's tools). */
	get running(): boolean {
		return this.#running;
	}

	/** The calls handed to Pi and waiting for their results. */
	get waiting(): string[] {
		return this.#bridge?.waiting.filter((id) => this.#handed.has(id)) ?? [];
	}

	/** Starts a turn with the selected Pi messages. */
	async start(messages: readonly Message[], settings: TurnSettings): Promise<void> {
		clearTimeout(this.#timer);
		this.#events = [];
		this.#counted = NO_TOKENS;
		this.#refused = false;
		const offered = JSON.stringify(settings.tools);
		const opening = !this.#agy || offered !== this.#offered;
		const prompt = promptFor(messages, opening);
		if (opening) await this.#open(settings, offered);
		await this.#choose("model", settings.model);
		// Models without a thinking control need no switch for off. Any explicit reasoning level must match.
		const { level } = settings;
		const selectLevel =
			level !== undefined && (level !== "off" || optionOf(this.#options, "thought_level") !== undefined);
		if (selectLevel) await this.#choose("thought_level", level);
		// Asks before its own tools act: `#allow` answers.
		await this.#choose("mode", "default");
		// Each config change can replace the entire set, including choices already confirmed.
		confirmSelection(this.#options, "model", settings.model);
		if (selectLevel) confirmSelection(this.#options, "thought_level", level);
		// No failure after this point can prove the previous position is still current.
		// In particular, a rejected prompt or a dead process also resets #running.
		this.#boundary = undefined;
		this.#selection = { model: settings.model, level };
		this.#running = true;
		this.#cancelled = false;
		this.#partial = false;
		this.#turnDone = this.#turn(prompt);
	}

	/** An MCP reply continues a submitted prompt. It cannot switch that prompt's model. */
	resume(results: ReadonlyMap<string, BridgeResult> | undefined, settings: TurnSettings): void {
		clearTimeout(this.#timer);
		const bridge = this.#bridge;
		if (!this.#running || !bridge || !results) throw new Error(UNDELIVERED);
		if (this.#selection?.model !== settings.model || this.#selection.level !== settings.level)
			throw new Error(
				"The model or thinking level changed during a tool call. Stopped before sending results or follow-ups to the previous model. Check completed work before continuing.",
			);
		// The CLI still has its original declarations. Narrow that set now; additions and
		// replacements require a new process on the next prompt. Check already queued calls too.
		if (this.#offered !== JSON.stringify(settings.tools)) {
			const current = new Set(settings.tools.map((tool) => JSON.stringify(tool)));
			bridge.tools = bridge.tools.filter((tool) => current.has(JSON.stringify(tool)));
			this.#offered = "";
			for (const event of this.#events) {
				if (event.kind === "call" && !bridge.tools.some((tool) => tool.name === event.call.name))
					throw new Error("A queued tool is no longer available. Check completed work before continuing.");
			}
		}
		this.#partial = this.#events.some((event) => event.kind === "text" || event.kind === "call");
		for (const [id, result] of results) bridge.settle(id, result);
		this.#handed.clear();
	}

	/** The next event, once there is one. */
	async next(signal: AbortSignal | undefined): Promise<TurnEvent> {
		while (this.#events.length === 0) {
			signal?.throwIfAborted();
			await this.#news(signal);
		}
		const event = this.#events.shift()!;
		if (event.kind === "call") this.#handed.add(event.call.id);
		return event;
	}

	/** The further calls told within `ms`: Antigravity makes several at once. */
	async moreCalls(ms: number): Promise<BridgeCall[]> {
		await new Promise((resolve) => setTimeout(resolve, ms));
		if (!this.#running) throw new Error(UNDELIVERED);
		const calls = this.#events.flatMap((event) => (event.kind === "call" ? [event.call] : []));
		this.#events = this.#events.filter(({ kind }) => kind !== "call");
		for (const { id } of calls) this.#handed.add(id);
		return calls;
	}

	/** Keeps the session for a next request, for a while. */
	rest(last: Checkpoint | undefined, kind: "idle" | "tools"): void {
		clearTimeout(this.#timer);
		this.#boundary = last && { kind, last };
		const open = kind === "tools";
		// Resumed by its id when `agy` ended while idle; an open call can't outlive it.
		this.#timer = setTimeout(
			() => (open ? this.close() : this.#stop()),
			open ? OPEN_MS : this.#launch.idleMinutes * 60_000,
		);
		this.#timer.unref();
	}

	/** Stop the inference, not necessarily the logical conversation. An unacknowledged stop is never resumable. */
	async cancel(): Promise<boolean> {
		if (
			!this.#running ||
			!this.#turnDone ||
			this.#launch.nativeTools.length ||
			this.#partial ||
			this.#bridge?.pending
		) {
			this.close();
			return false;
		}
		this.#agy?.notify("session/cancel", { sessionId: this.#id });
		const timeout = Promise.withResolvers<void>();
		const timer = setTimeout(timeout.resolve, 1500);
		try {
			await Promise.race([this.#turnDone, timeout.promise]);
			return this.#cancelled && !this.#partial && !this.#bridge?.pending && !this.#refused;
		} finally {
			clearTimeout(timer);
		}
	}

	/** Ends it for good. */
	close(): void {
		clearTimeout(this.#timer);
		if (this.#running) this.#agy?.notify("session/cancel", { sessionId: this.#id });
		this.#running = false;
		this.#stop();
		this.#tell({ kind: "failed", error: new Error("The Antigravity session was closed.") });
		rmSync(this.#folder, { recursive: true, force: true });
		this.#closed();
	}

	/** `agy` running with this session open and these tools: started, or resumed when it ended or the tools changed. */
	async #open({ tools, system }: TurnSettings, offered: string): Promise<void> {
		this.#stop();
		const bridge = new ToolBridge((call) => this.#tell({ kind: "call", call }), this.#launch.waitSeconds * 1000);
		bridge.tools = tools;
		this.#bridge = bridge;
		const commands = Promise.withResolvers<unknown>();
		const agy: AcpProcess = new AcpProcess(
			this.#folder,
			{
				update: (update) => {
					if (update.sessionUpdate === "available_commands_update") commands.resolve(update.availableCommands);
					this.#update(update);
				},
				permission: async (request) => this.#allow(request),
				exited: () => {
					if (this.#agy === agy) this.#agy = undefined;
					commands.resolve(undefined);
					bridge.close();
				},
			},
			providerFlags(this.#launch),
			this.#launch.proxyPort,
		);
		this.#agy = agy;
		this.#offered = offered;
		const info = await initialize(agy);
		checkCapabilities(info);
		const opening = {
			cwd: this.#folder,
			mcpServers: tools.length === 0 ? [] : [await bridge.start()],
			_meta: {
				antigravity: {
					systemPrompt: { append: instructions(system, this.followUpTag) },
					eagerMcpServers: [SERVER],
				},
			},
		};
		let opened: Json;
		if (this.#id === "") opened = await agy.request("session/new", opening);
		else {
			try {
				opened = await agy.request("session/resume", { sessionId: this.#id, ...opening });
			} catch (error) {
				if (
					error instanceof AcpError &&
					(error.code === NOT_FOUND ||
						(error.code === -32603 && error.message.startsWith(`Failed to read session ${this.#id};`)))
				) {
					this.#boundary = undefined;
					throw new MissingSession();
				}
				throw error;
			}
			if (opened.sessionId !== undefined && opened.sessionId !== this.#id) {
				this.#boundary = undefined;
				throw new Error("Antigravity resumed a different session.");
			}
		}
		await checkCommands(commands.promise);
		if (this.#id === "") this.#id = asText(opened.sessionId);
		this.#options = opened.configOptions;
	}

	async #choose(category: Selection | "mode", value: string): Promise<void> {
		const option = optionOf(this.#options, category);
		if (option?.value === value) return;
		if (!option?.id || !option.values.some((one) => one.value === value)) {
			if (category === "mode") return;
			const label = category === "model" ? "model" : "thinking level";
			throw new Error(
				`Antigravity doesn't offer the requested ${label} (${value}). Refresh its models and choose another.`,
			);
		}
		const { configOptions } = await this.#agy!.request("session/set_config_option", {
			sessionId: this.#id,
			configId: option.id,
			value,
		});
		if (category !== "mode") confirmSelection(configOptions, category, value);
		this.#options = configOptions;
	}

	async #turn(prompt: Json[]): Promise<void> {
		try {
			let next = prompt;
			for (let nudges = 0; ; nudges++) {
				this.#refused = false;
				this.#counted = NO_TOKENS;
				const agy = this.#agy;
				if (agy === undefined) throw new Error("The Antigravity CLI ended.");
				this.#diagnostic = "";
				const { stopReason, usage } = await agy.request("session/prompt", { sessionId: this.#id, prompt: next });
				if (!this.#running) return;
				// Settling Pi's promise isn't delivery: the CLI may never retrieve a timed-out reply.
				if (this.#bridge?.pending && (stopReason === "end_turn" || stopReason === "max_tokens"))
					throw new Error(UNDELIVERED);
				// 1.6.6 sometimes streams an executor failure as an entire reply with no model usage.
				if (
					stopReason === "end_turn" &&
					!usage &&
					this.#counted === NO_TOKENS &&
					this.#diagnostic.length < 1024 &&
					/^⚠\s+failed to construct executor: failed to resolve components: [^\n]+$/.test(this.#diagnostic.trim())
				) {
					throw new Error(`Antigravity couldn't construct its agent. ${PROFILE_HELP}`);
				}
				// A refusal of its own tool ends Antigravity's turn there.
				if (stopReason === "end_turn" && this.#refused && nudges < NUDGES_MAX) {
					next = [{ type: "text", text: NUDGE }];
					continue;
				}
				this.#running = false;
				this.#cancelled = stopReason === "cancelled";
				return this.#tell({ kind: "done", reason: asText(stopReason) });
			}
		} catch (error) {
			if (!this.#running) return;
			this.#running = false;
			this.#tell({ kind: "failed", error: error instanceof Error ? error : new Error(String(error)) });
		}
	}

	/** Visibility is not permission to approve a native action. Only Pi calls have a Pi approval path.
	 * Native tools the CLI runs without asking are controlled by the managed agent definition. */
	#allow(request: Json): string | undefined {
		const { name, rawInput } = asRecord(request.toolCall);
		const input = asRecord(rawInput);
		const tool =
			name === "call_mcp_tool" && input.ServerName === SERVER
				? asText(input.ToolName)
				: asText(name).startsWith(`mcp_${SERVER}_`)
					? asText(name).slice(`mcp_${SERVER}_`.length)
					: undefined;
		const ours = tool === WAIT_TOOL || this.#bridge?.tools.some((one) => one.name === tool) === true;
		if (!ours) this.#refused = true;
		const wanted = ours ? "allow_once" : "reject_once";
		const option = asList(request.options).find(({ kind }) => kind === wanted);
		return option === undefined ? undefined : asText(option.optionId);
	}

	#update(update: Json): void {
		const text = asText(asRecord(update.content).text);
		switch (update.sessionUpdate) {
			case "agent_message_chunk":
				if (this.#diagnostic.length < 1024) this.#diagnostic += text.slice(0, 1024 - this.#diagnostic.length);
				this.#refused = false;
				if (text !== "") this.#tell({ kind: "text", text });
				break;
			case "agent_thought_chunk":
				if (text !== "") this.#tell({ kind: "thought", text });
				break;
			case "config_option_update":
				this.#options = update.configOptions;
				break;
			case "usage_update": {
				const usage = asRecord(asRecord(asRecord(update._meta).antigravity).turnUsage);
				if (typeof usage.inputTokens !== "number") break;
				// The turn's sum so far: this call's share is what it grew by.
				const now: Tokens = {
					input: count(usage.inputTokens),
					output: count(usage.outputTokens),
					cached: count(usage.cachedReadTokens),
					thought: count(usage.thoughtTokens),
				};
				const before = this.#counted;
				this.#counted = now;
				const tokens = {
					input: now.input - before.input,
					output: now.output - before.output,
					cached: now.cached - before.cached,
					thought: now.thought - before.thought,
				};
				this.#tell({ kind: "usage", tokens });
				break;
			}
		}
	}

	#tell(event: TurnEvent): void {
		if (event.kind === "text" || event.kind === "call") this.#partial = true;
		this.#events.push(event);
		this.#wake?.();
	}

	/** Until an event comes or `signal` aborts. */
	#news(signal: AbortSignal | undefined): Promise<void> {
		return new Promise((resolve) => {
			const wake = () => {
				this.#wake = undefined;
				signal?.removeEventListener("abort", wake);
				resolve();
			};
			this.#wake = wake;
			signal?.addEventListener("abort", wake, { once: true });
		});
	}

	#stop(): void {
		const agy = this.#agy;
		this.#agy = undefined;
		agy?.close();
		this.#bridge?.close();
		this.#bridge = undefined;
	}
}

const count = (value: unknown) => (typeof value === "number" ? value : 0);
