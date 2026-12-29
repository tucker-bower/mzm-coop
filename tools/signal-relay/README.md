# Signal relay

Where two players' pages meet by room code to swap their WebRTC offer and answer (D76, #52); after that, play goes directly between them. A Cloudflare Worker with a Durable Object per room passes each WebSocket message to the others in the room. It stores nothing. It replaced ntfy.sh, which stopped taking publishes from web pages on 16 Dec 2026.

One-time setup (the same Cloudflare account as the report relay, free plan):

```bash
cd tools/signal-relay
npx wrangler deploy        # prints wss://mzm-coop-signal.<account>.workers.dev
```

The page's default address is `wss://mzm-coop-signal.mzm-coop.workers.dev`. If the deploy prints another address, set it for the Pages build: `gh variable set MZM_SIGNAL_RELAY --body "wss://..."`.

Local test: run `npx wrangler dev --port 8787` here, then `MZM_SIGNAL_RELAY=ws://localhost:8787 npm run build && npm run smoke -- --online`.

Taking it over on another account, or replacing Cloudflare: `docs/HOSTING.md`.

| File | Holds |
|---|---|
| `worker.js` | The Worker and its `Room` Durable Object: Pages origin only (localhost if `ALLOW_LOCAL`), 16 KB messages, 8 sockets a room |
| `wrangler.toml` | Its name, the Durable Object binding and migration, and settings for `wrangler deploy` |
