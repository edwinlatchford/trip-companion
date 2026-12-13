import { Conversation } from "@elevenlabs/client";
import {
  findPlaces,
  showPlaces,
  matchPlace,
  nearestPlace,
  walkMinutes,
  describeDistance,
  FAR_METERS,
  LONG_WALK_MINUTES,
  haversineMeters,
  recapFrom,
} from "./catalog.js";
import { takeKey, loadBundle } from "./crypto.js";

// ---------------------------------------------------------------- state

const LOG_STORE = "tc.log";
const VIEW_STORE = "tc.view";
const LOG_CAP = 80;
const VOICE_IDLE_MS = 45000;
const TEXT_IDLE_MS = 90000;
const FIX_MAX_AGE_MS = 120000;

const QUERY = new URLSearchParams(window.location.search);
const DEBUG = QUERY.has("debug");
// Local test harness only: lets a mock agent on localhost stand in.
const DEBUG_ORIGIN =
  DEBUG && /^ws:\/\/(localhost|127\.0\.0\.1):\d+$/.test(QUERY.get("origin") || "") ? QUERY.get("origin") : null;

let bundle = null;
let places = [];
let placeById = new Map();
let tz = "Asia/Hong_Kong";

let log = loadLog();
let conv = null;
let convKind = null; // "voice" | "text"
let convToken = 0;
let starting = false;
let muted = false;
let mode = "listening";
let lastActivity = 0;
let idleTimer = null;
let connectedAt = 0;
let lastTypedText = "";
let lastTypedAt = 0;
let lastFix = null; // { lat, lng, acc, t }
let fixPromise = null;
let currentView = "talk";
let planDay = null;
let clearArmed = false;
let geoGranted = false;

const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs = {}, ...kids) => {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === "class") node.className = v;
    else if (k === "text") node.textContent = v;
    else if (k.startsWith("on") && typeof v === "function") node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? "" : String(v));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
};

// ---------------------------------------------------------------- labels

const STATUS_LABEL = { plan: "In the plan", swap: "Swap", option: "Option" };
const TAG_LABEL = {
  michelin: "Michelin",
  bourdain: "Bourdain",
  cash_only: "Cash only",
  rain_ok: "Rain OK",
  view: "View",
  book_ahead: "Book ahead",
  booked: "Booked",
};
const KIND_LABEL = {
  eat: "Eat",
  cafe: "Cafés and sweets",
  drink: "Drinks",
  sight: "Sights",
  museum: "Museums",
  shop: "Shops and markets",
  transport: "Getting around",
  hotel: "Hotel",
};
const KIND_ORDER = ["eat", "cafe", "drink", "sight", "museum", "shop", "transport", "hotel"];
const KIND_ONE = {
  eat: "Food",
  cafe: "Café",
  drink: "Drinks",
  sight: "Sight",
  museum: "Museum",
  shop: "Shop",
  transport: "Transport",
  hotel: "Hotel",
};

function tagLabel(tag) {
  if (TAG_LABEL[tag]) return TAG_LABEL[tag];
  const t = String(tag).replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

function kindLabel(kind) {
  if (KIND_LABEL[kind]) return KIND_LABEL[kind];
  const t = String(kind || "Other").replace(/_/g, " ");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// ---------------------------------------------------------------- time

function fmt(opts) {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: tz, ...opts });
  } catch {
    return new Intl.DateTimeFormat("en-GB", opts);
  }
}

