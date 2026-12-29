// The room-code relay (#52, D76): two browsers meet here to swap their WebRTC offer and
// answer, then play goes directly between them. ntfy.sh did this before; since 16 Dec 2026 it
// refuses publishes from web pages. A Durable Object per room topic holds the room's open
// WebSockets and passes each message to the others in the room. Nothing is stored: as on the
// old relay, a message reaches only who's listening when it's sent. Small messages, a few
// sockets per room, from the Pages site only (and localhost for the smoke test, if allowed).
const MAX_MESSAGE = 16 * 1024;
const MAX_SOCKETS = 8;
const TOPIC = /^[a-z0-9]{8,64}$/;
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export class Room {
  constructor(state) {
    this.state = state;
  }

  async fetch() {
    if (this.state.getWebSockets().length >= MAX_SOCKETS) return new Response("room full", { status: 429 });
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, message) {
    if (typeof message !== "string" || message.length > MAX_MESSAGE) {
      ws.close(1009, "too big");
      return;
    }
    for (const other of this.state.getWebSockets()) {
      if (other === ws) continue;
      try {
        other.send(message);
      } catch {
        /* gone */
      }
    }
  }

  webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 ? 1000 : code, "bye");
    } catch {
      /* already closed */
    }
  }
}

export default {
  async fetch(request, env) {
    const origin = env.ORIGIN || "https://tucker-bower.github.io";
    const from = request.headers.get("Origin");
    if (from !== origin && !(env.ALLOW_LOCAL === "1" && from && LOCAL.test(from))) {
      return new Response("not from the page", { status: 403 });
    }
    const m = /^\/room\/([^/]+)$/.exec(new URL(request.url).pathname);
    if (!m || !TOPIC.test(m[1])) return new Response("no such room", { status: 404 });
    if (request.headers.get("Upgrade") !== "websocket") return new Response("websocket only", { status: 426 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(request);
  },
};
