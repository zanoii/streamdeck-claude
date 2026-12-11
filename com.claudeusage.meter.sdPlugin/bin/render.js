// Draws the key image as SVG (144×144) with ring (donut) charts, optionally with a gradient.

import { ErrorCode } from "./usage.js";

export const DEFAULTS = Object.freeze({
	window: "5h", // "5h" | "7d" | "both"
	mode: "used", // "used" | "remaining"
	color5h: "#D97757",
	color7d: "#6A9BCC",
	trackColor: "#333333",
	bgColor: "#000000",
	textColor: "#FFFFFF",
	showReset: true,
	gradient: true,
});

const SIZE = 144;
const FONT = "-apple-system, 'Helvetica Neue', 'Segoe UI', Arial, sans-serif";
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** Merges saved settings with defaults and validates them. */
export function normalize(settings = {}) {
	const s = { ...DEFAULTS };
	if (["5h", "7d", "both"].includes(settings.window)) s.window = settings.window;
	if (["used", "remaining"].includes(settings.mode)) s.mode = settings.mode;
	for (const k of ["color5h", "color7d", "trackColor", "bgColor", "textColor"]) {
		if (typeof settings[k] === "string" && HEX.test(settings[k])) s[k] = settings[k];
	}
	for (const k of ["showReset", "gradient"]) {
		if (typeof settings[k] === "boolean") s[k] = settings[k];
	}
	return s;
}

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function text(x, y, size, fill, content, { weight = 600, opacity = 1, anchor = "middle" } = {}) {
	return `<text x="${x}" y="${y}" font-family="${FONT}" font-size="${size}" font-weight="${weight}" fill="${fill}" fill-opacity="${opacity}" text-anchor="${anchor}">${esc(content)}</text>`;
}

// ---------- colors ----------

function toRgb(hex) {
	let h = hex.slice(1);
	if (h.length === 3) h = [...h].map((c) => c + c).join("");
	return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}

const toHex = (rgb) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;

/** Mixes a toward b by the fraction t (0..1). */
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Gradient start and end colors: darker at the start, lighter at the tip. */
function gradientStops(color) {
	const c = toRgb(color);
	return [mix(c, [0, 0, 0], 0.45), mix(c, [255, 255, 255], 0.18)];
}

// ---------- rings ----------

const point = (cx, cy, r, a) => [(cx + r * Math.cos(a)).toFixed(2), (cy + r * Math.sin(a)).toFixed(2)];
const TOP = -Math.PI / 2;

/**
 * Ring that starts at 12 o'clock and runs clockwise, with rounded ends.
 * With a gradient, the arc is drawn as many short segments whose color goes from dark to light
 * (SVG has no conic gradients).
 */
