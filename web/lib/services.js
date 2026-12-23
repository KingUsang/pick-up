// The outside services: Gemini thinks, Deepgram speaks, AssemblyAI listens.
import { timingSafeEqual } from "node:crypto";
import { FORM, eventsFrom } from "./events.js";

const GEMINI = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const DEEPGRAM = "https://api.deepgram.com/v1";
export const MODELS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"];
const PATIENCE = 1500;
const GIVE_UP = 12000;
export const VOICE_RATE = 16000;

export class ServiceError extends Error {
  constructor(service, status, detail) {
    super(`${service} ${status} ${String(detail).slice(0, 300)}`);
    this.service = service;
    this.status = status;
  }
}

export function allowed(given) {
  const wanted = Buffer.from(process.env.ACCESS_CODE || "");
  const got = Buffer.from(String(given || ""));
  return wanted.length > 0 && wanted.length === got.length && timingSafeEqual(wanted, got);
}

async function* ask(model, messages, signal) {
  const res = await fetch(GEMINI, {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.GEMINI_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      max_tokens: 500,
      reasoning_effort: "none",
      response_format: { type: "json_schema", json_schema: { name: "court", schema: FORM } },
    }),
    signal,
  });
  if (!res.ok) throw new ServiceError(model, res.status, await res.text());
  yield* eventsFrom(textFrom(res.body));
}

// A silent phone line feels broken. If a model fails, or says nothing for PATIENCE ms, the next one
// is asked as well, and whoever produces something first carries on alone.
export async function think(messages, signal, ask1 = ask) {
  const runs = MODELS.map((model) => ({ model, stop: new AbortController() }));
  const late = setTimeout(() => runs.forEach((run) => run.stop.abort(new ServiceError(run.model, 504, "no answer"))), GIVE_UP);
  let hurry;
  const firsts = runs.map(async (run, i) => {
    if (i) await new Promise((go) => ((hurry = go), setTimeout(go, PATIENCE)));
    run.stop.signal.throwIfAborted();
    run.events = ask1(run.model, messages, AbortSignal.any([signal, run.stop.signal]));
    try {
      const { value, done } = await run.events.next();
      if (done) throw new ServiceError(run.model, 502, "empty reply");
      return { run, value };
    } catch (error) {
      if (!run.stop.signal.aborted) console.error(error.message.replace(/\s+/g, " "));
      hurry?.();
      throw error;
    }
  });
  let first;
  try {
    first = await Promise.any(firsts);
  } catch (all) {
    throw all.errors.find((e) => e.status === 429) || all.errors[0];
  } finally {
    clearTimeout(late);
  }
  for (const run of runs) if (run !== first.run) run.stop.abort();
  return {
    model: first.run.model,
    events: (async function* () {
      yield first.value;
      yield* first.run.events;
    })(),
  };
}

export async function* textFrom(body) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true });
    for (let cut; (cut = buffer.indexOf("\n")) >= 0; buffer = buffer.slice(cut + 1)) {
      const line = buffer.slice(0, cut).trim();
      if (!line.startsWith("data: {")) continue;
      const text = JSON.parse(line.slice(6)).choices?.[0]?.delta?.content;
      if (text) yield text;
    }
  }
}

// 8-bit mu-law at 16 kHz: clear speech at a third of the mobile data of plain audio.
export async function speak(text, voice, signal) {
  const query = new URLSearchParams({ model: voice, encoding: "mulaw", sample_rate: VOICE_RATE, container: "none" });
  const res = await fetch(`${DEEPGRAM}/speak?${query}`, {
    method: "POST",
    headers: { authorization: `Token ${process.env.DEEPGRAM_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({ text }),
    signal,
  });
  if (!res.ok) throw new ServiceError("deepgram voice", res.status, await res.text());
  return res.body;
}

// The pass opens one listening line. Fifteen minutes is longer than any hearing, and stops a
// forgotten tab from using up the credit.
export async function listeningPass() {
  const res = await fetch("https://token.assemblyai.com/v1/token", {
    method: "POST",
    headers: { authorization: process.env.ASSEMBLYAI_API_KEY || "", "content-type": "application/json" },
    body: JSON.stringify({ product: "streaming", expires_in_seconds: 60, max_session_duration_seconds: 900 }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new ServiceError("assemblyai pass", res.status, await res.text());
  return (await res.json()).token;
}
