// Backup brain: answers typed questions with an open model over an
// OpenAI-style chat completions API when the ElevenLabs companion can't be
// reached (Hong Kong). Off unless switched on in its settings, or used
// automatically when the region check finds the companion blocked and a key
// is saved. The ElevenLabs path never calls this module.
//
// No key ships with the page: each phone pastes its own, kept in
// localStorage. The system prompt and tool list come from the encrypted
// bundle. Pure functions here take fetch and storage as arguments, so the
// Node tests can run them.

export const FB_STORE = "tc.fb";

export const PRESETS = [
  {
    id: "openrouter",
    label: "OpenRouter",
    url: "https://openrouter.ai/api/v1/chat/completions",
    model: "qwen/qwen3.5-397b-a17b",
  },
  { id: "deepseek", label: "DeepSeek", url: "https://api.deepseek.com/chat/completions", model: "deepseek-chat" },
  {
    id: "alibaba",
    label: "Alibaba (Qwen)",
    url: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions",
    model: "qwen-plus",
  },
];

// privacy: on OpenRouter, only providers that don't keep or train on the
// data (the knowledge holds booking references). Switchable on the phone in
// case it filters out every host for the model.
export const DEFAULTS = {
  always: false,
  speak: true,
  privacy: true,
  url: PRESETS[0].url,
  model: PRESETS[0].model,
  key: "",
};

// Single calls took 3.5 to 18.4 s (median 9 s) on the afternoon of 13 Dec,
// and a find_places round trip needs a second call; mobile data in Hong Kong
// adds to that. Generous limits, since this may be the main brain there.
const TIMEOUT_MS = 35000;
const DEADLINE_MS = 70000;
const MAX_REQUESTS = 3;
// Hosts answer 429 ("rate-limited upstream"), 502 or 503 now and then; one
// retry after a short wait usually gets an answer.
const RETRY_STATUSES = new Set([429, 502, 503]);
const RETRY_WAIT_MS = 2000;
const HISTORY_MESSAGES = 6;

