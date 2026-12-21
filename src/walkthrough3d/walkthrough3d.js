import { App } from '../../script.js';
import { createSfxController } from './sfx.js';
import { createWalkthroughScene, clamp, ease } from './scene.js';

const chapters = [
  ['Site inspection', 'Check a site before your AI acts.',
    'Your agent can ask AgentGuard to inspect a page before visiting it. It gets a risk report with evidence and a recommendation.'],
  ['Locked preview', 'Open a copy in a sandbox.',
    'AgentGuard checks a copy of the page with scripts and external files blocked. Some live content may be missing.'],
  ['Hidden layers', 'What else can the agent read?',
    'Drag the slider to look behind the visible page. Hidden text, comments and metadata can steer an agent away from your request.'],
  ['Agent report', 'Warn the agent before it acts.',
    'A hidden instruction tries to override your request. AgentGuard recommends stopping and shows the evidence. Your agent decides what to do.'],
];
const previewScores = { safe: 95, caution: 56, block: 0 };
const stopSeconds = 5.5;
const totalSeconds = chapters.length * stopSeconds;

export function playbackPosition(seconds) {
  const step = Math.floor(seconds / stopSeconds);
  return Math.min(chapters.length, step + ease(3.45, stopSeconds, seconds - step * stopSeconds));
}

export function chapterAt(position) {
  // Slide the controls away before the workspace rises over them.
  return position >= 3.84 ? 4 : Math.min(3, Math.round(position));
}

