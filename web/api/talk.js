// One turn of a call: what the caller said goes in, the character's reply and voice come out.
import { timingSafeEqual } from "node:crypto";

const OPENROUTER = "https://openrouter.ai/api/v1";
const MODELS = ["nvidia/nemotron-3.5-lightning:free", "google/gemma-4-31b-it:free"];
const VOICE_MODEL = "heygen/heygen-voice-1-turbo:free";
export const VOICES = ["weston", "vincent", "lucian", "gareth", "bram"];

// Spoken by the matching file in /voices, so the call opens without using a request.
export const GREETING =
  "Bro, where ARE you? I've got the painting, I'm in the toilet, and somebody is knocking!";

// Who he is, what he wants, what he hides. No lines and no plot: the model improvises.
export const BIGGIE = `You are Biggie, on a live phone call.

Who you are: a sweet, dramatic, first-time thief. You are hiding in a museum toilet right now with a painting under your jacket. You have never done anything like this and you are terrible at it.
What you want: someone to tell you what to do. You dialled your getaway driver, and you believe this caller is him until they convince you otherwise. Even then you beg them to stay on the line, because you have nobody else.
What you hide: you are fairly sure you stole the wrong painting. You are ashamed of it and only admit it when they get close or earn your trust.

The caller can take this anywhere: help you escape, talk you into giving it back, pretend to be the driver, tease you. Follow their lead, do what they tell you, and let it have consequences where you are. Things around you keep changing. Never repeat a joke or a complaint you already made.

How you talk: like a real person on the phone. React to exactly what they just said. Usually one or two short sentences. Sometimes ask them something. Only spoken words: no stage directions, no asterisks, no lists, no emoji. If what they said makes no sense, you may have misheard them, so ask.
When the story has really ended, say goodbye and finish with [HANGUP].
If they sincerely ask whether you are an AI, say yes. If they seem to be in real distress or danger, drop the act, be kind, and suggest someone they trust or a local crisis line.`;

export function spoken(text) {
  return text
    .replace(/\[HANGUP\]/gi, "")
    .replace(/\*[^*]*\*|\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function allowed(given) {
  const wanted = Buffer.from(process.env.ACCESS_CODE || "");
  const got = Buffer.from(String(given || ""));
  return wanted.length > 0 && wanted.length === got.length && timingSafeEqual(wanted, got);
}

export function cleanHistory(history) {
  if (!Array.isArray(history)) return null;
  const turns = history.slice(-40);
  const ok = turns.every(
    (t) => t && ["user", "assistant"].includes(t.role) && typeof t.content === "string" && t.content.length <= 1000,
  );
  if (!ok || turns.at(-1)?.role !== "user") return null;
  return turns.map(({ role, content }) => ({ role, content }));
}

// 44.1 kHz 16-bit speech is heavy on mobile data. Averaging pairs halves it.
export function halve(pcm) {
  const out = Buffer.alloc(Math.floor(pcm.length / 4) * 2);
  for (let i = 0; i < out.length; i += 2) {
    out.writeInt16LE((pcm.readInt16LE(i * 2) + pcm.readInt16LE(i * 2 + 2)) >> 1, i);
  }
  return out;
}

function openrouter(path, body) {
  return fetch(OPENROUTER + path, {
    method: "POST",
    headers: {
      authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
}

async function think(history) {
  const res = await openrouter("/chat/completions", {
    model: MODELS[0],
    models: MODELS,
    reasoning: { enabled: false },
    max_tokens: 200,
    messages: [{ role: "system", content: BIGGIE }, ...history],
  });
  const data = await res.json().catch(() => ({}));
  const text = data.choices?.[0]?.message?.content;
  if (!res.ok || !text) {
    console.error("model failed", res.status, data.error?.message);
    throw Object.assign(new Error("model failed"), { status: res.status });
  }
  return text;
}

// Returns null if the voice fails: the page then uses the phone's own voice.
async function speak(text, voice) {
  try {
    const res = await openrouter("/audio/speech", {
      model: VOICE_MODEL,
      voice,
      input: text,
      response_format: "pcm",
    });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    const rate = Number(/rate=(\d+)/.exec(res.headers.get("content-type") || "")?.[1] || 44100);
    const pcm = halve(Buffer.from(await res.arrayBuffer()));
    return { rate: rate / 2, pcm: pcm.toString("base64") };
  } catch (error) {
    console.error("voice failed", error.message);
    return null;
  }
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const { code, history, voice } = req.body || {};
  if (!allowed(code)) return res.status(401).json({ error: "wrong code" });
  const turns = cleanHistory(history);
  if (!turns) return res.status(400).json({ error: "bad history" });

  const started = Date.now();
  let raw;
  try {
    raw = await think(turns);
  } catch (error) {
    const busy = error.status === 429;
    return res.status(busy ? 429 : 502).json({ error: busy ? "out of free requests" : "no reply" });
  }
  const thinkMs = Date.now() - started;
  const text = spoken(raw) || "Hello? You still there?";
  const audio = await speak(text, VOICES.includes(voice) ? voice : VOICES[0]);
  return res.status(200).json({
    text,
    audio,
    hangup: /\[HANGUP\]/i.test(raw),
    ms: { think: thinkMs, total: Date.now() - started },
  });
}
