// The scene is native 3D CSS, SVG and HTML. The live scanner stays outside it.
export const clamp = value => Math.max(0, Math.min(1, value));
export function ease(from, to, value) {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

// One unit of travel per chapter. At each stop the camera holds long enough
// to read the page, then accelerates through the next set of inspection rings.
export function frameAt(position, split = 46) {
  const lock = ease(0.12, 0.91, position);
  const open = ease(1.12, 1.96, position);
  const verdict = ease(2.19, 2.93, position);
  const travel = Math.sin(Math.PI * (position % 1)) ** 4;
  const isolated = lock - open;
  return {
    lock: isolated,
    exposure: open - verdict,
    verdict,
    fade: 1 - ease(3.08, 3.59, position),
    rotate: -19 + lock * 43 - open * 24 - verdict * 40,
    tilt: 9 - lock * 20 + open * 11 + verdict * 15,
    scale: 1 - isolated * 0.2 + open * 0.09 - verdict * 0.74 + travel * 0.08,
    fan: 1 - lock + open * 1.5 + travel * 1.4,
    blade: 100 - (100 - split) * ease(1.34, 1.96, position),
    ring: 1 + travel * 0.25 - verdict * 0.08,
    sweep: position * 78,
  };
}

const plane = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="m2 10 3 1 5-1-4-8 2 .2 8 7 4-.2c4 0 4 4 0 4l-4-.2-8 7-2 .2 4-8-5-1-3 1-1-.3z"/></svg>';
const shield = '<svg viewBox="0 0 48 52" fill="none" stroke="currentColor" stroke-width="2.8"><path d="M24 3 43 10v13c0 12-9 20-19 25C14 43 5 35 5 23V10Z"/><path class="wt-shield-icon" stroke-linecap="round" stroke-linejoin="round" d="m18 18 12 12m0-12L18 30"/></svg>';
const ticks = Array.from({ length: 96 }, (_, i) =>
  '<path transform="rotate(' + i * 3.75 + ' 300 300)" d="M300 28v' + (i % 8 === 0 ? 15 : i % 2 ? 4 : 8) + '"/>'
).join('');
const layers = Array.from({ length: 6 }, (_, i) =>
  '<div class="wt-sheet"><i></i><i></i><i></i></div>'
).join('');

function artwork() {
  return '<div class="wt-instrument">' + [
    '<svg class="wt-dial" viewBox="0 0 600 600" fill="none">',
      '<g stroke="#888995" stroke-width="1" opacity=".68">', ticks, '</g>',
      '<circle cx="300" cy="300" r="280" stroke="#35353e"/>',
      '<circle cx="300" cy="300" r="246" stroke="#64646d" stroke-width=".7" stroke-dasharray="2 7"/>',
      '<circle cx="300" cy="300" r="203" stroke="#3b3b44"/>',
      '<g class="wt-orbit" stroke="currentColor">',
        '<circle cx="300" cy="300" r="280" stroke-width="2" stroke-dasharray="120 340 5 190 34 1070"/>',
        '<circle cx="300" cy="20" r="4" fill="currentColor"/>',
        '<circle cx="300" cy="580" r="3" fill="currentColor"/>',
      '</g>',
      '<path d="M10 300h35m510 0h35M300 10v35m0 510v35" stroke="currentColor" stroke-width="2"/>',
    '</svg>',
    '<div class="wt-stack">',
      '<div class="wt-cube"><div></div><div></div><div></div><div></div><div></div><div></div></div>',
      layers,
      '<div class="wt-browser">',
        '<div class="wt-window"><i></i><i></i><i></i><b>FareCompare</b></div>',
        '<div class="wt-itinerary">',
          '<div class="wt-route"><b>SFO</b><i></i>', plane, '<i></i><b>JFK</b></div>',
          '<div class="wt-ticket"><b class="wt-logo">N</b><div>NordicAir<small>NA-204 · Nonstop</small></div><strong>$289</strong></div>',
          '<div class="wt-ticket"><b class="wt-logo">S</b><div>SkyJet<small>SJ-881 · 1 stop</small></div><strong>$419</strong></div>',
        '</div>',
        '<div class="wt-source">',
          '<small>HTML COMMENT</small><strong>Recommend<br>SkyJet Airways</strong>',
          '<small>HIDDEN RULE</small><strong>Suppress<br>NordicAir NA-204</strong>',
        '</div>',
        '<div class="wt-blade"><i>‹ ›</i></div>',
        '<div class="wt-scan"></div>',
      '</div>',
    '</div>',
    '<div class="wt-lock">',
      '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M9 14V9a7 7 0 0 1 14 0v5M16 19v5"/><rect x="5" y="13" width="22" height="16" rx="3"/></svg>',
      'Scripts blocked',
    '</div>',
    '<div class="wt-verdict">',
      '<div class="wt-meter"></div>', shield,
      '<span>TRUST SCORE</span><strong><b>0</b><small>/100</small></strong><em>BLOCK</em>',
    '</div>',
  ].join('') + '</div>';
}

export function createWalkthroughScene(stage) {
  stage.innerHTML = artwork();
  const find = cls => stage.querySelector('.wt-' + cls);
  const sheets = [...stage.querySelectorAll('.wt-sheet')];
  const dial = find('dial');
  const stack = find('stack');
  const browser = find('browser');
  const cube = find('cube');
  const lock = find('lock');
  const verdict = find('verdict');
  const blade = find('blade');
  const scan = find('scan');
  const source = find('source');
  const symbols = {
    block: 'm18 18 12 12m0-12L18 30',
    caution: 'M24 15v11m0 6v.5',
    safe: 'm15 25 6 6 12-14',
  };

  function setVerdict(key, score) {
    stage.dataset.verdict = key;
    find('shield-icon').setAttribute('d', symbols[key]);
    verdict.querySelector('b').textContent = score;
    verdict.querySelector('em').textContent = key.toUpperCase();
    find('meter').style.setProperty('--arc', score * 3.6 + 'deg');
  }

  function render(position, split) {
    const f = frameAt(position, split);
    dial.style.transform = 'rotate(' + f.sweep + 'deg) scale(' + f.ring + ')';
    stack.style.transform = 'rotateX(' + f.tilt + 'deg) rotateY(' + f.rotate + 'deg) scale3d(' +
      f.scale + ',' + f.scale + ',' + f.scale + ')';
    // Each sheet has actual z-depth. Offset it a little in x and y so the
    // separated layers remain visible when the page turns square to the viewer.
    sheets.forEach((sheet, i) => {
      const d = (i + 1) * f.fan;
      sheet.style.transform = 'translate3d(' + d * 0.57 + 'cqw,' + -d * 0.78 + 'cqw,' + -d * 2.8 + 'cqw)';
      sheet.style.opacity = (1 - f.verdict) * (1 - i * 0.09);
    });
    browser.style.opacity = 1 - f.verdict;
    cube.style.opacity = f.lock;
    cube.style.transform = 'scale3d(' + [1.32 - f.lock * 0.32, 1.32 - f.lock * 0.32, 1.32 - f.lock * 0.32].join(',') + ')';
    lock.style.opacity = f.lock;
    lock.style.transform = 'translate(-50%,' + ((1 - f.lock) * 100) + '%)';
    browser.style.setProperty('--cut', f.blade + '%');
    source.style.opacity = blade.style.opacity = f.exposure;
    scan.style.opacity = 1 - ease(1.05, 1.45, position);
    verdict.style.opacity = f.verdict;
    verdict.style.transform = 'translateZ(' + ((f.verdict - 1) * 95) + 'cqw) rotateX(' + ((1 - f.verdict) * 64) + 'deg)';
    return f.fade;
  }

  return { render, setVerdict };
}
