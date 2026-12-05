// Drives public/socket-demo.html in a real browser, checks the results and takes screenshots.
import { chromium } from 'playwright';
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const root = process.argv[2];
const out = `${root}/evidence`;
const password = readFileSync(`${root}/.env`, 'utf8').match(/^SEED_PASSWORD=(.*)$/m)[1].trim();
const notes = [];
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 700 }, deviceScaleFactor: 1.5 });

const text = (id) => page.locator(`#${id}`).innerText();
const waitText = (id, needle, timeout = 30000) =>
  page.waitForFunction(([i, n]) => document.getElementById(i).textContent.includes(n), [id, needle], { timeout });

await page.goto('http://localhost:3000/socket-demo.html');
await page.fill('#password', password);
await page.click('#connect');
for (const key of ['customer', 'agent', 'globex']) await waitText(`${key}-log`, 'SNAPSHOT');
await page.click('#create');
await waitText('agent-log', 'ticket:created');
await waitText('agent-log', 'opened room');
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/socket-1-created.png` });
assert.equal(await text('globex-count'), '0');
notes.push('ticket:created: Acme agent received it, Globex agent count = 0');

await page.click('#status');
await waitText('customer-log', 'ticket:updated');
await page.click('#comment');
await waitText('customer-log', 'comment:added');
await waitText('customer-log', 'is typing');
await page.waitForTimeout(800);
await page.screenshot({ path: `${out}/socket-2-updated.png` });
assert.equal(await text('globex-count'), '0');
notes.push('ticket:updated, ticket:typing, comment:added delivered to Acme only');

await page.click('#drop');
await waitText('customer-log', 'disconnected (forced close)');
await page.waitForFunction(() => (document.getElementById('customer-log').textContent.match(/SNAPSHOT/g) ?? []).length >= 2);
await page.waitForTimeout(500);
await page.screenshot({ path: `${out}/socket-3-network-drop.png` });
notes.push('network drop: customer reconnected and received a new snapshot');

const before = (await text('agent-log')).match(/SNAPSHOT/g).length;
execSync('docker compose restart api', { cwd: root, stdio: 'inherit' });
await page.waitForFunction((n) => ['customer', 'agent', 'globex'].every((k) =>
  document.getElementById(`${k}-state`).textContent.startsWith('connected'))
  && (document.getElementById('agent-log').textContent.match(/SNAPSHOT/g) ?? []).length > n, before, { timeout: 60000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/socket-4-server-restart.png` });
assert.equal(await text('globex-count'), '0');
notes.push('server restart: all three reconnected without a page refresh and received snapshots');

writeFileSync(`${out}/socket-notes.txt`, `${notes.join('\n')}\n`);
console.log(notes.join('\n'));
await browser.close();
