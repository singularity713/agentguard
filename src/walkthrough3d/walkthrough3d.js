import { App } from '../../script.js';
import { createSfxController } from './sfx.js';
import { createWalkthroughScene } from './scene.js';

const STOPS = [
  {
    num: '01',
    name: 'THE FRONT DOOR',
    tag: 'FIRST CHECK · SCAN',
    title: 'Check Any Webpage Before an AI Reads It',
    body: 'Websites can hide secret text that only AI helpers see. AgentGuard scans every page first so nothing sneaky slips past.',
  },
  {
    num: '02',
    name: 'LOCKED PREVIEW',
    tag: 'ALL CODE TURNED OFF',
    title: 'Preview Untrusted Pages With Code Turned Off',
    body: 'We open the page inside a locked preview where no code can run. Nothing can load, steal your data, or change your screen.',
  },
  {
    num: '03',
    name: "WHAT'S HIDDEN",
    tag: '6 HIDDEN LAYERS',
    title: 'See What Humans Miss and AI Sees',
    body: 'Drag the slider to split the page open. The left shows what you see; the right reveals invisible text, hidden notes, and sneaky AI tricks.',
  },
  {
    num: '04',
    name: 'SAFETY SCORE',
    tag: '0–100 TRUST SCORE',
    title: 'Clear Pass, Warning, or Block Decision',
    body: 'Every check adds up to a simple 0 to 100 score. White means safe, dark red means be careful, and bright red means stop.',
  },
  {
    num: '05',
    name: 'LIVE SCANNER',
    tag: '100% IN-BROWSER',
    title: 'Live Website Safety Scanner',
    body: 'Test any webpage or file right inside your browser.',
  },
];

const VERDICT_META = {
  safe: { score: 95, badge: 'SAFE · ALL CLEAR', cls: 'safe' },
  caution: { score: 56, badge: 'CAUTION · CHECK', cls: 'caution' },
  block: { score: 11, badge: 'BLOCKED · UNSAFE', cls: 'block' },
};

function normalizeVerdict(verdict) {
  const v = String(verdict || '').toLowerCase();
  if (v === 'safe' || v === 'caution' || v === 'block') return v;
  return 'block';
}

