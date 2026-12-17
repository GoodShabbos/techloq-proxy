# Lessons: what broke, why, and the fix

Each item was a real failure while building these Workers. Symptoms come first so you can match them.

## Page loads but the app shows "something went wrong"

- **The app checks its own base path.** Snapchat Web threw `Base path is not in the beginning of the pathname` because the URL was `/_h/www.snapchat.com/web/`. Fix: serve the host the app expects at `/` (`DEF`), not under `/_h/`.
- **JSON payloads inside the HTML are length-checked.** WhatsApp rejects script tags whose `data-content-len` doesn't match the text, and rewriting changes the length. Fix: recompute the attribute after rewriting (see `whatsapp/index.js`).
- **Subresource integrity.** Rewritten files no longer match their hashes. Fix: remove `integrity="..."` from the HTML.

## Requests go to the wrong place or 404

- **Root-relative URLs lose the prefix.** A page served at `/_h/accounts.example.com/login` that asks for `/api/x` hits the main host. Fix: read the host from the `Referer` (`/_h/<host>`), and add guesses for known path shapes (WhatsApp media under `/m1/`, `/o1/`, `/v/` go to `mmg.whatsapp.net`).
- **Relative redirects.** `Location: /v2/login` from a non-main host must become `/_h/<host>/v2/login`.
- **Hosts built at run time.** The page learns media server names from encrypted data, so text rewriting never sees them. Fix: the injected `HOOK` patches `fetch`, `XMLHttpRequest.open`, `setAttribute`, and the `src`/`href` setters.

## Browser console says CORS

- A request that skipped the hook went straight to the real host, from your Worker's origin. Find which code made it.
- **Background workers.** Service and web workers don't run the page's injected script. Fix: add the hook to every JavaScript response. Prepend it when `Sec-Fetch-Dest` contains `worker`, append it otherwise, so a `"use strict"` at the top of a file still counts. The hook guards against running twice (`self.__px`) and skips DOM code when there is no `Element`.
- **Preflight redirects.** "Redirect is not allowed for a preflight request" means the redirect target wasn't rewritten.

## Websockets

- **`Invalid frame header`.** Returning the upstream 101 response directly corrupted frames. Fix: accept both ends in the Worker and forward messages explicitly (`relay`).
- **Delete `Sec-WebSocket-Extensions`.** Upstream would otherwise negotiate permessage-deflate, which the relay can't pass on.
- **Port 5222.** WhatsApp also tries `:5222`, which Cloudflare doesn't serve. Fix: the hook patches `WebSocket` to drop the port and send the socket through the Worker.
- **Close codes.** Don't pass 1005 or 1006 to `close()`; map them to 1000.

## Uploads and downloads

- **Never rewrite media-server replies.** After an upload, WhatsApp's media server returns the file's address. Rewriting it put the Worker's address in the sent message and every send failed. Skip the rewrite for media hosts and `/mms/` paths.
- **Large downloads work.** Non-text responses are streamed straight through (`new Response(up.body, ...)`). WhatsApp fetches video in `bytestart`/`byteend` chunks, each a plain 200.
- **Content types containing "xml"** (such as `.docx`) would match a naive text check and be corrupted. Decide by host and path first, content type second.

## Cookies and headers

- Strip `Domain=` from `Set-Cookie`, drop `Content-Security-Policy`, `Strict-Transport-Security`, `Report-To`, `NEL`.
- Set `Origin` and `Referer` to the real site (the Snapchat and TikTok Workers use the target host, WhatsApp uses `web.whatsapp.com`).
- Remove `cf-*`, `x-forwarded-*`, `x-real-ip` before forwarding.

## Debugging recipe

1. Open the browser console and Network tab. Red requests that don't start with your Worker's address skipped the hook.
2. `npx wrangler tail <name> --format json > log.json` while you reproduce. The `response.status` is what you returned, which mirrors upstream except where you changed it.
3. Add a `console.log` for just the path you're chasing (for example `/mms/`), redeploy, retry. Remove it afterwards.
4. After redeploying, close **all** tabs of the proxy and hard-refresh: the old service worker keeps running until then.
5. Remember that old failed messages stay failed. Test with a new one.

## Things that are not bugs

- `Waiting for this message` in WhatsApp is end-to-end encryption waiting for the sender's key, not a proxy problem. A new message from the sender usually fixes it.
- `/video/unified_cvc/` 404s and `meta-ohttp-relay-prod.fastly-edge.com` CORS errors are the site's telemetry.
- Autoplay warnings (`play() failed because the user didn't interact`) are normal browser rules.
