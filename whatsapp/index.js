// Reverse proxy for the official WhatsApp Web: every request the page makes (HTML, JS, media, websocket) goes via this Worker.
// web.whatsapp.com lives at /, other WhatsApp hosts at /_h/<host>/...
const OK = /(^|\.)(whatsapp\.com|whatsapp\.net|fbcdn\.net)$/
const RW = /(?:\b(wss?|https?):)?(\\?\/\\?\/)((?:[a-z0-9-]+\.)*(?:whatsapp\.com|whatsapp\.net|fbcdn\.net))(?![a-z0-9.-])/gi

// Media/CDN hostnames arrive inside the encrypted websocket stream, so the page builds those urls at runtime; send them via /_h/ too.
const HOOK = `(()=>{if(self.__px)return;self.__px=1;const R=/^(?:https?:)?\\/\\/((?:[a-z0-9-]+\\.)*(?:whatsapp\\.com|whatsapp\\.net|fbcdn\\.net))(?::\\d+)?(?=[\\/?#]|$)/i,O=location.origin
const fx=u=>{if(typeof u!=='string')return u;const m=R.exec(u);return m?(m[1].toLowerCase()==='web.whatsapp.com'?O:O+'/_h/'+m[1])+u.slice(m[0].length):u}
const F=self.fetch;self.fetch=function(a,b){if(typeof a==='string')a=fx(a);else if(a instanceof URL)a=fx(a.href);else if(a instanceof Request){const n=fx(a.url);if(n!==a.url)a=new Request(n,a)}return F.call(this,a,b)}
if(self.XMLHttpRequest){const X=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){arguments[1]=fx(String(u));return X.apply(this,arguments)}}
// WhatsApp also tries alternate ports (5222), which Cloudflare doesn't serve: always use the default port
const W=self.WebSocket;if(W){self.WebSocket=function(u,p){const x=new URL(fx(String(u).replace(/^ws/i,'http')).replace(/^http/i,'ws'),O);if(x.hostname===new URL(O).hostname)x.port='';x.protocol=x.protocol.replace('http','ws');return p===undefined?new W(x.href):new W(x.href,p)};self.WebSocket.prototype=W.prototype;Object.assign(self.WebSocket,W)}
// workers have no DOM
if(!self.Element)return
const S=Element.prototype.setAttribute;Element.prototype.setAttribute=function(k,v){if(k==='src'||k==='href')v=fx(String(v));return S.call(this,k,v)}
for(const [C,k] of [[HTMLImageElement,'src'],[HTMLMediaElement,'src'],[HTMLSourceElement,'src'],[HTMLScriptElement,'src'],[HTMLIFrameElement,'src'],[HTMLAnchorElement,'href'],[HTMLLinkElement,'href']]){const d=Object.getOwnPropertyDescriptor(C.prototype,k);if(d&&d.set)Object.defineProperty(C.prototype,k,{...d,set(v){d.set.call(this,fx(String(v)))}})}
})()`

