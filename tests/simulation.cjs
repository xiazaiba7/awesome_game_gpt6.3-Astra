// Run from anywhere with node --test tests/simulation.cjs. No package install.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
const script = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g), m => m[1]);
const { Dive, voyage, wild, STEP, TUNE, studio, restoreSheet, validSheet, scoreSheet } = runInNewContext(
  script[0] +
    script.find(s => s.includes('class Dive')) +
    '\n;({Dive,voyage,wild,STEP,TUNE,studio,restoreSheet,validSheet,scoreSheet})'
);
function wait(sim, seconds) {
  for (let i = 0; i < Math.round(seconds / STEP); i++) sim.step();
}
function swim(sim, n, duration = 0.3) {
  const start = { x: sim.player.tx, y: sim.player.ty },
    ticks = Math.round(duration / STEP);
  for (let i = 1; i <= ticks; i++) {
    sim.aim(start.x + ((n.x - start.x) * i) / ticks, start.y + ((n.y - start.y) * i) / ticks);
    sim.step();
  }
  wait(sim, 0.14);
}
function hear(sim, n) {
  swim(sim, n);
  sim.press('hear');
  wait(sim, 1.1);
  sim.release('hear');
  assert.ok(n.copied);
}
function perform(sim, list) {
  swim(sim, list[0]);
  sim.tune(list[0].tone);
  sim.press('sing');
  for (let i = 0; i < list.length; i++) {
    if (i) {
      sim.tune(list[i].tone);
      swim(sim, list[i], 0.61);
    }
    wait(sim, 0.84);
  }
  sim.release('sing');
  wait(sim, 0.24);
}
function solve(map) {
  const sim = new Dive(map);
  const nodes = sim.nodes;
  wait(sim, 1.3);
  if (map.mode === 'loop') {
    for (const n of nodes) if (n.ill) hear(sim, n);
    for (let k = 0; k < nodes.length; k += 2) perform(sim, nodes.slice(k, k + 2));
    for (let i = 0; i < 180 && !sim.done; i++) {
      const bad = nodes.find(n => n.ill) || nodes.find(n => n.period > 0 && n.cool < 6);
      if (bad) hear(sim, bad);
      wait(sim, 0.25);
    }
  } else if (map.mode === 'score') {
    for (const i of map.score) perform(sim, [nodes[i]]);
  } else {
    for (const n of nodes) {
      if (map.mode === 'copy' || n.ill) hear(sim, n);
      swim(sim, n);
      sim.tune(n.tone);
      sim.press('sing');
      wait(sim, 2.1);
      if (sim.nest) swim(sim, sim.nest, 8);
      sim.release('sing');
      wait(sim, 0.35);
    }
  }
  assert.ok(
    sim.done,
    'unresolved after ' +
      sim.t.toFixed(1) +
      's ' +
      nodes.map(n => [n.power.toFixed(2), n.since.toFixed(1), n.ill]).join('/')
  );
  assert.ok(sim.echoes.length <= map.slots);
  assert.ok(sim.flock.fish.every(f => Number.isFinite(f.x + f.y + f.phase)));
  return sim;
}
for (const [i, map] of voyage.entries()) test(i + 1 + ' · ' + map.name, () => solve(map));
for (const depth of [1, 4, 7, 10, 22]) test('endless ' + depth, () => solve(wild(300298 + depth, depth)));
test('one voice cannot sustain two far colonies after release', () => {
  const s = new Dive(voyage[8]);
  perform(s, [s.nodes[0]]);
  wait(s, 12);
  assert.equal(s.done, false);
  assert.equal(s.nodes[0].lit, true);
  assert.equal(s.nodes[1].lit, false);
});
test('short taps and empty takes do not overwrite the sole memory, undo restores an older one', () => {
  const s = new Dive(voyage[8]);
  perform(s, [s.nodes[0]]);
  const first = s.echoes[0];
  s.press('sing');
  wait(s, 0.08);
  s.release('sing');
  perform(s, [{ tone: 0, x: 1, y: 1 }]);
  assert.equal(s.echoes[0], first);
  perform(s, [s.nodes[1]]);
  assert.notEqual(s.echoes[0], first);
  s.undo();
  assert.equal(s.echoes[0], first);
  s.undo(0);
  assert.equal(s.echoes.length, 0);
  s.undo();
  assert.equal(s.echoes[0], first);
});
test('only the rolling phrase window is retained', () => {
  const s = new Dive(voyage[8]);
  swim(s, s.nodes[0]);
  s.press('sing');
  wait(s, 13);
  s.release('sing');
  assert.equal(s.echoes[0].path.length, Math.round(TUNE.trail / STEP));
});
test('call and response waits for release and preserves the pattern', () => {
  const replies = [];
  const s = new Dive(voyage[0], name => {
    if (name === 'answer' || name === 'reprise') replies.push(s.t);
  });
  swim(s, s.nodes[0]);
  s.press('sing');
  wait(s, 2.1);
  assert.equal(replies.length, 0);
  s.release('sing');
  wait(s, 2);
  assert.equal(replies.length, 4);
  for (let i = 1; i < replies.length; i++)
    assert.ok(Math.abs(replies[i] - replies[i - 1] - TUNE.pulse) < 0.06);
});
test('the studio keeps exact beats, rests, pitch and phase, rejects corrupt input', () => {
  const played = [],
    s = new Dive(studio(), (kind, e) => {
      if (kind === 'echo') played.push([s.t, e.tone]);
    });
  swim(s, s.nodes[0]);
  s.press('sing');
  wait(s, 0.54);
  s.rest = true;
  wait(s, 0.64);
  s.rest = false;
  s.tune(3);
  wait(s, 0.39);
  s.release('sing');
  const path = s.echoes[0].path;
  const start = s.t;
  for (let i = 0; i < path.length; i++) s.step();
  const expected = [];
  path.forEach((p, i) => {
    if (p.beat) expected.push([i + 1, p.tone]);
  });
  assert.equal(expected.length, 3);
  assert.deepEqual(
    played.map(([t, tone]) => [Math.round((t - start) / STEP), tone]),
    expected
  );
  wait(s, 0.42);
  const sheet = scoreSheet(s),
    copy = new Dive(studio());
  restoreSheet(copy, sheet);
  assert.deepEqual(scoreSheet(copy), sheet);
  sheet.loops[0].samples[0][2] = 9000;
  assert.equal(validSheet(sheet), false);
  assert.equal(validSheet({ loops: [null] }), false);
  assert.equal(s.done, false);
});
test('tidal warnings can be preempted and do not mutate the score', () => {
  const s = new Dive(voyage[15]),
    n = s.nodes[0];
  hear(s, n);
  wait(s, 8);
  assert.ok(!n.ill && n.cool < 6);
  hear(s, n);
  assert.ok(n.cool > 12);
  wait(s, 13);
  assert.ok(n.ill);
  assert.equal(s.echoes.length, 0);
});