export function initWalkthrough3D() {
  const el = id => document.getElementById(id);
  const tour = el('walkthrough');
  if (!tour || tour.dataset.initialized) return;
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const scene = createWalkthroughScene(el('scan-stage'), schedule);
  const sfx = createSfxController();
  const rail = [...document.querySelectorAll('.rail-btn')];
  const controls = el('card-controls');
  const copy = el('telemetry-card');
  const play = el('tour-play');
  const progress = tour.querySelector('.wt-progress span');
  const soundBtn = el('sfx-toggle-btn');
  const motionBtn = el('motion-toggle-btn');
  const sections = [...document.querySelectorAll('.story-section')];
  let active = -1, split = 46, verdict = 'block', score = 0, live = '';
  let reduced = motion.matches;
  let stops = [];
  let target = 0, current = 0, raf = 0, lastTime = 0;
  let playing = false, seconds = 0, paused = false;
  let cardTransition;
  const copyPanel = tour.querySelector('.wt-copy');

  function updateScore(key, value = previewScores[key], fromReport = '') {
    if (!Object.hasOwn(previewScores, key)) return;
    verdict = key;
    score = value;
    live = fromReport;
    scene.setVerdict(key);
    if (active !== 3) return;
    for (const button of controls.querySelectorAll('.v-btn')) {
      button.setAttribute('aria-pressed', String(button.dataset.state === key));
    }
    el('card-tag').textContent = live ? 'Latest report' : 'Sample report';
    el('card-title').textContent = live ? 'Your latest inspection' : chapters[3][1];
    el('card-desc').textContent = live
      ? live
      : {
        block: chapters[3][2],
        caution: 'AgentGuard flags a suspicious claim and recommends checking with the user before proceeding.',
        safe: 'AgentGuard found no warning signs in this sample. The agent can continue with its usual checks.',
      }[key];
    el('sample-verdict').textContent = key.toUpperCase() + ' · ' + score + '/100';
    el('sample-verdict').dataset.state = key;
  }

  function setSplit(value) {
    split = value;
    const slider = el('strata-slider');
    if (slider) {
      slider.value = value;
      slider.setAttribute('aria-valuetext', Math.round(value) + '% visible page, ' + Math.round(100 - value) + '% hidden instructions');
    }
    schedule();
  }

  function renderChapter(idx, animate) {
    const previous = active;
    active = idx;
    document.body.classList.toggle('is-stop-5', idx === 4);
    tour.inert = idx === 4;
    tour.dataset.chapter = idx + 1;
    rail.forEach((button, i) => {
      button.classList.toggle('active', i === idx);
      if (i === idx) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    cardTransition?.cancel();
    if (idx === 4) return;
    const [tag, title, body] = chapters[idx];
    el('card-step').textContent = '0' + (idx + 1);
    el('card-tag').textContent = tag;
    el('card-title').textContent = title;
    el('card-desc').textContent = body;
    controls.replaceChildren();
    if (idx === 0) {
      controls.innerHTML = '<span class="wt-check">Page</span> → Inspection → Agent report';
    } else if (idx === 1) {
      controls.innerHTML = '<span class="wt-check">✓</span> Layout visible <i></i> Scripts blocked';
    } else if (idx === 2) {
      controls.innerHTML = '<div class="split-row-head"><span>Visible page</span><span>Hidden layers</span></div>' +
        '<input type="range" min="4" max="96" class="xray-slider" id="strata-slider" aria-label="Split view of visible and hidden page content">';
      setSplit(split);
      el('strata-slider').addEventListener('input', event => {
        stopPlayback();
        setSplit(Number(event.target.value));
      });
    } else if (idx === 3) {
      controls.innerHTML = '<strong id="sample-verdict"></strong><div class="verdict-grid" role="group" aria-label="Preview a safety score">' +
        ['Safe', 'Caution', 'Block'].map(label => '<button class="v-btn" type="button" data-state="' +
          label.toLowerCase() + '">' + label + '</button>').join('') + '</div>';
      controls.querySelectorAll('.v-btn').forEach(button => button.addEventListener('click', () => {
        stopPlayback();
        updateScore(button.dataset.state);
        sfx.playVerdictChime(verdict);
      }));
      updateScore(verdict, score, live);
    }
    if (animate && !reduced) {
      const direction = idx > previous ? 1 : -1;
      cardTransition = copy.animate([
        { transform: 'translate3d(0,' + 36 * direction + 'px,0)', opacity: 0 },
        { transform: 'translate3d(0,0,0)', opacity: 1 },
      ], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)' });
    }
    if (animate) sfx.playInstrumentTick(540 + idx * 75, 0.025, 0.035, 'sine');
  }

  function measure() {
    const header = document.querySelector('.site-header').getBoundingClientRect().height;
    stops = sections.slice(0, 4).map(node => node.getBoundingClientRect().top + scrollY);
    const start = stops[0];
    stops = stops.map(y => y - start);
    stops.push(el('scanner').getBoundingClientRect().top + scrollY - header - 12);
  }

  function readScroll() {
    let i = 0;
    while (i < 3 && scrollY >= stops[i + 1]) i++;
    return i + clamp((scrollY - stops[i]) / (stops[i + 1] - stops[i]));
  }

  function scrollToPosition(pos) {
    const i = Math.min(3, Math.floor(pos));
    window.scrollTo({ top: stops[i] + (stops[i + 1] - stops[i]) * (pos - i), behavior: 'instant' });
  }

  function paint(animate) {
    const idx = chapterAt(current);
    if (idx !== active) renderChapter(idx, animate);
    const fade = scene.render(reduced ? idx : current, split, reduced, paused);
    tour.style.opacity = fade;
    // Move the caption out of the way as the real scanner scrolls over the gate.
    const reveal = ease(3.01, 3.22, current);
    copyPanel.style.opacity = 1 - reveal;
    copyPanel.inert = reveal === 1;
    const ratio = current / 4;
    progress.style.transform = 'scaleX(' + ratio + ')';
    el('rail-fill').style.height = (ratio * 100) + '%';
  }

  function schedule() {
    if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function frame(now) {
    raf = 0;
    if (document.hidden) return;
    const dt = lastTime ? Math.min(.35, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;
    if (playing) {
      seconds = Math.min(totalSeconds, seconds + dt);
      current = target = playbackPosition(seconds);
      if (reduced) current = target = chapterAt(current);
      scrollToPosition(current);
      // Sweep the same divider used by the range input during the narrated hold.
      const t = seconds - 2 * stopSeconds;
      if (!reduced && t >= 0 && t < 3.6) {
        setSplit(Math.round(46 + 34 * ease(0, .8, t) - 63 * ease(.8, 2.25, t) + 29 * ease(2.25, 3.5, t)));
      }
      if (seconds >= totalSeconds) stopPlayback();
    } else {
      current = reduced ? target : current + (target - current) * (1 - Math.exp(-14 * dt));
      if (Math.abs(target - current) < 0.0005) current = target;
    }
    paint(true);
    if (playing || current !== target || (!reduced && !paused && active < 4)) schedule();
    else lastTime = 0;
  }

  function onScroll() {
    if (playing) return;
    const next = readScroll();
    if (next === target) return;
    if (paused && Math.abs(target - next) > 0.002) stopPlayback();
    target = next;
    // Direct navigation into the app must never have an overlay intercept its UI.
    if (next === 4) current = 4;
    schedule();
  }

  function stopPlayback(keepPlace = false) {
    if (!playing && !paused) return;
    paused = keepPlace;
    playing = false;
    tour.classList.remove('wt-playing');
    tour.classList.toggle('wt-paused', paused);
    play.setAttribute('aria-pressed', 'false');
    play.querySelector('span').textContent = paused ? 'Resume' : 'Play tour';
    schedule();
  }

  function startPlayback(replay = false) {
    if (replay || !paused) {
      seconds = 0;
      split = 46;
      updateScore('block');
      history.replaceState(null, '', '#stop-1');
      scrollToPosition(0);
      current = target = 0;
      paint(false);
      if (replay) play.focus({ preventScroll: true });
    }
    paused = false;
    playing = true;
    lastTime = 0;
    tour.classList.remove('wt-paused');
    tour.classList.add('wt-playing');
    play.setAttribute('aria-pressed', 'true');
    play.querySelector('span').textContent = 'Pause';
    schedule();
  }

  function jumpToStop(idx) {
    stopPlayback();
    window.scrollTo({ top: stops[idx], behavior: reduced ? 'instant' : 'smooth' });
  }

  function syncMotion() {
    document.documentElement.classList.toggle('wt-reduced', reduced);
    motionBtn.textContent = reduced ? 'Simple motion' : 'Full motion';
    motionBtn.setAttribute('aria-pressed', String(reduced));
    if (reduced) cardTransition?.cancel();
    schedule();
  }

  const stage = el('scan-stage');
  function dragDivider(event) {
    if (active !== 2 || !stage.hasPointerCapture(event.pointerId)) return;
    const rect = stage.getBoundingClientRect();
    const center = rect.left + rect.width / 2 + (rect.width >= 800 ? Math.min(rect.width * .16, 107) : 0);
    const width = Math.min(rect.width, rect.height) * .82;
    setSplit(Math.max(4, Math.min(96, Math.round(50 + 100 * (event.clientX - center) / width))));
  }
  stage.addEventListener('pointerdown', event => {
    if (active !== 2 || event.button !== 0 || !event.isPrimary) return;
    stopPlayback();
    stage.setPointerCapture(event.pointerId);
    dragDivider(event);
  });
  stage.addEventListener('pointermove', dragDivider);

  rail.forEach((button, i) => button.addEventListener('click', () => jumpToStop(i)));
  el('tour-next').addEventListener('click', () => jumpToStop(Math.min(4, active + 1)));
  play.addEventListener('click', () => playing ? stopPlayback(true) : startPlayback());
  el('tour-replay').addEventListener('click', () => startPlayback(true));
  soundBtn.addEventListener('click', () => {
    sfx.setEnabled(!sfx.isEnabled());
    soundBtn.setAttribute('aria-pressed', String(sfx.isEnabled()));
    soundBtn.textContent = sfx.isEnabled() ? 'Sound on' : 'Sound off';
    sfx.playInstrumentTick();
  });
  motionBtn.addEventListener('click', () => { reduced = !reduced; syncMotion(); });
  motion.addEventListener('change', () => { reduced = motion.matches; syncMotion(); });
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey ||
        event.target.closest('input,textarea,select,[contenteditable]')) return;
    if (event.key === 'Escape') stopPlayback();
    if (['Home', 'End', ' '].includes(event.key) && !event.target.closest('button')) stopPlayback();
    const direction = ['ArrowDown', 'PageDown'].includes(event.key) ? 1 :
      ['ArrowUp', 'PageUp'].includes(event.key) ? -1 : 0;
    if (!direction || scrollY > stops[4] + 30 || active + direction < 0 || active + direction > 4) return;
    event.preventDefault();
    jumpToStop(active + direction);
  });
  for (const event of ['wheel', 'pointerdown']) {
    window.addEventListener(event, e => {
      if (!e.target.closest('.wt-top-group')) stopPlayback();
    }, { passive: true });
  }
  document.addEventListener('click', e => { if (e.target.closest('a[href]')) stopPlayback(); });
  window.addEventListener('scroll', onScroll, { passive: true });
  function refresh() {
    measure();
    if (!playing) current = target = readScroll();
    paint(false);
  }
  window.addEventListener('resize', refresh);
  window.addEventListener('pageshow', refresh);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && playing) stopPlayback(true);
    if (!document.hidden) { lastTime = 0; refresh(); schedule(); }
  });
  App.page.onChange(state => {
    const report = state?.lastReport;
    if (report) updateScore(report.verdict.toLowerCase(), report.trustScore, report.recommendation);
    else if (live) updateScore('block');
  });
  tour.dataset.initialized = 'true';
  scene.setVerdict(verdict);
  syncMotion();
  refresh();
  requestAnimationFrame(() => document.documentElement.classList.add('tour-ready'));
}
