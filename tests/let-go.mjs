// Chrome on a Mac starts Google's updater, which keeps Chrome's output open for minutes after Chrome has closed, and
// Playwright waits for that. Let go of it one second after a program ends.
import child from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const { spawn } = child;
child.spawn = (...args) => { const p = spawn(...args); p.on('exit', () => setTimeout(() => { for (const s of p.stdio ?? []) s?.destroy(); }, 1000).unref()); return p; };
syncBuiltinESMExports();
