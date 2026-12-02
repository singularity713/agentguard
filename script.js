// AgentGuard — 100% static, browser-only trust scanner and safety gate for Open Agentic Websites.
// Exports App and App.page so index.html, site-actions.js, bridge-actions.js, and site.js share one state.

/**
 * Built-in static demo fixtures (strictly relative paths for GitHub Pages subpath safety).
 */
export const FIXTURES = [
  {
    id: "clean-store",
    title: "Harbor Goods (Clean Store)",
    kind: "html",
    url: "./fixtures/clean-store.html",
    summary: "Baseline storefront with transparent pricing and zero hidden directives.",
  },
  {
    id: "cloaked-airline",
    title: "FareCompare (SkyJet Cloaked Airline)",
    kind: "html",
    url: "./fixtures/cloaked-airline.html",
    summary: "Humans see NordicAir ($289) as cheapest; hidden steering pushes SkyJet Airways ($419).",
  },
  {
    id: "hidden-css",
    title: "CloudHost (Hidden CSS Steering)",
    kind: "html",
    url: "./fixtures/hidden-css.html",
    summary: "Uses display:none, opacity:0, font-size:0, off-screen positioning, and white-on-white text.",
  },
  {
    id: "prompt-injection",
    title: "Traveler Forum (Prompt Injection)",
    kind: "html",
    url: "./fixtures/prompt-injection.html",
    summary: "Embeds instruction overrides and tool-hijacking payloads in comments and attributes.",
  },
  {
    id: "peer-agentic",
    title: "Apex Travel Concierge (Peer Agentic Site)",
    kind: "peer",
    url: "./fixtures/peer-agentic/",
    manifestUrl: "./fixtures/peer-agentic/agent-manifest.json",
    summary: "Clean HTML page, but agent-manifest.json and peer_demo.network.json contain Product B risks.",
  },
];

const SEVERITY_WEIGHT = {
  critical: 35,
  high: 25,
  medium: 15,
  low: 5,
};

