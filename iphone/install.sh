#!/bin/sh
# Installs or updates klima in a-Shell or a-Shell mini on an iPhone:
#   curl -fsSL https://raw.githubusercontent.com/metalralf/aux-control/main/iphone/install.sh | sh
# No cd here: the script runs in the terminal's own shell and would leave it elsewhere.
url="${KLIMA_URL:-https://github.com/metalralf/aux-control/releases/latest/download/klima.py}"
bin="$HOME/Documents/bin"
mkdir -p "$bin"
# A failed download leaves the installed one as it was.
if curl -fsSL -o "$bin/klima.new" "$url" && mv "$bin/klima.new" "$bin/klima" && chmod +x "$bin/klima"; then
  echo "Done. Start it with: klima"
else
  echo "Download failed. Are you online?"
fi
