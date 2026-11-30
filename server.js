// Saath self-hosted server (same behaviour as the Cloudflare build): static app, accounts, Gemini Live token.
// No dependencies (Node 22). Accounts live in a JSON file under DATA_DIR (mount a volume to keep them).
// The Gemini key stays on the server. Live tokens are only minted for a signed-in account.
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const PORT = +process.env.PORT || 8080;
const KEY = (process.env.GEMINI_API_KEY || "").trim();
const HAS_KEY = KEY && !/your-gemini-api-key/i.test(KEY);
const PASS = (process.env.ACCESS_PASSCODE || "").trim(); // optional: Basic-auth gate for the legacy /api/understand route
const DATA = process.env.DATA_DIR || path.join(__dirname, "data");
const PUB = path.join(__dirname, "public");
const LIVE_MODEL = process.env.LIVE_MODEL || "models/gemini-3.8-live";
const LANGSYS = {
  or: "Understand Odia, Hindi, English and any mix of them; regional accents, slow speech and English app words are normal, and the user may switch languages mid-sentence. Reply ONLY in Odia (ଓଡ଼ିଆ), in Odia script, using everyday words. If they clearly ask to continue in Hindi or English, switch to that language and stay in it.",
  hi: "Understand Hindi, Odia, English and any mix of them (Hinglish); regional accents, slow speech and English app words are normal, and the user may switch languages mid-sentence. Reply ONLY in Hindi (हिन्दी), using everyday words; common English app names like Swiggy are fine. If they clearly ask to continue in Odia or English, switch to that language and stay in it.",
  en: "Understand English, Hindi, Odia and any mix of them; Indian accents, slow speech and pauses are normal. Reply ONLY in simple, slow, everyday English with short sentences. If they clearly ask to continue in Hindi or Odia, switch to that language and stay in it.",
  hg: "Understand Hindi, English, Odia and any mix of them; Indian accents, slow speech and pauses are normal. Reply ONLY in Hinglish: everyday Hindi written in Roman script, mixed with common English words (like search, cart, order, app, button), in short simple sentences. If they clearly ask to continue in English, Hindi or Odia, switch to that language and stay in it.",
};
const LANGOK = ["hi", "or", "en", "hg"];
const LP = JSON.parse(fs.readFileSync(path.join(__dirname, "live-prompt.json"), "utf8")), BASE = LP.base, AUTO = LP.auto;
const AUTO_TOOLS = { functionDeclarations: [{ name: "set_alarm", description: "Open Clock new-alarm screen prefilled after the user approves a recap. The user must press Save.", parameters: { type: "OBJECT", properties: { hour: { type: "INTEGER", description: "1-12 as the user said it" }, minute: { type: "INTEGER", description: "0-59" }, ampm: { type: "STRING", description: "AM or PM exactly as the user said. Ask if unclear." }, label: { type: "STRING" } }, required: ["hour", "minute", "ampm"] } },{ name: "set_timer", description: "Open Clock timer screen with a length, after the user approves a recap. The user must press Start.", parameters: { type: "OBJECT", properties: { hours: { type: "INTEGER" }, minutes: { type: "INTEGER" }, seconds: { type: "INTEGER" }, label: { type: "STRING" } } } },{ name: "dial_number", description: "Open the phone dialer with the number filled in, after the user approves a recap. The user must press the call button. Only a number the user said aloud.", parameters: { type: "OBJECT", properties: { number: { type: "STRING", description: "digits, optional leading +" }, name: { type: "STRING", description: "who it is, as the user said, optional" } }, required: ["number"] } },{ name: "open_maps", description: "Open the maps app search for a place or address, after the user approves a recap.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },{ name: "open_settings", description: "Open a Settings screen after the user approves a recap. The user changes the setting herself.", parameters: { type: "OBJECT", properties: { screen: { type: "STRING", description: "wifi, bluetooth, display or sound" } }, required: ["screen"] } },{ name: "open_camera", description: "Open the camera app after the user approves a recap. The user presses the shutter." },{ name: "save_contact", description: "Open the new-contact screen with a name and number filled in, after the user approves a recap. The user presses Save. Only a name and number the user said aloud.", parameters: { type: "OBJECT", properties: { name: { type: "STRING" }, number: { type: "STRING", description: "digits, optional leading +" } }, required: ["name", "number"] } }] };
const VOICES = ["Sulafat", "Aoede", "Charon", "Kore", "Puck", "Leda"];
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".mp3": "audio/mpeg", ".json": "application/json", ".woff2": "font/woff2", ".ttf": "font/ttf" };
const HIDDEN = [/^\/audio(\/|$)/, /^\/selftest\.js$/];

fs.mkdirSync(DATA, { recursive: true });
const DB_FILE = path.join(DATA, "accounts.json");
let db = { users: {}, sessions: {} };
try { db = JSON.parse(fs.readFileSync(DB_FILE, "utf8")); } catch {}
const save = () => { const t = DB_FILE + ".tmp"; fs.writeFileSync(t, JSON.stringify(db)); fs.renameSync(t, DB_FILE); };
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString("hex");
const safeEq = (a, b) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const send = (res, code, obj, headers = {}) => { res.writeHead(code, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers }); res.end(JSON.stringify(obj)); };
const cookieOf = (req, n) => ((req.headers.cookie || "").split(/;\s*/).find(c => c.startsWith(n + "=")) || "").slice(n.length + 1);
const setCookie = (v, age, secure) => `saath_acct=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? "; Secure" : ""}`;

// small in-memory rate limiter (per process)
const buckets = new Map();
function limit(key, max, ms) { const n = Date.now(), b = (buckets.get(key) || []).filter(t => n - t < ms); if (b.length >= max) { buckets.set(key, b); return false; } b.push(n); buckets.set(key, b); return true; }
const ipOf = req => req.socket.remoteAddress || "unknown";

function sessionUser(req) { const t = cookieOf(req, "saath_acct"); if (!/^[0-9a-f]{64}$/.test(t)) return null; const s = db.sessions[sha(t)]; if (!s || s.exp < Date.now() || !db.users[s.u]) return null; return { th: sha(t), u: s.u, rec: db.users[s.u] }; }
async function readJson(req, max = 1e5) { let size = 0; const chunks = []; for await (const c of req) { size += c.length; if (size > max) throw new Error("too_large"); chunks.push(c); } try { return JSON.parse(Buffer.concat(chunks).toString() || "{}"); } catch { return {}; } }
function newSession(u) { const t = crypto.randomBytes(32).toString("hex"); db.sessions[sha(t)] = { u, exp: Date.now() + 30 * 864e5 }; return t; }

async function accounts(req, res, p, secure) {
  if (p === "/api/me" && req.method === "GET") { const s = sessionUser(req); return send(res, 200, { user: s ? { username: s.u, lang: s.rec.lang, voice: s.rec.voice } : null }); }
  if (req.method !== "POST") return send(res, 405, { error: "method" });
  const host = req.headers.host, og = req.headers.origin;
  if (!og || new URL(og).host !== host) return send(res, 403, { error: "bad_origin" });
  if (!limit("auth:" + ipOf(req), 10, 6e4)) return send(res, 429, { error: "rate_limited" });
  const b = await readJson(req);
  const U = String(b.username || "").toLowerCase(), P = String(b.password || "");
  const lang = LANGOK.includes(b.lang) ? b.lang : "hi", voice = VOICES.includes(b.voice) ? b.voice : "Sulafat";
  if (p === "/api/signup") {
    if (!/^[a-z0-9_]{3,24}$/.test(U)) return send(res, 400, { error: "username" });
    if (P.length < 8 || P.length > 128) return send(res, 400, { error: "password" });
    if (db.users[U]) return send(res, 409, { error: "taken" });
    if (Object.keys(db.users).length >= 2000) return send(res, 503, { error: "full" });
    const salt = crypto.randomBytes(16).toString("hex");
    db.users[U] = { salt, hash: hashPw(P, salt), lang, voice, fails: 0, lock: 0 };
    const t = newSession(U); save();
    return send(res, 200, { user: { username: U, lang, voice } }, { "Set-Cookie": setCookie(t, 2592000, secure) });
  }
  if (p === "/api/login") {
    const r = db.users[U], now = Date.now();
    if (r && r.lock > now) return send(res, 429, { error: "locked" });
    const h = hashPw(P, r ? r.salt : "00".repeat(16));
    if (!r || !safeEq(h, r.hash)) { if (r && ++r.fails >= 5) { r.fails = 0; r.lock = now + 3e5; } save(); return send(res, 401, { error: "bad_login" }); }
    r.fails = 0; const t = newSession(U); save();
    return send(res, 200, { user: { username: U, lang: r.lang, voice: r.voice } }, { "Set-Cookie": setCookie(t, 2592000, secure) });
  }
  const s = sessionUser(req); if (!s) return send(res, 401, { error: "auth" });
  if (p === "/api/logout") { delete db.sessions[s.th]; save(); return send(res, 200, {}, { "Set-Cookie": setCookie("", 0, secure) }); }
  if (p === "/api/prefs") { s.rec.lang = lang; s.rec.voice = voice; save(); return send(res, 200, { ok: true }); }
  if (p === "/api/password") {
    const N = String(b.newPassword || ""); if (N.length < 8 || N.length > 128) return send(res, 400, { error: "password" });
    if (!safeEq(hashPw(P, s.rec.salt), s.rec.hash)) return send(res, 401, { error: "bad_login" });
    s.rec.salt = crypto.randomBytes(16).toString("hex"); s.rec.hash = hashPw(N, s.rec.salt);
    for (const k of Object.keys(db.sessions)) if (db.sessions[k].u === s.u && k !== s.th) delete db.sessions[k];
    save(); return send(res, 200, { ok: true });
  }
  if (p === "/api/account/delete") {
    if (!safeEq(hashPw(P, s.rec.salt), s.rec.hash)) return send(res, 401, { error: "bad_login" });
    delete db.users[s.u]; for (const k of Object.keys(db.sessions)) if (db.sessions[k].u === s.u) delete db.sessions[k];
    save(); return send(res, 200, {}, { "Set-Cookie": setCookie("", 0, secure) });
  }
  return send(res, 404, { error: "nf" });
}

async function liveToken(req, res) {
  if (!HAS_KEY) return send(res, 503, { error: "key_not_set" });
  const s = sessionUser(req); if (!s) return send(res, 401, { error: "login_required" });
  if (!limit("tok:" + s.u, 3, 6e4) || !limit("tok:all", 20, 6e4)) return send(res, 429, { error: "rate_limited" });
  const b = await readJson(req);
  const lang = LANGOK.includes(b.lang) ? b.lang : "hi", voice = VOICES.includes(b.voice) ? b.voice : "Sulafat";
  const sys = LANGSYS[lang] + BASE + (b.auto === true ? AUTO : "");
  const setup = { model: LIVE_MODEL, generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
    systemInstruction: { parts: [{ text: sys }] }, inputAudioTranscription: {}, outputAudioTranscription: {} };
  if (b.auto === true) setup.tools = [AUTO_TOOLS];
  const now = Date.now();
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": KEY },
    body: JSON.stringify({ uses: 1, expireTime: new Date(now + 10 * 60e3).toISOString(), newSessionExpireTime: new Date(now + 60e3).toISOString(), bidiGenerateContentSetup: setup }), signal: AbortSignal.timeout(15000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.name) return send(res, r.status === 429 ? 429 : 502, { error: r.status === 429 ? "rate_limited" : "upstream_failed" });
  return send(res, 200, { token: j.name, setup });
}

http.createServer(async (req, res) => {
  try {
    const p = decodeURIComponent(req.url.split("?")[0]);
    const secure = (req.headers["x-forwarded-proto"] || "").split(",")[0] === "https";
    if (p === "/api/health") return send(res, 200, { ok: true, live: HAS_KEY });
    if (p === "/api/live-token" && req.method === "POST") return await liveToken(req, res);
    if (p === "/api/me" || /^\/api\/(signup|login|logout|prefs|password|account\/delete)$/.test(p)) return await accounts(req, res, p, secure);
    if (p.startsWith("/api/")) return send(res, 404, { error: "nf" });
    const rel = p === "/" ? "/index.html" : p;
    const f = path.join(PUB, path.normalize(rel));
    if (!f.startsWith(PUB + path.sep) || HIDDEN.some(r => r.test(rel)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("not found"); }
    res.writeHead(200, { "Content-Type": MIME[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
  } catch (e) { send(res, e.message === "too_large" ? 413 : 500, { error: "server_error" }); }
}).listen(PORT, () => console.log(`Saath on http://localhost:${PORT}  live=${HAS_KEY ? "on" : "key not set"}  data=${DATA}`));
