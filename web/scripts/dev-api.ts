/** Serve the api/ functions locally for development: npm run dev:api
Reads DREADMOOR_GAME_SECRET (e.g. from .env.game-key.local), VITE_RELAYS and
VITE_LIGHTNING_ADDRESS from the environment. */
import http from "node:http";
import * as score from "../api/score.js";
import * as zap from "../api/zap.js";

const routes: Record<string, { GET?: (r: Request) => Promise<Response>; POST?: (r: Request) => Promise<Response> }> = {
  "/api/score": score,
  "/api/zap": zap,
};
const port = Number(process.env.PORT || 8787);

http.createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const url = `http://${req.headers["x-forwarded-host"] || req.headers.host}${req.url}`;
  const route = routes[new URL(url).pathname];
  const handler = route && (req.method === "POST" ? route.POST : route.GET);
  if (!handler) {
    res.writeHead(404).end();
    return;
  }
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
  const request = new Request(url, { method: req.method, headers, body: req.method === "POST" ? Buffer.concat(chunks) : undefined });
  const out = await handler(request);
  res.writeHead(out.status, Object.fromEntries(out.headers));
  res.end(Buffer.from(await out.arrayBuffer()));
}).listen(port, () => console.log(`api on http://localhost:${port}/api/{score,zap}`));