function donut(cx, cy, r, width, fraction, color, track, gradient) {
	const f = Math.min(1, Math.max(0, fraction));
	let out = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${track}" stroke-width="${width}"/>`;
	if (f < 0.0005) return out;

	const total = 2 * Math.PI * f;
	const [c0, c1] = gradient ? gradientStops(color) : [toRgb(color), toRgb(color)];
	const capR = (width / 2).toFixed(2);

	// Round start cap (drawn first, so a full ring gets its light tip on top).
	const [sx, sy] = point(cx, cy, r, TOP);
	out += `<circle cx="${sx}" cy="${sy}" r="${capR}" fill="${toHex(c0)}"/>`;

	if (!gradient) {
		if (f >= 0.9995) {
			out += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
		} else {
			const [ex, ey] = point(cx, cy, r, TOP + total);
			out += `<path d="M${sx} ${sy} A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${ex} ${ey}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
		}
	} else {
		// ~2.5° per segment; a small overlap hides seams.
		const n = Math.max(2, Math.ceil(f * 144));
		const step = total / n;
		const overlap = Math.min(step * 0.6, 0.02);
		for (let i = 0; i < n; i++) {
			const a0 = TOP + i * step;
			const a1 = TOP + (i + 1) * step + (i < n - 1 ? overlap : 0);
			const [x0, y0] = point(cx, cy, r, a0);
			const [x1, y1] = point(cx, cy, r, a1);
			const c = toHex(mix(c0, c1, (i + 0.5) / n));
			out += `<path d="M${x0} ${y0} A${r} ${r} 0 0 1 ${x1} ${y1}" fill="none" stroke="${c}" stroke-width="${width}"/>`;
		}
	}

	// Round tip cap.
	const [ex, ey] = point(cx, cy, r, TOP + total);
	out += `<circle cx="${ex}" cy="${ey}" r="${capR}" fill="${toHex(c1)}"/>`;
	return out;
}

// ---------- text and layout ----------

/** "42m", "2h13m", "3d4h" */
export function formatCountdown(resetsAt, now = Date.now()) {
	if (!resetsAt) return "";
	const mins = Math.max(0, Math.round((resetsAt - now) / 60_000));
	if (mins < 60) return `${mins}m`;
	const h = Math.floor(mins / 60);
	if (h < 24) return `${h}h${String(mins % 60).padStart(2, "0")}m`;
	return `${Math.floor(h / 24)}d${h % 24}h`;
}

const MODE_LABEL = { used: "used", remaining: "left" };

const ERROR_LINES = {
	// The file is created once Claude Code has received a response with the status line turned on.
	[ErrorCode.NO_FILE]: ["Start", "Claude Code"],
	[ErrorCode.BAD_FILE]: ["Unknown", "data"],
};

function wrap(s, body) {
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}"><rect width="${SIZE}" height="${SIZE}" fill="${s.bgColor}"/>${body}</svg>`;
}

function renderMessage(s, lines) {
	const start = 72 - ((lines.length - 1) * 22) / 2 + 7;
	return wrap(s, lines.map((l, i) => text(72, start + i * 22, 19, s.textColor, l)).join(""));
}

function valueFor(win, mode) {
	// If the window has reset since the data was read, usage is 0.
	const used = win.resetsAt && win.resetsAt <= Date.now() ? 0 : win.used;
	return mode === "remaining" ? 100 - used : used;
}

const pct = (v) => `${Math.round(v)}%`;

/** One ring with the percentage in the middle. */
function renderSingle(s, win, label, color) {
	const v = valueFor(win, s.mode);
	const sub = [label, MODE_LABEL[s.mode], s.showReset ? formatCountdown(win.resetsAt) : ""].filter(Boolean).join(" · ");
	return (
		donut(72, 62, 49, 14, v / 100, color, s.trackColor, s.gradient) +
		text(72, 73, 30, s.textColor, pct(v), { weight: 700 }) +
		text(72, 139, 13, s.textColor, sub, { opacity: 0.75 })
	);
}

/** Outer ring = 5h, inner ring = 7d, both percentages in the middle. */
function renderBoth(s, data) {
	const cx = 72, cy = 62;
	const ringFor = (win, r, color) => donut(cx, cy, r, 11, win ? valueFor(win, s.mode) / 100 : 0, color, s.trackColor, s.gradient);
	const centerLine = (y, win, color) =>
		`<circle cx="${cx - 21}" cy="${y - 6}" r="3.5" fill="${color}"/>` +
		text(cx + 5, y, 17, s.textColor, win ? pct(valueFor(win, s.mode)) : "–", { weight: 700 });
	const legend = (x, win, label, color) => {
		const reset = win && s.showReset ? formatCountdown(win.resetsAt) : "";
		const t = [label, reset].filter(Boolean).join(" ");
		return `<circle cx="${x - t.length * 3.2 - 6}" cy="135" r="3.5" fill="${color}"/>` + text(x, 139, 11, s.textColor, t, { opacity: 0.8 });
	};
	return (
		ringFor(data.fiveHour, 50, s.color5h) +
		ringFor(data.sevenDay, 36, s.color7d) +
		centerLine(60, data.fiveHour, s.color5h) +
		centerLine(80, data.sevenDay, s.color7d) +
		text(3, 12, 11, s.textColor, MODE_LABEL[s.mode], { opacity: 0.75, anchor: "start" }) +
		legend(40, data.fiveHour, "5h", s.color5h) +
		legend(108, data.sevenDay, "7d", s.color7d)
	);
}

/** Data older than this is treated as stale: the rings turn grey. */
export const STALE_AFTER_MS = 30 * 60_000;
const STALE_COLOR = "#777777";

/** Small red dot when the last read failed and the key shows older data. */
const staleDot = () => `<circle cx="134" cy="10" r="5" fill="#E5484D"/>`;

/**
 * @param {object} settings  The key's settings (normalized here).
 * @param {{data:any, error:string|null, loading:boolean}} state
 * @returns {string} data URL for setImage
 */
export function renderKey(settings, state) {
	const { data, error, loading } = state;
	let s = normalize(settings);
	// Stale data (no status line update for a while): grey out the rings, keep the numbers.
	if (data && Date.now() - data.fetchedAt > STALE_AFTER_MS) s = { ...s, color5h: STALE_COLOR, color7d: STALE_COLOR };
	let svg;

	if (!data) {
		svg = renderMessage(s, loading ? ["Reading…"] : (ERROR_LINES[error] ?? ["Error"]));
	} else if (s.window === "both") {
		svg = wrap(s, renderBoth(s, data) + (error ? staleDot() : ""));
	} else {
		const is5h = s.window === "5h";
		const win = is5h ? data.fiveHour : data.sevenDay;
		svg = win
			? wrap(s, renderSingle(s, win, s.window, is5h ? s.color5h : s.color7d) + (error ? staleDot() : ""))
			: renderMessage(s, ["No", `${s.window} data`]);
	}

	return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}
