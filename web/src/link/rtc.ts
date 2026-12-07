// Online: room codes meet on ntfy.sh (a free public relay; SOTN Co-op D78), then play goes
// directly between the two browsers over WebRTC data channels. No server of ours.
import { parseReliable, type Link, type Reliable } from "./protocol.ts";

const RELAY = "https://ntfy.sh";
const ICE: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Fast messages bigger than this are dropped. */
const MAX_FAST = 2048;

/** A six-character room code, easy to read out loud. */
export function newRoomCode(): string {
  const r = crypto.getRandomValues(new Uint8Array(6));
  return [...r].map((b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function normalizeCode(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}

/** A link that opens the page and joins the room: the page's address with `#CODE`. */
export function inviteLink(code: string, page: string): string {
  return page.replace(/#.*$/, "") + "#" + code;
}

/** The room code in a page address's hash (`#K7QX2M`), or null if it doesn't hold one. */
export function codeFromHash(hash: string): string | null {
  const code = hash.replace(/^#/, "").toUpperCase();
  return code.length === 6 && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

/** The relay topic: a hash of the code, so the code itself never appears on the relay. */
async function topicFor(code: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("mzm-coop/" + code)));
  return "mzmc" + [...h.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

interface Signal {
  t: "offer" | "answer";
  id: string;
  sdp: string;
}

async function post(topic: string, s: Signal): Promise<void> {
  const r = await fetch(`${RELAY}/${topic}`, { method: "POST", body: JSON.stringify(s) });
  if (!r.ok) throw new Error(`The relay said ${r.status}.`);
}

function listen(topic: string, since: string, onSignal: (s: Signal) => void): () => void {
  const es = new EventSource(`${RELAY}/${topic}/sse?since=${since}`);
  es.onmessage = (e) => {
    try {
      const outer = JSON.parse(e.data) as { message?: string };
      if (!outer.message) return;
      const s = JSON.parse(outer.message) as Signal;
      if ((s.t === "offer" || s.t === "answer") && typeof s.sdp === "string" && typeof s.id === "string") onSignal(s);
    } catch {
      /* not ours */
    }
  };
  return () => es.close();
}

/** Waits for ICE gathering to finish (or 3 seconds), so one message carries every address. */
function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((res) => {
    const done = () => {
      if (pc.iceGatheringState === "complete") res();
    };
    pc.addEventListener("icegatheringstatechange", done);
    setTimeout(res, 3000);
  });
}

class RtcLink implements Link {
  open = false;
  onReliable: (m: Reliable) => void = () => {};
  onFast: (d: Uint8Array) => void = () => {};
  onClose: (r: string) => void = () => {};
  private rel: RTCDataChannel;
  private fast: RTCDataChannel;
  readonly pc: RTCPeerConnection;
  private closed = false;

  constructor(pc: RTCPeerConnection) {
    this.pc = pc;
    // Negotiated channels: both sides make them with the same ids, so no extra round trip.
    this.rel = pc.createDataChannel("rel", { negotiated: true, id: 0, ordered: true });
    this.fast = pc.createDataChannel("fast", { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    this.fast.binaryType = "arraybuffer";
    this.rel.onmessage = (e) => {
      const m = typeof e.data === "string" ? parseReliable(e.data) : null;
      if (m) this.onReliable(m);
    };
    this.fast.onmessage = (e) => {
      // The largest is a full enemy snapshot: 13 + 24 sprites of 56 bytes (enemies.ts).
      if (e.data instanceof ArrayBuffer && e.data.byteLength <= MAX_FAST) this.onFast(new Uint8Array(e.data));
    };
    this.rel.onclose = () => this.fail("Your partner left.");
    this.fast.onclose = () => this.fail("The connection dropped.");
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") this.fail("The connection dropped.");
    };
  }

  ready(): Promise<void> {
    return new Promise((res, rej) => {
      let done = false;
      const finish = (err?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(t);
        if (err) rej(err);
        else {
          this.open = true;
          res();
        }
      };
      const t = setTimeout(() => finish(new Error("We couldn't reach your partner directly. Help > Online has what to try.")), 20000);
      const check = () => {
        if (this.rel.readyState === "open" && this.fast.readyState === "open") finish();
      };
      const prevClose = this.onClose;
      this.onClose = (r) => {
        finish(new Error(r));
        prevClose(r);
      };
      this.rel.onopen = check;
      this.fast.onopen = check;
      check();
    });
  }

  private fail(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    this.open = false;
    this.onClose(reason);
  }

  sendReliable(m: Reliable): void {
    if (this.rel.readyState !== "open") return;
    try {
      this.rel.send(JSON.stringify(m));
    } catch {
      this.fail("The connection dropped.");
    }
  }

  sendFast(d: Uint8Array): void {
    // Drop rather than queue: old presence is worthless.
    if (this.fast.readyState !== "open" || this.fast.bufferedAmount >= 16 * 1024) return;
    try {
      this.fast.send(d as Uint8Array<ArrayBuffer>);
    } catch {
      /* ignore transient fast-channel send errors */
    }
  }

  close(reason = "bye"): void {
    if (this.rel.readyState === "open") {
      try {
        this.rel.send(JSON.stringify({ t: "bye", reason }));
      } catch {
        /* already closing */
      }
    }
    this.closed = true;
    this.open = false;
    setTimeout(() => this.pc.close(), 100);
  }
}

function randomId(): string {
  const b = crypto.getRandomValues(new Uint8Array(8));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

/** Hosts a room: waits for a partner's offer on the relay, answers, and resolves once linked. */
export async function hostRoom(code: string, signal: AbortSignal): Promise<Link> {
  const topic = await topicFor(code);
  return new Promise((resolve, reject) => {
    let settled = false;
    const seen = new Set<string>();
    const pending = new Set<RTCPeerConnection>();
    const closeAll = (keep?: RTCPeerConnection) => {
      for (const pc of pending) if (pc !== keep) pc.close();
      pending.clear();
    };
    const stop = listen(topic, "30s", async (s) => {
      if (settled || s.t !== "offer" || seen.has(s.id) || pending.size >= 2) return;
      seen.add(s.id);
      const pc = new RTCPeerConnection({ iceServers: ICE });
      pending.add(pc);
      const link = new RtcLink(pc);
      try {
        await pc.setRemoteDescription({ type: "offer", sdp: s.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        await gathered(pc);
        if (settled || signal.aborted) {
          pc.close();
          pending.delete(pc);
          return;
        }
        await post(topic, { t: "answer", id: s.id, sdp: pc.localDescription!.sdp });
        await link.ready();
        if (settled || signal.aborted) {
          pc.close();
          pending.delete(pc);
          return;
        }
        settled = true;
        stop();
        closeAll(pc);
        resolve(link);
      } catch {
        // Ignore a single bad or stale offer so the room stays open for a real partner.
        pc.close();
        pending.delete(pc);
      }
    });
    signal.addEventListener("abort", () => {
      if (settled) return;
      settled = true;
      stop();
      closeAll();
      reject(new Error("cancelled"));
    }, { once: true });
  });
}

/** Joins a room by its code. */
export async function joinRoom(code: string, signal: AbortSignal): Promise<Link> {
  const topic = await topicFor(code);
  const id = randomId();
  const pc = new RTCPeerConnection({ iceServers: ICE });
  const link = new RtcLink(pc);
  await pc.setLocalDescription(await pc.createOffer());
  await gathered(pc);
  if (signal.aborted) {
    pc.close();
    throw new Error("cancelled");
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const stop = listen(topic, "1s", async (s) => {
      if (settled || s.t !== "answer" || s.id !== id) return;
      clearTimeout(timer);
      stop();
      try {
        await pc.setRemoteDescription({ type: "answer", sdp: s.sdp });
        await link.ready();
        if (settled || signal.aborted) {
          pc.close();
          return;
        }
        settled = true;
        resolve(link);
      } catch (e) {
        if (settled) return;
        settled = true;
        pc.close();
        reject(e);
      }
    });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      stop();
      pc.close();
      reject(new Error("No one is hosting that room code. Check it, and that your partner is on the Host screen."));
    }, 25000);
    signal.addEventListener("abort", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop();
      pc.close();
      reject(new Error("cancelled"));
    }, { once: true });
    post(topic, { t: "offer", id, sdp: pc.localDescription!.sdp }).catch((e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      stop();
      pc.close();
      reject(e);
    });
  });
}
