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

## Local checks

```sh
node tests/e2e.mjs <private-link.txt> <screens-dir>
node tests/e2e-voice.mjs <private-link.txt> <bundle-with-agent-id.enc> <screens-dir>
node tests/e2e-mock.mjs <private-link.txt> <bundle-with-agent-id.enc> <screens-dir>
```

All three run headless Chrome at phone size. `e2e-mock` drives the real SDK against a local stand-in for the agent socket (text session, WebSocket voice fallback, all three client tools); the page accepts that stand-in only with `?debug=1&origin=ws://localhost:<port>`.

`vendor/libsamplerate.worklet.js` is self-hosted (MIT, see its licence file) so the WebSocket audio path never loads it from a CDN.
