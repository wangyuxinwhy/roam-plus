// Antigravity as a model provider on a session's worker: each of Pi's conversations has an `AntigravitySession`, and a
// request is a piece of its turn (`session.ts`) as pi-ai's assistant message.

import {
	type Api,
	type AssistantMessage,
	type AssistantMessageEventStream,
	createAssistantMessageEventStream,
	createProvider,
	getCurrentSystemPrompt,
	getCurrentTools,
	getInitialSystemMessage,
	getSystemMessageText,
	type Model,
	type Provider,
	registerSessionResourceCleanup,
	type SimpleStreamOptions,
	type TranscriptContext,
	uuidv7,
} from "@earendil-works/pi-roam/v1/worker";
import { ANTIGRAVITY_PROVIDER } from "../contract.ts";
import { SNAPSHOT_ENV } from "../policy.ts";
import { explained } from "./acp.ts";
import type { BridgeCall } from "./bridge.ts";
import { Continuation } from "./continuation.ts";
import { AntigravitySession, MissingSession, type Tokens } from "./session.ts";
import { replies, transcript } from "./transcript.ts";

/** How long calls made together may take to come. */
const TOGETHER_MS = 60;

/** The sessions by Pi's conversation, then by its first system message (a compaction asks beside the conversation). */
const sessions = new Map<string, Map<string, AntigravitySession>>();

const stopCleanup = registerSessionResourceCleanup((sessionId) => {
	if (sessionId !== undefined) for (const session of [...(sessions.get(sessionId)?.values() ?? [])]) session.close();
	else closeSessions();
});

function closeSessions(): void {
	for (const own of [...sessions.values()]) for (const session of [...own.values()]) session.close();
}

/** Ends every session with the plugin's code: a reload's new code starts its own. */
export function endProvider(): void {
	stopCleanup();
	closeSessions();
}

export function antigravityProvider(): Provider {
	return createProvider({
		id: ANTIGRAVITY_PROVIDER,
		name: "Antigravity",
		baseUrl: "process://agy",
		auth: {
			apiKey: {
				name: "Antigravity login",
				resolve: async () => ({ auth: { apiKey: "external-process" }, source: "Antigravity CLI" }),
			},
		},
		// The server lists them.
		models: [],
		api: { stream: streamAntigravity, streamSimple: streamAntigravity },
	});
}

export function streamAntigravity(
	model: Model<Api>,
	context: TranscriptContext,
	options?: SimpleStreamOptions,
): AssistantMessageEventStream {
	const stream = createAssistantMessageEventStream();
	const out = new Answer(model, stream);
	// What fails before the turn (its scratch folder can't be made) ends the answer too: nobody else would.
	answer(out, model, context, options).catch((error: unknown) =>
		out.failed(options?.signal?.aborted === true, explained(error)),
	);
	return stream;
}

async function answer(
	out: Answer,
	model: Model<Api>,
	context: TranscriptContext,
	options: SimpleStreamOptions | undefined,
): Promise<void> {
	const signal = options?.signal;
	const tools = getCurrentTools(context.messages);
	const conversationId = options?.sessionId;
	// Asked once, beside the conversation: nothing goes on from it.
	const single =
		conversationId === undefined ||
		options?.disableContinuation === true ||
		(options?.cacheRetention === "none" && tools.length === 0);
	const initial = getInitialSystemMessage(context.messages);
	const system = initial === undefined ? "" : getSystemMessageText(initial);
	const find = (launch = options?.env?.[SNAPSHOT_ENV]) =>
		single ? new AntigravitySession(() => {}, launch) : sessionOf(conversationId, system, launch);
	signal?.throwIfAborted();
	let session = find();
	const cache = () => (single ? undefined : new Continuation(conversationId, system, session.launchSnapshot));
	if (!single && !session.running) {
		// Even a warm session must invalidate the previous on-disk checkpoint before advancing it.
		try {
			const pointer = cache()?.take();
			if (!session.last && pointer) session.restore(pointer);
		} catch (error) {
			session.close();
			throw error;
		}
	}
	const history = transcript(context.messages, session.last, single);
	let news = history.news;
	const results = news && session.running ? replies(news, session.waiting, session.followUpTag) : undefined;
	// A changed history starts a new logical session. Replaying an intact turn just to carry
	// its results is a transport change: keep the launch policy Pi already authorized for it.
	if ((session.last && !news) || (session.running && !results)) {
		const pinned = news ? session.launchSnapshot : undefined;
		session.close();
		session = find(pinned);
		news = undefined;
	}
	// Stopped while `agy` starts too.
	let cancelled: Promise<boolean> | undefined;
	const abort = () => {
		cancelled = session.cancel();
	};
	try {
		signal?.throwIfAborted();
		signal?.addEventListener("abort", abort, { once: true });
		out.start();
		const settings = {
			model: model.id,
			level: options?.reasoning,
			tools: tools.map(({ name, description, parameters }) => ({ name, description, parameters })),
			system: getCurrentSystemPrompt(context.messages),
		};
		if (session.handoff) {
			session.resume(results, settings);
		} else {
			try {
				await session.start(news ?? history.messages, settings);
			} catch (error) {
				if (!(error instanceof MissingSession) || signal?.aborted) throw error;
				const launch = session.launchSnapshot;
				session.close();
				session = find(launch);
				await session.start(history.messages, settings);
			}
		}
		for (;;) {
			const event = await session.next(signal);
			signal?.throwIfAborted();
			if (event.kind === "text" || event.kind === "thought") out.said(event.kind, event.text);
			else if (event.kind === "usage") out.used(event.tokens);
			else if (event.kind === "failed") throw event.error;
			else {
				if (event.kind === "done" && event.reason !== "end_turn" && event.reason !== "max_tokens") {
					// Don't keep a continuation for a turn Pi didn't commit as a normal reply.
					session.close();
					const why = `Antigravity ended the turn: ${event.reason || "missing stop reason"}.`;
					return out.failed(event.reason === "cancelled", why);
				}
				if (event.kind === "call") out.calls([event.call, ...(await session.moreCalls(TOGETHER_MS))]);
				signal?.throwIfAborted();
				if (single) session.close();
				else {
					session.rest(history.remember(out.message), event.kind === "done" ? "idle" : "tools");
					if (session.idle) cache()?.save(session.idle);
				}
				return out.done(event.kind === "call" ? "toolUse" : event.reason === "max_tokens" ? "length" : "stop");
			}
		}
	} catch (error) {
		// Only the matched idle boundary can survive preparation. Starting a prompt retires it
		// before submission, even if the CLI exits without acknowledging the request.
		if (news && session.idle) cache()?.save(session.idle);
		// A confirmed stop with no uncommitted output may resume at Pi's exact input boundary.
		if (!single && cancelled && (await cancelled)) {
			const last = history.interrupted();
			if (last) cache()?.save({ sessionId: session.id, last });
		}
		session.close();
		out.failed(signal?.aborted === true, explained(error));
	} finally {
		signal?.removeEventListener("abort", abort);
	}
}

