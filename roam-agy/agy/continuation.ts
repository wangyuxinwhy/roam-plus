// A single-use pointer to an idle CLI conversation. Pi still owns all message history.
import { createHash, randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { received, type Snapshot } from "../policy.ts";
import type { Checkpoint } from "./transcript.ts";

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const privateMode = (mode: number) => process.platform === "win32" || (mode & 0o077) === 0;

type Pointer = { sessionId: string; last: Checkpoint };

/** The filename binds the Pi conversation and system; never put prompts, credentials or settings on disk. */
export class Continuation {
	readonly #dir = join(homedir(), ".cache", "pi", "edgardo.antigravity", "v1");
	readonly #file: string;
	readonly #launch: Snapshot;

	constructor(conversation: string, system: string, launch: string) {
		this.#file = join(this.#dir, `${hash(JSON.stringify([conversation, system]))}.json`);
		this.#launch = received(launch);
	}

	// Revision guards concurrent edits, not runtime compatibility. Verify every launch field at
	// the saved revision. Legacy pointers omit it, so those still require an exact snapshot.
	#binding(revision = this.#launch.revision): string {
		const launch = JSON.stringify({ ...this.#launch, revision });
		return hash(JSON.stringify([this.#file, launch]));
	}

	#private(): boolean {
		const stat = lstatSync(this.#dir);
		return stat.isDirectory() && privateMode(stat.mode) && (!process.getuid || process.getuid() === stat.uid);
	}

	/** Consume BEFORE any new prompt. A crash mid-turn must not leave a valid pointer into an advanced session. */
	take(): Pointer | undefined {
		const claimed = `${this.#file}.${randomUUID()}`;
		try {
			if (!this.#private()) throw new Error("Insecure continuation directory.");
			renameSync(this.#file, claimed);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
			throw new Error("Could not retire the Antigravity continuation. Check the local cache permissions.");
		}
		try {
			const stat = lstatSync(claimed);
			if (
				!stat.isFile() ||
				!privateMode(stat.mode) ||
				stat.size > 2048 ||
				(process.getuid && stat.uid !== process.getuid())
			)
				return undefined;
			const { binding, revision, sessionId, last } = JSON.parse(readFileSync(claimed, "utf8"));
			if (
				(revision !== undefined && (!Number.isSafeInteger(revision) || revision < 1)) ||
				binding !== this.#binding(revision) ||
				typeof sessionId !== "string" ||
				!/^[\w-]{1,128}$/.test(sessionId) ||
				!Number.isSafeInteger(last?.size) ||
				last.size < 1 ||
				!/^[0-9a-f]{64}$/.test(last.digest) ||
				!(last.id === null || typeof last.id === "string")
			)
				return undefined;
			return { sessionId, last };
		} catch {
			return undefined;
		} finally {
			rmSync(claimed, { force: true });
		}
	}

	save(pointer: Pointer): void {
		const temp = `${this.#file}.${randomUUID()}`;
		try {
			mkdirSync(this.#dir, { recursive: true, mode: 0o700 });
			if (!this.#private()) return;
			const record = { ...pointer, revision: this.#launch.revision, binding: this.#binding() };
			writeFileSync(temp, JSON.stringify(record), { mode: 0o600, flag: "wx" });
			renameSync(temp, this.#file);
		} catch {
			// Caching is optional; never turn a completed model response into a retry.
			try {
				rmSync(temp, { force: true });
			} catch {
				/* Cache unavailable. */
			}
		}
	}
}
