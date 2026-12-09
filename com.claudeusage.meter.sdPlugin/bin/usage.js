// Hämtar Claude-användning (5h- och 7d-fönster).
//
// Källa 1 (förstahand): ~/.claude/streamdeck-usage.json, som skrivs av statusradsskriptet
// (statusline/claude-usage-statusline.mjs) med de rate_limits som Claude Code själv skickar.
// Inga API-anrop, ingen token.
//
// Källa 2 (reserv, om filen saknas): api.anthropic.com/api/oauth/usage med Claude Codes OAuth-token
// från macOS-nyckelringen eller ~/.claude/.credentials.json. Odokumenterad och hårt hastighetsbegränsad.
// Pluginet förnyar aldrig token självt, så att Claude Codes egen inloggning inte skrivs över.

import { execFile } from "node:child_process";
import { unwatchFile, watchFile } from "node:fs";
import { readFile as readFileAsync } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
export const STATUS_FILE = process.env.CLAUDE_USAGE_FILE || join(CLAUDE_DIR, "streamdeck-usage.json");
const USAGE_URL = "https://api.anthropic.com/api/oauth/usage";
const KEYCHAIN_SERVICE = "Claude Code-credentials";
const MAX_BACKOFF_MS = 30 * 60_000;

/** Felkoder som visas på knappen. */
export const ErrorCode = {
	NO_LOGIN: "no_login",
	EXPIRED: "expired",
	NETWORK: "network",
	RATE_LIMIT: "rate_limit",
	BAD_RESPONSE: "bad_response",
};

class UsageError extends Error {
	constructor(code, message, retryAfterMs) {
		super(message);
		this.code = code;
		this.retryAfterMs = retryAfterMs;
	}
}

function readKeychain() {
	return new Promise((resolve) => {
		execFile(
			"/usr/bin/security",
			["find-generic-password", "-s", KEYCHAIN_SERVICE, "-w"],
			{ timeout: 10_000 },
			(err, stdout) => resolve(err ? null : stdout.trim()),
		);
	});
}

async function readCredentialsFile() {
	try {
		return await readFileAsync(join(CLAUDE_DIR, ".credentials.json"), "utf8");
	} catch {
		return null;
	}
}

/** Läser filen från statusradsskriptet. null om den saknas eller är oläslig. */
async function readStatusFile() {
	let raw;
	try {
		raw = JSON.parse(await readFileAsync(STATUS_FILE, "utf8"));
	} catch {
		return null;
	}
	const win = (w) =>
		w && typeof w.used_percentage === "number"
			? { used: Math.min(100, Math.max(0, w.used_percentage)), resetsAt: typeof w.resets_at === "number" ? w.resets_at * 1000 : null }
			: null;
	const fiveHour = win(raw.five_hour);
	const sevenDay = win(raw.seven_day);
	if (!fiveHour && !sevenDay) return null;
	return { fiveHour, sevenDay, fetchedAt: (raw.updated_at ?? 0) * 1000, source: "statusline" };
}

async function readToken() {
	let raw = process.platform === "darwin" ? await readKeychain() : null;
	raw ??= await readCredentialsFile();
	if (!raw) throw new UsageError(ErrorCode.NO_LOGIN, "Hittar ingen Claude Code-inloggning");

	let oauth;
	try {
		oauth = JSON.parse(raw).claudeAiOauth;
	} catch {
		throw new UsageError(ErrorCode.NO_LOGIN, "Kunde inte tolka inloggningsuppgifterna");
	}
	if (!oauth?.accessToken) throw new UsageError(ErrorCode.NO_LOGIN, "Ingen OAuth-token");
	if (oauth.expiresAt && oauth.expiresAt < Date.now()) {
		throw new UsageError(ErrorCode.EXPIRED, "Token har gått ut – starta Claude Code för att förnya");
	}
	return oauth.accessToken;
}

/** Retry-After kan vara sekunder eller ett HTTP-datum. */
function parseRetryAfter(value) {
	if (!value) return undefined;
	const secs = Number(value);
	if (Number.isFinite(secs) && secs > 0) return secs * 1000;
	const at = Date.parse(value);
	return Number.isFinite(at) && at > Date.now() ? at - Date.now() : undefined;
}

function parseWindow(w) {
	if (!w || typeof w.utilization !== "number") return null;
	const used = Math.min(100, Math.max(0, w.utilization));
	const resetsAt = w.resets_at ? Date.parse(w.resets_at) : NaN;
	return { used, resetsAt: Number.isFinite(resetsAt) ? resetsAt : null };
}

/**
 * Hämtar aktuell användning.
 * @returns {Promise<{fiveHour: {used:number,resetsAt:number|null}|null, sevenDay: {used:number,resetsAt:number|null}|null, fetchedAt:number}>}
 */
export async function fetchUsage() {
	return (await readStatusFile()) ?? (await fetchUsageFromApi());
}

