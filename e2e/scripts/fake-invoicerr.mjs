// A FAKE Invoicerr, for the suite only: Invoicerr (the owner's invoicing product) is outside the twelve apps. It answers
// the few REST routes CRM and Expenses call, with the same shapes (see expenses/src/connector.ts and
// crm/src/clients/invoicerr.ts), refuses a call without an `x-api-key`, and keeps what it received so a test can read
// it at `GET /__fake/state` (the one route that needs no key).
import { createServer } from 'node:http';

const port = Number(process.env.PORT ?? 5160);
const customers = [{ id: 'cus-verdier', name: 'Verdier Menuiseries', email: 'compta@verdier.example' }];
const drafts = new Map();
const requests = [];
let seq = 0;

const send = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

createServer(async (req, res) => {
  const u = new URL(req.url, 'http://fake');
  if (u.pathname === '/__fake/state') return send(res, 200, { requests, drafts: [...drafts.values()] });
  if (u.pathname === '/api/health') return send(res, 200, { ok: true });
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const text = Buffer.concat(chunks).toString();
  const body = text ? JSON.parse(text) : undefined;
  requests.push({
    method: req.method,
    path: u.pathname + u.search,
    body,
    key: req.headers['x-api-key'] ?? null,
  });
  if (!req.headers['x-api-key']) return send(res, 401, { message: 'x-api-key is missing' });

  if (req.method === 'GET' && u.pathname === '/api/clients') return send(res, 200, { items: customers });
  if (req.method === 'GET' && u.pathname === '/api/clients/search') {
    const q = (u.searchParams.get('query') ?? '').toLowerCase();
    return send(
      res,
      200,
      customers.filter((c) => c.name.toLowerCase().includes(q)),
    );
  }
  if (req.method === 'POST' && u.pathname === '/api/clients') {
    const c = { id: `cus-${++seq}`, ...body };
    customers.push(c);
    return send(res, 201, c);
  }
  if (req.method === 'GET' && u.pathname === '/api/documents') {
    const client = u.searchParams.get('clientId');
    const items = [...drafts.values()].filter((d) => !client || d.data.client === client);
    return send(res, 200, { items });
  }
  const action = /^\/api\/documents\/types\/([^/]+)\/actions\/([^/]+)$/.exec(u.pathname);
  if (req.method === 'POST' && action) {
    if (action[2] === 'save-draft') {
      const id = body.documentId ?? `inv-${++seq}`;
      drafts.set(id, { id, data: body.data });
      return send(res, 200, { document: { id } });
    }
    return send(res, 200, { document: { id: body?.documentId ?? `doc-${++seq}` } });
  }
  return send(res, 404, { message: 'not in the fake' });
}).listen(port, process.env.HOST ?? '127.0.0.1');