function localDateKey(d = new Date()) {
  const parts = fmt({ year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function tickClock() {
  const now = new Date();
  $("#time").textContent = fmt({ hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  $("#date").textContent = fmt({ weekday: "short", day: "numeric", month: "short" }).format(now);
  updateNext(now);
}

// "Next: 15:45 Peak Tram" from today's plan, in the trip's time zone.
function updateNext(now = new Date()) {
  const node = $("#next");
  if (!node) return;
  const days = bundle?.plan?.days || [];
  const today = days.find((d) => d.date === localDateKey(now));
  if (!today) {
    node.textContent = "";
    return;
  }
  const hhmm = fmt({ hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
  const upcoming = (today.steps || []).find((st) => /^\d{1,2}:\d{2}$/.test(st.time || "") && st.time.padStart(5, "0") >= hhmm);
  node.textContent = upcoming ? `Next: ${upcoming.time} ${upcoming.title || ""}`.trim() : "";
}

// ---------------------------------------------------------------- location

function fixIsFresh() {
  return lastFix && Date.now() - lastFix.t < FIX_MAX_AGE_MS;
}

function getPosition() {
  if (fixIsFresh()) return Promise.resolve({ lat: lastFix.lat, lng: lastFix.lng });
  if (!("geolocation" in navigator)) return Promise.reject(new Error("no geolocation"));
  if (fixPromise) return fixPromise;
  fixPromise = new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        lastFix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          acc: pos.coords.accuracy,
          t: Date.now(),
        };
        updateNear();
        resolve({ lat: lastFix.lat, lng: lastFix.lng });
      },
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 8000, maximumAge: FIX_MAX_AGE_MS },
    );
  }).finally(() => {
    fixPromise = null;
  });
  return fixPromise;
}

function nearInfo() {
  if (!fixIsFresh() || !places.length) return null;
  const { place, meters } = nearestPlace(places, lastFix);
  if (!place || !Number.isFinite(meters)) return null;
  return { place, meters, minutes: walkMinutes(meters) };
}

function updateNear() {
  const info = nearInfo();
  const node = $("#near");
  if (info && info.meters < 2500) {
    node.textContent = `Near ${info.place.name}`;
    node.hidden = false;
  } else {
    node.hidden = true;
  }
}

async function hereText(waitMs) {
  try {
    await Promise.race([
      getPosition(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), waitMs)),
    ]);
  } catch {
    // no fix in time
  }
  const info = nearInfo();
  if (!info) return "unknown";
  if (info.meters > FAR_METERS) return "not in Hong Kong right now";
  const area = info.place.area ? ` in ${info.place.area}` : "";
  return `${describeDistance(info.meters)} from ${info.place.name}${area}`;
}

// ---------------------------------------------------------------- maps links

function mapsSearchUrl(query) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function directionsUrl(place) {
  let travelmode = "transit";
  if (fixIsFresh() && Number.isFinite(Number(place.lat))) {
    const meters = haversineMeters(lastFix, { lat: Number(place.lat), lng: Number(place.lng) });
    const np = nearestPlace(places, lastFix);
    const sameSide = !np.place || !place.side || np.place.side === place.side;
    if (np.meters <= FAR_METERS && sameSide && walkMinutes(meters) <= 15) travelmode = "walking";
  }
  const dest = place.maps_query || place.name;
  return `https://www.google.com/maps/dir/?api=1&travelmode=${travelmode}&destination=${encodeURIComponent(dest)}`;
}

// ---------------------------------------------------------------- cards

