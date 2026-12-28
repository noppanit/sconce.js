// Turning, dimming, colouring and fading, without a browser.
import assert from 'node:assert/strict';
import { MOST, swap, Switches } from '../src/lights.js';

const make = () => new Switches([{ name: 'lamp', scale: [4, 2, 1] }, { name: 'sun', scale: [1, 1, 1] }]);
let s = make(); assert.deepEqual(s.names, ['lamp', 'sun']); assert.deepEqual(s.power[0].toArray(), [4, 2, 1], 'as baked at first'); assert.equal(s.step(1, 1), false);
s.set('lamp', .5); assert.equal(s.step(.016, .6), true); assert.ok(s.power[0].x < 4 && s.power[0].x > 2, 'fades'); let n = 0; while (s.step(.016, .6)) assert.ok(++n < 200); assert.deepEqual(s.power[0].toArray(), [2, 1, .5]); assert.ok(n > 20 && n < 90, `${n} frames`);
s.set('lamp', false); s.step(0, 0); assert.deepEqual(s.power[0].toArray(), [0, 0, 0]); s.set('lamp', true); s.step(0, 0); assert.equal(s.power[0].x, 2, 'remembers its strength');
s.set('lamp', { color: '#ff0000', power: 2 }); s.step(0, 0); assert.deepEqual(s.power[0].toArray(), [8, 0, 0]); assert.deepEqual(s.get('lamp'), { on: true, power: 2, color: '#ff0000' }); assert.equal(s.power[1].x, 1, 'the others stay');
s.set('sun', { color: [1.5, 1, .25] }); s.step(0, 0); assert.deepEqual(s.power[1].toArray(), [1.5, 1, .25], 'linear light, beyond 1 too'); for (const bad of [[1, 2], [1, -1, 0], [1, NaN, 1]]) assert.throws(() => s.set('sun', { color: bad }), /three numbers/); s.set('sun', { color: '#fff' });
s.set('lamp', 0); assert.equal(s.get('lamp').on, false); s.set('sun', { on: false }); assert.equal(s.get('sun').power, 1);
assert.throws(() => s.set('lmap', 1), /This room has: lamp, sun/); for (const bad of [-1, NaN, Infinity]) assert.throws(() => s.set('lamp', bad), /0 or more/);
assert.throws(() => new Switches(Array.from({ length: MOST + 1 }, (_, i) => ({ name: `l${i}`, scale: [1, 1, 1] }))), /at most 32/);
assert.throws(() => swap('abc', 'x', 'y'), /does not know this version of three.js/); assert.equal(swap('a$b', 'a', '$&'), '$&$b');
console.log('ok   switches');
