export const clamp = value => Math.max(0, Math.min(1, value));
export function ease(from, to, value) {
  const t = clamp((value - from) / (to - from));
  return t * t * (3 - 2 * t);
}

// One unit per chapter. Scroll in either direction to retrace the same path.
export function frameAt(position, split = 46) {
  return {
    position,
    turn: ease(.05, .42, position),
    dome: .12 + .88 * ease(.24, .95, position),
    fan: .18 + .82 * ease(1.4, 2, position),
    blade: (split / 100 - .5) * 4.2,
    exit: ease(2.06, 2.48, position),
    gate: .2 + .8 * ease(2.22, 2.94, position),
    fade: 1 - ease(3.18, 3.84, position),
  };
}

export function createWalkthroughScene(stage, schedule) {
  const canvas = stage.querySelector('#xray-canvas');
  const preview = stage.querySelector('#scan-preview');
  let gpu, loading = false, verdict = 'block';
  let pose, lastTime = 0, elapsed = 0;

  function fallback(error) {
    if (error) console.warn('Switching to lightweight inspection view', error);
    gpu?.dispose();
    gpu = null;
    stage.dataset.renderer = 'canvas';
    stage.querySelectorAll('.leader-pin').forEach(pin => pin.classList.remove('visible'));
    schedule();
  }

  async function load() {
    loading = true;
    try {
      const { createWebGLScene } = await import('./webgl.js');
      gpu = createWebGLScene(canvas, fallback);
      if (!gpu) return fallback();
      gpu.setVerdictState(verdict);
      schedule();
    } catch (error) {
      fallback(error);
    }
  }

  return {
    setVerdict(key) {
      verdict = key;
      gpu?.setVerdictState(key);
      schedule();
    },
    render(position, split, reduced, paused) {
      if (position >= 4) return 0;
      if (!loading) load();
      pose = frameAt(position, split);
      const now = performance.now();
      if (gpu) {
        try {
          gpu.render(pose, now, reduced, paused);
          stage.dataset.renderer = 'webgl';
          return pose.fade;
        } catch (error) {
          fallback(error);
        }
      }
      if (!reduced && !paused) elapsed += Math.min(50, now - lastTime) / 1000;
      lastTime = now;
      drawPreview(preview, pose, verdict, elapsed);
      return pose.fade;
    },
  };
}

