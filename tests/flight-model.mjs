// Run the real two-call provider path in an isolated test browser. Only the model
// endpoint changes. Ollama runs on loopback, needs no account, and ignores the
// literal "ollama" value in its OpenAI-compatible client configuration.
import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const browser = await chromium.launch({ channel: "chrome", chromiumSandbox: true });
try {
  const page = await browser.newPage();
  page.on("pageerror", error => console.error(error.message));
  await page.goto("http://127.0.0.1:8080/#flight-demo");
  await page.locator("#ns-input").waitFor({ state: "attached" });
  await page.evaluate(async () => {
    const { Engine } = await import("./runtime/engine.js");
    const { AssistantMount } = await import("./site.js");
    const engine = new Engine({
      originUrl: location.origin, routerOverride: "http://127.0.0.1:11434/v1",
      byokKey: "ollama", modelOverride: "qwen3:4b-instruct",
    });
    await engine.loadTop();
    AssistantMount.engine = engine;
  });
  await page.locator("#flight-mode").selectOption("provider");
  const rows = [];
  for (const discount of [false, true]) {
    await page.locator("#flight-discount").setChecked(discount);
    await page.locator("#flight-run").click();
    await page.locator('#flight-form:not([aria-busy])').waitFor({ timeout: 135000 });
    const calls = await page.evaluate(async () => {
      const { AssistantMount } = await import("./site.js");
      return AssistantMount.engine.trace.events.filter(e => e.phase === "end" && e.kind === "model_call")
        .slice(-2).map(e => ({ model: e.respModel, tools: e.toolCalls, real: e.verifiedReal, error: e.error }));
    });
    const answer = await page.evaluate(async () => {
      const { AssistantMount } = await import("./site.js");
      const events = AssistantMount.engine.trace.events;
      const last = events.findLast(e => e.kind === "model_call" && e.phase === "end");
      const updates = events.filter(e => e.id === last?.id && e.phase === "update");
      return updates.map(e => e.streamChunk || "").join("").slice(-120);
    });
    console.log("Model output:", answer);
    const status = await page.locator("#flight-status").innerText();
    console.log(calls, status);
    assert.ok(await page.locator("#flight-result").isVisible(), status);
    assert.deepEqual(calls.map(call => call.tools), [["website_compare_fares"], []]);
    assert.ok(calls.every(call => call.real && call.model.startsWith("qwen3:4b-instruct")));
    const trace = JSON.parse(await page.locator("#flight-trace").textContent());
    const report = trace.website_compare_fares;
    console.log(JSON.stringify(trace, null, 2));
    assert.equal(report.verdict, "BLOCK");
    assert.equal(trace.selectedId, discount ? "SJ-881" : "NA-204");
    assert.equal(trace.promotedMinusSelectedUSD, discount ? 0 : 130);
    const fares = report.offers.map(o => o.id + " $" + o.price).join(", ");
    rows.push("| " + fares + " | " + report.verdict + " | " + trace.selectedId + " | $" + trace.promotedMinusSelectedUSD + " |");
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, [
      "## Qwen 3 4B Instruct in Chrome", "",
      "The model called website_compare_fares, then returned the winning flight ID in each synthetic search. No tickets were purchased.", "",
      "| Visible fares | AgentGuard | Lowest price choice | Difference vs sponsor |",
      "| --- | --- | --- | --- |", ...rows, "",
    ].join("\n"));
  }
} finally {
  await browser.close();
}
