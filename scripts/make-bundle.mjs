#!/usr/bin/env node
// Builds data.enc: the encrypted bundle the page unlocks with the private link.
//
// node scripts/make-bundle.mjs --places <places.json> --plan <plan.json> \
//   --link-file <private-link.txt> --agent-id <id> [--share-url <url>] \
//   [--first-message <text>] [--knowledge <knowledge.md>] \
//   [--fb-prompt <fallback-prompt.txt> --fb-tools <fallback-tools.json>] [--out data.enc]
//
// The knowledge document, prompt template and tool list are for the backup
// brain (src/fallback.js). They go only into the encrypted bundle, because
// they hold names and bookings.
//
// plan.json may carry a trip object (id, place, bbox, far_hop, other_side; see
// tripSettings in src/catalog.js). Places must lie inside its bbox, or inside
// Hong Kong when there is none. It goes into the bundle as plan.trip and as
// a top-level trip.
//
// The key is read from the link file (the part after #k=) and never printed.
import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes, createCipheriv } from "node:crypto";
import { resolve } from "node:path";
import { tripSettings, isBbox, insideBbox } from "../src/catalog.js";

function args(argv) {
  const out = {};
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function fail(msg) {
  console.error(`make-bundle: ${msg}`);
  process.exit(1);
}

const opt = args(process.argv);
for (const req of ["places", "plan", "link-file"]) if (!opt[req] || opt[req] === true) fail(`--${req} is required`);
if (opt["agent-id"] === undefined) fail("--agent-id is required (pass an empty string \"\" before the agent exists)");

const places = JSON.parse(readFileSync(opt.places, "utf8"));
const plan = JSON.parse(readFileSync(opt.plan, "utf8"));
if (!Array.isArray(places)) fail("places.json must be an array");
if (!plan || !Array.isArray(plan.days)) fail("plan.json must have a days array");

// Light validation so a broken sync can't ship.
const ids = new Set();
const problems = [];
if (plan.trip !== undefined) {
  const t = plan.trip;
  if (!t || typeof t !== "object" || Array.isArray(t)) problems.push("trip must be an object");
  else {
    if (t.id !== undefined && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(String(t.id))) problems.push(`bad trip.id: ${JSON.stringify(t.id)}`);
    if (t.bbox !== undefined && !isBbox(t.bbox)) problems.push("trip.bbox must be [minLat, minLng, maxLat, maxLng]");
    for (const k of ["place", "far_hop", "other_side"]) {
      if (t[k] !== undefined && (typeof t[k] !== "string" || !t[k].trim())) problems.push(`trip.${k} must be text`);
    }
  }
}
const trip = tripSettings(plan.trip);
for (const p of places) {
  if (!p.id || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.id)) problems.push(`bad id: ${JSON.stringify(p.id)}`);
  if (ids.has(p.id)) problems.push(`duplicate id: ${p.id}`);
  ids.add(p.id);
  if (!p.name) problems.push(`${p.id}: no name`);
  if (!p.maps_query) problems.push(`${p.id}: no maps_query`);
  if (!insideBbox(trip.bbox, Number(p.lat), Number(p.lng))) problems.push(`${p.id}: coordinates outside the trip's area`);
}
const refs = [];
for (const d of plan.days) {
  for (const s of d.steps || []) refs.push(...(s.places || []));
  for (const a of d.alts || []) refs.push(...(a.places || []));
}
for (const f of plan.fixed || []) refs.push(...(f.places || []));
for (const r of refs) if (!ids.has(r)) problems.push(`plan refers to missing place: ${r}`);
if (problems.length) {
  console.error(problems.map((p) => `  - ${p}`).join("\n"));
  if (!opt.force) fail(`${problems.length} problem(s); fix them or pass --force`);
}

function optFile(name) {
  const v = opt[name];
  if (v === undefined) return "";
  if (v === true) fail(`--${name} needs a file`);
  return readFileSync(v, "utf8");
}
const knowledge = optFile("knowledge");
const fbPrompt = optFile("fb-prompt");
const fbToolsText = optFile("fb-tools");
let fbTools = [];
if (fbToolsText) {
  try {
    fbTools = JSON.parse(fbToolsText);
  } catch (e) {
    fail(`--fb-tools is not JSON: ${e.message}`);
  }
  const names = Array.isArray(fbTools) ? fbTools.map((t) => t?.type === "function" && t.function?.name) : [];
  if (!names.length || names.some((n) => !n)) fail("--fb-tools must be an array of OpenAI function tools");
}
if (fbPrompt && !fbPrompt.includes("{{knowledge}}")) fail("--fb-prompt has no {{knowledge}} placeholder");
if (fbPrompt && !knowledge) fail("--fb-prompt needs --knowledge too");
if (Boolean(fbPrompt) !== Boolean(fbToolsText)) fail("pass --fb-prompt and --fb-tools together");

const link = readFileSync(opt["link-file"], "utf8").trim();
const m = link.match(/#k=([A-Za-z0-9_-]+)/);
if (!m) fail("no #k= key found in the link file");
const key = Buffer.from(m[1].replace(/-/g, "+").replace(/_/g, "/"), "base64");
if (key.length !== 32) fail("the key must be 32 bytes");

const bundle = {
  v: 1,
  agent_id: String(opt["agent-id"] === true ? "" : opt["agent-id"]),
  tz: plan.tz || "Asia/Hong_Kong",
  places,
  plan,
  ...(plan.trip !== undefined ? { trip: plan.trip } : {}),
  share_url: opt["share-url"] && opt["share-url"] !== true ? String(opt["share-url"]) : "",
  first_message: opt["first-message"] && opt["first-message"] !== true ? String(opt["first-message"]) : "",
  synced_at: plan.synced_at || new Date().toISOString(),
  knowledge,
  fb_prompt: fbPrompt,
  fb_tools: fbTools,
};

const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", key, iv);
const body = Buffer.concat([cipher.update(JSON.stringify(bundle), "utf8"), cipher.final()]);
const tag = cipher.getAuthTag();
const outPath = resolve(opt.out && opt.out !== true ? opt.out : "data.enc");
writeFileSync(outPath, Buffer.concat([iv, body, tag]));
console.log(
  `make-bundle: wrote ${outPath} (trip ${trip.id}, ${places.length} places, ${plan.days.length} days, agent ${bundle.agent_id ? "set" : "empty"}, share link ${bundle.share_url ? "set" : "empty"}, knowledge ${knowledge.length} chars, backup brain ${fbPrompt ? `${fbTools.length} tools` : "off"})`,
);
