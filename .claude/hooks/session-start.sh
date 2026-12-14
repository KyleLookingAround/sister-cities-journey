#!/bin/bash
# Runs when a session starts: sets the commit author, then (in web sessions) installs the check tools so `npm run check`
# works straight away.
set -euo pipefail
cd "${CLAUDE_PROJECT_DIR:-.}"

# every commit in this repo is the owner's, whichever machine or session makes it
git config user.name KyleLookingAround
git config user.email KyleMck10@hotmail.com
# commits here aren't signed (a web session's global settings turn signing on, and a stop hook then asks for its
# own author on every unsigned commit)
git config commit.gpgsign false
# the JSON merge driver for the packs and the network's index (.gitattributes, tools/json-merge.mjs)
git config merge.json-by-id.name "JSON three-way merge by key and id"
git config merge.json-by-id.driver "node tools/json-merge.mjs %O %A %B %P"
# a golden reference picture changed on both sides keeps ours (.gitattributes): the Golden views run shows it again
git config merge.golden-ours.name "Keep our golden reference picture"
git config merge.golden-ours.driver true

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then exit 0; fi

# the packages only when node_modules doesn't match the lockfile (a stamp of its hash, written after a good install):
# a resumed session skips the install. `npm ci`, never `npm install`: this npm rewrites the lockfile without its `libc`
# fields, and a docs-only push that carried that change ran every browser group (14 December 2026)
stamp=node_modules/.lock-stamp
want=$(sha256sum package-lock.json | cut -d' ' -f1)
if [ "$(cat "$stamp" 2>/dev/null)" != "$want" ]; then
  npm ci --no-audit --no-fund && echo "$want" > "$stamp"
fi

# the generated data from the pinned bundle and data/incoming once it has left git (docs/DATA.md, The data bundle;
# nothing while it's in git, a second when it's current); a session without it says so rather than stopping
node tools/data.mjs fetch || echo "session-start: the data bundle couldn't be fetched; run npm run data" >&2

# Playwright is pinned to the version whose Chromium the web image already has. If the image moves on, point the
# checks at whichever Chromium it has rather than downloading one.
if ! node -e "const {chromium}=require('playwright');process.exit(require('fs').existsSync(chromium.executablePath())?0:1)"; then
  if [ -x /opt/pw-browsers/chromium ] && [ -n "${CLAUDE_ENV_FILE:-}" ]; then
    echo 'export CHROMIUM_PATH=/opt/pw-browsers/chromium' >> "$CLAUDE_ENV_FILE"
  else
    npx playwright install chromium || echo "session-start: no Chromium for the checks; set CHROMIUM_PATH" >&2
  fi
fi
