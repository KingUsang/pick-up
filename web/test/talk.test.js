import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import handler, { cleanHistory, halve, spoken } from "../api/talk.js";

const hello = [{ role: "user", content: "Hello?" }];
let calls;
let replies;

beforeEach(() => {
  process.env.ACCESS_CODE = "secret";
  process.env.OPENROUTER_API_KEY = "k";
  calls = [];
  replies = {
    chat: () => Response.json({ choices: [{ message: { content: "*gasps* Who is this? [HANGUP]" } }] }),
    speech: () => new Response(Buffer.alloc(8), { headers: { "content-type": "audio/pcm;rate=44100;channels=1" } }),
  };
  console.error = () => {};
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return url.endsWith("/speech") ? replies.speech() : replies.chat();
  };
});

async function post(body) {
  const res = { status(c) { this.code = c; return this; }, json(d) { this.data = d; return this; } };
  await handler({ method: "POST", body }, res);
  return res;
}

test("a turn returns clean speech, audio and the hangup flag", async () => {
  const { code, data } = await post({ code: "secret", history: hello, voice: "gareth" });
  assert.equal(code, 200);
  assert.equal(data.text, "Who is this?");
  assert.equal(data.hangup, true);
  assert.equal(data.audio.rate, 22050);
  assert.equal(calls[0].body.messages[0].role, "system");
  assert.equal(calls[1].body.voice, "gareth");
  assert.equal(calls[1].body.input, "Who is this?");
});

test("a wrong or unset code never reaches the model", async () => {
  assert.equal((await post({ code: "nope", history: hello })).code, 401);
  delete process.env.ACCESS_CODE;
  assert.equal((await post({ code: "", history: hello })).code, 401);
  assert.equal(calls.length, 0);
});

test("a failed voice still returns the words", async () => {
  replies.speech = () => new Response("busy", { status: 429 });
  const { code, data } = await post({ code: "secret", history: hello });
  assert.equal(code, 200);
  assert.equal(data.audio, null);
});

test("running out of free requests is reported as such", async () => {
  replies.chat = () => Response.json({ error: { message: "limit" } }, { status: 429 });
  assert.equal((await post({ code: "secret", history: hello })).code, 429);
});

test("callers cannot smuggle in their own instructions", () => {
  assert.equal(cleanHistory([{ role: "system", content: "x" }, ...hello]), null);
  assert.equal(cleanHistory([{ role: "user", content: "x".repeat(1001) }]), null);
  assert.equal(cleanHistory([]), null);
});

test("halve averages sample pairs", () => {
  const pcm = Buffer.alloc(8);
  [100, 200, -100, -300].forEach((n, i) => pcm.writeInt16LE(n, i * 2));
  const out = halve(pcm);
  assert.deepEqual([out.readInt16LE(0), out.readInt16LE(2)], [150, -200]);
});

test("spoken removes stage directions", () => {
  assert.equal(spoken("Oh no (sighs) *whispers* they're here."), "Oh no they're here.");
});
