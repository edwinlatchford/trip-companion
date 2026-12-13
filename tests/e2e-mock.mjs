// Full client-tool round trip through the real SDK against a local mock agent.
// node tests/e2e-mock.mjs <link-file> <bundle-with-agent-id.enc> <screens-dir>
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
import { serve } from "./serve.mjs";
import { startMock } from "./mock-agent.mjs";

const [linkFile, fakeBundle, screens = "tests/out"] = process.argv.slice(2);
const key = readFileSync(linkFile, "utf8").match(/#k=([A-Za-z0-9_-]+)/)[1];
const events = [];
const mock = startMock(8125, events);
const server = await serve(8126);
const browser = await chromium.launch({
  executablePath: "/usr/bin/google-chrome",
  headless: true,
  args: ["--no-sandbox", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  permissions: ["microphone", "geolocation"],
  geolocation: { latitude: 22.284, longitude: 114.1503 },
});
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.route("**/data.enc", (route) => route.fulfill({ body: readFileSync(fakeBundle), contentType: "application/octet-stream" }));
const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
};

await page.goto(`http://localhost:8126/?debug=1&origin=ws://localhost:8125#k=${key}`);
await page.waitForFunction(() => window.__companion && window.__companion.bundle);

// Typed question: text-only session, greeting hidden, two tools, reply.
await page.fill("#text", "Any shops near me?");
await page.click("#ask button");
await page.waitForFunction(() => [...document.querySelectorAll(".msg.agent p")].some((p) => p.textContent.startsWith("PMQ is the closest")), null, { timeout: 15000 }).catch(() => {});
const init = events.find((e) => e.type === "conversation_initiation_client_data");
check("text session asks for text_only", init?.conversation_config_override?.conversation?.text_only === true, JSON.stringify(init?.conversation_config_override?.conversation));
check("dynamic variables sent", init?.dynamic_variables && "here" in init.dynamic_variables && "recap" in init.dynamic_variables, JSON.stringify(init?.dynamic_variables));
check("updates sent as none when empty", init?.dynamic_variables?.updates === "none", init?.dynamic_variables?.updates);
check("no updates line when there are none", !events.some((e) => e.type === "contextual_update"));
check("typed text sent", events.some((e) => e.type === "user_message" && e.text === "Any shops near me?"));
const r1 = events.find((e) => e.type === "client_tool_result" && e.tool_call_id === "call_1");
check("find_places answered", r1 && !r1.is_error && JSON.parse(r1.result).places[0].id === "pmq", r1?.result?.slice(0, 140));
const r2 = events.find((e) => e.type === "client_tool_result" && e.tool_call_id === "call_2");
check("show_places answered", r2?.result === "shown: PMQ, Temple Street Night Market", r2?.result);
const agentMsgs = await page.$$eval(".msg.agent p", (p) => p.map((x) => x.textContent));
check("greeting hidden in text mode, reply shown", agentMsgs.length === 1 && agentMsgs[0].startsWith("PMQ is the closest"), agentMsgs.join(" | "));
const cards = await page.$$eval("#log .cards .card h3", (h) => h.map((x) => x.textContent));
check("cards from the tool call", cards.join(",") === "PMQ,Temple Street Night Market", cards.join(","));
const userMsgs = await page.$$eval(".msg.user p", (p) => p.map((x) => x.textContent));
check("typed question shown once", userMsgs.filter((t) => t === "Any shops near me?").length === 1);
await page.screenshot({ path: `${screens}/10-mock-text.png` });

// My updates, typed on the phone, go with the next session.
await page.click("#up-open");
await page.fill("#up-panel textarea", "Avoca booked Wed 21:00");
await page.click("#up-panel button:has-text('Save')");

// Voice: WebRTC can't reach the mock, so this also proves the WebSocket fallback.
const before = events.length;
await page.click("#talk");
await page.waitForFunction(() => document.querySelector("#talk").textContent === "End", null, { timeout: 30000 }).catch(() => {});
const label = await page.textContent("#talk");
check("voice session live via fallback", label === "End", `${label} / ${await page.textContent("#status")}`);
await page.waitForFunction(() => document.querySelectorAll("#log .cards").length >= 2, null, { timeout: 15000 }).catch(() => {});
const voiceInit = events.slice(before).find((e) => e.type === "conversation_initiation_client_data");
check("voice session is not text-only", voiceInit && voiceInit.conversation_config_override?.conversation?.text_only !== true);
check("updates carried into the new session", voiceInit?.dynamic_variables?.updates === "Avoca booked Wed 21:00", voiceInit?.dynamic_variables?.updates);
const voiceInitAt = events.indexOf(voiceInit);
const startLine = events.slice(voiceInitAt).find((e) => e.type === "contextual_update");
check("voice session gets the updates line on connect", startLine?.text === "The travellers just changed their own updates, which are newer than the guide. Now: Avoca booked Wed 21:00", startLine?.text);
check("recap carried into the new session", voiceInit && voiceInit.dynamic_variables.recap.includes("Any shops near me"), voiceInit?.dynamic_variables?.recap);
check("microphone audio reached the agent", events.slice(before).some((e) => e.type === "audio"));
const userVoice = await page.$$eval(".msg.user p", (p) => p.map((x) => x.textContent));
check("voice transcript shown", userVoice.length === 2, userVoice.join(" | "));
const muteEnabled = await page.isEnabled("#mute");
await page.click("#mute");
const muteLabel = await page.textContent("#mute");
check("mute toggles", muteEnabled && muteLabel === "Unmute", muteLabel);
await page.screenshot({ path: `${screens}/11-mock-voice.png` });
await page.click("#up-open");
await page.fill("#up-panel textarea", "Avoca booked Wed 21:00. Chairman: no table.");
await page.click("#up-panel button:has-text('Save')");
await page.waitForTimeout(400);
const ctxUpdate = events.slice(before).find((e) => e.type === "contextual_update" && /Chairman: no table/.test(e.text || ""));
check("a live session hears changed updates", Boolean(ctxUpdate), ctxUpdate?.text);
await page.click("#talk");
await page.waitForTimeout(500);
check("end returns to Talk", (await page.textContent("#talk")) === "Talk" && !(await page.isEnabled("#mute")));

// A new typed conversation: the updates line goes before the question.
const beforeTyped = events.length;
await page.fill("#text", "Where to tonight?");
await page.click("#ask button");
await page.waitForTimeout(2500);
const typed = events.slice(beforeTyped);
const iLine = typed.findIndex((e) => e.type === "contextual_update" && /Chairman: no table/.test(e.text || ""));
const iAsk = typed.findIndex((e) => e.type === "user_message" && e.text === "Where to tonight?");
check("typed session sends the updates line before the question", iLine >= 0 && iAsk > iLine, `line ${iLine}, question ${iAsk}`);
check("no page errors", errors.length === 0, errors.join(" | ").slice(0, 300));

await browser.close();
server.close();
mock.close();
const failed = results.filter((r) => !r).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
