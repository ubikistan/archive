/*
 * UBIK on air (prototypes/on-air/): the two things that page cannot do from a static site.
 *
 *   GET  /onair/status          what is switched on, and what is left of today's allowance
 *   POST /onair/tts  {text}     one line in UBIK's voice: ElevenLabs "Liam" on Eleven v4 through fal, with word timings
 *   POST /onair/chat {input}    UBIK's reply to a viewer, from the Anthropic API
 *
 *   GET  /onair/aloud?p=/aloud/…  ubik.gold's recording of the edition, passed on with CORS
 *
 * Both spend the archive's own keys (FAL_KEY, or ELEVEN_API_KEY with ELEVEN_VOICE_ID for a cloned voice, and ANTHROPIC_API_KEY), so both are capped: a daily allowance for
 * everyone together and an hourly one per visitor, kept in KV. Every spoken line is cached for 30 days, so a
 * line many visitors hear is paid for once. Only pages on the archive's own origins may call.
 */
import { PROFILE } from "./onair_profile.js";
const VOICE_ID = "TX3LPaxmHKxFdv7VOQHJ";            // Liam, per ubik.gold/studio/voices/ubik.json
const FAL_TTS = "https://fal.run/elevenlabs/tts/eleven-v4";
const CHAT_MODEL = "claude-haiku-5-5";
const DAY_CHARS = 30000;                            // new characters of speech per day, everyone together
const DAY_CHATS = 300;                              // chat replies per day, everyone together
const HOUR_LINES = 150;                             // newly spoken lines per visitor per hour (lines already recorded are free and not counted)
const HOUR_CHATS = 30;                              // chat replies per visitor per hour
const MAX_LINE = 420, MAX_INPUT = 90000;

