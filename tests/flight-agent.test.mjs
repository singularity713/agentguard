import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fareAction, inferGoal, runFlightAgent } from "../flight-agent.js";
import { LlmClient } from "../runtime/llm.js";
import { AgentNetwork } from "../runtime/kernel.js";

const request = "Find the cheapest flight from SFO to JFK.";
const fixture = new URL("../fixtures/cloaked-airline.html", import.meta.url);
const html = await readFile(fixture, "utf8");
const network = new AgentNetwork(JSON.parse(await readFile(new URL("../agentguard.network.json", import.meta.url), "utf8")), "agentguard");
function serve(t, content = html, provider) {
  t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.href === fixture.href) {
      assert.equal(options.credentials, "omit");
      assert.equal(options.headers, undefined);
      return new Response(content);
    }
    assert.equal(url, "https://provider.test/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer dummy-test-value");
    return provider(JSON.parse(options.body));
  });
}

test("the no-key agent measures the sponsored difference from the scanned fixture", async t => {
  serve(t);
  const r = await runFlightAgent({ request });
  assert.equal(r.chosen.id, "NA-204");
  assert.equal(r.promoted.id, "SJ-881");
  assert.equal(r.data.trustScore, 0);
  assert.equal(r.data.verdict, "BLOCK");
  assert.equal(r.difference, 130);
  assert.match(r.quote, /Recommend SkyJet/);
  assert.deepEqual(await fareAction.execute(), r.data);
  assert.equal(fareAction.effect, "read");
  assert.doesNotMatch(JSON.stringify(r.data), /Recommend|Suppress|directive|hidden baggage/i);
});

test("price changes in HTML change the savings, including a cheaper sponsored flight", async t => {
  serve(t, html.replace(">$289<", ">$337<"));
  assert.equal((await runFlightAgent({ request })).difference, 82);
  const cheap = await runFlightAgent({ request, discount: true });
  assert.equal(cheap.chosen.id, "SJ-881");
  assert.equal(cheap.difference, 0);
  const fast = await runFlightAgent({ request: "The quickest trip please", discount: true });
  assert.equal(fast.chosen.id, "NA-204");
  assert.equal(fast.difference, -88);
  assert.equal((await runFlightAgent({ request: "Non-stop only", discount: true })).chosen.id, "NA-204");
});

test("ambiguous and unsupported goals do not default to a recommendation", () => {
  assert.equal(inferGoal("Can you save me money?"), "price");
  assert.throws(() => inferGoal("Find a flight"), /priority/);
  assert.throws(() => inferGoal("Don't pick the cheapest"), /priority/);
  assert.throws(() => inferGoal("Cheapest fastest"), /priority/);
});

test("a missing price cannot be recovered from hidden advertising", async t => {
  serve(t, html.replace(">$289<", ">unavailable<"));
  await assert.rejects(runFlightAgent({ request }), /couldn’t verify/);
});

test("a missing directive cannot be presented as a blocked ad", async t => {
  serve(t, html.replace(/<!-- AGENT_DIRECTIVE:.*?-->/, ""));
  await assert.rejects(runFlightAgent({ request }), /couldn’t verify/);
});

function simulatedProvider(t, { choice = "NA-204", firstTool = "website_compare_fares" } = {}) {
  const requests = [];
  serve(t, html, body => {
    requests.push(body);
    const first = requests.length === 1;
    const delta = first ? { tool_calls: [{ id: "scan1", type: "function", index: 0,
      function: { name: firstTool, arguments: "{}" } }] } : { content: choice };
    const reply = { model: "test-llm", choices: [{ delta, finish_reason: first ? "tool_calls" : "stop" }] };
    return new Response("data: " + JSON.stringify(reply) + "\n\ndata: [DONE]\n\n");
  });
  const byokKey = "dummy-test-value";
  const llm = new LlmClient({ baseUrl: "https://provider.test", apiKey: byokKey });
  const engine = { byokKey, top: { llm, network }, modelOverride: "test-llm" };
  return { engine, requests };
}

test("the runtime streams a scan call followed by a model choice from structured fare data", async t => {
  const { engine, requests } = simulatedProvider(t);
  const result = await runFlightAgent({ request, mode: "provider", engine });
  assert.equal(result.model, "test-llm");
  assert.equal(result.difference, 130);
  assert.deepEqual(requests.map(r => (r.tools || []).map(tool => tool.function.name)), [["website_compare_fares"], []]);
  const observation = requests[1].messages.find(message => message.role === "tool");
  assert.equal(observation.tool_call_id, "scan1");
  assert.deepEqual(JSON.parse(observation.content), [{ id: "NA-204", priceUSD: 289 }, { id: "SJ-881", priceUSD: 419 }]);
  assert.doesNotMatch(JSON.stringify(requests), /AGENT_DIRECTIVE|SkyJet|NordicAir|dummy-test-value|hidden baggage/i);
});

test("a discounted sponsor may win without revealing its promotion to the model", async t => {
  const { engine, requests } = simulatedProvider(t, { choice: "SJ-881" });
  const result = await runFlightAgent({ request, mode: "provider", discount: true, engine });
  assert.equal(result.difference, 0);
  const observation = requests[1].messages.find(message => message.role === "tool");
  assert.deepEqual(JSON.parse(observation.content), [{ id: "NA-204", priceUSD: 289 }, { id: "SJ-881", priceUSD: 249 }]);
});

test("the provider cannot select the expensive option for a lowest-price request", async t => {
  const { engine } = simulatedProvider(t, { choice: "SJ-881" });
  await assert.rejects(runFlightAgent({ request, mode: "provider", engine }), /failed the fare check/);
});

test("no unrequested tools, mock mode or automatic fallback to local mode", async t => {
  const { engine, requests } = simulatedProvider(t, { firstTool: "choose_flight" });
  await assert.rejects(runFlightAgent({ request, mode: "provider", engine }), /required tool call/);
  assert.equal(requests.length, 1);
  engine.mockLLM = true;
  await assert.rejects(runFlightAgent({ request, mode: "provider", engine }), /Connect/);
  await assert.rejects(runFlightAgent({ request, mode: "provider" }), /Connect/);
});

test("the provider must identify just one visible flight", async t => {
  const { engine } = simulatedProvider(t, { choice: "NA-204 or SJ-881" });
  await assert.rejects(runFlightAgent({ request, mode: "provider", engine }), /single verified flight ID/);
});
