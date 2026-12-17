# trip-companion

A small phone page for a voice assistant: talk or type, and every place it mentions shows up as a card with Maps and Directions buttons. A plan view and a places list work without any connection to the assistant.

The page holds no readable data. `data.enc` is AES-256-GCM encrypted, and the key travels only in the private link's `#k=` fragment, which browsers never send to the server. Without that link the page shows one line and does nothing.

## Build

```sh
npm ci
npm run build        # bundles src/ into app.js
npm test             # catalogue unit tests
```

## Data

```sh
node scripts/new-key.mjs --dir <private-dir>          # once; never overwrites
node scripts/make-bundle.mjs --places <places.json> --plan <plan.json> \
  --link-file <private-dir>/private-link.txt --agent-id <id> [--share-url <url>] --out data.enc
```

`make-bundle` checks ids, coordinates and plan references before writing. Re-syncs reuse the same key, so phones keep working.

`scripts/publish-data.sh <places.json> <plan.json> <private-link.txt> <agent-id> [share-url] [first-message]` rebuilds `data.enc`, commits and pushes it. `scripts/check-deploy.sh` shows whether Pages is on and how the last deploys went.

### Trip settings

`plan.json` may carry a `trip` object; `make-bundle` copies it to the top of the bundle too. Every field is optional, and a missing one keeps the first trip's Hong Kong value, so an older plan works as before:

```json
"trip": { "id": "sydney-fixture", "place": "Sydney", "bbox": [-34.10, 150.90, -33.70, 151.40],
          "far_hop": "train, bus or taxi", "other_side": "other side of the harbour" }
```

- `id`: a slug for the trip (`legacy` when missing). A phone that opens a bundle with another id than last time sets its chat, My updates and saved view aside under the old id (`tc.log@<id>`, `tc.updates@<id>`, `tc.view@<id>`), brings back whatever it had set aside for the new id, and turns off "Use it for every typed question" (the backup brain's key and other settings stay). Nothing is deleted, so going back to a trip finds it as it was left. The id it last opened is kept in `localStorage` as `tc.trip`.
- `place`: where the travellers are, as in "You're not in Sydney right now".
- `bbox`: `[minLat, minLng, maxLat, maxLng]`. `make-bundle` refuses places outside it.
- `far_hop`: how to cover a walk over 30 minutes, in `find_places` answers and Near me.
- `other_side`: the places across the water from where they are.

`tests/fixtures/sydney-*.json` is a small example.

### Client tools

`find_places` puts up to three of its results on screen as cards (the walkable ones in the order found, or just the first if none is walkable) and lists their ids in its answer as `shown`, so the companion needn't call `show_places` for them. `show_places` right after it adds only cards that aren't already on screen. With `to` (a place id or name), `find_places` measures from `near` to that one place.

## Local checks

```sh
node tests/e2e.mjs <private-link.txt> <screens-dir>
node tests/e2e-voice.mjs <private-link.txt> <bundle-with-agent-id.enc> <screens-dir>
node tests/e2e-mock.mjs <private-link.txt> <bundle-with-agent-id.enc> <screens-dir>
node tests/e2e-trip.mjs [--places <places.json> --plan <plan.json>] [--screens <dir>]
```

All four run headless Chrome at phone size. `e2e-trip` builds its own throwaway key and bundles in a temp folder (the Hong Kong fixtures as the first trip, then the given trip, by default the Sydney fixtures) and checks the second trip's wording and the switch between the two. `e2e-mock` drives the real SDK against a local stand-in for the agent socket (text session, WebSocket voice fallback, all three client tools); the page accepts that stand-in only with `?debug=1&origin=ws://localhost:<port>`.

`vendor/libsamplerate.worklet.js` is self-hosted (MIT, see its licence file) so the WebSocket audio path never loads it from a CDN.
