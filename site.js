// Mounts the AgentGuard assistant inside #agent-app.
import { mountFlightDemo } from "./flight-demo.js";
import { ChatFollow } from "./chat-follow.js";

export class AssistantMount {
  static GREETING = "I can compare synthetic SFO to JFK fares, scan AgentGuard's built-in demo fixtures (clean-store, cloaked-airline, hidden-css, prompt-injection, peer-agentic), inspect pasted HTML, or audit peer agent-manifest.json bundles for hidden CSS steering, cloaking, commercial bias, and prompt injection.";

  static DIALOGS = {};

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;
      ChatFollow.start(document.querySelector("#agent-app"));
      const needsKey = !booted.engine.mockLLM
        && (!booted.engine.byokKey || booted.engine.byokKey === "demo");
      if (status) {
        status.textContent = needsKey
          ? "Assistant needs your AI provider key. Add it in AI model settings below (Otari, Groq, OpenRouter, Gemini, or OpenAI)."
          : "Assistant connected to AgentGuard.";
      }
      if (!needsKey) {
        AssistantMount.greet();
      }
      return booted.engine;
    } catch (error) {
      if (status) {
        status.textContent = "The assistant could not load. You can still use the scanner directly.";
      }
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  static async review(items) {
    return AssistantMount.defaultReview(items);
  }

  static async consent(info) {
    return AssistantMount.defaultConsent(info);
  }
}

if (typeof document !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    AssistantMount.start();
    mountFlightDemo(() => AssistantMount.engine);
  });
}
