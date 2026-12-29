# Hosting: everything outside the player's browser, and how to stand it up again

The game runs entirely in the player's browser. Only three small things live elsewhere, and each can be redeployed from this repo on free accounts by anyone, with no help from the original authors. If one of them goes away, this page says what breaks and how to replace it.

| Piece | What it does | What breaks without it | Where it lives | Source |
|---|---|---|---|---|
| The site | Serves the page (`/` = latest release, `/dev/` = main) | Everything | GitHub Pages, built by `.github/workflows/pages.yml` | the repo |
| Signal relay | Lets two pages meet by room code to swap their WebRTC offer and answer (D76). Play then goes straight between the players | Online play (couch and solo still work) | A Cloudflare Worker, `mzm-coop-signal` | `tools/signal-relay/` |
| Report relay | Emails F9 bug reports to the project inbox through Resend (D61) | Nothing important: F9 falls back to saving the report and opening the player's mail app | A Cloudflare Worker, `mzm-coop-report-relay` | `tools/report-relay/` |

The page also uses two public STUN servers (Google's and Cloudflare's, `web/src/link/rtc.ts`) to find each player's address. They need no account. If both ever disappear, swap in any other public STUN server.

The page learns the relays' addresses when it's built, from two GitHub repository variables:

| Variable | Default if unset | Set it with |
|---|---|---|
| `MZM_SIGNAL_RELAY` | `wss://mzm-coop-signal.mzm-coop.workers.dev` (in `web/src/link/rtc.ts`) | `gh variable set MZM_SIGNAL_RELAY --body "wss://…"` |
| `MZM_REPORT_RELAY` | none (F9 uses the mail-app fallback) | `gh variable set MZM_REPORT_RELAY --body "https://…"` |

After you change a variable, rebuild the site (push to main, or re-run the "Site" workflow). For a release (`/`), re-tag or re-run the workflow on the tag.

## Taking it over from scratch (a fork, or the original accounts are gone)

You need a GitHub account and a free Cloudflare account. Resend is only needed for emailed bug reports. Run everything from a clone of the repo.

### 1. The site
1. Fork the repo.
2. Enable Pages: Settings → Pages → Source: **GitHub Actions**.
3. Push to `main`. That deploys `/dev/`. Push a `v*` tag to deploy `/`.
4. The site is `https://<you>.github.io/<repo>/`. Its **origin** is `https://<you>.github.io`, and both relays need it in step 2.

### 2. The signal relay (online play)
```bash
cd tools/signal-relay
npx wrangler login                 # opens a browser; any free Cloudflare account
# edit wrangler.toml: ORIGIN = "https://<you>.github.io"   (step 1's origin)
npx wrangler deploy                # prints https://mzm-coop-signal.<subdomain>.workers.dev
gh variable set MZM_SIGNAL_RELAY --body "wss://mzm-coop-signal.<subdomain>.workers.dev"
```
- The address starts with `wss://`, not `https://`.
- The first deploy asks you to pick a `workers.dev` subdomain if the account has none.
- The Worker uses a Durable Object (`Room`), which is on Cloudflare's free plan. The migration in `wrangler.toml` creates it on the first deploy.
- **Check it:** `npm run build && npm run smoke -- --online` should print "partner joined". It needs the ROM (see `DEVELOPER_GUIDE.md`).
- **Check it locally first:** run `npx wrangler dev --port 8787` in `tools/signal-relay`, then `MZM_SIGNAL_RELAY=ws://localhost:8787 npm run build && npm run smoke -- --online`.
- **Cost and limits:** it holds each room open only until the two pages have swapped offers (seconds), and it stores nothing, so normal use is far inside the free plan.

### 3. The report relay (F9 bug reports, optional)
1. Make a free [Resend](https://resend.com) account and an API key with send-only access.
2. Edit `tools/report-relay/worker.js` and set `REPORT_EMAIL` to your inbox. `SEND_FROM` can stay `onboarding@resend.dev`, but Resend then delivers only to the account's own address. To send anywhere else, verify a domain in Resend and use an address on it.
3. Edit `tools/report-relay/wrangler.toml` and set `ORIGIN = "https://<you>.github.io"`.
4. Deploy it and point the page at it:
   ```bash
   cd tools/report-relay
   npx wrangler secret put RESEND_KEY     # paste the key
   npx wrangler deploy                    # prints https://mzm-coop-report-relay.<subdomain>.workers.dev
   gh variable set MZM_REPORT_RELAY --body "https://mzm-coop-report-relay.<subdomain>.workers.dev"
   ```
5. **Check it:** on the built site, press F9 in a game, type a note and press Enter. The email arrives within seconds (Gmail may file it under Updates). `node tools/open_report.ts <file>` unpacks the attached report.

### 4. Rebuild the site
Push to `main` (dev) and tag a release (prod). The workflow bakes in the new addresses.

## If Cloudflare stops being an option
The signal relay is about 60 lines: it accepts WebSockets at `/room/<topic>`, checks the `Origin` header, and passes each text message to the other sockets in the same room. Any host that can hold WebSockets can run the same thing, for example a small Node `ws` server, Deno Deploy, or Fly.io.
1. Port `tools/signal-relay/worker.js` to that host. The page needs only that behaviour; `docs/link-protocol.md` says what the messages are.
2. Set `MZM_SIGNAL_RELAY` to its `wss://` address.
3. Rebuild the site.

Don't move signalling to a public pub/sub service the project doesn't control: ntfy.sh's change of policy broke online play once (#52, D76).

## Who holds what today
- **GitHub:** the repo, Pages and the variables are on `tucker-bower`.
- **Cloudflare:** both Workers are on the account whose `workers.dev` subdomain is `mzm-coop`.
- **Resend:** the key is the same send-only key as SOTN Co-op's. Reports go to the project inbox in `tools/report-relay/worker.js`.

Nothing in the repo holds a secret. The Resend key lives only in the Worker (`wrangler secret`).
