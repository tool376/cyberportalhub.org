// Netlify Function: persistent "people played" counter for quiz.html
// GET  -> returns current count
// POST -> adds 1 (only for genuine requests from the site, with per-IP limits), returns count
import { getStore } from "@netlify/blobs";
import { createHash } from "node:crypto";

const KEY = "total";
const HOURLY_MAX = 200;  // max counted plays per IP per hour (generous: shared office/class IPs)
const DAILY_MAX = 600;   // max counted plays per IP per day

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

// POST must come from our own pages (browser sends Origin/Referer) and carry our header.
function fromOurSite(req) {
  if (req.headers.get("x-quiz-play") !== "1") return false;
  const src = req.headers.get("origin") || req.headers.get("referer") || "";
  let host = "";
  try { host = new URL(src).hostname; } catch (e) { return false; }
  return host === "cyberportalhub.org" || host.endsWith(".cyberportalhub.org") ||
         host.endsWith(".netlify.app") || host === "localhost";
}

// Per-IP hourly + daily limits. IP is stored only as a salted hash.
async function withinLimits(store, ip) {
  if (!ip) return true;
  const h = createHash("sha256").update("cph-quiz|" + ip).digest("hex").slice(0, 24);
  const iso = new Date().toISOString();
  const hourKey = "rl/h/" + h + "/" + iso.slice(0, 13);
  const dayKey = "rl/d/" + h + "/" + iso.slice(0, 10);
  const [hv, dv] = await Promise.all([store.get(hourKey), store.get(dayKey)]);
  const hn = parseInt(hv, 10) || 0;
  const dn = parseInt(dv, 10) || 0;
  if (hn >= HOURLY_MAX || dn >= DAILY_MAX) return false;
  await Promise.all([store.set(hourKey, String(hn + 1)), store.set(dayKey, String(dn + 1))]);
  return true;
}

export default async (req, context) => {
  if (req.method !== "GET" && req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }
  if (req.method === "POST" && !fromOurSite(req)) {
    return json({ error: "Forbidden" }, 403);
  }
  try {
    const store = getStore("quiz-counter");
    let n = parseInt(await store.get(KEY), 10);
    if (!Number.isFinite(n) || n < 0) n = 0;
    let counted = false;
    if (req.method === "POST") {
      const ip = (context && context.ip) || req.headers.get("x-nf-client-connection-ip") || "";
      if (await withinLimits(store, ip)) {
        n += 1;
        await store.set(KEY, String(n));
        counted = true;
      }
    }
    return json({ count: n, counted: counted });
  } catch (e) {
    return json({ error: "Counter unavailable" }, 500);
  }
};
