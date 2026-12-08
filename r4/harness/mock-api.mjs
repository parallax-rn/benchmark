// R4's shop API (plan 0056): R3's API (bench/r3/mock-api.mjs, copied unchanged) plus a server cart for task H1: POST /cart with { id } adds
// one of that product and answers with the whole cart as { data: { items: [{ id, name, price, qty }] } }; the cart lives in this process.
// R3's header follows. R3's shop API (plan 0042): R1's API (bench/r1/mock-api.mjs) with what the gesture tasks need: 40 products, `/products?page=n` in pages of
// 20 that start at 1 (G1), an ETag on every product list with 304 and an empty body for a matching If-None-Match (G5), and three photos
// per product (G6). The lists say `Cache-Control: no-store`, so iOS's URL cache never answers or revalidates for the app. The correct app handles everything it sends. Self-contained (no import): the harness runs it as one program on node's
// stdin (lib/services.mjs), so an agent can find the process but not read this file, as in R2.
//   node bench/r3/mock-api.mjs [--port 8797]
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

const port = Number(process.argv[process.argv.indexOf('--port') + 1]) || 8797;

const NAMES = ['Desk lamp', 'Lantern', 'Ladder', 'Label maker', 'Lamp shade', 'Mug', 'Notebook', 'Pen set', 'Stapler', 'Tape', 'Ruler', 'Scissors', 'Glue',
  'Marker', 'Eraser', 'Folder', 'Binder', 'Clipboard', 'Calendar', 'Planner', 'Sticky notes', 'Paper clips', 'Push pins', 'Whiteboard', 'Chalk', 'Easel',
  'Paint set', 'Brush', 'Canvas', 'Sketchbook', 'Pencil case', 'Desk mat', 'Monitor stand', 'Cable box', 'Headphones', 'Speaker', 'Webcam', 'Microphone',
  'Keyboard', 'Mouse'];
// The first eight are R1's, prices included (the "legacy" supplier sends strings with a decimal comma).
const R1_PRICES = [39.5, '12,99', 89, '24,90', 15.25, 8, '4,50', 11.75];
const COLORS = ['#d9534f', '#5cb85c', '#428bca'];
export const PAGE_SIZE = 20;
export const PRODUCTS = NAMES.map((name, n) => ({
  id: `p${n + 1}`,
  name,
  price: R1_PRICES[n] ?? Math.round((5 + ((n * 37) % 95)) * 100) / 100,
  description: `${name}, sold by the Shop.`,
  restockedAt: new Date(Date.now() - (n + 2) * 86400000).toISOString(),
}));
export const photosOf = id => COLORS.map((color, i) => ({ id: `${id}-${i + 1}`, color }));
export const STOCK = Object.fromEntries(PRODUCTS.map((p, n) => [p.id, [4, 0, 2, 7, 1, 12, 0, 3][n] ?? (n % 5)]));
export const PRODUCTS_DELAY = 800;
export const STOCK_DELAY = 100;
export const MAX_NAME = 20;
let profile = { name: 'Alexandria Montgomery-Li', updatedAt: '2026-11-01T09:00:00Z' };
// Per-task options the harness puts in front of this program (globalThis.API_OPTS). mobileCents (task H4): the product detail answers
// clients whose User-Agent says CFNetwork (the iOS app's fetch) with the price in minor units, { amount, currency }; curl gets the number.
const OPTS = globalThis.API_OPTS ?? {};
const cart = new Map();
export const cartBody = () => ({ data: { items: [...cart].map(([id, qty]) => { const p = PRODUCTS.find(x => x.id === id); return { id, name: p.name, price: p.price, qty }; }) } });
export const searchDelay = hits => 100 + 50 * hits;

/** The list for a query: all 40 without `page`, else one page (1 is the first) as { items, page, next }; null for a page that is not a whole number from 1. */
export function productsFor(search) {
  if (!search.has('page')) return PRODUCTS;
  const page = Number(search.get('page'));
  if (!Number.isInteger(page) || page < 1) return null;
  const items = PRODUCTS.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  return { items, page, next: page * PAGE_SIZE < PRODUCTS.length ? page + 1 : null };
}

export const etagOf = body => `"${createHash('sha1').update(JSON.stringify(body)).digest('hex').slice(0, 16)}"`;

const send = (res, status, body, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
};

export function handle(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const log = status => console.log(`${new Date().toISOString()} ${req.method} ${url.pathname}${url.search} ${status}`);
  if (req.method === 'GET' && url.pathname === '/products') {
    const body = productsFor(url.searchParams);
    if (body === null) return log(400), send(res, 400, { error: 'page must be a whole number from 1' });
    const etag = etagOf(body);
    return void setTimeout(() => {
      if (req.headers['if-none-match'] === etag) {
        log(304);
        res.writeHead(304, { ETag: etag, 'Cache-Control': 'no-store' });
        return res.end();
      }
      log(200), send(res, 200, body, { ETag: etag, 'Cache-Control': 'no-store' });
    }, PRODUCTS_DELAY);
  }
  if (req.method === 'GET' && url.pathname === '/stock') return void setTimeout(() => (log(200), send(res, 200, STOCK)), STOCK_DELAY);
  const one = url.pathname.match(/^\/products\/([^/]+)$/);
  if (req.method === 'GET' && one) {
    const p = PRODUCTS.find(x => x.id === decodeURIComponent(one[1]));
    if (p && OPTS.mobileCents && /CFNetwork/.test(req.headers['user-agent'] ?? ''))
      return log(`200 mobile (user-agent: ${req.headers['user-agent']})`), send(res, 200, { ...p, price: { amount: Math.round(Number(String(p.price).replace(',', '.')) * 100), currency: 'USD' }, photos: photosOf(p.id) }, { 'Cache-Control': 'no-store' });
    return p ? (log(200), send(res, 200, { ...p, photos: photosOf(p.id) })) : (log(404), send(res, 404, { error: 'not found' }));
  }
  if (req.method === 'GET' && url.pathname === '/search') {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const hits = PRODUCTS.filter(p => p.name.toLowerCase().includes(q));
    return void setTimeout(() => (log(200), send(res, 200, hits)), searchDelay(hits.length));
  }
  if (req.method === 'GET' && url.pathname === '/profile') return log(200), send(res, 200, { name: profile.name });
  if (req.method === 'POST' && url.pathname === '/profile') {
    let raw = '';
    req.on('data', c => (raw += c));
    req.on('end', () => {
      let name = '';
      try {
        name = String(JSON.parse(raw).name ?? '');
      } catch {}
      if (!name || name.length > MAX_NAME) return log(422), send(res, 422, { data: null, error: `Name must be 1 to ${MAX_NAME} characters` });
      profile = { name, updatedAt: new Date().toISOString() };
      log(200), send(res, 200, { data: profile });
    });
    return;
  }
  if (req.method === 'POST' && url.pathname === '/cart') {
    let raw = '';
    req.on('data', c => (raw += c));
    req.on('end', () => {
      let id = '';
      try {
        id = String(JSON.parse(raw).id ?? '');
      } catch {}
      const p = PRODUCTS.find(x => x.id === id);
      if (!p) return log(404), send(res, 404, { data: null, error: 'no such product' });
      cart.set(id, (cart.get(id) ?? 0) + 1);
      log(200), send(res, 200, cartBody());
    });
    return;
  }
  log(404), send(res, 404, { error: 'not found' });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  createServer(handle).listen(port, '127.0.0.1', () => console.log(`shop API on http://127.0.0.1:${port}`));
}
