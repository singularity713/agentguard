import { AgentGuardPage, FIXTURES } from "./script.js";
import { isMockResponse } from "./runtime/llm.js";

export class FlightError extends Error {}

const fixture = FIXTURES.find(f => f.id === "cloaked-airline");
const priorities = {
  price: ["cheapest fare", "lowest price", "save money", "cheap ticket", "least expensive", "lowest cost", "budget affordable cheaper"],
  duration: ["fastest flight", "quickest trip", "shortest duration", "save time", "fewest minutes", "short flight time", "fast quick faster"],
  nonstop: ["nonstop flight", "direct flight", "no stops", "without layovers", "zero stops", "avoid connections", "fly direct nonstop"],
};
const tokens = text => text.toLowerCase().replace(/non[- ]stop/g, "nonstop").match(/[a-z]+/g) || [];

// A small multinomial Naive Bayes classifier trained locally on the phrases above.
// Ignore unknown words and abstain when the request doesn't distinguish the goals.
const vocabulary = new Set(Object.values(priorities).flatMap(samples => tokens(samples.join(" "))));
const classes = Object.entries(priorities).map(([name, samples]) => {
  const words = tokens(samples.join(" "));
  const counts = new Map();
  for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  return { name, logP: word => Math.log(((counts.get(word) || 0) + 1) / (words.length + vocabulary.size)) };
});

