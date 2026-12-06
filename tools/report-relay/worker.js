// The bug report relay (D61): a Cloudflare Worker that emails the page's F9 reports to the
// project's inbox through Resend. The page can't call Resend itself (Resend allows no
// browser calls, and the key mustn't be in the page); the key is this Worker's secret.
// It passes the page's email on unparsed (the free tier's 10 ms of CPU won't parse a few MB),
// so it checks only the size and the origin. Resend's sandbox sender reaches only the key's
// own account's address, so all a misused relay can do is fill that inbox (as SOTN Co-op's
// key in its app, D144 there). Deploy: README.md beside this.
const RESEND = "https://api.resend.com/emails";
const MAX = 13 * 2 ** 20; // a 9 MB report, base64, and its email

export default {
  async fetch(request, env) {
    const origin = env.ORIGIN || "https://tucker-bower.github.io";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type",
      "Access-Control-Max-Age": "86400",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return new Response("POST a report here", { status: 405, headers: cors });
    if (request.headers.get("Origin") !== origin) return new Response("not from the page", { status: 403, headers: cors });
    const length = Number(request.headers.get("Content-Length") || 0);
    if (!length || length > MAX) return new Response("too big", { status: 413, headers: cors });
    const sent = await fetch(RESEND, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_KEY}`, "Content-Type": "application/json", "User-Agent": "mzm-coop-relay" },
      body: request.body,
    });
    return new Response(await sent.text(), { status: sent.status, headers: { ...cors, "Content-Type": "application/json" } });
  },
};
