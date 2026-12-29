import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
const codes = await Promise.all(['switches', 'picture', 'still', 'room', 'hello', 'textures', 'captures'].map(name => new Promise(done => spawn(process.execPath, [resolve(import.meta.dirname, name + '.mjs')], { stdio: 'inherit' }).on('exit', done))));
process.exit(codes.every(c => c === 0) ? 0 : 1);