function card(place, opts = {}) {
  const meta = [];
  if (place.area) meta.push(place.area);
  if (STATUS_LABEL[place.status] && !opts.inPlan) meta.push(STATUS_LABEL[place.status]);
  if (place.slot && !opts.inPlan) meta.push(place.slot);
  if (fixIsFresh() && Number.isFinite(Number(place.lat))) {
    const np = nearestPlace(places, lastFix);
    if (np.place && np.meters <= FAR_METERS) {
      const sameSide = !place.side || np.place.side === place.side;
      const m = haversineMeters(lastFix, { lat: Number(place.lat), lng: Number(place.lng) });
      meta.push(sameSide ? describeDistance(m).replace("about ", "") + (walkMinutes(m) > LONG_WALK_MINUTES ? " away" : "") : "Other side of the harbour");
    }
  }
  const facts = [place.hours, place.rating ? `Rated ${place.rating}` : ""].filter(Boolean);
  const tags = Array.isArray(place.tags) ? place.tags : [];
  return el(
    "article",
    { class: `card${opts.compact ? " compact" : ""}`, "data-id": place.id },
    el("div", { class: "card-head" }, el("h3", { text: place.name }), el("span", { class: "kind", text: KIND_ONE[place.kind] || kindLabel(place.kind) })),
    meta.length ? el("p", { class: "meta", text: meta.join(" · ") }) : null,
    place.line ? el("p", { class: "line", text: place.line }) : null,
    tags.length ? el("p", { class: "chips" }, tags.map((t) => el("span", { class: `chip chip-${t}`, text: tagLabel(t) }))) : null,
    facts.length ? el("p", { class: "facts", text: facts.join(" · ") }) : null,
    el(
      "div",
      { class: "actions" },
      el("a", { class: "btn", href: mapsSearchUrl(place.maps_query || place.name), target: "_blank", rel: "noopener" }, "Open in Maps"),
      el("a", { class: "btn", href: directionsUrl(place), target: "_blank", rel: "noopener" }, "Directions"),
    ),
  );
}

function searchCard(query) {
  return el(
    "article",
    { class: "card search" },
    el("div", { class: "card-head" }, el("h3", { text: query }), el("span", { class: "kind", text: "Maps search" })),
    el("p", { class: "line", text: "Not in your guide. Search nearby in Maps." }),
    el(
      "div",
      { class: "actions" },
      el("a", { class: "btn", href: mapsSearchUrl(query), target: "_blank", rel: "noopener" }, "Search in Maps"),
    ),
  );
}

// ---------------------------------------------------------------- log

function loadLog() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LOG_STORE) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLog() {
  if (log.length > LOG_CAP) log = log.slice(-LOG_CAP);
  try {
    localStorage.setItem(LOG_STORE, JSON.stringify(log));
  } catch {
    // ignore
  }
}

function renderEntry(entry) {
  if (entry.type === "msg") {
    return el("div", { class: `msg ${entry.role}` }, el("p", { text: entry.text }));
  }
  if (entry.type === "cards") {
    const found = (entry.ids || []).map((id) => placeById.get(id)).filter(Boolean);
    if (!found.length) return null;
    return el(
      "div",
      { class: "cards" },
      entry.headline ? el("p", { class: "headline", text: entry.headline }) : null,
      found.map((p) => card(p)),
    );
  }
  if (entry.type === "search") {
    return el("div", { class: "cards" }, searchCard(entry.query));
  }
  if (entry.type === "sys") {
    return el("p", { class: "sys", text: entry.text });
  }
  return null;
}

function nearBottom() {
  const scroller = $("#view-talk");
  return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160;
}

function scrollToEnd() {
  const scroller = $("#view-talk");
  scroller.scrollTop = scroller.scrollHeight;
}

function renderLog() {
  const box = $("#log");
  box.replaceChildren();
  if (!log.length) {
    box.append(
      el(
        "div",
        { class: "empty" },
        el("p", { text: "Tap Talk and ask out loud, or type below." }),
        el("p", { class: "hint", text: "Try: What's next? Which is closer? Is there somewhere for coffee near here?" }),
      ),
    );
    return;
  }
  for (const entry of log) {
    const node = renderEntry(entry);
    if (node) box.append(node);
  }
  scrollToEnd();
}

function addEntry(entry) {
  const stick = nearBottom();
  entry.t = Date.now();
  log.push(entry);
  saveLog();
  const box = $("#log");
  box.querySelector(".empty")?.remove();
  const node = renderEntry(entry);
  if (node) box.append(node);
  if (stick || entry.role === "user") scrollToEnd();
  if (currentView !== "talk" && entry.type !== "sys") $("#tab-talk").classList.add("dot");
}

function addMessage(role, text) {
  const clean = String(text ?? "").trim();
  if (!clean) return;
  addEntry({ type: "msg", role, text: clean });
}

// ---------------------------------------------------------------- status

