# Claude Usage – Stream Deck-plugin

Visar hur mycket av din Claude-kvot du har använt i 5-timmars- och 7-dagarsfönstret, som ringdiagram på en Stream Deck-knapp.

## Funktioner

- **Visa:** 5h, 7d eller båda (5h som yttre ring, 7d som inre).
- **Kort tryck:** växlar mellan *använt* och *återstående*. Valet sparas per knapp.
- **Långt tryck** (≥ 0,6 s): hämtar ny data direkt. En bock visas om det gick bra, en varningstriangel om det misslyckades.
- **Toning:** ringarna tonas från mörkare till ljusare (kan stängas av).
- **Färger:** egen färg för 5h-diagrammet, 7d-diagrammet, diagrammets bakgrund, knappbakgrunden och texten.
- Visar tid kvar till nollställning (kan stängas av).
- Röd prick i hörnet betyder att senaste hämtningen misslyckades och att bilden visar äldre data.

## Krav

- Stream Deck 7.1 eller senare.
- Att du är inloggad i Claude Code (`claude` → `/login`) med ett Pro- eller Max-konto.

## Installera

```sh
./install.sh
```

Skriptet länkar `com.claudeusage.meter.sdPlugin` till Stream Decks pluginmapp och startar om appen. Dra sedan åtgärden **Claude-användning** (kategorin *Claude*) till en knapp.

Första gången frågar macOS om pluginet får läsa nyckelringsobjektet *Claude Code-credentials*. Välj **Tillåt alltid**.

## Så fungerar det

### Huvudkälla: Claude Codes statusrad

Claude Code skickar `rate_limits.five_hour` och `rate_limits.seven_day` till statusradsskript. Det gäller Pro-, Max- och Ultra-konton, efter första svaret i en session. Skriptet `statusline/claude-usage-statusline.mjs` sparar siffrorna i `~/.claude/streamdeck-usage.json` och visar `5h 34% · 7d 71%` i statusraden. Pluginet bevakar filen och uppdaterar knappen inom cirka 3 sekunder.

Lägg till i `~/.claude/settings.json`:

```json
"statusLine": {
  "type": "command",
  "command": "/opt/homebrew/bin/node /SÖKVÄG/TILL/streamdeck-claude/statusline/claude-usage-statusline.mjs"
}
```

Datan uppdateras bara medan Claude Code används. Användning i claude.ai syns först nästa gång Claude Code får ett svar. Om ett fönster har nollställts sedan dess visar knappen 0 %.

### Reserv: API

Om filen saknas använder pluginet `https://api.anthropic.com/api/oauth/usage` med Claude Codes OAuth-token från nyckelringen. På Windows och Linux läses token från `~/.claude/.credentials.json`.

- Endpointen är inte dokumenterad och stryper hårt med `429 rate_limit_error`.
- Pluginet hämtar därför var 5:e minut. Efter ett 429 väntar det 5, 10, 20 och sedan högst 30 minuter.
- Token skickas bara till api.anthropic.com och förnyas aldrig av pluginet, så Claude Code loggas inte ut.
- Ingen hämtning sker när ingen knapp syns.

## Filer

| Fil | Innehåll |
|---|---|
| `bin/plugin.js` | Åtgärden: knapptryck, inställningar, uppritning |
| `bin/usage.js` | Läser token, hämtar och tolkar användningsdata, delad poller |
| `bin/render.js` | Ritar knappen som SVG (cirkeldiagram) |
| `ui/usage.html` | Inställningspanelen i Stream Deck-appen |

Loggar finns i `com.claudeusage.meter.sdPlugin/logs/`.
