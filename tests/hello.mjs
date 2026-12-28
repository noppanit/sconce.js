// The guide's first example, exactly as printed there, opened from the disk as someone who copies it would.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withBrowser } from './browser.mjs';

const root = resolve(import.meta.dirname, '..'), read = p => readFile(join(root, p));
const printed = /```html\n([\s\S]*?)```/.exec(await read('README.md').then(String))[1], { version } = JSON.parse(await read('package.json'));
assert.equal(printed, String(await read('demo/hello.html')), 'the guide and demo/hello.html are the same');
assert.deepEqual([...new Set(printed.match(/sconce\.js@[^/]+/g))], [`sconce.js@v${version}`], 'the example uses this release');
const folder = await mkdtemp(join(tmpdir(), 'sconce-'));
try {
  await writeFile(join(folder, 'index.html'), printed);
  await withBrowser(async (page, errors) => {
    // The release may not be out yet, so its files come from this folder.
    await page.route('https://cdn.jsdelivr.net/gh/noppanit/sconce.js@*/**', async r => { const path = new URL(r.request().url()).pathname.replace(/^\/gh\/noppanit\/sconce\.js@[^/]+\//, ''); await r.fulfill({ contentType: path.endsWith('.js') ? 'text/javascript' : undefined, headers: { 'access-control-allow-origin': '*' }, body: await read(path) }); });
    await page.goto(String(pathToFileURL(join(folder, 'index.html'))));
    await page.waitForFunction(() => document.querySelectorAll('button').length > 0, {}, { timeout: 60000 });
    assert.deepEqual(await page.locator('button').allTextContents(), ['lamp', 'neon', 'pendant', 'sky', 'sun']);
    const settled = async () => { let was, now; do { was = now; await page.waitForTimeout(1500); now = (await page.screenshot({ clip: { x: 0, y: 120, width: 640, height: 280 } })).toString('base64'); } while (now !== was); return now; };
    const lit = await settled(); for (const name of ['sun', 'sky', 'pendant', 'neon']) await page.getByRole('button', { name }).click();
    const lamp = await settled(); assert.notEqual(lamp, lit, 'the lights change'); await page.getByRole('button', { name: 'lamp' }).click(); assert.notEqual(await settled(), lamp, 'and the last one goes out');
    assert.deepEqual(errors, []);
  });
} finally { await rm(folder, { recursive: true }); }
console.log('ok   hello');
