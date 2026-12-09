// Läser Claude-användning (5h- och 7d-fönster) från ~/.claude/streamdeck-usage.json.
//
// Filen skrivs av statusradsskriptet (statusline/claude-usage-statusline.mjs) med de
// rate_limits som Claude Code själv skickar till statusraden. Inga API-anrop, ingen token.

import { unwatchFile, watchFile } from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
export const STATUS_FILE = process.env.CLAUDE_USAGE_FILE || join(CLAUDE_DIR, "streamdeck-usage.json");

/** Felkoder som visas på knappen. */
export const ErrorCode = {
	NO_FILE: "no_file",
	BAD_FILE: "bad_file",
};

class UsageError extends Error {
	constructor(code, message) {
		super(message);
		this.code = code;
	}
}

function parseWindow(w) {
	if (!w || typeof w.used_percentage !== "number") return null;
	return {
		used: Math.min(100, Math.max(0, w.used_percentage)),
		resetsAt: typeof w.resets_at === "number" ? w.resets_at * 1000 : null,
	};
}

/**
 * Läser filen från statusradsskriptet.
 * @returns {Promise<{fiveHour: {used:number,resetsAt:number|null}|null, sevenDay: {used:number,resetsAt:number|null}|null, fetchedAt:number}>}
 */
export async function readUsage() {
	let text;
	try {
		text = await readFile(STATUS_FILE, "utf8");
	} catch (e) {
		throw new UsageError(ErrorCode.NO_FILE, `${STATUS_FILE} saknas (${e.code ?? e.message})`);
	}
	let raw;
	try {
		raw = JSON.parse(text);
	} catch {
		throw new UsageError(ErrorCode.BAD_FILE, `${STATUS_FILE} är inte giltig JSON`);
	}
	const fiveHour = parseWindow(raw.five_hour);
	const sevenDay = parseWindow(raw.seven_day);
	if (!fiveHour && !sevenDay) throw new UsageError(ErrorCode.BAD_FILE, `${STATUS_FILE} saknar användningsdata`);
	return { fiveHour, sevenDay, fetchedAt: (raw.updated_at ?? 0) * 1000 };
}

/**
 * Delad läsare åt alla knappar: bevakar filen och läser om den när den ändras,
 * bara medan minst en knapp syns.
 */
export class UsageWatcher {
	/** @param {{onUpdate:(state)=>void, log?:{info:Function,warn:Function}}} opts */
	constructor({ onUpdate, log }) {
		this.onUpdate = onUpdate;
		this.log = log;
		this.state = { data: null, error: null, loading: true };
		this.onFileChange = null;
		this.inFlight = null;
	}

	start() {
		if (this.onFileChange) return;
		// Filen ersätts atomiskt av skriptet, så watchFile (stat-polling) – inte watch.
		this.onFileChange = () => this.refresh();
		watchFile(STATUS_FILE, { interval: 3_000 }, this.onFileChange);
		this.refresh();
	}

	stop() {
		if (!this.onFileChange) return;
		unwatchFile(STATUS_FILE, this.onFileChange);
		this.onFileChange = null;
	}

	/** Läser filen nu (aldrig två läsningar samtidigt). */
	refresh() {
		this.inFlight ??= (async () => {
			try {
				const data = await readUsage();
				const fmt = (w) => (w ? `${Math.round(w.used)}%` : "–");
				this.log?.info(`Usage: 5h ${fmt(data.fiveHour)}, 7d ${fmt(data.sevenDay)}`);
				this.state = { data, error: null, loading: false };
			} catch (e) {
				this.log?.warn(`Usage read failed: ${e.code ?? "unknown"} ${e.message}`);
				this.state = { data: this.state.data, error: e.code ?? ErrorCode.BAD_FILE, loading: false };
			} finally {
				this.inFlight = null;
			}
			this.onUpdate(this.state);
		})();
		return this.inFlight;
	}
}