export function loadSettings(storage) {
  try {
    const raw = JSON.parse(storage?.getItem(FB_STORE) || "{}");
    return { ...DEFAULTS, ...(raw && typeof raw === "object" ? raw : {}) };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveSettings(storage, settings) {
  try {
    storage?.setItem(FB_STORE, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export function hasKey(settings) {
  return Boolean(String(settings?.key || "").trim());
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function isOpenRouter(url) {
  return /(^|\.)openrouter\.ai$/.test(hostOf(url));
}

function isDashScope(url) {
  return /(^|\.)aliyuncs\.com$/.test(hostOf(url));
}

// Never Claude or Anthropic (the companion must not use them in Hong Kong),
// never a router that could pick a closed model, and never OpenAI or Google,
// which don't serve Hong Kong anyway. Returns a plain problem, or "".
export function settingsProblem(settings) {
  const url = String(settings?.url || "").trim();
  const model = String(settings?.model || "").trim();
  if (!hasKey(settings)) return "No key saved yet. Paste it in Backup brain settings.";
  let parsed = null;
  try {
    parsed = new URL(url);
  } catch {
    return "The address isn't a web address. Pick a service again in Backup brain settings.";
  }
  if (parsed.protocol !== "https:") return "The address must start with https://.";
  const host = parsed.hostname.toLowerCase();
  if (/(^|\.)(anthropic\.com|claude\.ai|claude\.com|openai\.com|googleapis\.com)$/.test(host)) {
    return "That service isn't allowed here. Use OpenRouter, DeepSeek or Alibaba.";
  }
  if (!model) return "No model set. Pick a service again in Backup brain settings.";
  if (/claude|anthropic/i.test(model) || /^(openai|google|x-ai|openrouter)\//i.test(model)) {
    return "That model isn't allowed here. Use an open model such as qwen/qwen3.5-397b-a17b.";
  }
  return "";
}

export function fillPrompt(template, vars) {
  return String(template || "").replace(/\{\{(\w+)\}\}/g, (whole, name) =>
    Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name] ?? "") : whole,
  );
}

// "Tuesday 15 December 2026, 12:30" in the trip's time zone.
export function hkTimeText(date, tz) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.weekday} ${parts.day} ${parts.month} ${parts.year}, ${parts.hour}:${parts.minute}`;
}

export function buildBody(settings, messages, tools, extra = {}) {
  const body = {
    model: String(settings.model).trim(),
    messages,
    temperature: 0.2,
    max_tokens: 300,
    ...extra,
  };
  if (Array.isArray(tools) && tools.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }
  if (isOpenRouter(settings.url)) {
    // No "models" list, so OpenRouter can't fall back to another model.
    body.reasoning = { enabled: false };
    if (settings.privacy !== false) body.provider = { data_collection: "deny" };
  } else if (isDashScope(settings.url)) {
    body.enable_thinking = false;
  }
  return body;
}

export class BrainError extends Error {
  constructor(kind, message, status = 0) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

function errorText(json, raw) {
  const m = json?.error?.message || json?.message || json?.error || raw || "";
  return String(typeof m === "string" ? m : JSON.stringify(m))
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

// One request. Throws BrainError with a plain message a phone can show.
export async function callModel(settings, body, { fetchImpl = fetch, timeoutMs = TIMEOUT_MS } = {}) {
  const problem = settingsProblem(settings);
  if (problem) throw new BrainError("settings", problem);
  const host = hostOf(settings.url);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let res;
  try {
    res = await fetchImpl(String(settings.url).trim(), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${String(settings.key).trim()}` },
      body: JSON.stringify(body),
      signal: ctrl.signal,
      credentials: "omit",
      cache: "no-store",
    });
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === "AbortError") throw new BrainError("timeout", `${host} took too long to answer.`);
    throw new BrainError("network", `Couldn't reach ${host || "the backup brain"} on this connection.`);
  }
  let raw = "";
  try {
    raw = await res.text();
  } catch {
    raw = "";
  } finally {
    clearTimeout(timer);
  }
  let json = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const detail = errorText(json, raw);
    const s = res.status;
    if (s === 401) throw new BrainError("key", `${host} refused the key (401). Check it in Backup brain settings.`, s);
    if (s === 402) throw new BrainError("credit", `The ${host} account is out of credit (402).`, s);
    if (s === 403) throw new BrainError("refused", `${host} said no (403)${detail ? `: ${detail}` : ""}.`, s);
    if (s === 404 || s === 400)
      throw new BrainError("request", `${host} didn't accept the request (${s})${detail ? `: ${detail}` : ""}. Check the model name.`, s);
    if (s === 429) throw new BrainError("busy", `${host} is busy (429). Try again in a moment.`, s);
    throw new BrainError("server", `${host} had a problem (${s})${detail ? `: ${detail}` : ""}.`, s);
  }
  if (json?.error) throw new BrainError("server", `${host}: ${errorText(json, raw)}`);
  const message = json?.choices?.[0]?.message;
  if (!message) throw new BrainError("server", `${host} sent an empty answer.`);
  return { message, model: json.model || body.model, provider: json.provider || "" };
}