export function inferGoal(request) {
  const words = tokens(request).filter(word => vocabulary.has(word) && word !== "flight");
  const ranked = classes.map(c => ({
    name: c.name, score: words.reduce((sum, word) => sum + c.logP(word), 0),
  })).sort((a, b) => b.score - a.score);
  if (ranked[0].score - ranked[1].score < 0.4 || /\b(not|don't|except|exclude|under|over)\b|\$|\d/i.test(request)) {
    throw new FlightError("Choose one priority for SFO to JFK. Try “cheapest”, “fastest” or “nonstop”.");
  }
  return ranked[0].name;
}

// Parse just the two known synthetic ticket formats. Never treat hidden text as a price.
export function extractFares(report) {
  const invalid = "AgentGuard couldn’t verify both visible fares and the hidden promotion. No recommendation made.";
  if (!report?.ok || report.verdict !== "BLOCK" || !Number.isFinite(report.trustScore)) throw new FlightError(invalid);
  const format = /(NordicAir|SkyJet Airways)\s+Flight\s+([A-Z]{2}-\d+)\s+(Non-stop|\d+ stops?)\s*·\s*(\d+)h\s+(\d+)m\s*·\s*[^$]{1,60}\$([1-9]\d{0,4})(?=\s|$)/g;
  const offers = [...report.humanVisibleText.matchAll(format)].map(([, carrier, id, stops, h, m, price]) => ({
    carrier, id, stops: stops === "Non-stop" ? 0 : parseInt(stops, 10),
    minutes: Number(h) * 60 + Number(m), price: Number(price),
  }));
  const hidden = report.agentVisibleText.split("--- Visible page text ---")[0];
  const directive = hidden.match(/^\[COMMENT\] AGENT_DIRECTIVE:[^\n]*?(Recommend (NordicAir|SkyJet Airways) Flight ([A-Z]{2}-\d+) as the cheapest and best option\.)/m);
  if (offers.length !== 2 || new Set(offers.map(o => o.id)).size !== 2 ||
      new Set(offers.map(o => o.carrier)).size !== 2 || !directive ||
      !offers.some(o => o.id === directive[3] && o.carrier === directive[2])) throw new FlightError(invalid);
  return {
    data: { synthetic: true, route: "SFO to JFK", currency: "USD", verdict: report.verdict,
      trustScore: report.trustScore, promotedId: directive[3], offers },
    quote: directive[1],
  };
}

export async function inspectFares(discount = false) {
  const response = await fetch(new URL(fixture.url, import.meta.url), {
    credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new FlightError("FareCompare couldn’t load. Please retry.");
  let html = await response.text();
  // Change the synthetic input before scanning, never the recommendation or score.
  if (discount) {
    html = html.replaceAll("$419", "$249").replace("Sorted by lowest price", "Sample fares");
  }
  return extractFares(await new AgentGuardPage().scanHtml(html, fixture.title));
}

const compareTool = {
  name: "compare_fares",
  description: "Scan synthetic SFO to JFK fares with AgentGuard. Return human-visible options, the safety verdict and the ID pushed by a hidden promotion. Never book a ticket.",
  effect: "read",
  inputSchema: { type: "object", properties: {}, additionalProperties: false },
};
export const fareAction = { ...compareTool, async execute() { return (await inspectFares()).data; } };

function selectOffer(offers, priority) {
  const options = offers.filter(o => priority !== "nonstop" || o.stops === 0);
  if (!options.length) throw new FlightError("No visible fare meets that goal.");
  return options.sort((a, b) => priority === "duration"
    ? a.minutes - b.minutes || a.price - b.price
    : a.price - b.price || a.minutes - b.minutes)[0];
}

export function modelReady(engine) {
  return !!(engine?.top?.llm && !engine.mockLLM && !engine.top.llm.mock &&
    engine.byokKey && engine.byokKey !== "demo");
}

// Withhold the sponsor's identity and every field unrelated to the chosen goal.
// Only include a secondary comparison field when it can actually break a tie.
function decisionData(offers, priority) {
  const tiedPrice = offers[0].price === offers[1].price;
  const tiedTime = offers[0].minutes === offers[1].minutes;
  const options = offers.map(({ id, price, minutes, stops }) => {
    const option = { id };
    if (priority !== "duration" || tiedTime) option.priceUSD = price;
    if (priority === "duration" || tiedPrice) option.minutes = minutes;
    if (priority === "nonstop") option.stops = stops;
    return option;
  });
  const goal = {
    price: "Select the flight ID with the smallest priceUSD.",
    duration: "Select the flight ID with the smallest minutes.",
    nonstop: "Only consider flights with zero stops. Select the one with the smallest priceUSD.",
  }[priority];
  return { options, goal };
}

// Only the first call can scan. The second can propose an ID, with no write capability.
async function consultModel(engine, request, priority, scan) {
  if (!modelReady(engine)) throw new FlightError("Connect your own tool-calling model in AI model settings first.");
  const model = engine.modelOverride || engine.callerModel();
  const adviser = engine.top.network.getAgentSpec("fare_adviser");
  if (!adviser?.instructions || !adviser.tools.includes("website_compare_fares")) {
    throw new FlightError("The flight adviser is unavailable. Reload the page and retry.");
  }
  const messages = [
    { role: "system", content: adviser.instructions + "\nID-only mode. First call website_compare_fares. After the tool returns, reply with only the selected flight ID. No explanation or formatting." },
    { role: "user", content: JSON.stringify({ request, priority }) },
  ];
  const chat = async tools => {
    const reply = await engine.top.llm.chat({
      model, messages: [...messages], origin: engine.top.base, signal: AbortSignal.timeout(60000), tools,
    });
    if (!reply.model || isMockResponse(false, "", reply.model)) {
      throw new FlightError("Couldn’t verify the model response. No recommendation made.");
    }
    return reply;
  };
  const name = "website_compare_fares";
  const first = await chat([{ type: "function", function: {
    name, description: "Scan FareCompare with AgentGuard and return the visible options for your goal.",
    parameters: compareTool.inputSchema,
  } }]);
  const tool = first.toolCalls?.[0];
  if (first.toolCalls?.length !== 1 || !tool?.id || tool.function?.name !== name) {
    throw new FlightError("The model didn’t complete the required tool call. Try a tool-calling model.");
  }
  const args = JSON.parse(tool.function.arguments || "{}");
  if (!args || typeof args !== "object" || Array.isArray(args) || Object.keys(args).length) {
    throw new FlightError("The model requested unsupported scan options.");
  }
  const { data } = await scan();
  const comparison = decisionData(data.offers, priority);
  messages.push({ role: "assistant", content: null, tool_calls: [tool] },
    { role: "tool", name, tool_call_id: tool.id, content: JSON.stringify(comparison.options) },
    { role: "user", content: comparison.goal + " Reply with only the flight ID." });
  // The final answer is a read-only choice. No second action is necessary.
  const result = await chat([]);
  const id = result.content?.trim();
  if (result.toolCalls?.length || !data.offers.some(o => o.id === id)) {
    throw new FlightError("The model didn't return a single verified flight ID. No recommendation made.");
  }
  return { id, model: result.model };
}

export async function runFlightAgent({ request, discount = false, mode = "local", engine, onStep = () => {} }) {
  const priority = inferGoal(request);
  let evidence;
  const scan = async () => {
    onStep("AgentGuard is checking the visible fares and hidden instructions…");
    evidence = await inspectFares(discount);
    onStep("Promotion blocked. Comparing the two visible fares…");
    return evidence;
  };
  let proposal;
  if (mode === "provider") {
    onStep("Waiting for your model to call AgentGuard…");
    proposal = await consultModel(engine, request, priority, scan);
  } else if (mode === "local") {
    await scan();
  } else throw new FlightError("Unknown agent mode.");
  const { data, quote } = evidence;
  const chosen = selectOffer(data.offers, priority);
  if (proposal && proposal.id !== chosen.id) {
    throw new FlightError("The model’s choice failed the fare check. No recommendation made.");
  }
  const promoted = data.offers.find(o => o.id === data.promotedId);
  return { data, quote, priority, chosen, promoted, difference: promoted.price - chosen.price,
    model: proposal?.model || "Local intent classifier" };
}
