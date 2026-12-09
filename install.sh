#!/bin/sh
# Länkar in pluginet i Stream Deck och startar om appen (macOS).
set -eu

HERE="$(cd "$(dirname "$0")" && pwd)"
NAME="com.claudeusage.meter.sdPlugin"
DEST="$HOME/Library/Application Support/com.elgato.StreamDeck/Plugins/$NAME"

if [ ! -d "$HERE/$NAME/node_modules/@elgato/streamdeck" ]; then
	(cd "$HERE/$NAME" && npm install --omit=dev)
fi

if [ -e "$DEST" ] && [ ! -L "$DEST" ]; then
	echo "Det finns redan en installerad kopia (inte en länk): $DEST" >&2
	echo "Ta bort den först om du vill använda den här mappen." >&2
	exit 1
fi
ln -sfn "$HERE/$NAME" "$DEST"
echo "Länkat: $DEST -> $HERE/$NAME"

osascript -e 'quit app "Elgato Stream Deck"' 2>/dev/null || true
# Vänta tills appen verkligen har stängts (max 20 s), annars ignoreras "open".
i=0
while pgrep -x "Stream Deck" >/dev/null && [ $i -lt 20 ]; do sleep 1; i=$((i + 1)); done
open -a "Elgato Stream Deck"
echo "Stream Deck startas om. Leta efter kategorin \"Claude\" i åtgärdslistan."