function setStatus(text, tone = "") {
  const node = $("#status");
  node.textContent = text || "";
  node.className = `status ${tone}`.trim();
}

function live() {
  return Boolean(conv && conv.isOpen && conv.isOpen());
}

function updateButtons() {
  const talk = $("#talk");
  const mute = $("#mute");
  const voiceLive = live() && convKind === "voice";
  talk.disabled = starting;
  talk.classList.toggle("live", voiceLive);
  talk.textContent = starting ? "Connecting…" : voiceLive ? "End" : "Talk";
  talk.setAttribute("aria-label", voiceLive ? "End the conversation" : "Start talking");
  mute.disabled = !voiceLive;
  mute.setAttribute("aria-pressed", muted && voiceLive ? "true" : "false");
  mute.textContent = muted && voiceLive ? "Unmute" : "Mute";
  document.body.classList.toggle("is-live", voiceLive);
}

// ---------------------------------------------------------------- tools

const clientTools = {
  find_places: async (params) => {
    bump();
    const result = await findPlaces(places, params || {}, () => getPosition());
    updateNear();
    return result;
  },
  show_places: async (params) => {
    bump();
    const { found, text } = showPlaces(places, params?.ids ?? "");
    if (found.length) {
      addEntry({ type: "cards", ids: found.map((p) => p.id), headline: String(params?.headline || "").trim() });
    }
    return text;
  },
  show_map_search: async (params) => {
    bump();
    const query = String(params?.query || "").trim();
    if (!query) return "No search phrase given.";
    addEntry({ type: "search", query });
    return "shown";
  },
};

// ---------------------------------------------------------------- session

function bump() {
  lastActivity = Date.now();
}

function startIdleWatch() {
  stopIdleWatch();
  bump();
  idleTimer = setInterval(() => {
    if (!live()) return;
    if (mode === "speaking") {
      bump();
      return;
    }
    const limit = convKind === "text" ? TEXT_IDLE_MS : VOICE_IDLE_MS;
    if (Date.now() - lastActivity > limit) {
      endSession("idle");
    }
  }, 3000);
}

function stopIdleWatch() {
  if (idleTimer) clearInterval(idleTimer);
  idleTimer = null;
}

function isMicError(err) {
  const name = err?.name || "";
  const msg = String(err?.message || err || "");
  return (
    name === "NotAllowedError" ||
    name === "SecurityError" ||
    name === "NotFoundError" ||
    /permission|not allowed|denied|microphone|audio input/i.test(msg)
  );
}

function looksLikeGreeting(text) {
  const first = String(bundle?.first_message || "").trim().toLowerCase();
  const t = String(text || "").trim().toLowerCase();
  if (first && t === first) return true;
  return /^(hi|hello|hey)\b.{0,40}\?$/.test(t);
}

