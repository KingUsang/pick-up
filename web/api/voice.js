// Keeps listening-test recordings in private storage. Anyone with the access code can add one;
// only the holder of the separate voice key can list, read or delete them.
import { createHash, timingSafeEqual } from "node:crypto";
import { del, get, list, put } from "@vercel/blob";
import { allowed } from "../lib/services.js";

const FILE = /^voice\/\d{13}\.(wav|txt)$/;
const TYPES = { wav: "audio/wav", txt: "text/plain; charset=utf-8" };

export function mayRead(key) {
  const wanted = Buffer.from(process.env.VOICE_KEY_HASH || "", "hex");
  const got = createHash("sha256").update(String(key || "")).digest();
  return wanted.length === got.length && timingSafeEqual(wanted, got);
}

export default async function handler(req, res) {
  const name = String(req.query?.name || "");
  try {
    if (req.method === "POST") {
      if (!allowed(req.headers["x-access-code"])) return res.status(401).json({ error: "wrong code" });
      if (!FILE.test(name) || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: "bad recording" });
      await put(name, req.body, { access: "private", contentType: TYPES[name.slice(-3)] });
      return res.status(200).json({ saved: true });
    }
    if (!mayRead(req.headers["x-voice-key"])) return res.status(401).json({ error: "wrong key" });
    if (req.method === "GET" && !name) {
      const { blobs } = await list({ prefix: "voice/" });
      return res.status(200).json(blobs.map(({ pathname, size }) => ({ name: pathname, size })));
    }
    if (!FILE.test(name)) return res.status(400).json({ error: "bad name" });
    if (req.method === "DELETE") {
      await del(name);
      return res.status(200).json({ deleted: true });
    }
    const file = await get(name, { access: "private" });
    if (!file) return res.status(404).json({ error: "not found" });
    res.setHeader("content-type", file.blob.contentType);
    return res.end(Buffer.from(await new Response(file.stream).arrayBuffer()));
  } catch (error) {
    console.error("voice storage", error.message);
    return res.status(502).json({ error: "storage failed" });
  }
}
