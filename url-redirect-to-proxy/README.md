# URL Redirect to Proxy — Chrome Extension

Chrome MV3 extension that redirects a URL to a proxy/worker URL using declarativeNetRequest.

## Files

| File | Purpose |
|------|---------|
| `manifest.json` | Extension config — permissions, metadata, rule resource declaration |
| `rules.json` | Redirect rule — source URL pattern and destination URL |

## Setup

1. **Edit the placeholders** in both files:

   In `manifest.json`, replace `SOURCE_DOMAIN.com` with the domain you want to intercept:
   ```json
   "host_permissions": ["*://SOURCE_DOMAIN.com/*"]
   ```

   In `rules.json`, replace both placeholders:
   ```json
   "redirect": { "url": "https://YOUR_WORKER.YOUR_SUBDOMAIN.workers.dev" }
   ```
   ```json
   "urlFilter": "||SOURCE_DOMAIN.com"
   ```

2. **Load the extension** in Chrome:
   - Go to `chrome://extensions`
   - Enable **Developer mode** (top-right toggle)
   - Click **Load unpacked** and select this folder

3. **Test**: type the source domain in your address bar — it should redirect to your worker URL.

## Example

To redirect `web.whatsapp.com` to a Cloudflare Worker:

- `host_permissions`: `"*://web.whatsapp.com/*"`
- `urlFilter`: `"||web.whatsapp.com"`
- `redirect.url`: `"https://my-worker.my-account.workers.dev"`

## Notes

- Only redirects top-level navigation (`main_frame`), not subresources like images or scripts.
- To add more redirects, add entries to the `rules.json` array with incrementing `id` values.
- Disable or remove the extension to restore normal access to the source domain.