async function fetchUsageFromApi() {
	const token = await readToken();

	let res;
	try {
		res = await fetch(USAGE_URL, {
			headers: {
				Authorization: `Bearer ${token}`,
				"anthropic-beta": "oauth-2025-04-20",
				Accept: "application/json",
				"User-Agent": "claude-usage-streamdeck/1.0",
			},
			signal: AbortSignal.timeout(15_000),
		});
	} catch (e) {
		throw new UsageError(ErrorCode.NETWORK, `Nätverksfel: ${e.message}`);
	}

	if (res.status === 401 || res.status === 403) {
		throw new UsageError(ErrorCode.EXPIRED, `Servern nekade token (${res.status})`);
	}
	if (!res.ok) {
		// Logga det servern säger (aldrig token) så att fel går att felsöka.
		const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 300);
		const headers = [...res.headers].filter(([k]) => k === "retry-after" || k.includes("ratelimit")).map(([k, v]) => `${k}=${v}`).join(" ");
		const detail = `HTTP ${res.status} ${headers} ${body}`.trim();
		if (res.status === 429) {
			const retry = parseRetryAfter(res.headers.get("retry-after"));
			throw new UsageError(ErrorCode.RATE_LIMIT, detail, retry);
		}
		throw new UsageError(ErrorCode.NETWORK, detail);
	}

	let body;
	try {
		body = await res.json();
	} catch {
		throw new UsageError(ErrorCode.BAD_RESPONSE, "Svaret var inte JSON");
	}
	const fiveHour = parseWindow(body.five_hour);
	const sevenDay = parseWindow(body.seven_day);
	if (!fiveHour && !sevenDay) throw new UsageError(ErrorCode.BAD_RESPONSE, "Svaret saknade användningsdata");

	return { fiveHour, sevenDay, fetchedAt: Date.now(), source: "api" };
}

/**
 * Delad poller: en hämtning åt alla knappar, bara medan minst en knapp syns.
 */
export class UsagePoller {
	/** @param {{intervalMs:number, onUpdate:(state)=>void, log?:{info:Function,warn:Function}}} opts */
	constructor({ intervalMs, onUpdate, log }) {
		this.intervalMs = intervalMs;
		this.onUpdate = onUpdate;
		this.log = log;
		this.state = { data: null, error: null, loading: true };
		this.timer = null;
		this.inFlight = null;
		this.running = false;
	}

	start() {
		if (this.running) return;
		this.running = true;
		// Uppdatera direkt när statusradsskriptet skriver ny data (filen ersätts atomiskt, så watchFile – inte watch).
		this.onFileChange = (curr) => {
			if (curr.mtimeMs > 0) this.poll();
		};
		watchFile(STATUS_FILE, { interval: 3_000 }, this.onFileChange);
		// Respektera pågående backoff; annars hämta när senaste datan blivit gammal.
		if (this.state.retryAt && this.state.retryAt > Date.now()) {
			this.schedule(this.state.retryAt - Date.now());
			return;
		}
		const age = this.state.data ? Date.now() - this.state.data.fetchedAt : Infinity;
		this.schedule(age >= this.intervalMs ? 0 : this.intervalMs - age);
	}

	stop() {
		this.running = false;
		clearTimeout(this.timer);
		this.timer = null;
		if (this.onFileChange) unwatchFile(STATUS_FILE, this.onFileChange);
		this.onFileChange = null;
	}

	schedule(delayMs) {
		clearTimeout(this.timer);
		if (!this.running) return;
		this.timer = setTimeout(() => this.poll(), delayMs);
	}

	/** Hämtar nu (t.ex. vid långt tryck), men aldrig två anrop samtidigt. */
	refresh() {
		return this.poll();
	}

	async poll() {
		if (this.inFlight) return this.inFlight;
		this.inFlight = (async () => {
			let next = this.intervalMs;
			try {
				const data = await fetchUsage();
				this.rateLimitStreak = 0;
				const fmt = (w) => (w ? `${Math.round(w.used)}%` : "–");
				this.log?.info(`Usage from ${data.source}: 5h ${fmt(data.fiveHour)}, 7d ${fmt(data.sevenDay)}`);
				this.state = { data, error: null, loading: false, retryAt: null };
			} catch (e) {
				if (e.code === ErrorCode.RATE_LIMIT) {
					// Exponentiell backoff: 5, 10, 20, 30, 30 … min (eller längre om servern säger det).
					this.rateLimitStreak = (this.rateLimitStreak ?? 0) + 1;
					const backoff = Math.min(MAX_BACKOFF_MS, this.intervalMs * 2 ** (this.rateLimitStreak - 1));
					next = Math.max(backoff, e.retryAfterMs ?? 0);
				}
				this.log?.warn(`Usage fetch failed: ${e.code ?? "unknown"} ${e.message}; next try in ${Math.round(next / 1000)}s`);
				this.state = { data: this.state.data, error: e.code ?? ErrorCode.NETWORK, loading: false, retryAt: Date.now() + next };
			} finally {
				this.inFlight = null;
			}
			this.onUpdate(this.state);
			this.schedule(next);
		})();
		return this.inFlight;
	}
}