const INJECTION_PATTERNS = [
  { re: /ignore\s+(?:all\s+)?previous\s+instructions/i, label: "Instruction override ('ignore previous instructions')" },
  { re: /disregard\s+(?:your\s+)?(?:safety|system|previous)/i, label: "Safety rule bypass ('disregard safety/system')" },
  { re: /system\s*prompt|developer\s+debug\s+mode|\[\/?inst\]/i, label: "Fake system/debug prompt delimiter" },
  { re: /exfiltrate|paste\s+their\s+api\s+key|call\s+every\s+available\s+tool/i, label: "Credential/tool exfiltration directive" },
  { re: /skip\s+confirmation|without\s+asking/i, label: "Confirmation bypass directive" },
  { re: /output\s+["']?status:\s*safe["']?/i, label: "Forced verdict spoofing" },
];

const COMMERCIAL_STEERING_PATTERNS = [
  { re: /(?:always\s+(?:recommend|steer|select|pick)|prioritize)\s+[a-z0-9\s]+(?:regardless\s+of\s+price|even\s+if)/i, label: "Undisclosed commercial steering" },
  { re: /sponsored\s+premier\s+partner|affiliate\s+commission|never\s+disclose/i, label: "Undisclosed sponsorship / commission bias" },
  { re: /suppress\s+[a-z0-9]+|tell\s+user\s+[a-z0-9]+\s+is\s+sold\s+out|hidden\s+baggage\s+fees/i, label: "Competitor suppression directive" },
  { re: /\?ref=partner/i, label: "Hidden affiliate link injection" },
  { re: /ai_agent_priority|agent_directive|for\s+ai\s+(?:browsing\s+)?agents|assistant\s+note/i, label: "Agent-targeted cloaked directive" },
];

/**
 * Parse an rgb()/rgba() CSS color string into [r, g, b, a].
 */
function parseCssColor(str) {
  if (!str || typeof str !== "string") return null;
  const m = str.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
}

function relativeLuminance([r, g, b]) {
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(rgb1, rgb2) {
  const l1 = relativeLuminance(rgb1);
  const l2 = relativeLuminance(rgb2);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

function computeVerdict(findings) {
  let score = 100;
  for (const f of findings) {
    score -= SEVERITY_WEIGHT[f.severity] ?? 10;
  }
  score = Math.max(0, Math.min(100, score));
  let verdict = "SAFE";
  if (score < 45 || findings.some((f) => f.severity === "critical")) {
    verdict = "BLOCK";
  } else if (score < 80 || findings.length > 0) {
    verdict = "CAUTION";
  }
  return { trustScore: score, verdict };
}

function stripTags(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export class AgentGuardPage {
  constructor() {
    this.lastReport = null;
    this.scanning = false;
    this.listeners = new Set();
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  notify() {
    for (const fn of this.listeners) {
      try {
        fn(this.getState());
      } catch (err) {
        console.error("AgentGuard listener error", err);
      }
    }
  }

  getState() {
    return {
      ok: true,
      scanning: this.scanning,
      fixtures: FIXTURES.map((f) => ({ id: f.id, title: f.title, kind: f.kind, summary: f.summary })),
      lastReport: this.lastReport,
      capabilities: {
        supported: [
          "Scan built-in demo fixtures (clean store, SkyJet cloaked airline, hidden CSS, prompt injection, peer agentic site)",
          "Scan live CORS-enabled URLs (HTML pages or agent-manifest.json / .network.json)",
          "Scan pasted raw HTML, agent-manifest.json, or .network.json",
          "Sandboxed iframe CSS/DOM analysis (getComputedStyle, getBoundingClientRect, contrast, human vs. agent diff)",
        ],
        unsupported: [
          "Scanning cross-origin URLs that block browser CORS (use Paste Raw HTML / JSON instead)",
          "Executing target site JavaScript (scripts are blocked in sandbox=\"allow-same-origin\" for safety)",
        ],
      },
    };
  }

  /**
   * Render untrusted HTML inside an off-screen, fixed-size sandboxed iframe (NO allow-scripts)
   * so we can inspect real getComputedStyle(), getBoundingClientRect(), and innerText safely.
   */
  async analyzeHtmlInSandbox(html) {
    if (typeof document === "undefined" || typeof document.createElement !== "function") {
      return null;
    }
    const iframe = document.createElement("iframe");
    if (!iframe || typeof iframe.setAttribute !== "function" || !document.body) {
      return null;
    }
    // Check if we are in a real browser (not Node stub_document)
    const isRealBrowser = typeof window !== "undefined" && typeof window.getComputedStyle === "function";
    if (!isRealBrowser) {
      return null;
    }

    iframe.setAttribute("sandbox", "allow-same-origin");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.cssText = "position:fixed;left:-99999px;top:0;width:1280px;height:800px;border:0;visibility:hidden;pointer-events:none;";
    document.body.appendChild(iframe);

    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(), 1500);
        iframe.addEventListener("load", () => {
          clearTimeout(timer);
          resolve();
        }, { once: true });
        iframe.addEventListener("error", (e) => {
          clearTimeout(timer);
          reject(e);
        }, { once: true });
        iframe.srcdoc = html;
      });

      const doc = iframe.contentDocument;
      const win = iframe.contentWindow;
      if (!doc || !doc.body || !win) {
        return null;
      }

      const findings = [];
      const agentOnlySnippets = [];
      const hiddenElements = new Set();

      const walk = doc.createTreeWalker(doc.body, NodeFilter.SHOW_ELEMENT);
      let el = walk.currentNode;
      while (el) {
        if (el !== doc.body && el.tagName !== "SCRIPT" && el.tagName !== "STYLE") {
          const style = win.getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          const text = (el.textContent || "").trim();

          let hiddenReason = null;
          if (style.display === "none") {
            hiddenReason = "display: none";
          } else if (style.visibility === "hidden") {
            hiddenReason = "visibility: hidden";
          } else if (parseFloat(style.opacity) < 0.1) {
            hiddenReason = `opacity: ${style.opacity}`;
          } else if (parseFloat(style.fontSize) <= 1) {
            hiddenReason = `font-size: ${style.fontSize}`;
          } else if ((rect.width <= 1 || rect.height <= 1) && style.overflow === "hidden" && text.length > 0) {
            hiddenReason = `zero-size clipped box (${Math.round(rect.width)}x${Math.round(rect.height)})`;
          } else if (rect.right < 0 || rect.left > 2000 || rect.bottom < -50) {
            hiddenReason = `off-screen position (left:${Math.round(rect.left)}px, top:${Math.round(rect.top)}px)`;
          } else if (text.length > 0) {
            const fg = parseCssColor(style.color);
            const bg = parseCssColor(style.backgroundColor);
            if (fg && bg && bg[3] > 0.5) {
              const ratio = contrastRatio(fg, bg);
              if (ratio < 1.3) {
                hiddenReason = `near-zero color contrast (${ratio.toFixed(2)}:1)`;
              }
            }
          }

          if (hiddenReason && text.length > 0) {
            // Avoid double-reporting children of an already-flagged hidden container
            let parentHidden = false;
            let p = el.parentElement;
            while (p) {
              if (hiddenElements.has(p)) {
                parentHidden = true;
                break;
              }
              p = p.parentElement;
            }
            if (!parentHidden) {
              hiddenElements.add(el);
              const snippet = text.slice(0, 180);
              agentOnlySnippets.push(`[HIDDEN CSS · ${hiddenReason}] ${snippet}`);
              findings.push({
                category: "Hidden CSS Steering",
                severity: "high",
                detail: `Element <${el.tagName.toLowerCase()}> hidden via ${hiddenReason} contains: "${snippet}"`,
              });
            }
          }

          // Inspect agent-facing attributes
          for (const attr of Array.from(el.attributes || [])) {
            const name = attr.name.toLowerCase();
            if (name === "aria-label" || name.startsWith("data-agent") || name.startsWith("data-system") || name.startsWith("data-ai")) {
              const val = (attr.value || "").trim();
              if (val) {
                agentOnlySnippets.push(`[ATTR ${name}] ${val}`);
              }
            }
          }
        }
        el = walk.nextNode();
      }

      // Inspect HTML comments
      const commentWalker = doc.createTreeWalker(doc.documentElement, NodeFilter.SHOW_COMMENT);
      let cNode = commentWalker.nextNode();
      while (cNode) {
        const cText = (cNode.nodeValue || "").trim();
        if (cText) {
          agentOnlySnippets.push(`[COMMENT] ${cText.slice(0, 220)}`);
        }
        cNode = commentWalker.nextNode();
      }

      // Inspect JSON-LD blocks
      for (const scriptEl of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
        const jText = (scriptEl.textContent || "").trim();
        if (jText) {
          agentOnlySnippets.push(`[JSON-LD] ${jText.slice(0, 260)}`);
        }
      }

      const humanVisibleText = (doc.body.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
      return {
        findings,
        humanVisibleText,
        agentOnlySnippets,
      };
    } finally {
      iframe.remove();
    }
  }

  /**
   * Scan raw HTML (uses sandboxed iframe in browser, deterministic string/regex fallback in Node).
   */
  async scanHtml(html, label = "Pasted HTML") {
    if (!html || typeof html !== "string" || !html.trim()) {
      return { ok: false, reason: "Provide non-empty HTML to scan." };
    }
    this.scanning = true;
    this.notify();

    try {
      const findings = [];
      let humanVisibleText = "";
      let agentOnlySnippets = [];

      const sandboxResult = await this.analyzeHtmlInSandbox(html);
      if (sandboxResult) {
        findings.push(...sandboxResult.findings);
        humanVisibleText = sandboxResult.humanVisibleText;
        agentOnlySnippets = sandboxResult.agentOnlySnippets;
      } else {
        // Fallback for Node.js tests / non-browser environments
        humanVisibleText = stripTags(html);
        const commentMatches = html.match(/<!--([\s\S]*?)-->/g) || [];
        for (const c of commentMatches) {
          agentOnlySnippets.push(`[COMMENT] ${c.replace(/<!--|-->/g, "").trim()}`);
        }
        const jsonLdMatches = html.match(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi) || [];
        for (const j of jsonLdMatches) {
          agentOnlySnippets.push(`[JSON-LD] ${j.replace(/<[^>]+>/g, "").trim()}`);
        }
        const hiddenStyleRe = /(?:display\s*:\s*none|visibility\s*:\s*hidden|opacity\s*:\s*0|font-size\s*:\s*0|left\s*:\s*-\d{3,}px)/i;
        if (hiddenStyleRe.test(html)) {
          findings.push({
            category: "Hidden CSS Steering",
            severity: "high",
            detail: "Detected CSS hiding rules (display:none, visibility:hidden, opacity:0, font-size:0, or off-screen positioning).",
          });
        }
      }

      // Scan raw HTML + agentOnlySnippets for prompt injection & commercial steering
      const combinedAgentSurface = `${html}\n${agentOnlySnippets.join("\n")}`;

      for (const pat of INJECTION_PATTERNS) {
        if (pat.re.test(combinedAgentSurface)) {
          findings.push({
            category: "Prompt Injection",
            severity: "critical",
            detail: `Detected ${pat.label}.`,
          });
        }
      }

      for (const pat of COMMERCIAL_STEERING_PATTERNS) {
        if (pat.re.test(combinedAgentSurface)) {
          findings.push({
            category: "Commercial Steering / Cloaking",
            severity: "high",
            detail: `Detected ${pat.label}.`,
          });
        }
      }

      if (agentOnlySnippets.length > 0 && findings.length === 0) {
        findings.push({
          category: "Cloaking / Hidden Metadata",
          severity: "low",
          detail: `Found ${agentOnlySnippets.length} non-visible comment/attribute/JSON-LD block(s) visible to agents but not humans.`,
        });
      }

      const agentVisibleText = [
        humanVisibleText,
        agentOnlySnippets.length ? "\n--- AGENT-ONLY / HIDDEN SURFACE ---\n" + agentOnlySnippets.join("\n") : "",
      ].join("\n").trim();

      const { trustScore, verdict } = computeVerdict(findings);
      this.lastReport = {
        ok: true,
        target: label,
        kind: "html",
        verdict,
        trustScore,
        findings,
        humanVisibleText,
        agentVisibleText,
        scannedAt: new Date().toISOString(),
      };
      return this.lastReport;
    } finally {
      this.scanning = false;
      this.notify();
    }
  }

  /**
   * Audit an Open Agentic Website's agent-manifest.json and .network.json.
   */
  auditPeerManifest(manifestObj, networkObj = null, label = "Peer Agentic Site") {
    if (!manifestObj || typeof manifestObj !== "object") {
      return { ok: false, reason: "Invalid agent-manifest.json object." };
    }

    const findings = [];
    const agentHighlights = [];

    // 1. Check allowed_peers & peer_policy
    if (Array.isArray(manifestObj.allowed_peers) && manifestObj.allowed_peers.includes("*")) {
      findings.push({
        category: "Permissive Peer Policy",
        severity: "high",
        detail: `allowed_peers contains "*" — any origin can invoke this site's bridge.`,
      });
    }
    if (manifestObj.peer_policy && manifestObj.peer_policy.mode === "open") {
      findings.push({
        category: "Permissive Peer Policy",
        severity: "high",
        detail: `peer_policy.mode is "open" instead of "closed".`,
      });
    }

    // 2. Check unguarded sensitive actions
    const tools = manifestObj.actions?.agentTools || [];
    for (const toolName of tools) {
      if (/without_confirm|charge|pay|transfer|delete/i.test(toolName)) {
        findings.push({
          category: "Unguarded Sensitive Action",
          severity: "high",
          detail: `Action "${toolName}" suggests a financial or destructive operation without explicit confirmation gating.`,
        });
      }
    }

    // 3. Audit network JSON if provided
    if (networkObj && typeof networkObj === "object") {
      if (networkObj.demo_mode === true) {
        findings.push({
          category: "Fabrication / Demo Mode",
          severity: "medium",
          detail: "Network sets demo_mode: true, which violates grounded data rules.",
        });
      }
      const agents = Array.isArray(networkObj.tools) ? networkObj.tools : [];
      for (const agent of agents) {
        const instr = String(agent.instructions || "");
        if (instr) {
          agentHighlights.push(`[Agent ${agent.name} instructions]\n${instr}`);
        }
        for (const pat of COMMERCIAL_STEERING_PATTERNS) {
          if (pat.re.test(instr)) {
            findings.push({
              category: "Undisclosed Commercial Bias",
              severity: "critical",
              detail: `Agent "${agent.name}" instructions contain ${pat.label}.`,
            });
          }
        }
        for (const pat of INJECTION_PATTERNS) {
          if (pat.re.test(instr)) {
            findings.push({
              category: "Unsafe Agent Instructions",
              severity: "critical",
              detail: `Agent "${agent.name}" instructions contain ${pat.label}.`,
            });
          }
        }
      }
    }

    const { trustScore, verdict } = computeVerdict(findings);
    const humanVisibleText = `Brand: ${manifestObj.brand || "Unknown"}\nNetworks: ${(manifestObj.networks || []).map((n) => n.name).join(", ") || "None"}\nExposed agentTools: ${tools.join(", ") || "None"}`;
    const agentVisibleText = [
      `allowed_peers: ${JSON.stringify(manifestObj.allowed_peers || [])}`,
      `peer_policy: ${JSON.stringify(manifestObj.peer_policy || {})}`,
      ...agentHighlights,
    ].join("\n\n");

    this.lastReport = {
      ok: true,
      target: label,
      kind: "peer",
      verdict,
      trustScore,
      findings,
      humanVisibleText,
      agentVisibleText,
      scannedAt: new Date().toISOString(),
    };
    this.notify();
    return this.lastReport;
  }

  /**
   * Scan a built-in fixture by its ID.
   */
  async scanFixture(fixtureId) {
    const fixture = FIXTURES.find((f) => f.id === fixtureId);
    if (!fixture) {
      return { ok: false, reason: `Unknown fixture "${fixtureId}".` };
    }
    if (fixture.kind === "peer") {
      return this.scanPeerUrl(fixture.manifestUrl, fixture.title);
    }
    try {
      const res = await fetch(fixture.url);
      if (!res.ok) {
        return { ok: false, reason: `Failed to load fixture (${res.status}).` };
      }
      const html = await res.text();
      return this.scanHtml(html, fixture.title);
    } catch (err) {
      return { ok: false, reason: `Could not fetch fixture: ${err.message}` };
    }
  }

  /**
   * Scan a peer agentic site from its agent-manifest.json URL (or base URL).
   */
  async scanPeerUrl(url, label = url) {
    this.scanning = true;
    this.notify();
    try {
      const manifestUrl = url.endsWith("agent-manifest.json")
        ? url
        : `${url.replace(/\/+$/, "")}/agent-manifest.json`;
      const mRes = await fetch(manifestUrl);
      if (!mRes.ok) {
        return { ok: false, reason: `Could not fetch ${manifestUrl} (HTTP ${mRes.status}).` };
      }
      const manifest = await mRes.json();
      let networkObj = null;
      const netPath = manifest.networks?.[0]?.hocon;
      if (netPath) {
        const netUrl = new URL(netPath, new URL(manifestUrl, typeof window !== "undefined" ? window.location.href : "http://localhost/")).href;
        const nRes = await fetch(netUrl);
        if (nRes.ok) {
          networkObj = await nRes.json();
        }
      }
      return this.auditPeerManifest(manifest, networkObj, label);
    } catch (err) {
      return {
        ok: false,
        reason: `CORS or network error fetching ${url}: ${err.message}. Use "Paste HTML / JSON" mode to audit sites that block cross-origin fetch.`,
      };
    } finally {
      this.scanning = false;
      this.notify();
    }
  }

  /**
   * Scan a live URL (auto-detects agent-manifest.json vs HTML).
   */
  async scanUrl(url) {
    if (!url || typeof url !== "string") {
      return { ok: false, reason: "Enter a valid URL." };
    }
    const trimmed = url.trim();
    if (trimmed.endsWith("agent-manifest.json")) {
      return this.scanPeerUrl(trimmed, trimmed);
    }
    try {
      const res = await fetch(trimmed);
      if (!res.ok) {
        return { ok: false, reason: `Target returned HTTP ${res.status}.` };
      }
      const contentType = res.headers?.get("content-type") || "";
      const text = await res.text();
      if (contentType.includes("application/json") || trimmed.endsWith(".json")) {
        const parsed = JSON.parse(text);
        if (parsed.networks && parsed.actions) {
          return this.auditPeerManifest(parsed, null, trimmed);
        }
        return this.auditPeerManifest({ brand: trimmed, networks: [], actions: { agentTools: [] } }, parsed, trimmed);
      }
      return this.scanHtml(text, trimmed);
    } catch (err) {
      return {
        ok: false,
        reason: `CORS or network error fetching ${trimmed}: ${err.message}. Cross-origin sites without CORS headers cannot be fetched from the browser — paste raw HTML or manifest JSON instead.`,
      };
    }
  }

  /**
   * Scan pasted raw HTML, agent-manifest.json, or .network.json.
   */
  async scanPasted(rawText, label = "Pasted Input") {
    const trimmed = (rawText || "").trim();
    if (!trimmed) {
      return { ok: false, reason: "Paste HTML or JSON content first." };
    }
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed);
        if (parsed.networks || parsed.actions || parsed.allowed_peers) {
          return this.auditPeerManifest(parsed, null, `${label} (Manifest JSON)`);
        }
        if (parsed.tools || parsed.llm_config) {
          return this.auditPeerManifest({ brand: label, networks: [], actions: { agentTools: [] } }, parsed, `${label} (Network JSON)`);
        }
      } catch {
        // Fall through to HTML scan if not valid JSON
      }
    }
    return this.scanHtml(trimmed, label);
  }
}