function sessionOptions(kind, token, here, skipLastUser = false) {
  let history = log.filter((e) => e.type === "msg");
  if (skipLastUser && history.length && history[history.length - 1].role === "user") history = history.slice(0, -1);
  return {
    agentId: bundle.agent_id,
    ...(DEBUG_ORIGIN ? { origin: DEBUG_ORIGIN } : {}),
    dynamicVariables: { here: here || "unknown", recap: recapFrom(history) },
    libsampleratePath: "vendor/libsamplerate.worklet.js",
    clientTools,
    onConnect: () => {
      if (token !== convToken) return;
      connectedAt = Date.now();
      bump();
    },
    onMessage: ({ message, role, source }) => {
      if (token !== convToken) return;
      bump();
      const who = role || (source === "ai" ? "agent" : "user");
      if (who === "user") {
        // Typed questions are already on screen; skip a server echo of them.
        if (kind === "text" && message && message.trim() === lastTypedText && Date.now() - lastTypedAt < 20000) return;
        addMessage("user", message);
      } else {
        if (kind === "text" && Date.now() - connectedAt < 2500 && looksLikeGreeting(message)) return;
        addMessage("agent", message);
      }
    },
    onModeChange: ({ mode: m }) => {
      if (token !== convToken) return;
      mode = m;
      bump();
      if (convKind === "voice") setStatus(m === "speaking" ? "Speaking" : muted ? "Muted" : "Listening", "ok");
    },
    onVadScore: ({ vadScore }) => {
      if (token !== convToken) return;
      if (vadScore > 0.6) bump();
    },
    onStatusChange: ({ status }) => {
      if (token !== convToken) return;
      if (status === "connected" && kind === "voice") setStatus(muted ? "Muted" : "Listening", "ok");
      if (status === "connected" && kind === "text") setStatus("Connected. Type away.", "ok");
      updateButtons();
    },
    onError: (message) => {
      if (token !== convToken) return;
      if (DEBUG) console.warn("[companion] error", message);
    },
    onDisconnect: (details) => {
      if (token !== convToken) return;
      const wasKind = convKind;
      conv = null;
      convKind = null;
      muted = false;
      mode = "listening";
      stopIdleWatch();
      updateButtons();
      if (details?.reason === "error") {
        setStatus("The line dropped. Tap Talk to carry on, or type below.", "warn");
      } else if (details?.reason === "agent") {
        setStatus(wasKind === "voice" ? "Conversation ended. Tap Talk to carry on." : "", "");
      }
    },
  };
}

// Resolves like the promise, or rejects after ms. A session that connects
// after the deadline is closed straight away.
function withTimeout(promise, ms) {
  let timedOut = false;
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      reject(new Error("timed out"));
    }, ms);
  });
  promise.then(
    (session) => {
      if (timedOut) session?.endSession?.().catch(() => {});
    },
    () => {},
  );
  return Promise.race([promise, guard]).finally(() => clearTimeout(timer));
}

async function startVoice() {
  if (starting) return;
  if (!bundle?.agent_id) {
    setStatus("Voice isn't set up yet. The plan and places still work.", "warn");
    return;
  }
  if (!window.isSecureContext) {
    setStatus("Open the page over https to talk.", "warn");
    return;
  }
  if (conv) await endSession("switch");
  starting = true;
  muted = false;
  updateButtons();
  setStatus("Connecting…");
  switchView("talk");
  // Keep the tap and the session start close together (iOS audio), so only
  // wait briefly for a location when permission is already granted.
  const hadFix = fixIsFresh();
  const here = await hereText(hadFix ? 0 : geoGranted ? 1200 : 0);
  let session = null;
  let lastErr = null;
  let token = 0;
  for (const connectionType of ["webrtc", "websocket"]) {
    token = ++convToken;
    if (connectionType === "websocket") setStatus("Still connecting…");
    try {
      session = await withTimeout(
        Conversation.startSession({ ...sessionOptions("voice", token, here), connectionType }),
        connectionType === "webrtc" ? 12000 : 15000,
      );
      break;
    } catch (err) {
      session = null;
      lastErr = err;
      if (DEBUG) console.warn(`[companion] ${connectionType} failed`, err);
      if (isMicError(err)) break;
    }
  }
  starting = false;
  if (!session) {
    updateButtons();
    setStatus(
      isMicError(lastErr)
        ? "Microphone blocked. Allow it for this site in your browser settings, or type below."
        : "Couldn't connect. Check your mobile data and try again, or type below.",
      "warn",
    );
    return;
  }
  if (token !== convToken) {
    session.endSession().catch(() => {});
    return;
  }
  conv = session;
  convKind = "voice";
  mode = "listening";
  startIdleWatch();
  updateButtons();
  setStatus("Listening", "ok");
  if (here === "unknown") tellWhereWhenKnown(token);
}

// If the session started before a location fix, tell the agent once one
// arrives, without interrupting.
function tellWhereWhenKnown(token) {
  getPosition()
    .then(() => {
      if (token !== convToken || !live()) return;
      const info = nearInfo();
      if (!info || info.meters > FAR_METERS) return;
      const area = info.place.area ? ` in ${info.place.area}` : "";
      conv.sendContextualUpdate(`Where they are now: ${describeDistance(info.meters)} from ${info.place.name}${area}.`);
    })
    .catch(() => {});
}

