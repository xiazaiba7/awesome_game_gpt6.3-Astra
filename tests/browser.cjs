// Development-only browser checks. No packages are used by index.html.
// The campaign driver exercises real pointer, wheel and keyboard handlers. It
// advances the fixed-step clock between inputs instead of waiting on wall time.
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
const base = 'http://echosea.test/';
const launch = {
  args: ['--enable-unsafe-swiftshader'],
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}),
};
const errors = [];
const unexpected = [];
async function pageFor(browser, width, height, manual = false) {
  const p = await browser.newPage({ viewport: { width, height } });
  p.on('pageerror', err => errors.push(String(err)));
  p.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  if (manual) {
    await p.addInitScript(() => {
      const request = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = cb => (cb.name === 'frame' ? 0 : request(cb));
    });
  }
  await p.route('**/*', route => {
    if (route.request().url() === base)
      return route.fulfill({ body: html, contentType: 'text/html; charset=utf-8' });
    unexpected.push(route.request().url());
    return route.abort();
  });
  await p.goto(base);
  return p;
}
function driver(p) {
  const click = selector => p.locator(selector).click({ timeout: 3000 });
  async function tick(seconds, render = false) {
    await p.evaluate(
      ([seconds, render]) => {
        for (let i = 0; i < Math.round(seconds / STEP); i++) frameStep();
        if (ready()) updateHUD();
        if (render) scene(dive, fx, visualTime, 0);
      },
      [seconds, render]
    );
    assert.deepEqual(errors, []);
  }
  const read = () =>
    p.evaluate(() => ({
      state,
      dialog,
      level: voyage.indexOf(dive?.map),
      mode: dive?.map.mode,
      depth: dive?.map.depth,
      tones: dive?.map.tones,
      score: dive?.map.score,
      seconds: dive?.t,
      nodes: dive?.nodes.map(n => ({
        x: X(n),
        y: Y(n),
        tone: n.tone,
        bad: n.ill,
        danger: n.period > 0 && n.cool < 6,
      })),
      destination: dive?.nest ? { x: X(dive.nest), y: Y(dive.nest) } : null,
      hint: document.querySelector('#hint').textContent,
    }));
  async function swim(n, duration = 0.26) {
    const { x, y } = await p.evaluate(() => ({ x: X(dive.player), y: Y(dive.player) }));
    for (let i = 1; i <= 4; i++) {
      await p.mouse.move(x + ((n.x - x) * i) / 4, y + ((n.y - y) * i) / 4);
      await tick(duration / 4);
    }
    await tick(0.19);
  }
  async function hear(n) {
    await swim(n);
    await p.mouse.down({ button: 'right' });
    await tick(1.2);
    await p.mouse.up({ button: 'right' });
  }
  async function sing(list) {
    await swim(list[0]);
    await p.keyboard.press('Digit' + (list[0].tone + 1));
    await p.mouse.down();
    await tick(0.87);
    for (let i = 1; i < list.length; i++) {
      await p.keyboard.press('Digit' + (list[i].tone + 1));
      await swim(list[i], 0.5);
      await tick(0.83);
    }
    await p.mouse.up();
    await tick(0.24);
  }
  async function solve() {
    await tick(0.96, true);
    const { mode, nodes, score, destination } = await read();
    if (mode === 'loop') {
      for (const n of nodes) if (n.bad) await hear(n);
      for (let i = 0; i < nodes.length; i += 2) await sing(nodes.slice(i, i + 2));
      await tick(0.47, true);
      for (let i = 0; i < 66; i++) {
        const now = await read();
        if (now.state !== 'playing') break;
        const n = now.nodes.find(n => n.bad) || now.nodes.find(n => n.danger);
        if (n) await hear(n);
        await tick(0.77);
      }
    } else if (mode === 'score') {
      for (const j of score) await sing([nodes[j]]);
    } else {
      for (const n of nodes) {
        if (mode === 'copy' || n.bad) await hear(n);
        await swim(n);
        await p.keyboard.press('Digit' + (n.tone + 1));
        await p.keyboard.down('Space');
        await tick(2);
        if (destination) await swim(destination, 9);
        await p.keyboard.up('Space');
        await tick(0.32);
      }
    }
    await tick(7, true);
    const final = await read();
    assert.equal(final.state, 'result', JSON.stringify(final));
    console.log('Passed', await p.locator('#result h2').textContent(), final.seconds.toFixed(2) + 's');
  }
  return { tick, click, read, solve, swim, sing };
}
async function campaign(browser) {
  const p = await pageFor(browser, 1056, 640, true);
  const { click, read, solve, tick, swim } = driver(p);
  await click('#how');
  await click('#next');
  await click('#next');
  await click('#close');
  await click('#settings');
  await click('#motion');
  await click('#quality');
  await click('#close');
  await click('#volume');
  await click('#volume');
  await click('#start');
  await tick(0.25);
  await p.keyboard.press('Escape');
  await tick(3);
  assert.equal((await read()).dialog, 'pause');
  assert.ok((await read()).seconds < 0.26);
  await click('#manual');
  await click('#close');
  await click('#go');
  for (let i = 0; i < 24; i++) {
    assert.equal((await read()).level, i);
    if (i === 4) {
      await p.reload();
      await click('#start');
      assert.equal((await read()).level, i);
      await p.mouse.wheel(0, 60);
      await p.waitForFunction(() => dive.pitch === 1, null, { timeout: 2000 });
      await click('#hold');
      await click('#retry');
      assert.equal(await p.evaluate(() => dive.pitch), 0);
    }
    await solve();
    await click('#proceed');
  }
  assert.equal((await read()).depth, 1);
  await solve();
  await click('#proceed');
  assert.equal((await read()).depth, 2);
  await click('#hold');
  await click('#return');
  assert.deepEqual(await p.evaluate(() => save.found.slice().sort()), [0, 1, 2, 3, 4, 5]);
  await click('#atlas');
  for (let i = 0; i < 6; i++) await click('#next');
  await click('#close');
  await click('#routes');
  await click('#studio');
  await tick(0.1);
  const n = (await read()).nodes[0];
  await swim(n);
  await p.mouse.down({ button: 'right' });
  await tick(0.9);
  await swim({ x: n.x + 40, y: n.y + 30 });
  await p.mouse.up({ button: 'right' });
  await p.mouse.down();
  await tick(0.5);
  await p.keyboard.down('Shift');
  await tick(0.6);
  await p.keyboard.up('Shift');
  await p.keyboard.press('Digit3');
  await tick(0.71);
  await p.mouse.up();
  await tick(0.2, true);
  const sheet = await p.evaluate(() => save.sheet);
  assert.equal(sheet.loops.length, 1);
  assert.ok(!sheet.loops[0].samples.slice(31, 65).some(s => s[3] === 1));
  await p.reload();
  await click('#routes');
  await click('#studio');
  const restored = await p.evaluate(() => scoreSheet(dive));
  assert.deepEqual(restored.loops[0].samples, sheet.loops[0].samples);
  assert.deepEqual(restored.bodies, sheet.bodies);
  await click('#hold');
  await click('#retry');
  await click('#retry');
  assert.equal(await p.evaluate(() => dive.echoes.length), 0);
  await click('#hold');
  await click('#return');
  await click('#routes');
  await click('#next');
  await click('[data-index="0"]');
  assert.equal((await read()).level, 0);
  assert.equal(await p.evaluate(() => save.unlocked), 23);
  assert.deepEqual(errors, []);
  assert.deepEqual(unexpected, []);
  await p.close();
  console.log('Campaign, endless, studio, menus and reload passed');
}
async function edgeCases(browser) {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  p.on('pageerror', e => errors.push(String(e)));
  await p.route(base, r => r.fulfill({ body: html, contentType: 'text/html; charset=utf-8' }));
  await p.goto(base);
  await p.evaluate(() => localStorage.setItem(STORAGE, '{"broken"'));
  await p.reload();
  assert.equal(await p.evaluate(() => save.unlocked), 0);
  await p.tap('#start');
  const target = await p.evaluate(() => ({ x: X(dive.nodes[0]), y: Y(dive.nodes[0]) }));
  const session = await p.context().newCDPSession(p);
  async function press(x, y) {
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  }
  async function lift() {
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await press(target.x, target.y);
  await p.waitForFunction(() => dive.nodes[0].lit, null, { timeout: 6000 });
  await lift();
  await p.waitForSelector('#proceed');
  await p.tap('#proceed');
  await p.evaluate(() => begin(voyage[3]));
  await p.tap('#listen');
  const fish = await p.evaluate(() => ({ x: X(dive.nodes[0]), y: Y(dive.nodes[0]) }));
  await press(fish.x, fish.y);
  await p.waitForFunction(() => dive.nodes[0].copied, null, { timeout: 5000 });
  await lift();
  assert.equal(await p.evaluate(() => dive.pitch), 1);
  await p.setViewportSize({ width: 844, height: 390 });
  await p.waitForFunction(() => W > H);
  assert.equal(await p.evaluate(() => dive.nodes[0].copied), true);
  const hasLoss = await p.evaluate(() => {
    const ext = sea.getContext('webgl2')?.getExtension('WEBGL_lose_context');
    if (!ext) return false;
    window.lose = ext;
    ext.loseContext();
    return true;
  });
  if (hasLoss) {
    await p.waitForFunction(() => dialog === 'pause');
    await p.evaluate(() => window.lose.restoreContext());
    await p.waitForFunction(() => !sea.getContext('webgl2').isContextLost());
    await p.tap('#go');
    const error = await p.evaluate(() => sea.getContext('webgl2').getError());
    assert.equal(error, 0);
  }
  await p.evaluate(() =>
    localStorage.setItem(
      STORAGE,
      JSON.stringify({
        unlocked: 99,
        index: 80,
        prefs: { volume: 999 },
        sheet: { bodies: [], loops: [null] },
      })
    )
  );
  await p.reload();
  assert.equal(
    await p.evaluate(() => save.index < voyage.length && prefs.volume <= 100 && !save.sheet),
    true
  );
  assert.deepEqual(errors, []);
  await p.close();
  console.log('Touch, rotation, storage recovery passed. WebGL restore exercised:', hasLoss);
}

async function offline() {
  const browser = await chromium.launch({ ...launch, args: ['--disable-webgl'] });
  try {
    const p = await browser.newPage({ viewport: { width: 920, height: 580 } });
    p.on('pageerror', err => errors.push(String(err)));
    p.on('request', req => unexpected.push(req.url()));
    await p.context().setOffline(true);
    await p.setContent(html);
    assert.equal(await p.evaluate(() => persistent), false);
    await p.click('#start');
    await p.mouse.move(499, 284);
    await p.mouse.down();
    await p.waitForFunction(() => dive.nodes[0].lit);
    assert.equal(await p.evaluate(() => audio.ctx.state), 'running');
    await p.mouse.up();
    await p.waitForSelector('#proceed');
    await p.click('#proceed');
    await p.evaluate(() => window.dispatchEvent(new Event('blur')));
    await p.waitForSelector('#go');
    await p.click('#go');
    assert.equal(await p.evaluate(() => ready()), true);
    assert.deepEqual(errors, []);
    assert.deepEqual(unexpected, []);
    console.log('Offline, no storage, Canvas 2D, real-time mouse, sound and blur passed');
  } finally {
    await browser.close();
  }
}
(async () => {
  const browser = await chromium.launch(launch);
  try {
    await edgeCases(browser);
    await campaign(browser);
  } finally {
    await browser.close();
  }
  await offline();
})().catch(e => {
  console.error(e, errors, unexpected);
  process.exitCode = 1;
});
