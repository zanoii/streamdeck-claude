import streamDeck, { SingletonAction } from "@elgato/streamdeck";
import { normalize, renderKey } from "./render.js";
import { UsagePoller } from "./usage.js";

const ACTION_UUID = "com.claudeusage.meter.usage";
const POLL_INTERVAL_MS = 5 * 60_000; // API:t är hårt hastighetsbegränsat
const REDRAW_INTERVAL_MS = 60_000; // nedräkningen till nollställning uppdateras varje minut
const LONG_PRESS_MS = 600; // långt tryck = hämta nu

const log = streamDeck.logger.createScope("usage");

class UsageAction extends SingletonAction {
	manifestId = ACTION_UUID;

	/** context-id -> { action, settings } för alla synliga knappar */
	visible = new Map();
	/** context-id -> tidpunkt för keyDown */
	pressedAt = new Map();
	redrawTimer = null;

	poller = new UsagePoller({
		intervalMs: POLL_INTERVAL_MS,
		onUpdate: () => this.drawAll(),
		log,
	});

	draw(entry) {
		return entry.action.setImage(renderKey(entry.settings, this.poller.state)).catch((e) => log.warn(`setImage: ${e}`));
	}

	drawAll() {
		for (const entry of this.visible.values()) this.draw(entry);
	}

	onWillAppear(ev) {
		if (!ev.action.isKey()) return;
		const entry = { action: ev.action, settings: normalize(ev.payload.settings) };
		this.visible.set(ev.action.id, entry);
		this.draw(entry);
		this.poller.start();
		this.redrawTimer ??= setInterval(() => this.drawAll(), REDRAW_INTERVAL_MS);
	}

	onWillDisappear(ev) {
		this.visible.delete(ev.action.id);
		this.pressedAt.delete(ev.action.id);
		if (this.visible.size === 0) {
			this.poller.stop();
			clearInterval(this.redrawTimer);
			this.redrawTimer = null;
		}
	}

	onDidReceiveSettings(ev) {
		const entry = this.visible.get(ev.action.id);
		if (!entry) return;
		entry.settings = normalize(ev.payload.settings);
		this.draw(entry);
	}

	onKeyDown(ev) {
		this.pressedAt.set(ev.action.id, Date.now());
	}

	async onKeyUp(ev) {
		const entry = this.visible.get(ev.action.id);
		const downAt = this.pressedAt.get(ev.action.id);
		this.pressedAt.delete(ev.action.id);
		if (!entry) return;

		if (downAt && Date.now() - downAt >= LONG_PRESS_MS) {
			await this.poller.refresh();
			if (this.poller.state.error) await ev.action.showAlert();
			else await ev.action.showOk();
			return;
		}

		// Kort tryck: växla mellan använt och återstående, och spara valet.
		entry.settings = { ...entry.settings, mode: entry.settings.mode === "used" ? "remaining" : "used" };
		await this.draw(entry);
		await ev.action.setSettings(entry.settings);
	}
}

streamDeck.actions.registerAction(new UsageAction());
streamDeck.connect();
