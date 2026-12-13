// Private-link key handling and bundle decryption (AES-256-GCM, WebCrypto).
// data.enc bytes = IV (12) || ciphertext || tag (16).

const KEY_STORE = "tc.key";
const DATA_STORE = "tc.data";

export function base64UrlToBytes(text) {
  const b64 = String(text).replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "===".slice((b64.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// Reads #k=... from the address bar, keeps it on the phone and removes it
// from the visible URL. Returns the key text or null.
export function takeKey() {
  let key = null;
  try {
    const hash = window.location.hash.replace(/^#/, "");
    const params = new URLSearchParams(hash);
    const fromUrl = params.get("k");
    if (fromUrl) {
      localStorage.setItem(KEY_STORE, fromUrl);
      key = fromUrl;
      const clean = window.location.pathname + window.location.search;
      history.replaceState(null, "", clean);
    }
  } catch {
    // ignore
  }
  if (!key) {
    try {
      key = localStorage.getItem(KEY_STORE);
    } catch {
      key = null;
    }
  }
  return key && /^[A-Za-z0-9_-]{40,}$/.test(key) ? key : null;
}

// Takes a pasted private link (or the bare key), keeps the key on the phone
// and returns true, or returns false if the text holds no key. For a home
// screen app or another browser, which can't see the key saved by the first.
export function saveKeyFrom(text) {
  const t = String(text || "").trim();
  const m = t.match(/[#&?]k=([A-Za-z0-9_-]{40,})/) || t.match(/^([A-Za-z0-9_-]{40,})$/);
  if (!m) return false;
  try {
    localStorage.setItem(KEY_STORE, m[1]);
    return true;
  } catch {
    return false;
  }
}

export async function decryptBundle(bytes, keyText) {
  const raw = base64UrlToBytes(keyText);
  if (raw.length !== 32) throw new Error("bad key length");
  const key = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["decrypt"]);
  const iv = bytes.subarray(0, 12);
  const body = bytes.subarray(12);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, body);
  return JSON.parse(new TextDecoder().decode(plain));
}

export function saveCachedData(bytes) {
  try {
    localStorage.setItem(DATA_STORE, bytesToBase64(bytes));
  } catch {
    // storage full or blocked: the page still works online
  }
}

export function loadCachedData() {
  try {
    const b64 = localStorage.getItem(DATA_STORE);
    return b64 ? base64ToBytes(b64) : null;
  } catch {
    return null;
  }
}

export async function loadBundle(keyText) {
  let fresh = null;
  // With a copy already on the phone, a connection that hangs before it
  // answers shouldn't keep the page shut. Only the wait for an answer is
  // timed, never a slow download.
  let hasCopy = false;
  try {
    hasCopy = localStorage.getItem(DATA_STORE) != null;
  } catch {
    hasCopy = false;
  }
  const ctrl = new AbortController();
  const timer = hasCopy ? setTimeout(() => ctrl.abort(), 8000) : null;
  try {
    const res = await fetch("data.enc", { cache: "no-store", signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) fresh = new Uint8Array(await res.arrayBuffer());
  } catch {
    fresh = null;
  } finally {
    clearTimeout(timer);
  }
  if (fresh) {
    try {
      const bundle = await decryptBundle(fresh, keyText);
      saveCachedData(fresh);
      return { bundle, source: "network" };
    } catch {
      // fall through to the cached copy, then report a mismatch
    }
  }
  const cached = loadCachedData();
  if (cached) {
    try {
      const bundle = await decryptBundle(cached, keyText);
      return { bundle, source: "cache" };
    } catch {
      // ignore
    }
  }
  if (fresh) return { error: "mismatch" };
  return { error: "offline" };
}
