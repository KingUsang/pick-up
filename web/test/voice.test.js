import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import voice, { mayRead } from "../api/voice.js";

process.env.ACCESS_CODE = "secret";
async function call(method, name, headers = {}, body) {
  const res = { status(c) { this.code = c; return this; }, json(d) { this.data = d; return this; } };
  await voice({ method, query: { name }, headers, body }, res);
  return res.code;
}

test("the access code cannot read recordings", async () => {
  delete process.env.VOICE_KEY_HASH;
  assert.equal(mayRead(""), false);
  process.env.VOICE_KEY_HASH = createHash("sha256").update("reader").digest("hex");
  assert.equal(mayRead("reader"), true);
  assert.equal(await call("GET", "", { "x-access-code": "secret", "x-voice-key": "secret" }), 401);
  assert.equal(await call("DELETE", "voice/1797957970594.wav", {}), 401);
});

test("only named recordings with content are saved", async () => {
  assert.equal(await call("POST", "voice/1797957970594.wav", {}, Buffer.from("x")), 401);
  const ok = { "x-access-code": "secret" };
  assert.equal(await call("POST", "../index.html", ok, Buffer.from("x")), 400);
  assert.equal(await call("POST", "voice/1797957970594.wav", ok, Buffer.alloc(0)), 400);
});
