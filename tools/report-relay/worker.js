// The bug report relay (D61, #23): a Cloudflare Worker that emails the page's F9 reports to
// the project's inbox through Resend. The page sends raw base64-encoded `.json.gz` bytes with
// short metadata headers (`X-Report-Name`, `X-Report-Version`, `X-Report-Note`). The Worker
// builds the entire Resend JSON envelope server-side with fixed `from`, fixed `to`, and a
// fixed `[MZM] MZM Co-op player report ...` subject — so nobody can forge subjects into SOTN
// Co-op's nightly fetcher or turn this into an open relay — while validating base64 bytes and
// size in a streaming TransformStream (<1 ms CPU on the free tier).
const RESEND = "https://api.resend.com/emails";
const SEND_FROM = "MZM Co-op <onboarding@resend.dev>";
const REPORT_EMAIL = "sotncoop@gmail.com";
const MAX = 13 * 2 ** 20; // a 9 MB gzipped report, base64-encoded
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT = 5;
const ipHits = new Map();

const SAFE_NAME = /^[A-Za-z0-9._-]{1,64}$/;
const SAFE_VER = /^[A-Za-z0-9._+-]{1,32}$/;

function isBase64Byte(b) {
  return (b >= 65 && b <= 90) || (b >= 97 && b <= 122) || (b >= 48 && b <= 57) || b === 43 || b === 47 || b === 61;
}

function allowIp(ip, now = Date.now()) {
  if (!ip) return true;
  const recent = (ipHits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    ipHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  ipHits.set(ip, recent);
  if (ipHits.size > 1000) {
    for (const [k, v] of ipHits) if (!v.some((t) => now - t < RATE_WINDOW_MS)) ipHits.delete(k);
  }
  return true;
}

function safeNote(raw) {
  if (!raw) return "(no note)";
  try {
    const s = decodeURIComponent(raw).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "").slice(0, 300).trim();
    return s || "(no note)";
  } catch {
    return "(no note)";
  }
}

export default {
  async fetch(request, env) {
    const origin = env.ORIGIN || "https://tucker-bower.github.io";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "content-type, x-report-name, x-report-version, x-report-note",
      "Access-Control-Max-Age": "86400",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    if (request.method !== "POST") return new Response("POST a report here", { status: 405, headers: cors });
    if (request.headers.get("Origin") !== origin) return new Response("not from the page", { status: 403, headers: cors });
    const ip = request.headers.get("CF-Connecting-IP") || "";
    if (!allowIp(ip)) return new Response("too many reports", { status: 429, headers: cors });

    const lenHeader = request.headers.get("Content-Length");
    if (lenHeader !== null) {
      const length = Number(lenHeader);
      if (!Number.isFinite(length) || length <= 0 || length > MAX) {
        return new Response("invalid size", { status: 413, headers: cors });
      }
    }
    if (!request.body) return new Response("empty body", { status: 400, headers: cors });

    const rawName = (request.headers.get("X-Report-Name") || "").trim();
    const rawVer = (request.headers.get("X-Report-Version") || "").trim();
    const name = SAFE_NAME.test(rawName) ? rawName : `mzm-coop-report-${Date.now()}`;
    const version = SAFE_VER.test(rawVer) ? rawVer : "unknown";
    const note = safeNote(request.headers.get("X-Report-Note") || "");
    // Subject is constructed server-side and NEVER contains the words "bug report" (SOTN Co-op's).
    const subject = `[MZM] MZM Co-op player report ${name} (${version})`;
    const text = `Project: mzm-coop (Metroid Zero Mission co-op), not SOTN Co-op.\n\n${note}`;
    const enc = new TextEncoder();
    const prefix = enc.encode(
      `{"from":${JSON.stringify(SEND_FROM)},"to":[${JSON.stringify(REPORT_EMAIL)}],"subject":${JSON.stringify(subject)},` +
      `"text":${JSON.stringify(text)},"headers":{"X-Mzm-Coop-Report":${JSON.stringify(name)}},` +
      `"tags":[{"name":"project","value":"mzm-coop"}],"attachments":[{"filename":${JSON.stringify(`${name}.json.gz`)},"content":"`,
    );
    const suffix = enc.encode(`"}]}`);

    let total = 0;
    const { readable, writable } = new TransformStream({
      start(controller) {
        controller.enqueue(prefix);
      },
      transform(chunk, controller) {
        const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
        total += bytes.length;
        if (total > MAX) throw new Error("too big");
        for (let i = 0; i < bytes.length; i++) {
          if (!isBase64Byte(bytes[i])) throw new Error("invalid base64");
        }
        controller.enqueue(bytes);
      },
      flush(controller) {
        if (total === 0) throw new Error("empty");
        controller.enqueue(suffix);
      },
    });

    const pipe = request.body.pipeTo(writable);
    let sent;
    try {
      const [res] = await Promise.all([
        fetch(RESEND, {
          method: "POST",
          headers: { Authorization: `Bearer ${env.RESEND_KEY}`, "Content-Type": "application/json", "User-Agent": "mzm-coop-relay" },
          body: readable,
        }),
        pipe,
      ]);
      sent = res;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "bad body";
      const status = msg === "too big" ? 413 : 400;
      return new Response(JSON.stringify({ error: msg }), { status, headers: { ...cors, "Content-Type": "application/json" } });
    }

    if (!sent.ok) {
      return new Response(JSON.stringify({ error: "mail service error" }), { status: sent.status, headers: { ...cors, "Content-Type": "application/json" } });
    }
    let id = null;
    try {
      id = (await sent.json()).id ?? null;
    } catch {
      /* ignore */
    }
    return new Response(JSON.stringify({ ok: true, id }), { status: 200, headers: { ...cors, "Content-Type": "application/json" } });
  },
};
