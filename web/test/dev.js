// Runs the page and the function locally: ACCESS_CODE=test OPENROUTER_API_KEY=... npm run dev
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import handler from "../api/talk.js";

const root = join(import.meta.dirname, "..");
const types = { ".html": "text/html; charset=utf-8", ".mp3": "audio/mpeg" };
http
  .createServer(async (req, res) => {
    const path = new URL(req.url, "http://x").pathname;
    if (path === "/api/talk") {
      let body = "";
      for await (const chunk of req) body += chunk;
      try { req.body = JSON.parse(body); } catch { req.body = {}; }
      res.status = (code) => ((res.statusCode = code), res);
      res.json = (data) => (res.setHeader("content-type", "application/json"), res.end(JSON.stringify(data)));
      return handler(req, res);
    }
    try {
      const file = join(root, normalize(path === "/" ? "/index.html" : path));
      if (!types[extname(file)]) throw new Error("not served");
      res.setHeader("content-type", types[extname(file)]);
      res.end(await readFile(file));
    } catch {
      res.statusCode = 404;
      res.end("not found");
    }
  })
  .listen(process.env.PORT || 3000, "127.0.0.1", () => console.log("ready"));
