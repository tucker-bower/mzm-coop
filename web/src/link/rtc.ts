// Online: room codes meet on a small relay of ours (tools/signal-relay/, a Cloudflare Worker;
// ntfy.sh until it stopped taking publishes from pages, #52), then play goes directly between
// the two browsers over WebRTC data channels.
import { parseReliable, type Link, type Reliable } from "./protocol.ts";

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

export interface Signal {
  t: "offer" | "answer";
  id: string;
  sdp: string;
}

/** The room-code relay (tools/signal-relay/, #52): its address is set at build time
 * (MZM_SIGNAL_RELAY), and otherwise the project's own Worker. */
declare const __SIGNAL_RELAY__: string;
export const SIGNAL_RELAY = (typeof __SIGNAL_RELAY__ === "string" && __SIGNAL_RELAY__) || "wss://mzm-coop-signal.mzm-coop.workers.dev";

/** A room topic's address on the relay. */
export function relayUrl(topic: string, relay = SIGNAL_RELAY): string {
  return `${relay.replace(/\/$/, "")}/room/${topic}`;
}

/** A signal from a relay message, or null if it isn't one. */
export function readSignal(message: string): Signal | null {
  try {
    const s = JSON.parse(message) as Partial<Signal>;
    if ((s.t !== "offer" && s.t !== "answer") || typeof s.id !== "string" || typeof s.sdp !== "string") return null;
    return { t: s.t, id: s.id, sdp: s.sdp };
  } catch {
    return null;
  }
}

interface Channel {
  /** Settles when the relay is open, or can't be reached. */
  opened: Promise<void>;
  /** Sends a signal to the others in the room (once the relay is open). */
  send(s: Signal): Promise<void>;
  close(): void;
}

/** A room's channel on the relay: what's sent reaches whoever else is in it then. */
function channel(topic: string, onSignal: (s: Signal) => void, make = (u: string) => new WebSocket(u)): Channel {
  const ws = make(relayUrl(topic));
  const open = new Promise<void>((res, rej) => {
    ws.addEventListener("open", () => res(), { once: true });
    ws.addEventListener("error", () => rej(new Error("Couldn't reach the room-code server.")), { once: true });
  });
  open.catch(() => {});
  ws.addEventListener("message", (e) => {
    const s = typeof e.data === "string" ? readSignal(e.data) : null;
    if (s) onSignal(s);
  });
  return {
    opened: open,
    async send(s) {
      await open;
      ws.send(JSON.stringify(s));
    },
    close() {
      ws.close();
    },
  };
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
    const room = channel(topic, async (s) => {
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
        await room.send({ t: "answer", id: s.id, sdp: pc.localDescription!.sdp });
        await link.ready();
        if (settled || signal.aborted) {
          pc.close();
          pending.delete(pc);
          return;
        }
        settled = true;
        room.close();
        closeAll(pc);
        resolve(link);
      } catch {
        // Ignore a single bad or stale offer so the room stays open for a real partner.
        pc.close();
        pending.delete(pc);
      }
    });
    room.opened.catch((e) => {
      if (settled) return;
      settled = true;
      closeAll();
      reject(e);
    });
    signal.addEventListener("abort", () => {
      if (settled) return;
      settled = true;
      room.close();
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
    const room = channel(topic, async (s) => {
      if (settled || s.t !== "answer" || s.id !== id) return;
      clearTimeout(timer);
      room.close();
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
      room.close();
      pc.close();
      reject(new Error("No one is hosting that room code. Check it, and that your partner is on the Host screen."));
    }, 25000);
    signal.addEventListener("abort", () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      room.close();
      pc.close();
      reject(new Error("cancelled"));
    }, { once: true });
    room.send({ t: "offer", id, sdp: pc.localDescription!.sdp }).catch((e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      room.close();
      pc.close();
      reject(e);
    });
  });
}
