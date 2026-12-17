// node --test tests/fallback.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  settingsProblem,
  buildBody,
  runTurn,
  callModel,
  cleanAnswer,
  fillPrompt,
  hkTimeText,
  DEFAULTS,
  loadSettings,
} from "../src/fallback.js";

const ok = { ...DEFAULTS, key: "sk-test" };
const reply = (message, extra = {}) => ({
  ok: true,
  status: 200,
  text: async () => JSON.stringify({ model: "qwen/qwen3.5-397b-a17b", provider: "DeepInfra", choices: [{ message }], ...extra }),
});
const status = (code, body = { error: { message: "nope" } }) => ({ ok: false, status: code, text: async () => JSON.stringify(body) });

test("guards: no key, bad address, closed or Claude models", () => {
  assert.match(settingsProblem({ ...DEFAULTS }), /No key/);
  assert.equal(settingsProblem(ok), "");
  assert.match(settingsProblem({ ...ok, url: "http://openrouter.ai/x" }), /https/);
  assert.match(settingsProblem({ ...ok, url: "nonsense" }), /web address/);
  assert.match(settingsProblem({ ...ok, url: "https://api.anthropic.com/v1/messages" }), /isn't allowed/);
  assert.match(settingsProblem({ ...ok, model: "anthropic/claude-sonnet-5" }), /isn't allowed/);
  assert.match(settingsProblem({ ...ok, model: "openrouter/auto" }), /isn't allowed/);
  assert.match(settingsProblem({ ...ok, model: "openai/gpt-6" }), /isn't allowed/);
  assert.equal(settingsProblem({ ...ok, model: "deepseek-chat", url: "https://api.deepseek.com/chat/completions" }), "");
});

test("settings load with defaults when storage is empty or broken", () => {
  const store = { getItem: () => "{broken" };
  assert.deepEqual(loadSettings(store), DEFAULTS);
  assert.equal(loadSettings({ getItem: () => JSON.stringify({ key: "k" }) }).key, "k");
});

test("request body: OpenRouter gets reasoning off and the privacy filter, no model list", () => {
  const b = buildBody(ok, [{ role: "user", content: "hi" }], [{ type: "function", function: { name: "x" } }]);
  assert.deepEqual(b.reasoning, { enabled: false });
  assert.deepEqual(b.provider, { data_collection: "deny" });
  assert.equal(b.models, undefined);
  assert.equal(b.tool_choice, "auto");
  assert.equal(b.max_tokens, 300);
  assert.equal(buildBody({ ...ok, privacy: false }, [], []).provider, undefined);
  const d = buildBody({ ...ok, url: "https://api.deepseek.com/chat/completions", model: "deepseek-chat" }, [], []);
  assert.equal(d.reasoning, undefined);
  assert.equal(d.tools, undefined);
  const a = buildBody({ ...ok, url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions" }, [], []);
  assert.equal(a.enable_thinking, false);
});

test("plain answer: one request, text cleaned", async () => {
  let calls = 0;
  const out = await runTurn({
    settings: ok,
    system: "s",
    question: "q",
    fetchImpl: async () => (calls++, reply({ content: "Go to Kam's [kams-roast-goose] first." })),
  });
  assert.equal(calls, 1);
  assert.equal(out.text, "Go to Kam's first.");
  assert.equal(out.provider, "DeepInfra");
});

test("show_places with text: cards run, no second request", async () => {
  let calls = 0;
  const shown = [];
  const out = await runTurn({
    settings: ok,
    system: "s",
    question: "q",
    handlers: { show_places: async (a) => (shown.push(a.ids), "shown: Kam's") },
    fetchImpl: async () => (
      calls++,
      reply({ content: "Kam's is closer.", tool_calls: [{ id: "c1", type: "function", function: { name: "show_places", arguments: '{"ids":"kams-roast-goose"}' } }] })
    ),
  });
  assert.equal(calls, 1);
  assert.deepEqual(shown, ["kams-roast-goose"]);
  assert.equal(out.text, "Kam's is closer.");
});

test("find_places: second request carries the tool result", async () => {
  const bodies = [];
  const out = await runTurn({
    settings: ok,
    system: "s",
    history: [{ role: "user", content: "earlier" }, { role: "assistant", content: "answer" }],
    question: "what's near?",
    handlers: { find_places: async (a) => JSON.stringify({ from: a.near, places: [{ id: "a", walk_minutes: 4 }] }) },
    fetchImpl: async (url, init) => {
      bodies.push(JSON.parse(init.body));
      return bodies.length === 1
        ? reply({ content: null, tool_calls: [{ id: "f1", type: "function", function: { name: "find_places", arguments: '{"near":"me"}' } }] })
        : reply({ content: "A is four minutes away." });
    },
  });
  assert.equal(bodies.length, 2);
  const second = bodies[1].messages;
  assert.equal(second[0].role, "system");
  assert.equal(second[1].content, "earlier");
  const tool = second.find((m) => m.role === "tool");
  assert.equal(tool.tool_call_id, "f1");
  assert.match(tool.content, /walk_minutes/);
  assert.equal(out.text, "A is four minutes away.");
});

test("bad tool arguments count as a failed tool, not a crash", async () => {
  const bodies = [];
  await runTurn({
    settings: ok,
    system: "s",
    question: "q",
    handlers: { find_places: async () => "never" },
    fetchImpl: async (url, init) => {
      bodies.push(JSON.parse(init.body));
      return bodies.length === 1
        ? reply({ content: "", tool_calls: [{ id: "f1", type: "function", function: { name: "find_places", arguments: "{not json" } }] })
        : reply({ content: "Sorry, try again." });
    },
  });
  assert.match(bodies[1].messages.find((m) => m.role === "tool").content, /Tool failed/);
});

test("errors are plain and fast", async () => {
  const run = (f) => callModel(ok, buildBody(ok, [], []), { fetchImpl: f, timeoutMs: 300 });
  await assert.rejects(run(async () => status(401)), /refused the key \(401\)/);
  await assert.rejects(run(async () => status(402)), /out of credit/);
  await assert.rejects(run(async () => status(404, { error: { message: "No endpoints found matching your data policy" } })), /didn't accept.*No endpoints found/);
  await assert.rejects(run(async () => status(429)), /busy/);
  await assert.rejects(run(async () => status(503, "oops")), /had a problem \(503\)/);
  await assert.rejects(run(async () => { throw new TypeError("Failed to fetch"); }), /Couldn't reach openrouter\.ai/);
  await assert.rejects(
    run((url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" }))))),
    /took too long/,
  );
  await assert.rejects(callModel({ ...DEFAULTS }, {}, { fetchImpl: async () => reply({ content: "x" }) }), /No key/);
});

test("prompt placeholders fill once, and Hong Kong time reads naturally", () => {
  assert.equal(fillPrompt("a {{here}} b {{knowledge}} {{missing}}", { here: "near X", knowledge: "{{here}}" }), "a near X b {{here}} {{missing}}");
  assert.equal(hkTimeText(new Date("2026-12-15T04:30:00Z"), "Asia/Hong_Kong"), "Tuesday 15 December 2026, 12:30");
  assert.equal(cleanAnswer("<think>x</think> **Yes** [id] go"), "Yes go");
});

test("{{hk_time}} is the trip's own clock and names no place", () => {
  const text = hkTimeText(new Date("2001-01-05T23:30:00Z"), "Australia/Sydney");
  assert.equal(text, "Saturday 6 January 2001, 10:30");
  assert.doesNotMatch(text + hkTimeText(new Date("2001-01-05T23:30:00Z"), "Asia/Hong_Kong"), /Hong Kong|Sydney/);
});

test("after a find_places round trip only the last round's text is shown", async () => {
  let n = 0;
  const out = await runTurn({
    settings: ok,
    system: "s",
    question: "anything near?",
    handlers: { find_places: async () => "[]", show_places: async () => "shown" },
    fetchImpl: async () => {
      n++;
      return n === 1
        ? reply({ content: "Let me check what's near you.", tool_calls: [{ id: "f1", type: "function", function: { name: "find_places", arguments: '{"near":"me"}' } }] })
        : reply({ content: "Sing Heung Yuen is three minutes away.", tool_calls: [{ id: "s1", type: "function", function: { name: "show_places", arguments: '{"ids":"sing-heung-yuen"}' } }] });
    },
  });
  assert.equal(n, 2);
  assert.equal(out.text, "Sing Heung Yuen is three minutes away.");
});

test("a slow first reply still gets its second round inside the deadline", async () => {
  let clock = 0;
  let n = 0;
  const out = await runTurn({
    settings: ok,
    system: "s",
    question: "near?",
    now: () => clock,
    handlers: { find_places: async () => "[]" },
    fetchImpl: async () => {
      n++;
      clock += 15000;
      return n === 1
        ? reply({ content: "", tool_calls: [{ id: "f1", type: "function", function: { name: "find_places", arguments: '{"near":"me"}' } }] })
        : reply({ content: "Done." });
    },
  });
  assert.equal(n, 2);
  assert.equal(out.text, "Done.");
});

test("one retry after a 429, 502 or 503, never after a 401", async () => {
  for (const code of [429, 502, 503]) {
    let n = 0;
    let waited = 0;
    const out = await runTurn({
      settings: ok,
      system: "s",
      question: "q",
      wait: async (ms) => { waited += ms; },
      fetchImpl: async () => (++n === 1 ? status(code) : reply({ content: "Answer." })),
    });
    assert.equal(n, 2, `status ${code}`);
    assert.equal(waited, 2000);
    assert.equal(out.text, "Answer.");
  }
  let n = 0;
  await assert.rejects(
    runTurn({ settings: ok, system: "s", question: "q", wait: async () => {}, fetchImpl: async () => (n++, status(429)) }),
    /busy \(429\)/,
  );
  assert.equal(n, 2, "only one retry");
  n = 0;
  await assert.rejects(
    runTurn({ settings: ok, system: "s", question: "q", wait: async () => {}, fetchImpl: async () => (n++, status(401)) }),
    /refused the key/,
  );
  assert.equal(n, 1, "no retry on 401");
});

test("no retry when the question's time is nearly up", async () => {
  let clock = 0;
  let n = 0;
  await assert.rejects(
    runTurn({
      settings: ok,
      system: "s",
      question: "q",
      deadlineMs: 40000,
      now: () => clock,
      wait: async (ms) => { clock += ms; },
      fetchImpl: async () => { n++; clock += 36000; return status(503); },
    }),
    /had a problem \(503\)/,
  );
  assert.equal(n, 1);
});