function sessionOf(conversationId: string, system: string, launch: string | undefined): AntigravitySession {
	const own = sessions.get(conversationId) ?? new Map<string, AntigravitySession>();
	const found = own.get(system);
	if (found !== undefined) return found;
	const made: AntigravitySession = new AntigravitySession(() => {
		if (own.get(system) === made) own.delete(system);
		if (own.size === 0 && sessions.get(conversationId) === own) sessions.delete(conversationId);
	}, launch);
	sessions.set(conversationId, own);
	own.set(system, made);
	return made;
}

/** One assistant message, streamed. */
class Answer {
	readonly id = `agy_${uuidv7()}`;
	readonly #stream: AssistantMessageEventStream;
	readonly #message: AssistantMessage;

	constructor(model: Model<Api>, stream: AssistantMessageEventStream) {
		this.#stream = stream;
		this.#message = {
			role: "assistant",
			content: [],
			api: model.api,
			provider: model.provider,
			model: model.id,
			responseId: this.id,
			usage: {
				input: 0,
				output: 0,
				cacheRead: 0,
				cacheWrite: 0,
				totalTokens: 0,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
			},
			stopReason: "pending",
			timestamp: Date.now(),
		};
	}

	get message(): AssistantMessage {
		return this.#message;
	}

	start(): void {
		this.#stream.push({ type: "start", partial: this.#message });
	}

	said(kind: "text" | "thought", delta: string): void {
		const partial = this.#message;
		const type = kind === "text" ? "text" : "thinking";
		if (partial.content.at(-1)?.type !== type) {
			this.#endBlock();
			partial.content.push(type === "text" ? { type, text: "" } : { type, thinking: "" });
			this.#stream.push({ type: `${type}_start`, contentIndex: partial.content.length - 1, partial });
		}
		const block = partial.content.at(-1)!;
		if (block.type === "text") block.text += delta;
		else if (block.type === "thinking") block.thinking += delta;
		this.#stream.push({ type: `${type}_delta`, contentIndex: partial.content.length - 1, delta, partial });
	}

	/** The last model call's tokens: what the conversation takes of the window now. */
	used({ input, output, cached, thought }: Tokens): void {
		const totalTokens = input + output + cached;
		Object.assign(this.#message.usage, { input, output, cacheRead: cached, reasoning: thought, totalTokens });
	}

	calls(calls: readonly BridgeCall[]): void {
		this.#endBlock();
		const partial = this.#message;
		for (const { id, name, arguments: args } of calls) {
			// Parsed from JSON.
			const toolCall = { type: "toolCall" as const, id, name, arguments: args as never };
			const contentIndex = partial.content.push(toolCall) - 1;
			this.#stream.push({ type: "toolcall_start", contentIndex, partial });
			this.#stream.push({ type: "toolcall_delta", contentIndex, delta: JSON.stringify(args), partial });
			this.#stream.push({ type: "toolcall_end", contentIndex, toolCall, partial });
		}
	}

	done(reason: "stop" | "length" | "toolUse"): void {
		if (reason !== "toolUse") this.#endBlock();
		this.#message.stopReason = reason;
		this.#stream.push({ type: "done", reason, message: this.#message });
		this.#stream.end();
	}

	failed(aborted: boolean, why: string): void {
		const reason = aborted ? "aborted" : "error";
		this.#message.stopReason = reason;
		this.#message.errorMessage = why;
		this.#stream.push({ type: "error", reason, error: this.#message });
		this.#stream.end();
	}

	#endBlock(): void {
		const partial = this.#message;
		const contentIndex = partial.content.length - 1;
		const block = partial.content[contentIndex];
		if (block?.type === "text") this.#stream.push({ type: "text_end", contentIndex, content: block.text, partial });
		else if (block?.type === "thinking")
			this.#stream.push({ type: "thinking_end", contentIndex, content: block.thinking, partial });
	}
}
