// Turns the recorded terminal output and Newman results into images for the report. Nothing is edited:
// the images show the captured text, with long tokens shortened.
import { chromium } from 'playwright';
import { existsSync, readdirSync, readFileSync, mkdirSync } from 'node:fs';

const root = process.argv[2];
const dir = `${root}/evidence`;
const out = `${dir}/img`;
mkdirSync(out, { recursive: true });
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const shorten = (s) => s
  .replace(/eyJ[\w-]{10,}\.[\w-]+\.[\w-]+/g, (t) => `${t.slice(0, 24)}...(JWT)`)
  .replace(/("refreshToken"\s*:\s*")([\w-]{24})[\w-]+/g, '$1$2...');
const paint = (s) => esc(s)
  .replace(/^(PASS)\b/gm, '<b style="color:#5ee08a">$1</b>')
  .replace(/^(FAIL|!!)/gm, '<b style="color:#ff7b72">$1</b>')
  .replace(/^(\$ .*)$/gm, '<b style="color:#79c0ff">$1</b>');

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1000, height: 400 }, deviceScaleFactor: 1.6 });
async function shot(name, title, html) {
  await page.setContent(`<body style="margin:0;background:#0d1117;color:#e6edf3;font:13px/1.45 'DejaVu Sans Mono',monospace">
    <div id="card" style="width:1000px"><div style="background:#21262d;padding:6px 14px;font-weight:bold">${esc(title)}</div>
    <div style="padding:10px 14px;white-space:pre-wrap;word-break:break-word">${html}</div></div></body>`);
  await page.locator('#card').screenshot({ path: `${out}/${name}.png` });
}

const LINES = 52;
for (const file of readdirSync(dir).filter((f) => /^\d\d-.*\.txt$/.test(f) && !f.startsWith('11-'))) {
  const raw = shorten(readFileSync(`${dir}/${file}`, 'utf8').replace(/\u001b\[[\d;]*m/g, '').trimEnd());
  // Wrap very long log lines first, so that pages have a predictable height.
  const lines = raw.split('\n').flatMap((l) => l.match(/.{1,122}/g) ?? ['']);
  const pages = Math.ceil(lines.length / LINES);
  for (let i = 0; i < pages; i += 1) {
    const name = file.replace('.txt', pages > 1 ? `-p${i + 1}` : '');
    await shot(name, `Terminal output - ${file.replace('.txt', '')}${pages > 1 ? ` (part ${i + 1}/${pages})` : ''}`,
      paint(lines.slice(i * LINES, (i + 1) * LINES).join('\n')));
  }
}

if (existsSync(`${dir}/newman.json`)) {
  const report = JSON.parse(readFileSync(`${dir}/newman.json`, 'utf8'));
  const urlOf = (u) => `${u.protocol}://${(u.host ?? []).join('.')}${u.port ? `:${u.port}` : ''}/${(u.path ?? []).join('/')}${
    u.query?.length ? `?${u.query.map((q) => `${q.key}=${q.value}`).join('&')}` : ''}`;
  const pretty = (s) => { try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; } };
  let n = 0;
  for (const run of report.run.executions) {
    n += 1;
    const { request, response, item, assertions = [] } = run;
    if (!response) continue;
    const headers = (list, keys) => list.filter((h) => keys.includes(h.key.toLowerCase()))
      .map((h) => `${h.key}: ${h.key.toLowerCase() === 'authorization' ? `${h.value.slice(0, 31)}...` : h.value}`).join('\n');
    const reqBody = request.body?.raw ? pretty(request.body.raw) : '';
    let resBody = response.stream ? pretty(Buffer.from(response.stream.data).toString('utf8')) : '';
    const cut = resBody.split('\n');
    if (cut.length > 30) resBody = `${cut.slice(0, 30).join('\n')}\n... (${cut.length - 30} more lines)`;
    const tests = assertions.map((a) => `${a.error ? 'FAIL' : 'PASS'}  ${a.assertion}`).join('\n');
    const reqText = shorten([headers(request.header ?? [], ['authorization', 'content-type']), reqBody].filter(Boolean).join('\n'));
    const resText = shorten([headers(response.header ?? [], ['x-cache', 'retry-after', 'location', 'x-correlation-id', 'x-ratelimit-remaining']), resBody].filter(Boolean).join('\n'));
    const color = response.code < 400 ? '#5ee08a' : '#ffa657';
    await shot(`pm-${String(n).padStart(2, '0')}`, `Postman collection run (Newman) - ${item.name}`,
      `<b style="color:#79c0ff">${esc(request.method)} ${esc(urlOf(request.url))}</b>\n${esc(reqText)}\n\n`
      + `<b style="color:${color}">Response: ${response.code} ${esc(response.status)}   ${response.responseTime} ms</b>\n${esc(resText)}\n\n${paint(tests)}`);
  }
}
await browser.close();