// Text that is safe to show and read: no ids in brackets, no markdown.
export function cleanAnswer(text) {
  return String(text ?? "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/[*_#`>]+/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function parseArgs(raw) {
  if (raw && typeof raw === "object") return raw;
  return JSON.parse(String(raw || "{}"));
}

const SHOW_TOOLS = new Set(["show_places", "show_map_search"]);

// One typed question through the tool loop. handlers are the page's client
// tools (find_places, show_places, show_map_search), which render cards
// themselves. Returns { text, model, provider, requests }.
export async function runTurn({
  settings,
  system,
  history = [],
  question,
  tools = [],
  handlers = {},
  fetchImpl = fetch,
  timeoutMs = TIMEOUT_MS,
  deadlineMs = DEADLINE_MS,
  now = () => Date.now(),
  wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const started = now();
  const messages = [{ role: "system", content: system }, ...history.slice(-HISTORY_MESSAGES), { role: "user", content: question }];
  let lastText = "";
  let meta = { model: "", provider: "" };
  for (let request = 1; request <= MAX_REQUESTS; request++) {
    if (deadlineMs - (now() - started) < 2000) break;
    const body = buildBody(settings, messages, tools);
    let reply = null;
    for (let attempt = 0; !reply; attempt++) {
      try {
        reply = await callModel(settings, body, {
          fetchImpl,
          timeoutMs: Math.min(timeoutMs, deadlineMs - (now() - started)),
        });
      } catch (err) {
        const retry =
          attempt === 0 &&
          err instanceof BrainError &&
          RETRY_STATUSES.has(err.status) &&
          deadlineMs - (now() - started) - RETRY_WAIT_MS >= 3000;
        if (!retry) throw err;
        await wait(RETRY_WAIT_MS);
      }
    }
    meta = { model: reply.model, provider: reply.provider };
    const msg = reply.message;
    const text = cleanAnswer(msg.content);
    if (text) lastText = text;
    const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls.filter((c) => c?.function?.name) : [];
    if (!calls.length) return { text: lastText, ...meta, requests: request };

    const results = [];
    for (const call of calls) {
      const name = call.function.name;
      let result;
      try {
        const fn = handlers[name];
        if (typeof fn !== "function") throw new Error(`no tool called ${name}`);
        result = await fn(parseArgs(call.function.arguments));
        result = typeof result === "string" ? result : JSON.stringify(result ?? "done");
      } catch (err) {
        result = `Tool failed: ${err?.message || err}`;
      }
      results.push({ call, result });
    }
    const onlyShow = calls.every((c) => SHOW_TOOLS.has(c.function.name));
    if (onlyShow && text) return { text, ...meta, requests: request };
    if (request === MAX_REQUESTS) break;
    messages.push({ role: "assistant", content: msg.content ?? "", tool_calls: calls });
    for (const { call, result } of results) {
      messages.push({ role: "tool", tool_call_id: call.id || call.function.name, content: result });
    }
  }
  return { text: lastText, ...meta, requests: MAX_REQUESTS };
}

// A tiny request to check address, model and key from the settings panel.
export async function testSettings(settings, { fetchImpl = fetch, now = () => Date.now() } = {}) {
  const t0 = now();
  const reply = await callModel(
    settings,
    buildBody(settings, [{ role: "user", content: "Reply with the single word OK." }], [], { max_tokens: 8 }),
    { fetchImpl, timeoutMs: TIMEOUT_MS },
  );
  return { ok: true, ms: now() - t0, model: reply.model, provider: reply.provider, text: cleanAnswer(reply.message.content) };
}

// ------------------------------------------------------------- reading aloud

let speechUnlocked = false;

// iPhones only speak if the first utterance starts inside a tap, so the
// Send handler calls this before anything async.
export function unlockSpeech() {
  if (speechUnlocked || typeof speechSynthesis === "undefined") return;
  try {
    const u = new SpeechSynthesisUtterance(" ");
    u.volume = 0;
    speechSynthesis.speak(u);
    speechUnlocked = true;
  } catch {
    // no speech on this phone
  }
}

function pickVoice() {
  try {
    const voices = speechSynthesis.getVoices() || [];
    const by = (re) => voices.find((v) => re.test(v.lang));
    return by(/^en[-_]GB/i) || by(/^en[-_]AU/i) || by(/^en/i) || null;
  } catch {
    return null;
  }
}

export function speak(text) {
  if (typeof speechSynthesis === "undefined") return;
  const clean = cleanAnswer(text);
  if (!clean) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(clean);
    const voice = pickVoice();
    if (voice) u.voice = voice;
    u.lang = voice?.lang || "en-GB";
    u.rate = 1;
    speechSynthesis.speak(u);
  } catch {
    // ignore
  }
}

export function stopSpeaking() {
  try {
    if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  } catch {
    // ignore
  }
}
