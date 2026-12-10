// Procedural Web Audio API micro-SFX (zero external audio files, off by default).

export function createSfxController() {
  let enabled = false;
  let audioCtx = null;

  function ensureAudio() {
    if (!enabled) return null;
    try {
      if (!audioCtx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        audioCtx = new Ctx();
      }
      if (audioCtx.state === 'suspended') {
        audioCtx.resume();
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function playInstrumentTick(freq = 820, duration = 0.032, gainPeak = 0.045, type = 'triangle') {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(90, freq * 0.45), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  function playVerdictChime(verdictKey) {
    if (verdictKey === 'safe') {
      playInstrumentTick(660, 0.06, 0.04, 'sine');
      setTimeout(() => playInstrumentTick(990, 0.08, 0.035, 'sine'), 55);
    } else if (verdictKey === 'caution') {
      playInstrumentTick(420, 0.05, 0.045, 'triangle');
      setTimeout(() => playInstrumentTick(380, 0.06, 0.04, 'triangle'), 70);
    } else {
      playInstrumentTick(220, 0.075, 0.055, 'sawtooth');
      setTimeout(() => playInstrumentTick(145, 0.11, 0.05, 'sawtooth'), 60);
    }
  }

  function setEnabled(next) {
    enabled = Boolean(next);
  }

  function isEnabled() {
    return enabled;
  }

  function dispose() {
    if (audioCtx && typeof audioCtx.close === 'function') {
      audioCtx.close().catch(() => {});
    }
    audioCtx = null;
  }

  return {
    setEnabled,
    isEnabled,
    playInstrumentTick,
    playVerdictChime,
    dispose,
  };
}
