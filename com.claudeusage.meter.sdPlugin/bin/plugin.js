import streamDeck, { SingletonAction } from "@elgato/streamdeck";
import { normalize, renderKey } from "./render.js";
import { UsageWatcher } from "./usage.js";

const ACTION_UUID = "com.claudeusage.meter.usage";
const REDRAW_INTERVAL_MS = 60_000; // refresh the reset countdown every minute
const LONG_PRESS_MS = 600; // long press = re-read the file now

const log = streamDeck.logger.createScope("usage");

class UsageAction extends SingletonAction {
	manifestId = ACTION_UUID;

	/** context id -> { action, settings } for every visible key */
	visible = new Map();
	/** context id -> time of keyDown */
	pressedAt = new Map();
	redrawTimer = null;

	usage = new UsageWatcher({
		onUpdate: () => this.drawAll(),
		log,
	});

	draw(entry) {
		return entry.action.setImage(renderKey(entry.settings, this.usage.state)).catch((e) => log.warn(`setImage: ${e}`));
	}

	drawAll() {
		for (const entry of this.visible.values()) this.draw(entry);
	}

	onWillAppear(ev) {
		if (!ev.action.isKey()) return;
		const entry = { action: ev.action, settings: normalize(ev.payload.settings) };
		this.visible.set(ev.action.id, entry);
		this.draw(entry);
		this.usage.start();
		this.redrawTimer ??= setInterval(() => this.drawAll(), REDRAW_INTERVAL_MS);
	}

	onWillDisappear(ev) {
		this.visible.delete(ev.action.id);
		this.pressedAt.delete(ev.action.id);
		if (this.visible.size === 0) {
			this.usage.stop();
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
			await this.usage.refresh();
			if (this.usage.state.error) await ev.action.showAlert();
			else await ev.action.showOk();
			return;
		}

		// Short press: toggle between used and remaining, and save the choice.
		entry.settings = { ...entry.settings, mode: entry.settings.mode === "used" ? "remaining" : "used" };
		await this.draw(entry);
		await ev.action.setSettings(entry.settings);
	}
}

streamDeck.actions.registerAction(new UsageAction());
streamDeck.connect();
