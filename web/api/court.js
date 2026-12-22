// One moment in court: what the caller said goes in, what happens next streams out, voices included.
import { CHARGES, JUDGE, instructions, voiceOf } from "../lib/cast.js";
import { ServiceError, VOICE_RATE, allowed, speak, think } from "../lib/services.js";

export function readRequest(body) {
  const { mode, charge, other, history } = body || {};
  if (!["accused", "sue"].includes(mode) || !Array.isArray(history) || history.length > 40) return null;
  const ok = history.every(
    (t) => ["user", "assistant"].includes(t?.role) && typeof t.content === "string" && t.content.length <= 2000,
  );
  if (!ok || (history.length && history.at(-1).role !== "user")) return null;
  const known =
    typeof other?.name === "string" && /^[\p{L}\p{M}' .-]{1,30}$/u.test(other.name)
      ? { name: other.name, gender: other.gender === "woman" ? "woman" : "man" }
      : null;
  if (mode === "accused" && !CHARGES[charge]) return null;
  return {
    mode,
    charge: CHARGES[charge],
    other: mode === "accused" ? CHARGES[charge] : known,
    turn: history.filter((t) => t.role === "user").length,
    history: history.map(({ role, content }) => ({ role, content: role === "user" ? `CALLER: ${content}` : content })),
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!allowed(req.body?.code)) return res.status(401).json({ error: "wrong code" });
  const hearing = readRequest(req.body);
  if (!hearing) return res.status(400).json({ error: "bad request" });

  const started = Date.now();
  const since = () => Date.now() - started;
  const timing = { turn: hearing.turn };
  const gone = new AbortController();
  res.on?.("close", () => gone.abort());
  const signal = AbortSignal.any([gone.signal, AbortSignal.timeout(40000)]);
  const send = (event) => res.write(JSON.stringify(event) + "\n");

  let reply;
  try {
    const start = hearing.history.length ? [] : [{ role: "user", content: "CALLER: (on the line)" }];
    reply = await think([{ role: "system", content: instructions(hearing) }, ...start, ...hearing.history], signal);
  } catch (error) {
    if (gone.signal.aborted) return;
    const spent = error instanceof ServiceError && error.status === 429;
    console.error("hearing failed", error.message);
    return res.status(spent ? 429 : 502).json({ error: spent ? "ai quota used up" : "ai unavailable" });
  }
  timing.model = reply.model;

  res.setHeader("content-type", "application/x-ndjson; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.statusCode = 200;

  // Voices are requested the moment a line is written, but played in order.
  const queue = [];
  let wake = () => {};
  const push = (item) => (queue.push(item), wake());
  let other = hearing.other;
  const writing = (async () => {
    for await (const event of reply.events) {
      timing.firstLine ??= since();
      if (event.t === "call") other = event;
      const voice = event.who === "other" ? voiceOf(other?.gender) : JUDGE.voice;
      const audio = event.t === "line" ? speak(event.text, voice, signal) : null;
      audio?.catch(() => {});
      push({ event, audio });
    }
  })().then(() => push(null), (error) => push({ error }));

  try {
    for (;;) {
      while (!queue.length) await new Promise((resolve) => (wake = resolve));
      const item = queue.shift();
      if (!item) break;
      if (item.error) throw item.error;
      send(item.event);
      if (!item.audio) continue;
      for await (const chunk of await item.audio) {
        timing.firstSound ??= since();
        send({ t: "sound", data: Buffer.from(chunk).toString("base64") });
      }
      send({ t: "lineEnd" });
    }
    await writing;
    send({ t: "done", rate: VOICE_RATE });
  } catch (error) {
    if (gone.signal.aborted) return;
    timing.error = error.message;
    send({ t: "error", service: error.service || "court" });
  } finally {
    timing.total = since();
    console.log("hearing", JSON.stringify(timing));
    res.end();
  }
}
