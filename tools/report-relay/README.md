# Bug report relay

F9 in the game emails a bug report to the project's inbox. A web page can't call the mail
service (Resend) itself, so this small Cloudflare Worker does it, holding the key. Until it's
deployed, F9 saves the report and opens the player's mail app to send it by hand.

One-time setup (free Cloudflare account):

```bash
cd tools/report-relay
npx wrangler login
npx wrangler secret put RESEND_KEY   # the same send-only key as SOTN Co-op's (its env.toml)
npx wrangler deploy                  # prints the relay's URL
gh variable set MZM_REPORT_RELAY --body "https://mzm-coop-report-relay.<you>.workers.dev"
```

The next deploy of the page sends reports through it. Reports go to the inbox SOTN Co-op
uses. Their subjects start `[MZM]` and never say "bug report", so SOTN Co-op's nightly
fetcher (`subject:(Bug report)`) leaves them alone. `tools/open_report.ts` unpacks one.

Taking it over on another account, or replacing Cloudflare: `docs/HOSTING.md`.

| File | Holds |
|---|---|
| `worker.js` | The Worker: accepts a report from the Pages site only, caps its size, and sends it through Resend labelled `[MZM]` (D61) |
| `wrangler.toml` | The Worker's name and settings for `wrangler deploy` |
