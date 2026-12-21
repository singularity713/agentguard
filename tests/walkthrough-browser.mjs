import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME, chromiumSandbox: true });
const site = process.env.SITE || 'http://127.0.0.1:8080/';

try {
  for (const [width, height] of [[1280, 800], [390, 844], [360, 670]]) {
    const page = await browser.newPage({ viewport: { width, height } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const stage = page.locator('#scan-stage');
    // Keep the inspection usable even when the 3D engine cannot load.
    if (width === 360) {
      await page.route('**/src/walkthrough3d/webgl.js', route => route.abort());
    }
    const waitForStop = async number => {
      await page.locator('#walkthrough[data-chapter="' + number + '"]').waitFor({ state: 'attached', timeout: 15000 });
      await page.waitForFunction(() => document.getElementById('telemetry-card').getAnimations().length === 0);
    };
    await page.goto(new URL('#flight-demo', site).href);
    await waitForStop(5);
    assert.ok(await page.locator('#tour-replay').isVisible());
    assert.ok(await page.locator('#flight-demo').evaluate(e => e.getBoundingClientRect().top < window.innerHeight / 2));
    assert.equal(await page.locator('#flight-demo').getAttribute('open'), '');
    await page.locator('header a[href="#scanner"]').click();
    await page.waitForFunction(() => Math.abs(document.querySelector('#scanner').getBoundingClientRect().top -
      document.querySelector('.site-header').getBoundingClientRect().height - 12) < 2);
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.wheel(0, -height);
    await waitForStop(4);
    await page.locator('.tour-link').click();
    await waitForStop(1);
    assert.ok((await page.locator('.site-header').boundingBox()).height < 120, 'Compact tour header');
    await page.locator('#scan-stage[data-renderer]').waitFor({ state: 'attached' });
    const renderer = await stage.getAttribute('data-renderer');
    console.log(width, 'renderer', renderer);
    if (width === 360) assert.equal(renderer, 'canvas');
    const surface = stage.locator(renderer === 'webgl' ? '#xray-canvas' : '#scan-preview');
    assert.ok(await surface.isVisible());
    assert.doesNotMatch(await page.locator('#telemetry-card').innerText(), /flight|fare|SkyJet/i);
    for (let i = 1; i <= 4; i++) {
      if (i > 1) {
        await page.locator('.rail-btn[data-stop="' + (i - 1) + '"]').click();
        await waitForStop(i);
      }
      const frame = await stage.boundingBox();
      const text = await page.locator('#telemetry-card').boundingBox();
      const bottom = await page.locator('.wt-bottom').boundingBox();
      const top = await page.locator('.wt-top-bar').boundingBox();
      console.log(width, 'chapter', i, 'scene', frame, 'text', text);
      assert.ok(frame.width >= width - 1 && frame.height > 145);
      assert.ok(text.x >= 0 && text.x + text.width <= width);
      assert.ok(text.y >= top.y + top.height - 1 && text.y + text.height <= bottom.y + 1);
      if (width < 800) assert.ok(frame.y + frame.height <= text.y + 1);
      assert.ok(await surface.evaluate(canvas => canvas.width > 0 && canvas.height > 0));
      if (i === 3) {
        const center = frame.y + frame.height / 2;
        const x = frame.x + frame.width / 2 + (frame.width >= 800 ? Math.min(frame.width * .16, 107) : 0);
        const span = Math.min(frame.width, frame.height) * .82;
        await page.mouse.move(x, center);
        await page.mouse.down();
        await page.mouse.move(x + span * .23, center, { steps: 8 });
        await page.mouse.up();
        const value = Number(await page.locator('#strata-slider').inputValue());
        assert.ok(value >= 70 && value <= 76, 'Layer drag must move the range control');
        await page.locator('#strata-slider').focus();
        await page.keyboard.press('End');
        assert.equal(await page.locator('#strata-slider').inputValue(), '96');
        await page.keyboard.press('Home');
        assert.equal(await page.locator('#strata-slider').inputValue(), '4');
      }
    }
    assert.match(await page.locator('#sample-verdict').innerText(), /BLOCK/);
    await page.locator('.v-btn[data-state=safe]').click();
    assert.match(await page.locator('#sample-verdict').textContent(), /SAFE/);
    await page.locator('.rail-btn[data-stop="4"]').click();
    await waitForStop(5);
    await page.locator('#tour-replay').click();
    await waitForStop(1);
    await page.locator('#tour-play').click();
    assert.equal(await page.locator('#tour-play span').innerText(), 'Resume');
    await page.locator('#tour-play').click();
    assert.equal(await page.locator('#tour-play').getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#tour-play span').innerText(), 'Play tour');

    // Start a fresh recording from the shared tour link, with no prior playback state.
    assert.equal(new URL(page.url()).hash, '#stop-1');
    await page.reload();
    await waitForStop(1);
    await page.locator('#tour-play').click();
    assert.equal(await page.locator('#tour-play span').innerText(), 'Pause');
    if (width === 1280) {
      for (let i = 2; i <= 5; i++) await waitForStop(i);
      await page.locator('#tour-play[aria-pressed="false"]').waitFor({ state: 'attached', timeout: 4000 });
      assert.ok(await page.locator('#scanner').evaluate(e => e.getBoundingClientRect().top < 120));
    } else {
      await page.locator('.wt-bottom a[href="#scanner"]').click();
      await waitForStop(5);
      assert.equal(await page.locator('#tour-play').getAttribute('aria-pressed'), 'false');
    }
    assert.equal(await page.locator('#flight-demo').getAttribute('open'), null);
    await page.locator('[data-fixture-id="clean-store"]').click();
    await page.locator('#scan-report').waitFor();
    assert.match(await page.locator('#verdict-badge').innerText(), /SAFE/);
    assert.equal(await page.locator('#fare-example').isVisible(), false);
    await page.locator('[data-fixture-id="cloaked-airline"]').click();
    await page.locator('#fare-example').waitFor();
    assert.match(await page.locator('#verdict-badge').innerText(), /BLOCK/);
    assert.match(await page.locator('#report-advice').innerText(), /Do not follow/);
    await page.locator('#fare-example').click();
    await page.locator('#flight-run').click();
    await page.locator('#flight-form:not([aria-busy])').waitFor();
    assert.equal(await page.locator('#flight-choice').innerText(), 'NordicAir · $289');
    assert.equal(await page.locator('#flight-difference').innerText(), '$130 less');
    console.log(width, 'Inspection, SAFE and BLOCK reports, and optional $130 example verified');
    if (width !== 1280) {
      await page.locator('.tour-link').click();
      await waitForStop(1);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.locator('#motion-toggle-btn[aria-pressed="true"]').waitFor();
      await page.locator('.rail-btn[data-stop="2"]').click();
      await waitForStop(3);
      assert.equal(await page.locator('#walkthrough').evaluate(el => el.getAnimations({ subtree: true }).length), 0);
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
}