// A self-contained projection of the four stations while WebGL loads, or if
// hardware acceleration is unavailable. It shares the slider and live verdict.
function drawPreview(canvas, pose, verdict, time) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const ratio = Math.min(devicePixelRatio, 1.5);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const size = Math.min(w, h) * .146;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.translate(w / 2 + (w >= 800 ? Math.min(w * .16, 107) : 0), h / 2);
  ctx.scale(size, size);
  const red = '#ff3344', light = '#e4e4e7', grey = '#777781';
  const tau = 2 * Math.PI;
  const angle = time * .15;
  function line(points, color, weight = .012, fill) {
    ctx.beginPath();
    for (const [x,y] of points) ctx.lineTo(x,y);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke();
  }
  function ring(radius, color, weight = .015) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, tau);
    ctx.lineWidth = weight;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  function page() {
    ctx.fillStyle = '#19191f';
    ctx.fillRect(-1.05,-1.4,2.1,2.8);
    ctx.strokeStyle = light;
    ctx.lineWidth = .014;
    ctx.strokeRect(-1.05,-1.4,2.1,2.8);
    ctx.fillStyle = light;
    ctx.fillRect(-.86,-.92,1.14,.12);
    ctx.fillStyle = grey;
    for (const y of [-.6,-.4,.66,.86]) ctx.fillRect(-.86,y,1.65,.06);
    ctx.fillRect(-.86,-.15,.6,.55);
    ctx.fillRect(-.12,-.14,.8,.08);
  }
  for (let i = 3; i >= 0; i--) {
    const d = pose.position - i;
    if (d < -.95 || d > .66) continue;
    ctx.save();
    ctx.globalAlpha = ease(-.95, -.12, d) * (1 - ease(.14, .66, d));
    const zoom = 1 / Math.max(.16, 1 - d * 1.38);
    ctx.scale(zoom, zoom);
    if (i === 0 || i === 3) {
      const accent = verdict === 'safe' ? light : verdict === 'caution' ? '#ab313e' : red;
      ring(2.64, '#45454e');
      ring(2.18, '#505059');
      for (let j = 0; j < 48; j++) {
        ctx.rotate(tau / 48);
        line([[2.75,0],[j % 4 ? 2.83 : 2.92,0]], grey, .017);
      }
      if (!i) {
        ctx.transform(.85 - pose.turn * .76, .11, 0, 1.18, .12, 0);
        for (let j = 4; j > 0; j--) {
          ctx.strokeStyle = j % 2 ? '#666670' : '#912535';
          ctx.strokeRect(-1.05 - j * .16,-1.4,2.1,2.8);
        }
        page();
        ctx.translate(Math.sin(time * 1.45) * .72, 0);
        ctx.strokeStyle = red;
        ctx.shadowColor = red;
        ctx.shadowBlur = 12;
        ctx.fillStyle = '#eb203638';
        ctx.fillRect(-1.35,-1.62,2.7,3.24);
        ctx.strokeRect(-1.35,-1.62,2.7,3.24);
        ctx.fillStyle = red;
        ctx.fillRect(-1.35,1.62 - (time * .45 % 1) * 3.24,2.7,.03);
      } else {
        ctx.shadowColor = accent;
        ctx.shadowBlur = 10;
        for (const r of [1.65,1.24,.87]) ring(r * pose.gate, accent, .03);
        for (let j = 0; j < 4; j++) {
          ctx.rotate(tau / 4);
          line([[.56,0],[1.35,0]], accent, .05);
        }
        ctx.rotate(angle * 3);
        line([[0,-.46],[.46,0],[0,.46],[-.46,0],[0,-.46]],accent,.026,accent);
      }
    } else if (i === 1) {
      ctx.scale(pose.dome, pose.dome);
      const point = (j,k) => {
        const a = angle + (k + (j % 2) / 2) * tau / 10;
        const b = j * Math.PI / 6, r = Math.sin(b), y = Math.cos(b);
        const z = r * Math.sin(a), f = 2.55 / (1 + z * .28);
        return [f * r * Math.cos(a), f * (.96 * y - .28 * z)];
      };
      for (let j = 0; j < 6; j++) for (let k = 0; k < 10; k++) {
        line([point(j,k), point(j,k+1), point(j+1,k + j % 2), point(j,k)], '#acacba8c', .01,'#aaaaba0b');
      }
      for (let j = 0; j < 6; j++) {
        const a = j * tau / 6 + angle, r = 1.05 + (time + j / 4) % 1 * 1.35;
        line([[0,0],[Math.cos(a)*r,Math.sin(a)*r]],red,.022);
      }
      ctx.scale(.65,.65);
      page();
    } else {
      ctx.translate(pose.exit * 3.3,0);
      ctx.transform(.96,.1,0,1,0,0);
      for (let j = 5; j >= 0; j--) {
        const left = j ? pose.blade : -2.2;
        ctx.save();
        ctx.translate(-j * .16 * pose.fan,-j * .13 * pose.fan);
        ctx.strokeStyle = j % 2 ? red : grey;
        ctx.fillStyle = '#24242988';
        ctx.fillRect(left,-1.36,2.2-left,2.72);
        ctx.strokeRect(left,-1.36,2.2-left,2.72);
        ctx.restore();
      }
      for (let j = 0; j < 7; j++) {
        ctx.fillStyle = j % 4 ? grey : light;
        ctx.fillRect(-2,-1 + .29 * j, Math.max(0, Math.min(2 + pose.blade, 2.7 + Math.sin(j))),.09);
      }
      line([[pose.blade,-1.65],[pose.blade,1.65]], red,.05);
    }
    ctx.restore();
  }
}
