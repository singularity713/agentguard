// Browser smoke test for the deployed GitHub Pages subpath. No keys or provider requests.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const site = process.env.SITE || "http://127.0.0.1:8080/";
const browser = await chromium.launch({ executablePath: process.env.CHROME, chromiumSandbox: true });
try {
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 850 } });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(new URL("#flight-demo", site).href);
    await page.locator("#ns-input").waitFor({ state: "attached" });
    const run = async (name, difference) => {
      await page.locator("#flight-run").click();
      await page.locator('#flight-form:not([aria-busy])').waitFor();
      const status = await page.locator("#flight-status").innerText();
      console.log(width, status);
      assert.equal(await page.locator("#flight-result").isVisible(), true, status);
      assert.equal(await page.locator("#flight-choice").innerText(), name);
      assert.equal(await page.locator("#flight-difference").innerText(), difference);
      assert.match(await page.locator("#flight-verdict").textContent(), /BLOCK · 0\/100/);
      assert.match(await page.locator("#flight-quote").innerText(), /Recommend SkyJet Airways/);
      const card = await page.locator("#flight-demo").boundingBox();
      assert.ok(card.x >= 0 && card.x + card.width <= width + 1);
      assert.ok(await page.locator("#flight-demo").evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    };
    await run("NordicAir · $289", "$130 less");
    await page.locator("#flight-discount").check();
    assert.equal(await page.locator("#flight-result").isVisible(), false);
    await run("SkyJet Airways · $249", "$0 difference");
    await page.locator("#flight-request").fill("Fastest route");
    await run("NordicAir · $289", "$40 more");
    await page.locator("#flight-mode").selectOption("provider");
    await page.locator("#flight-run").click();
    assert.match(await page.locator("#flight-status").innerText(), /provider key/);
    assert.equal(await page.locator("#flight-result").isVisible(), false);
    assert.deepEqual(errors, []);
    await page.close();
  }
  // A temporarily unavailable 3D tour must leave the default submission usable.
  const fallback = await browser.newPage();
  await fallback.route("**/src/walkthrough3d/scene.js", route =>
    route.fulfill({ status: 503, contentType: "text/plain", body: "Unavailable" }));
  await fallback.goto(site);
  await fallback.locator("body.scanner-only").waitFor();
  await fallback.locator("#flight-demo > summary").click();
  await fallback.locator("#flight-run").click();
  await fallback.locator('#flight-form:not([aria-busy])').waitFor();
  assert.ok(await fallback.locator("#flight-result").isVisible(), await fallback.locator("#flight-status").innerText());
  assert.equal(await fallback.locator("#flight-difference").innerText(), "$130 less");
  await fallback.locator("#ns-input").waitFor({ state: "attached" });
  console.log("3D scene outage simulated. Agent and chat loaded, $130 difference confirmed.");
  await fallback.close();
} finally {
  await browser.close();
}