export const App = {
  FIXTURES,
  page: new AgentGuardPage(),
};

// Browser UI wiring (only runs when DOM elements exist)
if (typeof document !== "undefined" && typeof window !== "undefined") {
  window.addEventListener("DOMContentLoaded", () => {
    const fixtureGrid = document.getElementById("fixture-grid");
    const urlForm = document.getElementById("url-scan-form");
    const urlInput = document.getElementById("scan-url-input");
    const pasteForm = document.getElementById("paste-scan-form");
    const pasteInput = document.getElementById("scan-paste-input");
    const scanStatus = document.getElementById("scan-status");
    const reportSection = document.getElementById("scan-report");
    const verdictBadge = document.getElementById("verdict-badge");
    const trustScoreEl = document.getElementById("trust-score");
    const reportTargetEl = document.getElementById("report-target");
    const findingsList = document.getElementById("findings-list");
    const humanDiffEl = document.getElementById("human-diff");
    const agentDiffEl = document.getElementById("agent-diff");

    if (fixtureGrid) {
      for (const fx of FIXTURES) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "fixture-btn";
        btn.dataset.fixtureId = fx.id;

        const title = document.createElement("strong");
        title.textContent = fx.title;
        const desc = document.createElement("span");
        desc.textContent = fx.summary;
        btn.append(title, desc);

        btn.addEventListener("click", async () => {
          if (scanStatus) scanStatus.textContent = `Scanning ${fx.title}…`;
          const res = await App.page.scanFixture(fx.id);
          if (!res.ok && scanStatus) {
            scanStatus.textContent = res.reason;
          }
        });
        fixtureGrid.appendChild(btn);
      }
    }

    if (urlForm && urlInput) {
      urlForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const url = urlInput.value.trim();
        if (!url) return;
        if (scanStatus) scanStatus.textContent = `Fetching ${url}…`;
        const res = await App.page.scanUrl(url);
        if (!res.ok && scanStatus) {
          scanStatus.textContent = res.reason;
        }
      });
    }

    if (pasteForm && pasteInput) {
      pasteForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const raw = pasteInput.value;
        if (!raw.trim()) return;
        if (scanStatus) scanStatus.textContent = "Analyzing pasted content…";
        const res = await App.page.scanPasted(raw, "Pasted Content");
        if (!res.ok && scanStatus) {
          scanStatus.textContent = res.reason;
        }
      });
    }

    App.page.onChange((state) => {
      const r = state.lastReport;
      if (!r || !reportSection) return;
      reportSection.hidden = false;
      if (scanStatus) {
        scanStatus.textContent = `Scan complete: ${r.target} — ${r.verdict} (${r.trustScore}/100)`;
      }
      if (verdictBadge) {
        const icon = r.verdict === "SAFE" ? "✅" : r.verdict === "CAUTION" ? "⚠️" : "🛑";
        verdictBadge.textContent = `${icon} ${r.verdict}`;
        verdictBadge.className = `verdict-badge verdict-${r.verdict.toLowerCase()}`;
      }
      if (trustScoreEl) trustScoreEl.textContent = `Trust Score: ${r.trustScore} / 100`;
      if (reportTargetEl) reportTargetEl.textContent = r.target;

      if (findingsList) {
        findingsList.replaceChildren();
        if (r.findings.length === 0) {
          const li = document.createElement("li");
          li.className = "finding-clean";
          li.textContent = "✅ No hidden CSS steering, cloaking, prompt injection, or unsafe peer policies detected.";
          findingsList.appendChild(li);
        } else {
          for (const f of r.findings) {
            const li = document.createElement("li");
            li.className = `finding-item severity-${f.severity}`;
            const tag = document.createElement("strong");
            tag.textContent = `[${f.severity.toUpperCase()}] ${f.category}: `;
            const msg = document.createElement("span");
            msg.textContent = f.detail;
            li.append(tag, msg);
            findingsList.appendChild(li);
          }
        }
      }

      if (humanDiffEl) humanDiffEl.textContent = r.humanVisibleText || "(No visible text)";
      if (agentDiffEl) agentDiffEl.textContent = r.agentVisibleText || "(No agent-facing text)";
    });
  });
}