async function startText(firstText) {
  if (!bundle?.agent_id) {
    setStatus("The assistant isn't set up yet. The plan and places still work.", "warn");
    return false;
  }
  starting = true;
  updateButtons();
  setStatus("Connecting…");
  const token = ++convToken;
  try {
    const session = await Conversation.startSession({
      ...sessionOptions("text", token, await hereText(1500), true),
      textOnly: true,
    });
    starting = false;
    if (token !== convToken) {
      session.endSession().catch(() => {});
      return false;
    }
    conv = session;
    convKind = "text";
    startIdleWatch();
    updateButtons();
    setStatus("Connected. Type away.", "ok");
    conv.sendUserMessage(firstText);
    bump();
    return true;
  } catch (err) {
    starting = false;
    if (DEBUG) console.warn("[companion] text session failed", err);
    updateButtons();
    setStatus("Couldn't send that. Check your connection and try again.", "warn");
    return false;
  }
}

async function endSession(reason) {
  const session = conv;
  convToken++;
  conv = null;
  const wasKind = convKind;
  convKind = null;
  muted = false;
  mode = "listening";
  stopIdleWatch();
  updateButtons();
  if (session) {
    try {
      await session.endSession();
    } catch {
      // ignore
    }
  }
  if (reason === "idle") {
    setStatus(wasKind === "voice" ? "Ended after a quiet spell. Tap Talk to carry on." : "", "");
  } else if (reason === "user") {
    setStatus("", "");
  }
}

async function onTalk() {
  if (starting) return;
  if (live() && convKind === "voice") {
    await endSession("user");
    return;
  }
  await startVoice();
}

function onMute() {
  if (!(live() && convKind === "voice")) return;
  muted = !muted;
  try {
    conv.setMicMuted(muted);
  } catch {
    // ignore
  }
  updateButtons();
  setStatus(muted ? "Muted" : mode === "speaking" ? "Speaking" : "Listening", "ok");
}

async function onAsk(ev) {
  ev.preventDefault();
  const input = $("#text");
  const text = input.value.trim();
  if (!text || starting) return;
  input.value = "";
  switchView("talk");
  lastTypedText = text;
  lastTypedAt = Date.now();
  addMessage("user", text);
  if (live()) {
    try {
      conv.sendUserMessage(text);
      bump();
      return;
    } catch {
      // fall through to a new text session
    }
  }
  await startText(text);
}

// ---------------------------------------------------------------- views

function switchView(view) {
  currentView = view;
  document.body.dataset.view = view;
  for (const v of ["talk", "plan", "places"]) {
    $(`#view-${v}`).hidden = v !== view;
    const tab = $(`#tab-${v}`);
    tab.classList.toggle("on", v === view);
    tab.setAttribute("aria-selected", v === view ? "true" : "false");
  }
  if (view === "talk") {
    $("#tab-talk").classList.remove("dot");
    scrollToEnd();
  }
  if (view === "plan") renderPlan();
  if (view === "places") renderPlaces();
  try {
    localStorage.setItem(VIEW_STORE, view);
  } catch {
    // ignore
  }
}

function defaultDay(days) {
  if (!days.length) return null;
  const today = localDateKey();
  const exact = days.find((d) => d.date === today);
  if (exact) return exact.key;
  if (days[0].date && today < days[0].date) return days[0].key;
  return days[days.length - 1].key;
}

function placeCards(ids, compact, inPlan = false) {
  return (ids || [])
    .map((id) => placeById.get(id) || matchPlace(places, id))
    .filter(Boolean)
    .map((p) => card(p, { compact, inPlan }));
}