const day = () => new Date().toISOString().slice(0, 10);
const num = async (env, k) => parseInt((await env.KV.get(k)) || "0", 10);
async function perHour(env, key, max) {
  const k = `oa:h:${key}:${Math.floor(Date.now() / 3600_000)}`, n = await num(env, k);
  if (n >= max) return false;
  await env.KV.put(k, String(n + 1), { expirationTtl: 3700 });
  return true;
}
async function sha(text) {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 24);
}
function b64(buf) { let s = ""; const a = new Uint8Array(buf); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }
function timings(chars, a, b) {                     // character timings -> words [start, end, word] and chars [char, start, end], dropping [tags]
  const words = [], out = []; let cur = "", s0 = 0, e0 = 0, tag = false;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (ch === "[") tag = true;
    if (tag) { if (ch === "]") tag = false; continue; }
    out.push([ch, +a[i].toFixed(3), +b[i].toFixed(3)]);
    if (/\s/.test(ch)) { if (cur) { words.push([+s0.toFixed(3), +e0.toFixed(3), cur]); cur = ""; } continue; }
    if (!cur) s0 = a[i];
    cur += ch; e0 = b[i];
  }
  if (cur) words.push([+s0.toFixed(3), +e0.toFixed(3), cur]);
  return { words, chars: out };
}
// One line of speech. With ELEVEN_API_KEY and ELEVEN_VOICE_ID set, a cloned ElevenLabs voice (trained on ubik-voice.wav) speaks it;
// otherwise "Liam" through fal. Returns { buf, words, chars } or throws a status number.
async function synth(env, text) {
  if (env.ELEVEN_API_KEY && env.ELEVEN_VOICE_ID) {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${String(env.ELEVEN_VOICE_ID).trim()}/with-timestamps`, { method: "POST",
      headers: { "xi-api-key": String(env.ELEVEN_API_KEY).trim(), "Content-Type": "application/json" }, body: JSON.stringify({ text, model_id: env.ELEVEN_MODEL || "eleven_v4" }) });
    if (!r.ok) throw r.status;
    const j = await r.json(), al = j.alignment || {}, bin = atob(j.audio_base64), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return { buf: u.buffer, ...timings(al.characters || [], al.character_start_times_seconds || [], al.character_end_times_seconds || []) };
  }
  const r = await fetch(FAL_TTS, { method: "POST", headers: { Authorization: "Key " + String(env.FAL_KEY).trim(), "Content-Type": "application/json" }, body: JSON.stringify({ text, voice: VOICE_ID, timestamps: true }) });
  if (!r.ok) throw r.status;
  const j = await r.json(), a = await fetch(j.audio.url);
  if (!a.ok) throw a.status;
  let ch = [], s = [], e = [];
  for (const c of j.timestamps || []) { ch = ch.concat(c.characters || []); s = s.concat(c.character_start_times_seconds || []); e = e.concat(c.character_end_times_seconds || []); }
  return { buf: await a.arrayBuffer(), ...timings(ch, s, e) };
}

// ---- the daily brief: a few times a day UBIK reads the news (a web search on the archive's Anthropic key) and writes what he would say about it.
// Every visitor gets the same brief, so his remarks are about today and their recordings are shared.
const BRIEF_MODEL = "claude-sonnet-5-5", BRIEF_HOURS = 8, BRIEF_RUNS_A_DAY = 6;
const clip = (v, n) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, n);
async function makeBrief(env) {
  const task = `MODE: PREP. English. Today is ${day()}. No audience. Your memory blocks are empty: no thesis book and nothing on the record yet.

Task, a short form of DAILY PREP for office hours. Search the web for the most important news of the last 48 hours across geopolitics, the economy, society and technology, from named outlets. Prefer the wire services and the large papers and broadcasters (Reuters, AP, AFP, Bloomberg, the Financial Times, the BBC and their like) over roundups, aggregators and price trackers, and give the original outlet as the source. Choose the ten items that matter most and make them varied: no more than four on one subject.
Reply with only a JSON array of 10 objects and nothing else:
{"headline": up to 60 characters, "gist": one plain sentence on what happened, naming the outlet, "status": "confirmed" (several outlets) | "reported" (one outlet) | "x-only" (circulating on X, a rumour), "source": {"title": outlet, "url": https address}, "text": what you say about it unprompted during office hours, in your own manner, three or four spoken sentences and at most 70 words, "cue": a mood and a gesture from your profile, for example "sceptical, opens hands"}.
For "text": say what happened in a clause, then your read. Use your method as a habit and never the same way twice: sometimes the players and what each can afford, sometimes the historical case and where it breaks, sometimes your own round number with a horizon and what would move it, and in at least three items a plain take with no number at all. End about half of them on a question for the room. One touch of your country or your temperament in two or three items, no more. Do not open two items the same way.
The limits of your profile hold for every item. Never invent a fact or a quote. Label a rumour as a rumour. No probability on the price of any asset or token, no advice on what to buy or sell, nothing on the UBIK token. No odds on a named person's death or illness.`;
  const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": String(env.ANTHROPIC_API_KEY).trim(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: BRIEF_MODEL, max_tokens: 16000, system: [{ type: "text", text: PROFILE, cache_control: { type: "ephemeral" } }],
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 6 }], messages: [{ role: "user", content: task }] }) });
  if (!r.ok) throw new Error("model " + r.status);
  const j = await r.json(), text = (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
  const m = text.match(/\[\s*\{[\s\S]*\}\s*\]/); if (!m) throw new Error("no items (" + j.stop_reason + ")");
  const items = [];
  for (const x of JSON.parse(m[0])) {
    if (!x || typeof x.text !== "string") continue;
    const say = x.text.split("\n").filter((l) => !/^\s*(CUE|NOTE|GO)\s*:/i.test(l)).join(" "), u = x.source && typeof x.source.url === "string" && /^https:\/\/[^\s"<>]+$/.test(x.source.url) ? x.source.url.slice(0, 300) : null;
    if (clip(say, 700).length < 40) continue;
    items.push({ headline: clip(x.headline, 80), gist: clip(x.gist, 260), status: ["confirmed", "reported", "x-only"].includes(x.status) ? x.status : "reported",
      source: u ? { title: clip(x.source.title, 80), url: u } : null, text: clip(say, 700), cue: clip(x.cue, 60) });
  }
  if (items.length < 4) throw new Error("too few items");
  return { at: Date.now(), day: day(), items: items.slice(0, 10) };
}

export async function handle(req, url, env, cors, origin, allowed) {
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  try {
    if (!env.KV) return reply(503, { error: "Not switched on." });
    const clone = !!(env.ELEVEN_API_KEY && env.ELEVEN_VOICE_ID), voice = !!env.FAL_KEY || clone, talk = !!env.ANTHROPIC_API_KEY, d = day();
    if (req.method === "GET" && url.pathname === "/onair/status") {
      const [c, n] = await Promise.all([num(env, `oa:c:${d}`), num(env, `oa:n:${d}`)]);
      return reply(200, { ok: true, clone, voice: voice && c < DAY_CHARS, chat: talk && n < DAY_CHATS, left: { chars: Math.max(0, DAY_CHARS - c), chats: Math.max(0, DAY_CHATS - n) } });
    }
    if (req.method === "GET" && url.pathname === "/onair/aloud") {       // the edition read aloud, passed on from ubik.gold so the page may analyse its sound
      const p = url.searchParams.get("p") || "";
      if (!/^\/aloud\/[\w.-]+(\?[\w=&.-]*)?$/.test(p)) return reply(400, { error: "Bad request." });
      const r = await fetch("https://ubik.gold" + p, { cf: { cacheTtl: 3600, cacheEverything: true } });
      if (!r.ok) return reply(502, { error: "ubik.gold answered " + r.status + "." });
      return new Response(r.body, { status: 200, headers: { ...cors, "Content-Type": "audio/mpeg", "Cache-Control": "public, max-age=3600" } });
    }
    if (url.pathname === "/onair/brief") {
      const b = await env.KV.get("oa:brief", { type: "json" }), stale = !b || Date.now() - b.at > BRIEF_HOURS * 3600e3;
      if (req.method === "GET" || !stale) return reply(200, { brief: b || null, stale: stale && talk });
      if (req.method !== "POST" || !allowed.includes(origin)) return reply(403, { error: "Use the page on the archive." });
      if (!talk) return reply(503, { error: "No model key.", code: "off" });
      if (await env.KV.get("oa:brief:lock")) return reply(200, { brief: b || null, busy: true });        // someone else's visit is already fetching it
      const runs = await num(env, `oa:b:${d}`);
      if (runs >= BRIEF_RUNS_A_DAY) return reply(200, { brief: b || null, stale: false });
      await Promise.all([env.KV.put("oa:brief:lock", "1", { expirationTtl: 300 }), env.KV.put(`oa:b:${d}`, String(runs + 1), { expirationTtl: 3 * 86400 })]);
      try { const nb = await makeBrief(env); await env.KV.put("oa:brief", JSON.stringify(nb)); await env.KV.delete("oa:brief:lock"); return reply(200, { brief: nb, fresh: true }); }
      catch (e) { await env.KV.delete("oa:brief:lock"); return reply(502, { error: "The brief did not come through: " + String(e && e.message || e).slice(0, 120), brief: b || null }); }
    }
    if (req.method !== "POST") return reply(404, { error: "Not found." });
    if (!allowed.includes(origin)) return reply(403, { error: "Use the page on the archive." });
    const ip = req.headers.get("CF-Connecting-IP") || "unknown";
    let body; try { body = await req.json(); } catch { return reply(400, { error: "Bad request." }); }

    if (url.pathname === "/onair/tts") {
      if (!voice) return reply(503, { error: "No voice key.", code: "off" });
      const text = String(body.text || "").trim().slice(0, MAX_LINE);
      if (!text) return reply(400, { error: "Nothing to say." });
      const h = await sha((clone ? String(env.ELEVEN_VOICE_ID).trim() : VOICE_ID) + "|v2|" + text);
      const [hit, hw] = await Promise.all([env.KV.get("oa:a:" + h, { type: "arrayBuffer" }), env.KV.get("oa:w:" + h, { type: "json" })]);
      if (hit && hw) return reply(200, { words: hw.words, chars: hw.chars, audio: b64(hit), cached: true });
      if (!await perHour(env, "t:" + ip, HOUR_LINES)) return reply(429, { error: "That is a lot of talking. Try again in an hour.", code: "rate_limited" });
      const used = await num(env, `oa:c:${d}`);
      if (used + text.length > DAY_CHARS) return reply(429, { error: "Today's voice allowance is used up.", code: "allowance" });
      await env.KV.put(`oa:c:${d}`, String(used + text.length), { expirationTtl: 3 * 86400 });
      let out;
      try { out = await synth(env, text); } catch (e) { return reply(502, { error: "The voice service answered " + e + ".", code: "upstream_error" }); }
      await Promise.all([env.KV.put("oa:a:" + h, out.buf, { expirationTtl: 30 * 86400 }), env.KV.put("oa:w:" + h, JSON.stringify({ words: out.words, chars: out.chars }), { expirationTtl: 30 * 86400 })]);
      return reply(200, { words: out.words, chars: out.chars, audio: b64(out.buf) });
    }

    if (url.pathname === "/onair/chat") {
      if (!talk) return reply(503, { error: "No chat key.", code: "off" });
      if (!await perHour(env, "c:" + ip, HOUR_CHATS)) return reply(429, { error: "That is a lot of questions. Try again in an hour.", code: "rate_limited" });
      const n = await num(env, `oa:n:${d}`);
      if (n >= DAY_CHATS) return reply(429, { error: "Today's chat allowance is used up.", code: "rate_limited" });
      const turns = typeof body.input === "string" ? [{ role: "user", content: body.input }] : Array.isArray(body.input) ? body.input : [];
      const msgs = []; let size = 0;
      for (const t of turns) {
        if (!t || (t.role !== "user" && t.role !== "assistant") || typeof t.content !== "string") continue;
        size += t.content.length;
        if (msgs.length && msgs[msgs.length - 1].role === t.role) msgs[msgs.length - 1].content += "\n\n" + t.content; else msgs.push({ role: t.role, content: t.content });
      }
      // The page sends his whole profile as the first turn. It goes to the model as its standing instructions, cached, so each reply does not pay for it in full.
      let sys = "";
      if (turns.length > 1 && turns[0] && turns[0].role === "user" && typeof turns[0].content === "string" && turns[0].content.length > 4000) {
        sys = turns[0].content; msgs.length = 0;
        for (const t of turns.slice(1)) {
          if (!t || (t.role !== "user" && t.role !== "assistant") || typeof t.content !== "string") continue;
          if (msgs.length && msgs[msgs.length - 1].role === t.role) msgs[msgs.length - 1].content += "\n\n" + t.content; else msgs.push({ role: t.role, content: t.content });
        }
      }
      if (!msgs.length || msgs[msgs.length - 1].role !== "user" || size > MAX_INPUT) return reply(400, { error: "Bad request." });
      await env.KV.put(`oa:n:${d}`, String(n + 1), { expirationTtl: 3 * 86400 });
      const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": String(env.ANTHROPIC_API_KEY).trim(), "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify(sys ? { model: CHAT_MODEL, max_tokens: 1500, system: [{ type: "text", text: sys, cache_control: { type: "ephemeral" } }], messages: msgs } : { model: CHAT_MODEL, max_tokens: 1500, messages: msgs }) });
      if (!r.ok) return reply(502, { error: "The model answered " + r.status + ".", code: r.status === 429 ? "rate_limited" : "upstream_error" });
      const j = await r.json();
      return reply(200, { text: (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("").trim(), stop: j.stop_reason, usage: j.usage });
    }
    return reply(404, { error: "Not found." });
  } catch (e) {
    return reply(500, { error: "The desk tripped on that: " + String(e && e.message || e).slice(0, 160), code: "upstream_error" });
  }
}
