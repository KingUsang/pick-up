// Runs the page and the functions locally:
// ACCESS_CODE=test GEMINI_API_KEY=... DEEPGRAM_API_KEY=... npm run dev
import http from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import court from "../api/court.js";
import ear from "../api/ear.js";

const root = join(import.meta.dirname, "..");
const api = { "/api/court": court, "/api/ear": ear };
const pages = { "/": ["index.html", "text/html; charset=utf-8"], "/ears.html": ["ears.html", "text/html; charset=utf-8"], "/mic.js": ["mic.js", "text/javascript"] };
http
  .createServer(async (req, res) => {
    const { pathname } = new URL(req.url, "http://x");
    if (api[pathname]) {
      let body = "";
      for await (const chunk of req) body += chunk;
      try { req.body = JSON.parse(body); } catch { req.body = {}; }
      res.status = (code) => ((res.statusCode = code), res);
      res.json = (data) => (res.setHeader("content-type", "application/json"), res.end(JSON.stringify(data)));
      return api[pathname](req, res);
    }
    if (!pages[pathname]) return (res.statusCode = 404), res.end("not found");
    res.setHeader("content-type", pages[pathname][1]);
    res.end(await readFile(join(root, pages[pathname][0])));
  })
  .listen(process.env.PORT || 3000, "127.0.0.1", () => console.log("ready"));