export default {
  async fetch(req) {
    const u = new URL(req.url), me = u.host
    let host = 'web.whatsapp.com', path = u.pathname
    const m = /^\/_h\/([^/]+)(\/.*)?$/.exec(path)
    if (m) { host = m[1]; path = m[2] || '/' }
    else if (path.startsWith('/rsrc.php/')) host = 'static.whatsapp.net' // root-relative urls inside proxied css
    else if (/^\/(m1|o1|v)\//.test(path)) host = 'mmg.whatsapp.net' // some media downloads are requested with no host
    if (!OK.test(host)) return new Response('blocked', { status: 403 })

    const h = new Headers(req.headers)
    for (const k of [...h.keys()]) if (/^(cf-|x-forwarded|x-real-ip|host$)/i.test(k)) h.delete(k)
    h.delete('sec-websocket-extensions') // upstream would negotiate permessage-deflate, which the Worker leg can't relay ("Invalid frame header")
    h.set('origin', 'https://web.whatsapp.com')
    if (h.has('referer')) h.set('referer', 'https://web.whatsapp.com/')
    if (req.headers.get('upgrade') === 'websocket') return relay(req, host, path + u.search)
    const up = await fetch('https://' + host + path + u.search, {
      method: req.method, headers: h, body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body, redirect: 'manual',
    })
    if (up.status === 101) return up // websocket
    if (path.startsWith('/mms/')) console.log('MMS', req.method, up.status)

    const rh = new Headers(up.headers)
    for (const k of ['content-security-policy', 'content-security-policy-report-only', 'strict-transport-security', 'report-to', 'nel']) rh.delete(k)
    const loc = rh.get('location'); if (loc) rh.set('location', rewrite(loc, me))
    const sc = up.headers.getSetCookie?.() ?? []
    rh.delete('set-cookie'); for (const c of sc) rh.append('set-cookie', c.replace(/;\s*domain=[^;]*/i, ''))

    const t = rh.get('content-type') || ''
    // never rewrite media-server replies: the upload response's url goes into the sent message and must stay a real WhatsApp url
    const media = /^(mmg|media)[.-]/i.test(host) || path.startsWith('/mms/')
    if (media || !/html|javascript|css|json|xml/.test(t)) return new Response(up.body, { status: up.status, headers: rh })
    let body = rewrite(await up.text(), me)
    if (/html/.test(t)) {
      body = body.replace(/\sintegrity="[^"]*"/g, '').replace(/<head[^>]*>/i, h => h + '<script>' + HOOK + '</script>')
      // the page rejects JSON payloads whose length differs from data-content-len, and rewriting changes the length
      body = body.replace(/(<script[^>]*data-content-len=")\d+("[^>]*>)([\s\S]*?)<\/script>/g, (_, a, b, c) => a + c.length + b + c + '</script>')
    }
    // workers (which fetch and decrypt video) need the hook too. Prepend for worker entry scripts; append elsewhere so "use strict" survives.
    if (/javascript/.test(t)) body = /worker/.test(req.headers.get('sec-fetch-dest') || '') ? HOOK + ';\n' + body : body + '\n;' + HOOK
    rh.delete('content-encoding'); rh.delete('content-length')
    return new Response(body, { status: up.status, headers: rh })
  },
}

// Explicit websocket relay: returning the upstream 101 directly corrupted frames ("Invalid frame header").
async function relay(req, host, pathq) {
  const h = new Headers({ upgrade: 'websocket', origin: 'https://web.whatsapp.com' })
  for (const k of ['user-agent', 'cookie', 'accept-language']) if (req.headers.has(k)) h.set(k, req.headers.get(k))
  const r = await fetch('https://' + host + pathq, { headers: h })
  const us = r.webSocket
  if (!us) return new Response('upstream refused websocket: ' + r.status, { status: 502 })
  const [client, server] = Object.values(new WebSocketPair())
  server.accept(); us.accept()
  server.addEventListener('message', e => us.send(e.data))
  us.addEventListener('message', e => server.send(e.data))
  const end = (a, b) => e => { console.log('WS close', a === us ? 'client->' : 'upstream->', e.code, e.reason); try { a.close(e.code >= 1000 && e.code < 5000 && e.code !== 1005 && e.code !== 1006 ? e.code : 1000, e.reason) } catch {} }
  server.addEventListener('close', end(us)); us.addEventListener('close', end(server))
  server.addEventListener('error', () => { try { us.close(1011) } catch {} }); us.addEventListener('error', () => { try { server.close(1011) } catch {} })
  return new Response(null, { status: 101, webSocket: client })
}

function rewrite(s, me) {
  return s.replace(RW, (_, proto, sl, host) => {
    const sep = sl.includes('\\') ? '\\/' : '/', pre = proto ? proto + ':' : ''
    return host === 'web.whatsapp.com' ? pre + sl + me : pre + sl + me + sep + '_h' + sep + host
  })
}
