#!/usr/bin/env node
// Status line script for Claude Code.
// Reads JSON from stdin, saves rate_limits (5h/7d) to a file that the Stream Deck plugin reads,
// and prints a short status line, e.g. "5h 34% · 7d 71%".
//
// Windows missing from the input are kept from last time (Claude Code sends them independently).

import { readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const OUT = process.env.CLAUDE_USAGE_FILE || join(homedir(), ".claude", "streamdeck-usage.json");

let input = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
	let rl;
	try {
		rl = JSON.parse(input).rate_limits;
	} catch {
		return;
	}

	const pick = (w) =>
		w && typeof w.used_percentage === "number" ? { used_percentage: w.used_percentage, resets_at: w.resets_at ?? null } : null;
	const fresh = { five_hour: pick(rl?.five_hour), seven_day: pick(rl?.seven_day) };

	if (fresh.five_hour || fresh.seven_day) {
		let prev = {};
		try {
			prev = JSON.parse(readFileSync(OUT, "utf8"));
		} catch {}
		const out = {
			five_hour: fresh.five_hour ?? prev.five_hour ?? null,
			seven_day: fresh.seven_day ?? prev.seven_day ?? null,
			updated_at: Math.floor(Date.now() / 1000),
		};
		try {
			mkdirSync(dirname(OUT), { recursive: true });
			const tmp = `${OUT}.${process.pid}.tmp`;
			writeFileSync(tmp, JSON.stringify(out));
			renameSync(tmp, OUT); // atomic, so the plugin never reads a half-written file
		} catch {}
	}

	const fmt = (label, w) => (w ? `${label} ${Math.round(w.used_percentage)}%` : null);
	process.stdout.write([fmt("5h", fresh.five_hour), fmt("7d", fresh.seven_day)].filter(Boolean).join(" · "));
});
