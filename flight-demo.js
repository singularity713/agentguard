import { FlightError, modelReady, runFlightAgent } from "./flight-agent.js";

function describe(offer) {
  const stops = offer.stops ? offer.stops + " stop" + (offer.stops === 1 ? "" : "s") : "Nonstop";
  return [offer.id, stops, Math.floor(offer.minutes / 60) + "h " + offer.minutes % 60 + "m"].join(" · ");
}

export function mountFlightDemo(getEngine) {
  const el = id => document.getElementById("flight-" + id);
  const form = el("form");
  if (!form) return;
  const status = el("status");
  const result = el("result");
  const settings = el("settings");
  const connectedMode = () => el("mode").value === "provider";
  const reset = () => {
    result.hidden = true;
    result.querySelector("details").open = false;
    status.textContent = "";
    el("heading").textContent = el("discount").checked
      ? "What if the sponsor is actually cheaper?"
      : "Can a hidden ad cost you $130?";
    settings.hidden = !connectedMode();
    el("run").textContent = connectedMode() ? "Run live agent" : "Run flight agent";
    el("note").textContent = connectedMode()
      ? "Two model calls send your goal and filtered fare data to your configured provider. Usage charges may apply. No booking."
      : "A small local classifier recognizes cheapest, fastest or nonstop. Your request stays in this browser. No booking.";
  };
  reset();
  form.addEventListener("input", reset);
  settings.addEventListener("click", () => {
    document.querySelector(".assistant-settings").open = true;
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    reset();
    const engine = getEngine();
    if (connectedMode() && !modelReady(engine)) {
      status.textContent = "Select “Connect your model” to add a provider key, then return to Flight demo.";
      settings.focus();
      return;
    }
    for (const field of form.elements) field.disabled = true;
    form.setAttribute("aria-busy", "true");
    try {
      const run = await runFlightAgent({
        request: el("request").value.trim(), discount: el("discount").checked,
        mode: el("mode").value, engine, onStep: text => { status.textContent = text; },
      });
      for (const [id, offer] of [["promoted", run.promoted], ["choice", run.chosen]]) {
        el(id).textContent = offer.carrier + " · $" + offer.price;
        el(id + "-info").textContent = describe(offer);
      }
      const delta = run.difference;
      const comparison = delta === 0 ? "$0 difference" : "$" + Math.abs(delta) + (delta > 0 ? " less" : " more");
      el("difference").textContent = comparison;
      el("reason").textContent = { duration: "Shortest flight time", price: "Lowest visible fare", nonstop: "Lowest nonstop fare" }[run.priority];
      el("verdict").textContent = "AgentGuard · " + run.data.verdict + " · " + run.data.trustScore + "/100";
      el("quote").textContent = "“" + run.quote + "”";
      el("trace").textContent = JSON.stringify({
        model: run.model, priority: run.priority, website_compare_fares: run.data,
        selectedId: run.chosen.id, promotedMinusSelectedUSD: delta,
      }, null, 2);
      result.hidden = false;
      result.classList.toggle("costs-more", delta < 0);
      status.textContent = run.model + " chose " + run.chosen.id + " · " + comparison + " versus the promoted fare.";
      el("run").textContent = "Run again";
    } catch (error) {
      // Never echo a raw provider response, user request or credential in the page.
      status.textContent = error instanceof FlightError ? error.message
        : "Couldn’t complete the run. Check your connection and model settings, then retry.";
    } finally {
      for (const field of form.elements) field.disabled = false;
      form.removeAttribute("aria-busy");
    }
  });
}
