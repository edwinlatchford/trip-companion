#!/bin/sh
# Rebuild data.enc from the private files, commit it and push.
#
# scripts/publish-data.sh <places.json> <plan.json> <private-link.txt> <agent-id> [share-url] [first-message]
#
# Optional: COMMIT_TRAILERS="Co-Authored-By: ...\nClaude-Session: ..." to end the commit message.
# Optional, for the backup brain: KNOWLEDGE=<knowledge.md> FB_PROMPT=<fallback-prompt.txt>
# FB_TOOLS=<fallback-tools.json>. Leave them out and the bundle has no backup brain.
set -e
cd "$(dirname "$0")/.."
[ $# -ge 4 ] || { echo "usage: $0 <places.json> <plan.json> <private-link.txt> <agent-id> [share-url] [first-message]"; exit 1; }
node scripts/make-bundle.mjs --places "$1" --plan "$2" --link-file "$3" --agent-id "$4" \
  ${5:+--share-url "$5"} ${6:+--first-message "$6"} \
  ${KNOWLEDGE:+--knowledge "$KNOWLEDGE"} ${FB_PROMPT:+--fb-prompt "$FB_PROMPT"} ${FB_TOOLS:+--fb-tools "$FB_TOOLS"} \
  --out data.enc
git add data.enc
if git diff --cached --quiet; then echo "publish-data: data.enc unchanged"; exit 0; fi
MSG="Update encrypted data"
[ -n "$COMMIT_TRAILERS" ] && MSG="$MSG

$(printf '%b' "$COMMIT_TRAILERS")"
git -c user.name="trip-companion build" -c user.email="248921538+edwinlatchford@users.noreply.github.com" commit -q -m "$MSG"
git -c push.negotiate=true push origin main
echo "publish-data: pushed $(git rev-parse --short HEAD). Pages usually updates within a minute: scripts/check-deploy.sh"
