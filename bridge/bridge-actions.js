// Read-only safety gate actions that AgentGuard shares with other Open Agentic Websites
// through its action bridge (bridge/action-bridge.html).
// All actions here are pure read-only audits on public fixtures or caller-supplied payloads,
// so callerOrigins is "*" to serve as a public peer safety gate.
import { AgentGuardPage, FIXTURES } from "../script.js";

class BridgeActions {
  static CALLERS = ["*"];

  static registerActions(actions) {
    const gate = new AgentGuardPage();

    actions.register({
      name: "get_scanner_state",
      description: "Read AgentGuard's available demo fixtures and safety gate capabilities.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => gate.getState(),
    });

    actions.register({
      name: "scan_html",
      description: "Read-only safety gate check: scan raw HTML for hidden CSS steering, cloaking, commercial bias, and prompt injection.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["html"],
        properties: {
          html: {
            type: "string",
            maxLength: 100000,
            description: "The HTML markup to audit.",
          },
          label: {
            type: "string",
            maxLength: 120,
            description: "Optional label for the target.",
          },
        },
      },
      execute: (args) => gate.scanHtml(args.html, args.label || "Peer-Submitted HTML"),
    });

    actions.register({
      name: "audit_peer_site",
      description: "Read-only safety gate check: audit a peer agent-manifest.json or .network.json (or built-in fixture ID) for Product B risks.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.CALLERS,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["target"],
        properties: {
          target: {
            type: "string",
            maxLength: 100000,
            description: "Built-in fixture ID, manifest URL, or raw JSON string.",
          },
        },
      },
      execute: (args) => {
        const t = (args.target || "").trim();
        if (FIXTURES.some((f) => f.id === t)) {
          return gate.scanFixture(t);
        }
        if (t.startsWith("{")) {
          return gate.scanPasted(t, "Peer-Submitted JSON");
        }
        return gate.scanPeerUrl(t, t);
      },
    });
  }
}

export const registerActions = BridgeActions.registerActions;
