#!/usr/bin/env node
// Creates the private link once. Never overwrites an existing one, so the
// phones keep working across re-syncs.
//
// node scripts/new-key.mjs [--dir /mnt/project-files/companion]
import { existsSync, writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";

const PAGE_URL = "https://edwinlatchford.github.io/trip-companion/";
const REPO = "edwinlatchford/trip-companion";

const i = process.argv.indexOf("--dir");
const dir = i > -1 ? process.argv[i + 1] : "/mnt/project-files/companion";
mkdirSync(dir, { recursive: true });
const linkFile = join(dir, "private-link.txt");
const stateFile = join(dir, "page-state.json");

if (existsSync(linkFile)) {
  console.log(`new-key: ${linkFile} already exists; keeping it.`);
} else {
  const key = randomBytes(32).toString("base64url");
  writeFileSync(linkFile, `${PAGE_URL}#k=${key}\n`, { mode: 0o600 });
  console.log(`new-key: wrote ${linkFile}`);
}

let sdk = "";
try {
  sdk = JSON.parse(readFileSync(new URL("../node_modules/@elevenlabs/client/package.json", import.meta.url), "utf8")).version;
} catch {
  // ignore
}
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, "utf8")) : {};
Object.assign(state, { repo: REPO, page_url: PAGE_URL, sdk_version: sdk, updated_at: new Date().toISOString() });
writeFileSync(stateFile, `${JSON.stringify(state, null, 2)}\n`);
console.log(`new-key: wrote ${stateFile}`);
