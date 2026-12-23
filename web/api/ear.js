// Gives the caller's browser a short-lived pass to open its own line to AssemblyAI. The key stays here.
import { allowed, listeningPass } from "../lib/services.js";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!allowed(req.body?.code)) return res.status(401).json({ error: "wrong code" });
  try {
    return res.status(200).json({ token: await listeningPass() });
  } catch (error) {
    console.error(error.message);
    return res.status(502).json({ error: "listening is not set up" });
  }
}
