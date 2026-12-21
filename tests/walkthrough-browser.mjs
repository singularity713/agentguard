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
    const waitForStop = async number => {
      await page.locator('#walkthrough[data-chapter="' + number + '"]').waitFor({ state: 'attached', timeout: 6000 });
      await page.waitForFunction(() => document.getElementById('telemetry-card').getAnimations().length === 0);
    };
    await page.goto(new URL('#flight-demo', site).href);
    await waitForStop(5);
    assert.ok(await page.locator('#tour-replay').isVisible());
    assert.ok(await page.locator('#flight-demo').evaluate(e => e.getBoundingClientRect().top < window.innerHeight / 2));
    await page.mouse.move(width / 2, height / 2);
    await page.mouse.wheel(0, -height);
    await waitForStop(4);
    await page.locator('.tour-link').click();
    await waitForStop(1);
    assert.ok((await page.locator('.site-header').boundingBox()).height < 120, 'Compact tour header');
    const poses = [];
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
      assert.ok(frame.width > 155 && Math.abs(frame.width - frame.height) < 2);
      assert.ok(text.x >= 0 && text.x + text.width <= width);
      assert.ok(text.y >= top.y + top.height - 1 && text.y + text.height <= bottom.y + 1);
      assert.ok(frame.x >= text.x + text.width || frame.y + frame.height <= text.y + 1);
      poses.push(await page.locator('.wt-stack').evaluate(el => getComputedStyle(el).transform));
      if (i === 3) {
        const ticket = await page.locator('.wt-browser').boundingBox();
        const center = ticket.y + ticket.height / 2;
        await page.mouse.move(ticket.x + ticket.width * .46, center);
        await page.mouse.down();
        await page.mouse.move(ticket.x + ticket.width * .73, center, { steps: 8 });
        await page.mouse.up();
        const value = Number(await page.locator('#strata-slider').inputValue());
        assert.ok(value >= 70 && value <= 76, 'Ticket drag must move the range control');
        await page.locator('#strata-slider').focus();
        await page.keyboard.press('End');
        await page.waitForFunction(() => parseFloat(document.querySelector('.wt-browser').style.getPropertyValue('--cut')) > 95);
        await page.keyboard.press('Home');
        await page.waitForFunction(() => parseFloat(document.querySelector('.wt-browser').style.getPropertyValue('--cut')) < 5);
      }
    }
    assert.equal(new Set(poses).size, 4);
    await page.locator('.v-btn[data-state=safe]').click();
    assert.equal(await page.locator('.wt-verdict em').textContent(), 'SAFE');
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
      assert.ok(await page.locator('#flight-demo').evaluate(e => e.getBoundingClientRect().top < 120));
    } else {
      await page.locator('.wt-bottom a[href="#flight-demo"]').click();
      await waitForStop(5);
      assert.equal(await page.locator('#tour-play').getAttribute('aria-pressed'), 'false');
    }
    await page.locator('#flight-run').click();
    await page.locator('#flight-form:not([aria-busy])').waitFor();
    assert.equal(await page.locator('#flight-choice').innerText(), 'NordicAir · $289');
    assert.equal(await page.locator('#flight-difference').innerText(), '$130 less');
    console.log(width, 'Tour to flight agent verified, $130 less');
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