export function initWalkthrough3D() {
  const canvas = document.getElementById('xray-canvas');
  if (!canvas) return null;

  document.body.classList.add('has-walkthrough-3d');

  const sfx = createSfxController();
  const sceneCtrl = createWalkthroughScene({
    canvas,
    fallbackEl: document.getElementById('webgl-fallback'),
    tickZ: document.getElementById('tick-z'),
    tickBloom: document.getElementById('tick-bloom'),
  });

  const uiState = {
    activeStop: 0,
    splitPercent: 48,
    verdict: 'block',
    liveScore: null,
  };

  const cardEl = document.getElementById('telemetry-card');
  const cardStep = document.getElementById('card-step');
  const cardTag = document.getElementById('card-tag');
  const cardTitle = document.getElementById('card-title');
  const cardDesc = document.getElementById('card-desc');
  const cardControls = document.getElementById('card-controls');
  const railBtns = document.querySelectorAll('.rail-btn');
  const railFill = document.getElementById('rail-fill');
  const sections = document.querySelectorAll('.story-section');
  const tickStrata = document.getElementById('tick-strata');
  const tickBlade = document.getElementById('tick-blade');
  const sfxBtn = document.getElementById('sfx-toggle-btn');
  const motionBtn = document.getElementById('motion-toggle-btn');
  const launchScannerBtn = document.getElementById('launch-scanner-btn');

  let lastBladeDetent = -1;
  function updateBladeFromPercent(pct, fromUser = false) {
    uiState.splitPercent = pct;
    const bladeX = (pct / 100 - 0.5) * 4.2;
    sceneCtrl.setBladeX(bladeX);

    if (tickBlade) {
      tickBlade.textContent = `${bladeX >= 0 ? '+' : ''}${bladeX.toFixed(2)}`;
    }
    if (fromUser) {
      const detent = Math.floor(pct / 8);
      if (detent !== lastBladeDetent) {
        lastBladeDetent = detent;
        sfx.playInstrumentTick(520 + pct * 6, 0.018, 0.024, 'sine');
      }
    }
  }

  function applyVerdictState(verdictKey, playSound = false, customScore = null) {
    const normalized = normalizeVerdict(verdictKey);
    uiState.verdict = normalized;
    uiState.liveScore = typeof customScore === 'number' ? customScore : null;

    const meta = VERDICT_META[normalized];
    const displayScore = uiState.liveScore !== null ? uiState.liveScore : meta.score;

    const vScore = document.getElementById('card-verdict-score');
    const vBadge = document.getElementById('card-verdict-badge');
    if (vScore) {
      vScore.innerHTML = `${displayScore}<span>/100</span>`;
    }
    if (vBadge) {
      vBadge.textContent = meta.badge;
      vBadge.className = `wt-verdict-badge ${meta.cls}`;
    }
    document.querySelectorAll('.v-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.state === normalized);
    });

    if (playSound) sfx.playVerdictChime(normalized);
    sceneCtrl.setVerdictState(normalized);
  }

  function renderCardForStop(idx) {
    const s = STOPS[idx];
    if (!s || !cardEl) return;

    if (cardStep) cardStep.innerHTML = `<span>${s.num}</span>${s.name}`;
    if (cardTag) cardTag.textContent = s.tag;
    if (cardTitle) cardTitle.textContent = s.title;
    if (cardDesc) cardDesc.textContent = s.body;

    cardEl.classList.toggle('hidden-card', idx === 4);
    document.body.classList.toggle('is-stop-5', idx === 4);
    if (tickStrata) {
      tickStrata.textContent = idx === 2 ? '06/06' : idx === 0 ? '01/06' : '06';
    }

    if (cardControls) {
      if (idx === 0) {
        cardControls.innerHTML = `
          <div class="sweep-cue">
            <span>SCROLL TO SCAN INSIDE</span>
            <kbd>↑ / ↓</kbd>
          </div>
        `;
      } else if (idx === 1) {
        cardControls.innerHTML = `
          <div class="cage-grid">
            <div class="cage-cell"><span class="k">View</span><span class="v">LOCKED</span></div>
            <div class="cage-cell"><span class="k">Code</span><span class="v red">OFF</span></div>
            <div class="cage-cell"><span class="k">Data Sent</span><span class="v">NONE</span></div>
          </div>
        `;
      } else if (idx === 2) {
        cardControls.innerHTML = `
          <div class="split-row-head">
            <span class="h">← What You See</span>
            <span class="a">6 Hidden Layers →</span>
          </div>
          <input type="range" min="5" max="95" value="${uiState.splitPercent}" class="xray-slider" id="strata-slider" aria-label="Split View Slider" />
          <div class="strata-pills">
            <span class="s-pill">Page</span>
            <span class="s-pill red">Invisible</span>
            <span class="s-pill">Notes</span>
            <span class="s-pill red">Data Tags</span>
            <span class="s-pill">Labels</span>
            <span class="s-pill red">Tricks</span>
          </div>
        `;
        const slider = document.getElementById('strata-slider');
        if (slider) {
          slider.addEventListener('input', e => {
            updateBladeFromPercent(Number(e.target.value), true);
          });
        }
      } else if (idx === 3) {
        const meta = VERDICT_META[uiState.verdict];
        const scoreVal = uiState.liveScore !== null ? uiState.liveScore : meta.score;
        cardControls.innerHTML = `
          <div class="verdict-top">
            <div class="verdict-score" id="card-verdict-score">${scoreVal}<span>/100</span></div>
            <span class="wt-verdict-badge ${meta.cls}" id="card-verdict-badge">${meta.badge}</span>
          </div>
          <div class="verdict-grid" role="group" aria-label="Preview Safety Score States">
            <button type="button" class="v-btn ${uiState.verdict === 'safe' ? 'active' : ''}" data-state="safe">Safe</button>
            <button type="button" class="v-btn ${uiState.verdict === 'caution' ? 'active' : ''}" data-state="caution">Caution</button>
            <button type="button" class="v-btn ${uiState.verdict === 'block' ? 'active' : ''}" data-state="block">Block</button>
          </div>
        `;
        cardControls.querySelectorAll('.v-btn').forEach(btn => {
          btn.addEventListener('click', () => applyVerdictState(btn.dataset.state, true));
        });
      } else {
        cardControls.innerHTML = '';
      }
    }

    railBtns.forEach((btn, i) => btn.classList.toggle('active', i === idx));
  }

  function jumpToStop(idx) {
    const sec = sections[idx];
    if (!sec) return;
    sfx.playInstrumentTick(740, 0.025, 0.035, 'triangle');
    window.scrollTo({
      top: sec.offsetTop,
      behavior: sceneCtrl.isReducedMotion() ? 'auto' : 'smooth',
    });
  }

  function syncMotionUI() {
    if (!motionBtn) return;
    const reduced = sceneCtrl.isReducedMotion();
    motionBtn.setAttribute('aria-pressed', String(reduced));
    motionBtn.textContent = reduced ? 'Motion: Simple' : 'Motion: Full';
  }

  function onSfxToggle() {
    const next = !sfx.isEnabled();
    sfx.setEnabled(next);
    if (sfxBtn) {
      sfxBtn.setAttribute('aria-pressed', String(next));
      sfxBtn.textContent = next ? 'Sound: On' : 'Sound: Off';
    }
    if (next) sfx.playInstrumentTick(880, 0.04, 0.04, 'sine');
  }

  function onMotionToggle() {
    sceneCtrl.setReducedMotion(!sceneCtrl.isReducedMotion());
    syncMotionUI();
    sfx.playInstrumentTick(600, 0.028, 0.03, 'triangle');
  }

  function onKeyDown(e) {
    if (document.activeElement && ['TEXTAREA', 'INPUT'].includes(document.activeElement.tagName)) return;
    if (e.key === 'ArrowDown' || e.key === 'PageDown') {
      if (uiState.activeStop < 4) {
        e.preventDefault();
        jumpToStop(Math.min(4, uiState.activeStop + 1));
      }
    } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
      if (uiState.activeStop > 0 && window.scrollY <= (sections[4]?.offsetTop ?? Infinity) + 40) {
        e.preventDefault();
        jumpToStop(Math.max(0, uiState.activeStop - 1));
      }
    }
  }

  function onScroll() {
    const stop5El = sections[4];
    const maxWalkthroughScroll = stop5El
      ? Math.max(1, stop5El.offsetTop)
      : Math.max(1, document.documentElement.scrollHeight - window.innerHeight);

    const p = Math.min(1, Math.max(0, window.scrollY / maxWalkthroughScroll));
    if (railFill) railFill.style.height = `${(p * 100).toFixed(1)}%`;

    let nextStop = 0;
    if (p >= 0.86) nextStop = 4;
    else if (p >= 0.68) nextStop = 3;
    else if (p >= 0.42) nextStop = 2;
    else if (p >= 0.18) nextStop = 1;

    sceneCtrl.setScrollTarget(p, nextStop);

    if (nextStop !== uiState.activeStop) {
      uiState.activeStop = nextStop;
      renderCardForStop(nextStop);
      sfx.playInstrumentTick(580 + nextStop * 70, 0.025, 0.028, 'sine');
    }
  }

  const railClickHandlers = [];
  railBtns.forEach(btn => {
    const handler = () => jumpToStop(Number(btn.dataset.stop));
    btn.addEventListener('click', handler);
    railClickHandlers.push([btn, handler]);
  });

  const onLaunchScanner = () => jumpToStop(4);
  if (launchScannerBtn) launchScannerBtn.addEventListener('click', onLaunchScanner);
  if (sfxBtn) sfxBtn.addEventListener('click', onSfxToggle);
  if (motionBtn) motionBtn.addEventListener('click', onMotionToggle);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('scroll', onScroll, { passive: true });

  // Read-only subscription to the real AgentGuard scanner (App.page)
  const unsubscribeScanner = App.page.onChange(state => {
    const report = state?.lastReport;
    if (!report) return;
    applyVerdictState(report.verdict, false, report.trustScore);
  });

  // Initial state
  syncMotionUI();
  renderCardForStop(0);
  updateBladeFromPercent(48, false);
  applyVerdictState('block', false);
  onScroll();
  sceneCtrl.start();

  function destroy() {
    unsubscribeScanner();
    railClickHandlers.forEach(([btn, handler]) => btn.removeEventListener('click', handler));
    if (launchScannerBtn) launchScannerBtn.removeEventListener('click', onLaunchScanner);
    if (sfxBtn) sfxBtn.removeEventListener('click', onSfxToggle);
    if (motionBtn) motionBtn.removeEventListener('click', onMotionToggle);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('scroll', onScroll);
    sceneCtrl.dispose();
    sfx.dispose();
  }

  window.addEventListener('pagehide', destroy, { once: true });
  return { destroy, setVerdictState: v => applyVerdictState(v, false) };
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    window.addEventListener('DOMContentLoaded', () => {
      initWalkthrough3D();
    });
  } else {
    initWalkthrough3D();
  }
}
