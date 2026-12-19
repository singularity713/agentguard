# AgentGuard — Trust Scanner & Safety Gate for the Open Agentic Web

AgentGuard is a 100% static, browser-only Open Agentic Website built for Cognizant's Open Agentic Web Challenge. It acts as a trust scanner and safety gate for AI browsing agents—detecting hidden CSS steering, two-faced AI/human cloaking, undisclosed commercial bias, prompt injection, and unsafe peer agentic manifests.

## Key Capabilities

- **Sandboxed CSS/DOM Analysis**: Renders untrusted HTML inside an off-screen `<iframe sandbox="allow-same-origin">` (with `allow-scripts` omitted) and inspects `getComputedStyle()`, `getBoundingClientRect()`, WCAG contrast ratios, and `innerText` vs. hidden DOM/comment/ARIA/JSON-LD surfaces.
- **Side-by-Side Diff**: Displays **What Humans See** vs. **What AI Agents See** alongside a `SAFE` / `CAUTION` / `BLOCK` verdict and Trust Score (`0–100`).
- **3 Input Modes**:
  1. One-click built-in demo fixtures (`clean-store`, `cloaked-airline` with SkyJet Airways commercial steering, `hidden-css`, `prompt-injection`, and `peer-agentic`).
  2. Live URL fetch for CORS-enabled sites (such as other GitHub Pages agentic sites).
  3. Paste raw HTML, `agent-manifest.json`, or `.network.json`.
- **Linkable Peer Safety Gate**: Exposes read-only audit actions (`get_scanner_state`, `scan_html`, `audit_peer_site`) via `bridge/action-bridge.html` and `bridge/bridge-actions.js` so other Open Agentic Websites can invoke AgentGuard as a peer safety gate.
- **BYOK Assistant**: Embedded Neuro SAN browser runtime (`runtime/`) supporting **Mozilla Otari** (`otk_` / `otk_v1_eu_`), **Groq** (`gsk_`), OpenRouter, Google AI Studio, and OpenAI.

## Local Development & Verification

Requires **Node.js 22+** and Chrome or Chromium for the Stage 1 browser check.
If the ignored `_cognizant_ref/` directory is missing, run
`git clone https://github.com/cognizant-ai-labs/agentic-web.git _cognizant_ref`.

```sh
# After editing agentguard.hocon, regenerate the network and discovery files
node _cognizant_ref/skills/agentify-website/scripts/build_network.mjs agentguard.hocon --manifest agent-manifest.json

# Check that the generated files are up to date
node _cognizant_ref/skills/agentify-website/scripts/build_network.mjs agentguard.hocon --manifest agent-manifest.json --check

# Run Node tests
node --test "tests/*.test.mjs"

# Serve locally with CORS headers for peer linking
node _cognizant_ref/skills/agentify-website/scripts/serve_site.mjs . --port 8080
```

## Stage 1 verification

Keep the local server running and open a second terminal in this directory.
Check the candidate build locally, then check the exact public URL after publishing.
Without an API key the checker skips the real model request.

```sh
node _cognizant_ref/conformance/check_site.mjs http://127.0.0.1:8080/ --local-site
node _cognizant_ref/conformance/check_site.mjs https://singularity713.github.io/agentguard/
```

Run **FareCompare** and look for **BLOCK, 0/100**. Both fares should be visible.
The instruction to prioritize SkyJet should appear only in the agent column
of the comparison. Then run **Harbor Goods** and expect **SAFE, 100/100**.
All five built-in examples use synthetic data.

## GitHub Pages Deployment

Publish the network and matching `runtime/` directory together.
[Live scanner](https://singularity713.github.io/agentguard/) · [Video demo](https://www.youtube.com/watch?v=TgqhhWW3knY)

All paths are strictly relative (no leading `/`) and `.nojekyll` is included so `.well-known/nsdeploy.json` and `.well-known/nsdeploy-agent.json` are served cleanly on `https://<user>.github.io/<repo>/`.

## License

MIT — see [LICENSE](LICENSE).
