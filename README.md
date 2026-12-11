# Claude Usage – Stream Deck plugin

Shows how much of your Claude quota you have used (or remaining) in the 5-hour and 7-day windows, as a ring chart on a Stream Deck key. 

I didn't like the ones in Stream Deck plugin store as they either didn't work properly or couldn't be configured the way I preferred. With this one, you can configure the 5-hour and 7-day limits on separate keys or both on the same key, and toggle between used and remaining as desired. See below for configuration options.

## Features

- **Display:** 5h, 7d or both (5h as the outer ring, 7d as the inner ring).
- **Short press:** toggles between *used* and *remaining*. The choice is saved per key.
- **Long press** (≥ 0.6 s): re-reads the data file immediately. A checkmark shows on success, a warning triangle on failure.
- **Gradient:** rings fade from a darker to a lighter shade (can be turned off).
- **Colors:** custom colors for the 5h ring, the 7d ring, the ring track, the key background and the text.
- Shows time left until each window resets (can be turned off).
- A red dot in the corner means the last read failed and the key is showing older data.
- Grey rings mean the data is more than 15 minutes old. Claude Code only updates the file when it gets a response, so the rings turn grey when Claude has been idle for a while.

## Requirements

- Stream Deck 7.1 or later.
- Claude Code with a Pro, Max or Ultra plan, with the status line below turned on.
- Node.js for the status line script.

## Install

```sh
./install.sh
```

The script links `com.claudeusage.meter.sdPlugin` into Stream Deck's plugin folder and restarts the app (macOS). Then drag the **Claude Usage** action (category *Claude*) onto a key.

## How it works

Claude Code passes `rate_limits.five_hour` and `rate_limits.seven_day` to status line scripts. This applies to Pro, Max and Ultra plans, after the first response in a session. The script `statusline/claude-usage-statusline.mjs` saves the numbers to `~/.claude/streamdeck-usage.json` and prints `5h 34% · 7d 71%` in the status line. The plugin watches the file and updates the key within about 3 seconds.

Add this to `~/.claude/settings.json`:

```json
"statusLine": {
  "type": "command",
  "command": "/opt/homebrew/bin/node /PATH/TO/streamdeck-claude/statusline/claude-usage-statusline.mjs"
}
```

The data only updates while you use Claude Code. Usage on claude.ai shows up the next time Claude Code gets a response. If a window has reset since then, the key shows 0 %.

The plugin makes no network requests and reads no credentials. Until the file exists, the key shows *Start Claude Code*.

Set `CLAUDE_CONFIG_DIR` or `CLAUDE_USAGE_FILE` to keep the file somewhere else.

## Files

| File | Contents |
|---|---|
| `bin/plugin.js` | The action: key presses, settings, drawing |
| `bin/usage.js` | Reads and watches the data file |
| `bin/render.js` | Draws the key as SVG (ring chart with gradient) |
| `ui/usage.html` | Settings panel in the Stream Deck app |
| `statusline/claude-usage-statusline.mjs` | Status line script that writes the data file |

Logs are in `com.claudeusage.meter.sdPlugin/logs/`.
