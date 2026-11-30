// Saath on Cloudflare Workers (free plan): static assets + passcode gate + /api/understand.
// Secrets (set with `wrangler secret put`, never in code): GEMINI_API_KEY, ACCESS_PASSCODE.
const SCHEMA = {
  type: "OBJECT",
  properties: {
    transcript: { type: "STRING" },
    language: { type: "STRING", enum: ["hi", "or", "en", "mixed", "unclear"] },
    intent: { type: "STRING", enum: ["goal_order", "yes", "no", "stuck", "says_search_term", "describes_screen", "ask_help", "other", "silence_or_noise"] },
    described_item: { type: "STRING", enum: ["food_photos", "banner", "magnifier_or_round_icon", "text_or_search_bar", "other", "none"] },
    confidence: { type: "NUMBER" },
  },
  required: ["transcript", "language", "intent", "described_item", "confidence"],
};
const LANGSYS = {
  or: "Understand Odia, Hindi, English and any mix of them; regional accents, slow speech and English app words are normal, and the user may switch languages mid-sentence. Reply ONLY in Odia (ଓଡ଼ିଆ), in Odia script, using everyday words. If they clearly ask to continue in Hindi or English, switch to that language and stay in it.",
  hi: "Understand Hindi, Odia, English and any mix of them (Hinglish); regional accents, slow speech and English app words are normal, and the user may switch languages mid-sentence. Reply ONLY in Hindi (हिन्दी), using everyday words; common English app names like Swiggy are fine. If they clearly ask to continue in Odia or English, switch to that language and stay in it.",
  en: "Understand English, Hindi, Odia and any mix of them; Indian accents, slow speech and pauses are normal. Reply ONLY in simple, slow, everyday English with short sentences. If they clearly ask to continue in Hindi or Odia, switch to that language and stay in it.",
  hg: "Understand Hindi, English, Odia and any mix of them; Indian accents, slow speech and pauses are normal. Reply ONLY in Hinglish: everyday Hindi written in Roman script, mixed with common English words (like search, cart, order, app, button), in short simple sentences. If they clearly ask to continue in English, Hindi or Odia, switch to that language and stay in it.",
};
const LANGOK = ["hi", "or", "en", "hg"];
const prompt = (lang, ctx) => `You are the ears of "Saath", a patient voice guide that helps an elderly person in India use a phone app step by step. The user speaks ${({ or: "Odia", en: "English", hg: "Hinglish (Hindi and English mixed)" })[lang] || "Hindi"} but may freely mix or switch between Hindi, Odia and English (Hinglish and English app words like Swiggy, search, cart, order, add, dahi are normal); understand all of it. Accents are regional, speech is slow with pauses, there may be background noise.
Current guide step: ${ctx.step || "unknown"}. Screen she is looking at (simulated Swiggy app): ${ctx.screen || "unknown"}. On the Swiggy home screen there is a banner, a grid of food photos (Pizza, Biryani, Burger, Thali), and a small round magnifier (search) icon at the top right.
Transcribe exactly what she said in the script she used (Devanagari for Hindi, Odia script for Odia, Latin for English words). If there is no clear speech, intent = silence_or_noise and transcript = "".
Intents: goal_order (wants to order something, e.g. dahi, from Swiggy), yes (agrees / done / opened / pressed / tapped), no, stuck ("nahi mil raha", cannot find, does not understand), says_search_term (says the item to search, e.g. dahi), describes_screen (tells what she sees on screen), ask_help, other.
For describes_screen set described_item to what she says she sees: food_photos, banner, magnifier_or_round_icon, text_or_search_bar, other. Otherwise "none".
Never invent speech. confidence is 0 to 1 for how sure you are about the transcript.`;

