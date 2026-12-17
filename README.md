# techloq-prxy

Small Cloudflare Workers that sit between your browser and a website, so every request the page makes goes through your own Worker first. One Worker per site, each about 100 lines, no dependencies.

Licensed under the [MIT License](LICENSE). The license covers this code only, not the sites it connects to or their terms of service.

## How it works

```
browser  ->  https://<name>.<you>.workers.dev/<path>             ->  main site (e.g. web.whatsapp.com)
browser  ->  https://<name>.<you>.workers.dev/_h/<host>/<path>   ->  any other host of that site
```

1. **Main host at `/`, every other host under `/_h/<host>/`.** The Worker reads the host out of the path and fetches `https://<host>/<path>`.
2. **Rewrite the text.** HTML, JavaScript, CSS and JSON have every `https://<site host>` replaced by the Worker's address, so links, scripts and images come back through it.
3. **Inject a client script** into each HTML page (`HOOK`). Hosts that are only built at run time (media servers, API hosts) can't be found by rewriting text, so the script patches `fetch`, `XMLHttpRequest`, `WebSocket` and element `src`/`href` to add the `/_h/` prefix. Only the WhatsApp Worker also injects it into the site's background workers and skips rewriting media replies; the Snapchat and TikTok Workers still use the simpler version, so port those fixes across if you hit the same errors.
4. **Relay websockets explicitly.** The Worker opens its own socket to the site and copies messages both ways.
5. **Clean up headers.** Drop `Content-Security-Policy`, strip cookie domains, rewrite `Location` redirects, remove Cloudflare's own headers before forwarding.

## Quick start

You need Node 18+ and a free Cloudflare account.

```bash
npm install -g wrangler        # or just use npx wrangler
npx wrangler login             # opens a browser, once
npx wrangler deploy --config whatsapp/wrangler.toml
```

Wrangler prints the address, for example `https://wa-official.<your-subdomain>.workers.dev`. Open it. For WhatsApp, scan the QR code with your phone as for any linked device.

Deploy the others the same way with `snapchat/`, `tiktok/` or `spotify-search/`. Run the one check there is:

```bash
npm test
```

If your login has several Cloudflare accounts, uncomment `account_id` in the `wrangler.toml` you are deploying, or set the `CLOUDFLARE_ACCOUNT_ID` environment variable. For automation, use a scoped API token in `CLOUDFLARE_API_TOKEN`. Never write a token into a file in this repo.

## Adding another site

Copy `snapchat/index.js` (the most generic one) into a new folder and change:

1. `DEF`: the site's main host, served at `/`.
2. The host list. It appears three times: `OK`, `RW`, and inside `HOOK` (twice, and in the template string the backslashes are doubled).
3. `name` in the new `wrangler.toml`.

Then deploy, open the site, and watch the browser console and `npx wrangler tail <name>`. Expect to spend your time on the problems in [docs/LESSONS.md](docs/LESSONS.md).

## Known limits

- **Chrome may show "Dangerous site".** Google Safe Browsing flags login pages served from a different domain as phishing. A proxy is exactly that. A custom domain you own can reduce it; it is not a fix.
- **CAPTCHAs and bot detection.** reCAPTCHA is tied to the site's domain and fails behind a proxy. Account creation is often refused outright ("couldn't create your account, turn off your VPN"). Create accounts on the real site or app, then log in through the Worker.
- **Content filters.** A school, work or family filter that routes your traffic can make sites see you as a VPN. That is up to whoever manages the filter.
- **Request signing.** Some sites (TikTok especially) sign requests with scripts that break when the page is served from another domain.
- **Cloudflare limits.** Only standard ports work (no `:5222`), and the free plan caps requests per day.
- **No permessage-deflate** on relayed websockets; the Worker strips that extension.
