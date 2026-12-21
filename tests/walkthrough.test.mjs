import test from 'node:test';
import assert from 'node:assert/strict';
import { chapterAt, playbackPosition } from '../src/walkthrough3d/walkthrough3d.js';
import { frameAt } from '../src/walkthrough3d/scene.js';

test('the recording holds each scene, moves forward smoothly and lands on the scanner', () => {
  for (let chapter = 0; chapter < 4; chapter++) {
    assert.equal(playbackPosition(chapter * 5.5 + 3), chapter);
  }
  assert.equal(playbackPosition(22), 4);
  assert.equal(playbackPosition(24), 4);
  let last = 0;
  for (let i = 0; i <= 1320; i++) {
    const position = playbackPosition(i / 60);
    assert.ok(position >= last && position - last < 0.013);
    assert.ok(chapterAt(position) >= 0 && chapterAt(position) <= 4);
    last = position;
  }
});

test('the plane turns, the dome encloses it, the layers open and the gate fills the view', () => {
  const [page, sandbox, layers, gate, scanner] = [0,1,2,3,4].map(i => frameAt(i));
  assert.equal(page.turn, 0);
  assert.equal(sandbox.turn, 1);
  assert.equal(sandbox.dome, 1);
  assert.ok(page.dome < sandbox.dome);
  assert.equal(layers.fan, 1);
  assert.ok(sandbox.fan < layers.fan);
  assert.equal(gate.gate, 1);
  assert.equal(gate.exit, 1);
  assert.equal(scanner.fade, 0);
  assert.ok(frameAt(2,24).blade < 0 && frameAt(2,80).blade > 0);
});

test('scrolling backward traverses the same continuous 3D positions', () => {
  let previous = frameAt(4);
  for (let i = 3999; i >= 0; i--) {
    const next = frameAt(i / 1000);
    for (const key of Object.keys(next)) {
      assert.ok(Number.isFinite(next[key]) && Math.abs(next[key] - previous[key]) < .2, key);
    }
    previous = next;
  }
  assert.deepEqual(previous, frameAt(0));
});
