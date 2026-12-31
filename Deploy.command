#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.fly/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
unset OPENROUTER_API_KEY
org="${FLY_ORG:-}"
if [[ -z "$org" ]]; then
  read -r -p 'Fly organization slug: ' org
fi
[[ "$org" =~ ^[a-z0-9-]+$ ]] || { echo 'Invalid organization slug'; exit 1; }
name=passkeeper
if ! command -v fly >/dev/null; then
  curl -fsSL https://fly.io/install.sh | sh
fi
fly auth whoami >/dev/null 2>&1 || fly auth login
remote(){ fly sprites exec -o "$org" -s "$name" --no-port-forward -- sh -lc "$1"; }
if ! remote 'test -f "$HOME/passkeeper/.owned"' </dev/null 2>/dev/null; then
  fly sprites create -o "$org" "$name" --skip-console
  remote 'mkdir -p "$HOME/passkeeper" && touch "$HOME/passkeeper/.owned"'
fi
export COPYFILE_DISABLE=1
tar -cf - station.js observations.json public/station.js public/station/*.webp public/station/*.mp3 package.json server.js orbit.js agent.js verify.js checks.test.js public/index.html public/style.css public/ui.js |
  remote 'cd "$HOME/passkeeper" && tar -xf - && npm install --ignore-scripts --no-audit --no-fund && npm test'
if ! remote 'cd "$HOME/passkeeper" && node --input-type=module -e "import {connector} from \"./agent.js\"; process.exit(await connector(\"openrouter\")?0:1)"'; then
  url="https://fly.io/dashboard/$org/sprites/connectors"
  echo "Add OpenRouter in Fly and grant passkeeper access. Never paste a key here."
  echo "$url"
  if command -v open >/dev/null; then open "$url"; fi
  read -r -p "Press Return after granting access. "
fi
fly sprites services register -o "$org" "$name" http --port 8080 --protocol http --restart always -- sh -lc 'cd "$HOME/passkeeper" && exec node server.js'
fly sprites services restart -o "$org" "$name" http
fly sprites url -o "$org" "$name"
remote 'cd "$HOME/passkeeper" && npm run verify'
echo "All four live presets passed. Open the private Sprite URL printed above."
