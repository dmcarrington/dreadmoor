/** Serve api/score.ts locally for development: npm run dev:api
Reads DREADMOOR_GAME_SECRET (e.g. from .env.game-key.local) and VITE_RELAYS. */
import http from "node:http";
import * as api from "../api/score.js";

const port = Number(process.env.PORT || 8787);

http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const url = `http://${req.headers["x-forwarded-host"] || req.headers.host}${req.url}`;
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const request = new Request(url, { method: req.method, headers, body: req.method === "POST" ? Buffer.concat(chunks) : undefined });
  const handler = req.method === "POST" ? api.POST : api.GET;
  const out = await handler(request);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(port, () => console.log(`score api on http://localhost:${port}/api/score`));