function renderPlan() {
  const box = $("#view-plan");
  const plan = bundle?.plan;
  box.replaceChildren();
  if (!plan || !Array.isArray(plan.days) || !plan.days.length) {
    box.append(el("p", { class: "empty", text: "No plan loaded yet." }));
    return;
  }
  if (!planDay || !plan.days.some((d) => d.key === planDay)) planDay = defaultDay(plan.days);
  const today = localDateKey();
  const tabs = el(
    "div",
    { class: "daytabs", role: "tablist" },
    plan.days.map((d) =>
      el(
        "button",
        {
          class: `${d.key === planDay ? "on" : ""}${d.date === today ? " today" : ""}`.trim(),
          role: "tab",
          "aria-selected": d.key === planDay ? "true" : "false",
          onclick: () => {
            planDay = d.key;
            renderPlan();
            box.scrollTop = 0;
          },
        },
        d.label || d.key,
      ),
    ),
  );
  box.append(tabs);
  const day = plan.days.find((d) => d.key === planDay);
  if (!day) return;
  box.append(el("h2", { class: "day-title", text: day.title || day.label || "" }));
  if (day.summary) box.append(el("p", { class: "day-summary", text: day.summary }));

  const fixed = (plan.fixed || []).filter((f) => f.day === day.key);
  if (fixed.length) {
    box.append(
      el(
        "section",
        { class: "fixed" },
        el("h3", { text: "Fixed points" }),
        fixed.map((f) =>
          el("p", {}, el("strong", { text: `${f.time || ""} ` }), `${f.title || ""}${f.text ? `. ${f.text}` : ""}`),
        ),
      ),
    );
  }

  const steps = el("ol", { class: "steps" });
  for (const s of day.steps || []) {
    steps.append(
      el(
        "li",
        { class: "step" },
        el("div", { class: "step-time", text: s.time || "" }),
        el(
          "div",
          { class: "step-body" },
          el("h3", { text: s.title || "" }),
          s.text ? el("p", { text: s.text }) : null,
          placeCards(s.places, true, true),
        ),
      ),
    );
  }
  box.append(steps);

  if ((day.alts || []).length) {
    box.append(el("h3", { class: "alts-title", text: "Swaps and backup plans" }));
    for (const a of day.alts) {
      box.append(
        el(
          "details",
          { class: "alt" },
          el("summary", { text: a.title || "Option" }),
          a.text ? el("p", { text: a.text }) : null,
          placeCards(a.places, true),
        ),
      );
    }
  }

  if ((plan.notes || []).length) {
    box.append(
      el(
        "details",
        { class: "alt notes" },
        el("summary", { text: "Practicalities" }),
        plan.notes.map((n) => el("p", {}, el("strong", { text: `${n.title}. ` }), n.text || "")),
      ),
    );
  }
  if (bundle?.synced_at) {
    const when = new Date(bundle.synced_at);
    const label = Number.isNaN(when.getTime())
      ? bundle.synced_at
      : fmt({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(when);
    box.append(el("p", { class: "synced", text: `Guide synced ${label}` }));
  }
}

function renderPlaces() {
  const box = $("#view-places");
  const filterText = box.querySelector("input")?.value || "";
  box.replaceChildren();
  const input = el("input", {
    type: "search",
    class: "filter",
    placeholder: "Filter by name, area or tag",
    value: filterText,
    "aria-label": "Filter places",
  });
  const list = el("div", { class: "groups" });
  const draw = () => {
    const q = input.value.trim().toLowerCase();
    list.replaceChildren();
    const match = (p) =>
      !q ||
      [p.name, p.area, p.kind, kindLabel(p.kind), ...(p.aka || []), ...(p.tags || []).map(tagLabel), STATUS_LABEL[p.status]]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    const kinds = [...new Set(places.map((p) => p.kind || "other"))].sort(
      (a, b) => (KIND_ORDER.indexOf(a) + 1 || 99) - (KIND_ORDER.indexOf(b) + 1 || 99),
    );
    const rank = { plan: 0, swap: 1, option: 2 };
    let count = 0;
    for (const k of kinds) {
      const group = places
        .filter((p) => (p.kind || "other") === k && match(p))
        .sort((a, b) => (rank[a.status] ?? 3) - (rank[b.status] ?? 3) || a.name.localeCompare(b.name));
      if (!group.length) continue;
      count += group.length;
      list.append(
        el(
          "section",
          { class: "group" },
          el("h2", { text: `${kindLabel(k)} (${group.length})` }),
          group.map((p) => card(p, { compact: true })),
        ),
      );
    }
    if (!count) list.append(el("p", { class: "empty", text: "Nothing matches." }));
  };
  input.addEventListener("input", draw);
  box.append(input, list);
  draw();
}

// ---------------------------------------------------------------- start-up

function showLock(text) {
  $("#lock-text").textContent = text;
  $("#lock").hidden = false;
  document.body.classList.add("locked");
}

function wire() {
  $("#talk").addEventListener("click", onTalk);
  $("#mute").addEventListener("click", onMute);
  $("#ask").addEventListener("submit", onAsk);
  $("#text").addEventListener("input", () => {
    if (live()) {
      try {
        conv.sendUserActivity();
      } catch {
        // ignore
      }
      bump();
    }
  });
  for (const v of ["talk", "plan", "places"]) $(`#tab-${v}`).addEventListener("click", () => switchView(v));
  $("#clear").addEventListener("click", () => {
    if (!clearArmed) {
      clearArmed = true;
      $("#clear").textContent = "Tap again to clear";
      setTimeout(() => {
        clearArmed = false;
        $("#clear").textContent = "Clear chat";
      }, 3000);
      return;
    }
    clearArmed = false;
    $("#clear").textContent = "Clear chat";
    log = [];
    saveLog();
    renderLog();
  });
}

async function main() {
  wire();
  tickClock();
  setInterval(tickClock, 15000);
  updateButtons();

  if ("serviceWorker" in navigator && window.isSecureContext) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }

  const key = takeKey();
  if (!key) {
    showLock("Open the private link to use this page.");
    return;
  }
  const result = await loadBundle(key);
  if (result.error === "mismatch") {
    showLock("This link doesn't match the latest data. Open the newest private link.");
    return;
  }
  if (result.error) {
    showLock("Couldn't load the page's data. Check the connection and reload.");
    return;
  }
  bundle = result.bundle;
  tz = bundle.tz || tz;
  updateNext();
  places = Array.isArray(bundle.places) ? bundle.places : [];
  placeById = new Map(places.map((p) => [p.id, p]));
  tickClock();
  document.body.classList.remove("locked");
  $("#lock").hidden = true;

  if (bundle.share_url) {
    const other = $("#other");
    other.replaceChildren(
      "Other way in: ",
      el("a", { href: bundle.share_url, target: "_blank", rel: "noopener" }, "voice-only page"),
    );
    other.hidden = false;
  }
  if (result.source === "cache") setStatus("Offline copy. Plan and places work; talking needs data.", "warn");
  if (!bundle.agent_id) setStatus("Voice isn't set up yet. The plan and places still work.", "warn");

  renderLog();
  let start = "talk";
  try {
    start = localStorage.getItem(VIEW_STORE) || "talk";
  } catch {
    // ignore
  }
  switchView(["talk", "plan", "places"].includes(start) ? start : "talk");

  // A location fix in the background if permission is already granted, so
  // the header can say where they are without prompting on load.
  try {
    const perm = await navigator.permissions?.query({ name: "geolocation" });
    geoGranted = perm?.state === "granted";
    if (perm) perm.onchange = () => (geoGranted = perm.state === "granted");
    if (geoGranted) getPosition().catch(() => {});
  } catch {
    // ignore
  }

  if (DEBUG) {
    window.__companion = {
      tools: clientTools,
      get bundle() {
        return bundle;
      },
      get log() {
        return log;
      },
      setFix(lat, lng) {
        lastFix = { lat, lng, acc: 10, t: Date.now() };
        updateNear();
      },
      switchView,
      renderLog,
    };
  }
}

main();
