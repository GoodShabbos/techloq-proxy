const src = require('fs').readFileSync(process.argv[2], 'utf8')
const HOOK = eval(src.match(/const HOOK = (`[\s\S]*?`)\r?\n/)[1])
const seen = []
const self = { fetch: a => seen.push(a) }
new Function('self', 'location', HOOK)(self, { origin: 'https://p.test' })
new Function('self', 'location', HOOK)(self, { origin: 'https://p.test' }) // second load must not double-wrap
self.fetch('https://media-lhr11-1.cdn.whatsapp.net/v/x?a=1')
require('assert').deepStrictEqual(seen, ['https://p.test/_h/media-lhr11-1.cdn.whatsapp.net/v/x?a=1'])
console.log('worker hook ok')

const urls = []
const ws = { fetch() {}, WebSocket: class { constructor(u) { urls.push(u) } } }
new Function('self', 'location', HOOK)(ws, { origin: 'https://p.test' })
new ws.WebSocket('wss://p.test:5222/ws/chat?ED=1')
new ws.WebSocket('wss://web.whatsapp.com:5222/ws/chat?ED=1')
require('assert').deepStrictEqual(urls, ['wss://p.test/ws/chat?ED=1', 'wss://p.test/ws/chat?ED=1'])
console.log('websocket hook ok')