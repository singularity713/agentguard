import test from 'node:test';
import assert from 'node:assert/strict';
import { chapterAt, playbackPosition } from '../src/walkthrough3d/walkthrough3d.js';
import { frameAt } from '../src/walkthrough3d/scene.js';

test('the recording holds each scene, moves forward smoothly and lands on the demo', () => {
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

test('the page rotates into its sandbox, reveals the hidden layer and folds into the score', () => {
  const [flight, sandbox, hidden, score, demo] = [0, 1, 2, 3, 4].map(i => frameAt(i));
  assert.ok(flight.rotate < 0);
  assert.ok(sandbox.rotate > 0);
  assert.equal(sandbox.lock, 1);
  assert.equal(hidden.rotate, 0);
  assert.equal(hidden.exposure, 1);
  assert.ok(hidden.fan > sandbox.fan);
  assert.equal(score.verdict, 1);
  assert.equal(demo.fade, 0);
  assert.equal(frameAt(2, 24).blade, 24);
  assert.equal(frameAt(2, 80).blade, 80);
  assert.equal(frameAt(0, 24).blade, 100);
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
