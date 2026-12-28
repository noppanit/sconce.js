// Chrome with this folder served and three.js taken from node_modules, so that no test needs the internet.
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import './let-go.mjs';
import { chromium } from 'playwright-core';
import { serve } from '../demo/serve.mjs';

const chrome = process.env.CHROME ?? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(existsSync);
export async function withPage(path, use, options) {
  const server = await serve();
  try { await withBrowser(async (page, errors) => { await page.goto(`http://127.0.0.1:${server.address().port}/${path}`); await use(page, errors); }, options); } finally { server.close(); }
}
export async function withBrowser(use, { width = 640, height = 400, args = [] } = {}) {
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', ...args] });
  try {
    const page = await browser.newPage({ viewport: { width, height } }), errors = [];
    page.on('pageerror', e => errors.push(e.message)); page.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.location().url)) errors.push(m.text()); });
    await page.route('https://cdn.jsdelivr.net/npm/three@*/**', async r => r.fulfill({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: await readFile(resolve(import.meta.dirname, '../node_modules/three', new URL(r.request().url()).pathname.replace(/^\/npm\/three@[^/]+\//, ''))) }));
    await use(page, errors);
  } finally { await browser.close(); }
}
