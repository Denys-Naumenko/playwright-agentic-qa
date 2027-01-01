// Runs the project's mock API in this process and proxies to it. With a fault it breaks exactly one response:
//   status@2  the 2nd response gets a wrong status code, body unchanged
//   body@2    the 2nd response keeps its status, every value in its body is wrong
// /health is never counted or changed: Playwright polls it. Stops when stdin closes.
const http = require('node:http');
const net = require('node:net');

const [server, fault] = process.argv.slice(2);
const [kind, at] = fault.split('@');
const seen = { n: 0 };

const wrongStatus = (s) => (s >= 400 ? 200 : 500);
function wrongValue(v) {
  if (Array.isArray(v)) return [...v, ...v.slice(0, 1), ...(v.length ? [] : [0])].map(wrongValue);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, wrongValue(x)]));
  if (typeof v === 'number') return v + 1000003;
  if (typeof v === 'boolean') return !v;
  return `${v}_wrong`;
}
function wrongBody(raw) {
  try { return Buffer.from(JSON.stringify(wrongValue(JSON.parse(raw)))); } catch { return Buffer.from(`${raw}_wrong`); }
}

const probe = net.createServer().listen(0, '127.0.0.1', () => {
  const inner = probe.address().port;
  probe.close(() => {
    process.env.PORT = String(inner);
    require(server);
    const proxy = http.createServer((req, res) => {
      const broken = req.url !== '/health' && ++seen.n === Number(at);
      const up = http.request({ host: '127.0.0.1', port: inner, method: req.method, path: req.url, headers: req.headers }, (r) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => {
          let body = Buffer.concat(chunks);
          if (broken && kind === 'body') body = wrongBody(body.toString());
          const { 'transfer-encoding': _, ...headers } = r.headers;
          res.writeHead(broken && kind === 'status' ? wrongStatus(r.statusCode) : r.statusCode, { ...headers, 'content-length': body.length });
          res.end(body);
        });
      });
      up.on('error', () => res.destroy());
      req.pipe(up);
    });
    proxy.listen(0, () => console.log(`port ${proxy.address().port}`));
  });
});
process.stdin.resume().on('end', () => process.stdout.write(`requests ${seen.n}\n`, () => process.exit(0)));