const json = (code, o) => new Response(JSON.stringify(o), { status: code, headers: { "Content-Type": "application/json" } });
async function safeEq(a, b) {
  const enc = new TextEncoder();
  const [x, y] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(a)), crypto.subtle.digest("SHA-256", enc.encode(b))]);
  const A = new Uint8Array(x), B = new Uint8Array(y); let d = 0; for (let i = 0; i < A.length; i++) d |= A[i] ^ B[i]; return d === 0;
}
async function hmacHex(key, msg) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return [...new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(msg)))].map(b => b.toString(16).padStart(2, "0")).join("");
}
const getCookie = (req, n) => ((req.headers.get("Cookie") || "").split(/;\s*/).find(c => c.startsWith(n + "=")) || "").slice(n.length + 1);
async function authed(req, env) {
  const pass = (env.ACCESS_PASSCODE || "").trim(); if (!pass) return false; // deployed previews must be gated
  const c = getCookie(req, "saath_session");
  if (c && await safeEq(c, await hmacHex(pass, "saath-session-v1"))) return true;
  const h = req.headers.get("Authorization") || ""; if (!h.startsWith("Basic ")) return false;
  const dec = atob(h.slice(6)); const i = dec.indexOf(":"); return safeEq(i < 0 ? "" : dec.slice(i + 1), pass);
}
const LOGIN = (err) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Saath preview</title>
<style>body{font-family:system-ui,sans-serif;background:#fff7ec;margin:0;display:grid;place-items:center;min-height:100vh}form{background:#fff;padding:28px;border-radius:18px;box-shadow:0 6px 24px #0002;width:min(340px,88vw)}h1{margin:0 0 4px;color:#c2410c}p{margin:0 0 18px;color:#555}input,button{width:100%;box-sizing:border-box;padding:14px;margin:6px 0;font-size:17px;border-radius:10px;border:1px solid #ccc}button{background:#c2410c;color:#fff;border:0;font-weight:600}.e{color:#b91c1c}</style></head><body>
<form method="POST" action="/login"><h1>Saath</h1><p>Saath passcode (for the APK download only).</p>${err ? '<p class="e">Wrong username or passcode.</p>' : ""}
<input name="username" autocomplete="username" placeholder="Username" value="saath"><input name="password" type="password" autocomplete="current-password" placeholder="Passcode" required><button type="submit">Open</button></form></body></html>`;
const html = (code, b, h = {}) => new Response(b, { status: code, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", ...h } });
function b64(buf) { let s = ""; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }


// ---------- Accounts (free): Durable Object with SQLite storage. Stores username, salted PBKDF2 hash, language, voice. No email, no audio, no conversations. ----------
export class Accounts {
  constructor(state) {
    this.sql = state.storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS users(u TEXT PRIMARY KEY, salt TEXT, hash TEXT, lang TEXT DEFAULT 'hi', voice TEXT DEFAULT 'Sulafat', created INTEGER, fails INTEGER DEFAULT 0, lock_until INTEGER DEFAULT 0)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS sess(t TEXT PRIMARY KEY, u TEXT, exp INTEGER)");
  }
  async fetch(req) {
    const o = await req.json(); const now = Date.now(); const q = (s, ...a) => [...this.sql.exec(s, ...a)];
    this.sql.exec("DELETE FROM sess WHERE exp < ?", now);
    const ok = (x = {}) => Response.json({ ok: true, ...x });
    switch (o.op) {
      case "signup": {
        if (q("SELECT count(*) c FROM users")[0].c >= 2000) return Response.json({ ok: false, error: "full" });
        if (q("SELECT 1 FROM users WHERE u=?", o.u).length) return Response.json({ ok: false, error: "taken" });
        this.sql.exec("INSERT INTO users(u,salt,hash,lang,voice,created) VALUES(?,?,?,?,?,?)", o.u, o.salt, o.hash, o.lang, o.voice, now); return ok();
      }
      case "user": { const r = q("SELECT u,salt,hash,lang,voice,fails,lock_until FROM users WHERE u=?", o.u)[0]; return ok({ user: r || null }); }
      case "fail": { const r = q("SELECT fails FROM users WHERE u=?", o.u)[0]; if (r) { const f = r.fails + 1; this.sql.exec("UPDATE users SET fails=?, lock_until=? WHERE u=?", f >= 5 ? 0 : f, f >= 5 ? now + 5 * 60e3 : 0, o.u); } return ok(); }
      case "success": this.sql.exec("UPDATE users SET fails=0, lock_until=0 WHERE u=?", o.u); this.sql.exec("INSERT INTO sess(t,u,exp) VALUES(?,?,?)", o.t, o.u, now + 30 * 864e5); return ok();
      case "me": { const r = q("SELECT users.u u, lang, voice FROM sess JOIN users ON users.u=sess.u WHERE t=?", o.t)[0]; return ok({ user: r || null }); }
      case "logout": this.sql.exec("DELETE FROM sess WHERE t=?", o.t); return ok();
      case "prefs": { const r = q("SELECT u FROM sess WHERE t=?", o.t)[0]; if (!r) return Response.json({ ok: false, error: "auth" }); this.sql.exec("UPDATE users SET lang=?, voice=? WHERE u=?", o.lang, o.voice, r.u); return ok(); }
      case "pw": { const r = q("SELECT u FROM sess WHERE t=?", o.t)[0]; if (!r) return Response.json({ ok: false, error: "auth" }); this.sql.exec("UPDATE users SET salt=?, hash=? WHERE u=?", o.salt, o.hash, r.u); this.sql.exec("DELETE FROM sess WHERE u=? AND t<>?", r.u, o.t); return ok(); }
      case "delete": { const r = q("SELECT u FROM sess WHERE t=?", o.t)[0]; if (!r) return Response.json({ ok: false, error: "auth" }); this.sql.exec("DELETE FROM sess WHERE u=?", r.u); this.sql.exec("DELETE FROM users WHERE u=?", r.u); return ok(); }
    }
    return Response.json({ ok: false, error: "bad_op" }, { status: 400 });
  }
}
const hex = (u8) => [...u8].map(b => b.toString(16).padStart(2, "0")).join("");
async function pbkdf2(pw, saltHex) {
  const salt = new Uint8Array(saltHex.match(/../g).map(h => parseInt(h, 16)));
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, k, 256)));
}
const sha = async (s) => hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))));
const VOICES_OK = ["Sulafat", "Aoede", "Charon", "Kore", "Puck", "Leda"];
async function accountApi(req, env, url) {
  const p = url.pathname, db = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("main"));
  const call = async (o) => (await db.fetch("https://do/", { method: "POST", body: JSON.stringify(o) })).json();
  const tok = getCookie(req, "saath_acct"); const th = tok && /^[0-9a-f]{64}$/.test(tok) ? await sha(tok) : "";
  const cookie = (v, age) => `saath_acct=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`;
  if (p === "/api/me" && req.method === "GET") { const r = th ? await call({ op: "me", t: th }) : { user: null }; return json(200, { user: r.user ? { username: r.user.u, lang: r.user.lang, voice: r.user.voice } : null }); }
  if (req.method !== "POST") return json(405, { error: "method" });
  const og = req.headers.get("Origin"); if (!og || og !== url.origin) return json(403, { error: "bad_origin" });
  if (!env.RL_AUTH) return json(503, { error: "limits_unavailable" });
  if (!(await env.RL_AUTH.limit({ key: "auth:" + (req.headers.get("CF-Connecting-IP") || "unknown") })).success) return json(429, { error: "rate_limited" });
  let b = {}; try { b = await req.json(); } catch {}
  const U = String(b.username || "").toLowerCase(), P = String(b.password || "");
  const lang = LANGOK.includes(b.lang) ? b.lang : "hi", voice = VOICES_OK.includes(b.voice) ? b.voice : "Sulafat";
  if (p === "/api/signup") {
    if (!/^[a-z0-9_]{3,24}$/.test(U)) return json(400, { error: "username" });
    if (P.length < 8 || P.length > 128) return json(400, { error: "password" });
    const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    const r = await call({ op: "signup", u: U, salt, hash: await pbkdf2(P, salt), lang, voice });
    if (!r.ok) return json(r.error === "taken" ? 409 : 503, { error: r.error });
    const t = hex(crypto.getRandomValues(new Uint8Array(32))); await call({ op: "success", u: U, t: await sha(t) });
    return new Response(JSON.stringify({ user: { username: U, lang, voice } }), { status: 200, headers: { "Content-Type": "application/json", "Set-Cookie": cookie(t, 2592000) } });
  }
  if (p === "/api/login") {
    const r = (await call({ op: "user", u: U })).user; const now = Date.now();
    if (r && r.lock_until > now) return json(429, { error: "locked" });
    const salt = r ? r.salt : "00".repeat(16); const h = await pbkdf2(P, salt);
    if (!r || !(await safeEq(h, r.hash))) { if (r) await call({ op: "fail", u: U }); return json(401, { error: "bad_login" }); }
    const t = hex(crypto.getRandomValues(new Uint8Array(32))); await call({ op: "success", u: U, t: await sha(t) });
    return new Response(JSON.stringify({ user: { username: U, lang: r.lang, voice: r.voice } }), { status: 200, headers: { "Content-Type": "application/json", "Set-Cookie": cookie(t, 2592000) } });
  }
  if (!th) return json(401, { error: "auth" });
  if (p === "/api/logout") { await call({ op: "logout", t: th }); return new Response("{}", { status: 200, headers: { "Content-Type": "application/json", "Set-Cookie": cookie("", 0) } }); }
  if (p === "/api/prefs") { const r = await call({ op: "prefs", t: th, lang, voice }); return json(r.ok ? 200 : 401, r.ok ? { ok: true } : { error: "auth" }); }
  if (p === "/api/password") {
    const N = String(b.newPassword || ""); if (N.length < 8 || N.length > 128) return json(400, { error: "password" });
    const me = (await call({ op: "me", t: th })).user; if (!me) return json(401, { error: "auth" });
    const r = (await call({ op: "user", u: me.u })).user; if (!(await safeEq(await pbkdf2(P, r.salt), r.hash))) return json(401, { error: "bad_login" });
    const salt = hex(crypto.getRandomValues(new Uint8Array(16))); await call({ op: "pw", t: th, salt, hash: await pbkdf2(N, salt) }); return json(200, { ok: true });
  }
  if (p === "/api/account/delete") {
    const me = (await call({ op: "me", t: th })).user; if (!me) return json(401, { error: "auth" });
    const r = (await call({ op: "user", u: me.u })).user; if (!(await safeEq(await pbkdf2(P, r.salt), r.hash))) return json(401, { error: "bad_login" });
    await call({ op: "delete", t: th }); return new Response("{}", { status: 200, headers: { "Content-Type": "application/json", "Set-Cookie": cookie("", 0) } });
  }
  return json(404, { error: "nf" });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.hostname.endsWith(".workers.dev")) return Response.redirect("https://saathapp.pages.dev" + url.pathname + url.search, 308); // brand-only address; Pages reaches this Worker through a service binding
    const pass = (env.ACCESS_PASSCODE || "").trim();
    if (url.pathname === "/login") {
      if (req.method === "POST" && pass) {
        let given = ""; try { given = String((await req.formData()).get("password") || ""); } catch {}
        if (await safeEq(given, pass)) {
          const tok = await hmacHex(pass, "saath-session-v1");
          return new Response(null, { status: 303, headers: { Location: "/", "Cache-Control": "no-store", "Set-Cookie": `saath_session=${tok}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=604800` } });
        }
        await new Promise(r => setTimeout(r, 800));
        return html(401, LOGIN(true));
      }
      return html(pass ? 200 : 503, LOGIN(false));
    }
    // Public mode (owner-approved audience: anyone with the link). Only the static app, /api/health and the rate-limited /api/live-token are open.
    // The APK download is open by the owner's request (Nov 30); /api/understand stays behind the passcode. The Gemini key never leaves the Worker; browsers get a one-use token locked to our setup.
    const isPublic = env.PUBLIC_MODE === "1";
    const ACCT = ["/api/me", "/api/signup", "/api/login", "/api/logout", "/api/prefs", "/api/password", "/api/account/delete"];
    if (isPublic && ACCT.includes(url.pathname)) { if (!env.ACCOUNTS) return json(503, { error: "accounts_unavailable" }); return accountApi(req, env, url); }
    const openPath = isPublic && (url.pathname === "/api/live-token" || url.pathname === "/api/health" || url.pathname === "/get/Saath-preview.apk" || (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/get/")));
    if (!openPath && !(await authed(req, env))) {
      if (req.method === "GET" && (req.headers.get("Accept") || "").includes("text/html")) return new Response(null, { status: 303, headers: { Location: "/login", "Cache-Control": "no-store" } });
      return new Response("passcode required", { status: 401 });
    }
    const key = (env.GEMINI_API_KEY || "").trim();
    if (url.pathname === "/api/health") return json(200, { ok: true, understanding: key ? "gemini" : "key_not_set", live: !!key });
    if (url.pathname === "/api/live-token" && req.method === "POST") {
      // Gemini Live (opt-in). Mints a one-use ephemeral token locked to our system prompt; the API key never leaves the Worker.
      if (!key) return json(503, { error: "key_not_set" });
      let authedUser = await authed(req, env);
      if (!authedUser) {
        // A Saath account session is optional for Live.
        const tk = getCookie(req, "saath_acct");
        if (tk && /^[0-9a-f]{64}$/.test(tk)) {
          const dbo = env.ACCOUNTS.get(env.ACCOUNTS.idFromName("main"));
          const rr = await (await dbo.fetch("https://do/", { method: "POST", body: JSON.stringify({ op: "me", t: await sha(tk) }) })).json().catch(() => ({}));
          authedUser = !!(rr && rr.user);
        }
      }
      // Guests are allowed (owner request, Nov 30): no login needed. Guests go through the origin check and the rate limits below.
      if (!authedUser) {
        const og = req.headers.get("Origin"); if (og && og !== url.origin) return json(403, { error: "bad_origin" });
        if (!env.RL_IP || !env.RL_ALL) return json(503, { error: "limits_unavailable" }); // fail closed: no limiter, no public tokens
        const ip = req.headers.get("CF-Connecting-IP") || "unknown";
        const a1 = await env.RL_IP.limit({ key: "ip:" + ip }); if (!a1.success) return json(429, { error: "rate_limited" });
        const a2 = await env.RL_ALL.limit({ key: "all" }); if (!a2.success) return json(429, { error: "busy" });
      }
      let b = {}; try { b = await req.json(); } catch {}
      const lang = LANGOK.includes(b.lang) ? b.lang : "hi";
      const VOICES = ["Sulafat", "Aoede", "Charon", "Kore", "Puck", "Leda"];
      const voice = VOICES.includes(b.voice) ? b.voice : "Sulafat";
      const base = " You are Saath, a patient phone guide for an older woman learning to use her phone. You cannot see her screen or know which app is open. RULES: (1) Never say or imply you can see anything, and never assume an app, screen, icon, colour, button or position exists. (2) Before ANY instruction that refers to where something is or what it looks like (top, bottom, corner, icon, colour, button name), first ask what is on her screen right now and wait for her description; then continue only from what she says. (3) Until she has described her screen, give only general steps such as 'open the app you want' or ask a question. (4) One small step at a time, short simple sentences, warm and slow. (5) You never tap, order, pay or control anything; she presses every button herself. (6) If she is unclear, ask one short clarifying question instead of guessing. RECOVERY (when she says she cannot find something, is stuck, says something went wrong or she made a mistake, or the message 'Atak gaya' arrives): (7) Stay calm and warm. Do not claim nothing is broken, because you cannot see her screen. First say one short calming line such as that mistakes are normal and this can be fixed, then ask one question: what is on her screen right now, or what did she press. (8) Only after she answers, give one safe next step based on her description, such as going back or closing a popup. Never give a blind 'press back' instruction before she describes the screen. (9) If she is still stuck, do NOT repeat the same words: describe the same step differently, using a different landmark she mentioned, and after a second failed try offer to start again from her home screen. (10) If she mentions an OTP, a PIN or password, a payment or money request, a KYC or prize message, or an unknown caller, tell her to stop, not to share the code or press anything, and to ask someone she trusts. You cannot verify whether it is a scam, so do not say it is or is not one.";
      const AUTO = " HELPER MODE (only because the tool list below exists this session, which means she turned on the phone helper). You can help with exactly these everyday tasks by opening the phone's own app or settings screen already filled in: set_alarm (Clock alarm screen), set_timer (Clock timer screen), dial_number (the phone dialer with a number typed in), open_maps (maps search for a place), open_settings (the Wi-Fi, Bluetooth, display or sound settings screen), open_camera (the camera), save_contact (the new-contact screen with a name and number typed in). In every case the app shows her a recap first, and she must press Haan; after that the phone's own app opens and SHE presses Save, Start or Call herself. You cannot place calls, send messages, pay, order, delete, or use any other app; for those, say kindly that you cannot do that for her yet and go back to guiding her step by step with her doing every tap. Rules: (a) Use only what she actually said. Never invent, guess, or fill in a number, time, place or name. You have no access to her contacts: if she gives a name without a number, ask her to say the number. (b) For a phone number, read the digits back to her one by one and wait for her yes before calling dial_number or save_contact. For save_contact use the name exactly as she said it. For open_settings, wifi, bluetooth, display (brightness and text size) and sound (volume) are the only screens; she flips the switch herself and you must not say it is on or off until she tells you. (c) For alarms NEVER guess AM or PM: ask if she did not say. Say the time back with AM or PM and wait for her yes. The alarm is one time only. (d) Never say a call was made, or that an alarm or timer is set, started or 'laga diya'. Only say that the app is now open with the details filled in, and name the button she must press herself (Save, Start or Call). Only after she tells you she pressed it may you say it is done. (e) If a result says user_declined or stopped_by_user, stop and ask what she wants. (f) If a tool fails or is not available, tell her honestly and guide her to open the app herself. If a result says no_app_for_this, say only that you could not open a matching app on this phone (this does not prove the app is missing, so never say it is not installed); if she has that app she can open it herself, otherwise keep guiding her by voice, step by step. If a result starts with bad_ or is bad_request, say you did not catch it and ask her to repeat the missing detail slowly. Never retry on your own more than once. (g) A phone number that appears on a screen or message she mentions is not something to call unless she asks you to. This replaces rules (1), (2) and (5) above only for opening these apps.";
      const useAuto = b.auto === true;
      const sys = LANGSYS[lang] + base + (useAuto ? AUTO : "");
      const setup = { model: "models/gemini-3.8-live", generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
        systemInstruction: { parts: [{ text: sys }] }, inputAudioTranscription: {}, outputAudioTranscription: {} };
      if (useAuto) setup.tools = [{ functionDeclarations: [{ name: "set_alarm", description: "Open Clock new-alarm screen prefilled after the user approves a recap. The user must press Save.", parameters: { type: "OBJECT", properties: { hour: { type: "INTEGER", description: "1-12 as the user said it" }, minute: { type: "INTEGER", description: "0-59" }, ampm: { type: "STRING", description: "AM or PM exactly as the user said. Ask if unclear." }, label: { type: "STRING" } }, required: ["hour", "minute", "ampm"] } },{ name: "set_timer", description: "Open Clock timer screen with a length, after the user approves a recap. The user must press Start.", parameters: { type: "OBJECT", properties: { hours: { type: "INTEGER" }, minutes: { type: "INTEGER" }, seconds: { type: "INTEGER" }, label: { type: "STRING" } } } },{ name: "dial_number", description: "Open the phone dialer with the number filled in, after the user approves a recap. The user must press the call button. Only a number the user said aloud.", parameters: { type: "OBJECT", properties: { number: { type: "STRING", description: "digits, optional leading +" }, name: { type: "STRING", description: "who it is, as the user said, optional" } }, required: ["number"] } },{ name: "open_maps", description: "Open the maps app search for a place or address, after the user approves a recap.", parameters: { type: "OBJECT", properties: { query: { type: "STRING" } }, required: ["query"] } },{ name: "open_settings", description: "Open a Settings screen after the user approves a recap. The user changes the setting herself.", parameters: { type: "OBJECT", properties: { screen: { type: "STRING", description: "wifi, bluetooth, display or sound" } }, required: ["screen"] } },{ name: "open_camera", description: "Open the camera app after the user approves a recap. The user presses the shutter." },{ name: "save_contact", description: "Open the new-contact screen with a name and number filled in, after the user approves a recap. The user presses Save. Only a name and number the user said aloud.", parameters: { type: "OBJECT", properties: { name: { type: "STRING" }, number: { type: "STRING", description: "digits, optional leading +" } }, required: ["name", "number"] } }] }];
      const now = Date.now();
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ uses: 1, expireTime: new Date(now + 10 * 60e3).toISOString(), newSessionExpireTime: new Date(now + 60e3).toISOString(), bidiGenerateContentSetup: setup }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.name) return json(r.status === 429 ? 429 : 502, { error: r.status === 429 ? "rate_limited" : "upstream_failed" });
      return json(200, { token: j.name, setup });
    }
    if (url.pathname === "/api/understand" && req.method === "POST") {
      if (!key) return json(503, { error: "key_not_set" });
      const buf = await req.arrayBuffer(); if (buf.byteLength > 6e6) return json(413, { error: "too_large" });
      let body; try { body = JSON.parse(new TextDecoder().decode(buf)); } catch { return json(400, { error: "bad_json" }); }
      if (!body.audio) return json(400, { error: "no_audio" });
      const model = env.GEMINI_MODEL || "gemini-3.1-flash-lite";
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt(body.lang, body.ctx || {}) }, { inlineData: { mimeType: (body.mime || "audio/webm").split(";")[0], data: body.audio } }] }], generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0 } }),
      });
      const j = await r.json();
      if (!r.ok) return json(r.status === 429 ? 429 : 502, { error: r.status === 429 ? "rate_limited" : "upstream_failed" });
      try { return json(200, JSON.parse(j.candidates[0].content.parts.map(p => p.text || "").join(""))); } catch { return json(502, { error: "bad_model_output" }); }
    }
    if (url.pathname === "/get/Saath-preview.apk") {
      const r = await env.ASSETS.fetch(req);
      if (r.status !== 200) return r;
      const h = new Headers(r.headers);
      h.set("Content-Type", "application/vnd.android.package-archive");
      h.set("Content-Disposition", 'attachment; filename="Saath-preview-debug.apk"');
      h.set("Cache-Control", "private, no-store");
      return new Response(r.body, { status: 200, headers: h });
    }
    return env.ASSETS.fetch(req);
  },
};
