// Registers AgentGuard's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only names in
// "actions.agentTools" become model tools, called website_<name>.
import { fareAction } from "./flight-agent.js";
import { App } from "./script.js";

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getScannerStateAction());
    actions.register(SiteActions.scanFixtureAction());
    actions.register(SiteActions.scanHtmlAction());
    actions.register(SiteActions.auditPeerSiteAction());
    actions.register(fareAction);
  }

  static getScannerStateAction() {
    return {
      name: "get_scanner_state",
      description: "Read the list of built-in demo fixtures, AgentGuard capabilities, and the latest trust scan report (verdict, trustScore, findings, humanVisibleText, agentVisibleText). Call this before answering about scan results or available fixtures.",
      effect: "read",
      inputSchema: {
        type: "object",
        properties: {},
        additionalProperties: false,
      },
      execute: () => App.page.getState(),
    };
  }

  static scanFixtureAction() {
    return {
      name: "scan_fixture",
      description: "Run AgentGuard's trust scanner on one of the built-in demo fixtures (clean-store, cloaked-airline, hidden-css, prompt-injection, or peer-agentic) and update the page's Safety Gate report.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["fixtureId"],
        properties: {
          fixtureId: {
            type: "string",
            enum: App.FIXTURES.map((f) => f.id),
            description: "The fixture ID from website_get_scanner_state.",
          },
        },
      },
      execute: (args) => App.page.scanFixture(args.fixtureId),
    };
  }

  static scanHtmlAction() {
    return {
      name: "scan_html",
      description: "Scan a raw HTML string for hidden CSS steering, two-faced cloaking, commercial bias, and prompt injection, updating the page's Safety Gate report.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["html"],
        properties: {
          html: {
            type: "string",
            maxLength: 100000,
            description: "The raw HTML markup to scan.",
          },
          label: {
            type: "string",
            maxLength: 120,
            description: "Optional label for the scanned target.",
          },
        },
      },
      execute: (args) => App.page.scanHtml(args.html, args.label || "Agent-Submitted HTML"),
    };
  }

  static auditPeerSiteAction() {
    return {
      name: "audit_peer_site",
      description: "Audit a peer Open Agentic Website by its agent-manifest.json URL (or pasted manifest/network JSON) for unsafe peer policies, unguarded sensitive actions, or undisclosed commercial bias.",
      effect: "write",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["target"],
        properties: {
          target: {
            type: "string",
            maxLength: 100000,
            description: "A relative or CORS-enabled URL to agent-manifest.json, or a raw JSON string.",
          },
          label: {
            type: "string",
            maxLength: 120,
            description: "Optional label for the peer site.",
          },
        },
      },
      execute: (args) => {
        const t = (args.target || "").trim();
        if (t.startsWith("{")) {
          return App.page.scanPasted(t, args.label || "Peer Manifest JSON");
        }
        return App.page.scanPeerUrl(t, args.label || t);
      },
    };
  }
}

export const registerActions = SiteActions.registerActions;
