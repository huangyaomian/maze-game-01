// audio.js — every sound is synthesized with WebAudio: soft footsteps on
// stone, parchment rustles, a brass key, bee buzz, dawn birdsong and a
// little victory arpeggio. No audio files, nothing to download.
(function (global) {
  'use strict';

  let ctx = null;
  let master = null;
  let muted = false;
  let birdTimer = null;

  // Browsers require a user gesture before audio; call from first input.
  function ensureAudio() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
    scheduleBirdsong();
  }

  function setMuted(m) {
    muted = m;
    if (master) master.gain.value = muted ? 0 : 0.5;
  }
  function isMuted() { return muted; }

  function tone(freq, dur, opts) {
    if (!ctx || muted) return;
    const o = opts || {};
    const t0 = ctx.currentTime + (o.delay || 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (o.slideTo) osc.frequency.exponentialRampToValueAtTime(o.slideTo, t0 + dur);
    const peak = o.gain == null ? 0.18 : o.gain;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(peak, t0 + (o.attack || 0.012));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain); gain.connect(master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  function noise(dur, opts) {
    if (!ctx || muted) return;
    const o = opts || {};
    const t0 = ctx.currentTime + (o.delay || 0);
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = o.filterType || 'lowpass';
    filter.frequency.value = o.filterFreq || 900;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(o.gain == null ? 0.12 : o.gain, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter); filter.connect(gain); gain.connect(master);
    src.start(t0);
  }

  // ---- named effects ------------------------------------------------------
  function footstep(run) {
    noise(0.07, { filterFreq: run ? 700 : 520, gain: 0.05 });
  }
  function bump() { tone(120, 0.09, { type: 'triangle', gain: 0.08, slideTo: 80 }); }
  function collectFragment(step) {
    const base = 660 * Math.pow(1.122, step || 0); // climbs with each fragment
    tone(base, 0.16, { type: 'triangle', gain: 0.16 });
    tone(base * 1.5, 0.22, { type: 'triangle', gain: 0.13, delay: 0.07 });
    noise(0.14, { filterType: 'bandpass', filterFreq: 2600, gain: 0.05 });
  }
  function collectKey() {
    tone(1568, 0.14, { type: 'square', gain: 0.05 });
    tone(2093, 0.2, { type: 'square', gain: 0.045, delay: 0.09 });
    tone(2637, 0.3, { type: 'sine', gain: 0.12, delay: 0.18 });
  }
  function collectInk() {
    tone(392, 0.18, { type: 'sine', gain: 0.14, slideTo: 784 });
    tone(1175, 0.24, { type: 'sine', gain: 0.1, delay: 0.12 });
  }
  function openChest() {
    noise(0.2, { filterFreq: 500, gain: 0.1 });
    [880, 1109, 1319, 1760].forEach((f, i) =>
      tone(f, 0.22, { type: 'triangle', gain: 0.11, delay: 0.08 + i * 0.07 }));
  }
  function gateOpens() {
    [523, 659, 784, 1047].forEach((f, i) =>
      tone(f, 0.5, { type: 'triangle', gain: 0.14, delay: i * 0.11 }));
    noise(0.7, { filterType: 'bandpass', filterFreq: 1800, gain: 0.04, delay: 0.1 });
  }
  function sting() {
    tone(220, 0.28, { type: 'sawtooth', gain: 0.1, slideTo: 110 });
    tone(185, 0.28, { type: 'sawtooth', gain: 0.07, slideTo: 92, delay: 0.02 });
  }
  function beeBuzzNear() {
    tone(196, 0.16, { type: 'sawtooth', gain: 0.025, slideTo: 233 });
  }
  function fountainSplash() {
    noise(0.45, { filterType: 'bandpass', filterFreq: 1400, gain: 0.09 });
    tone(880, 0.3, { type: 'sine', gain: 0.07, slideTo: 1320, delay: 0.05 });
  }
  function click() { tone(740, 0.06, { type: 'triangle', gain: 0.08 }); }
  function winFanfare() {
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) =>
      tone(f, 0.42, { type: 'triangle', gain: 0.16, delay: i * 0.13 }));
    tone(262, 1.1, { type: 'sine', gain: 0.1, delay: 0.1 });
    tone(392, 1.1, { type: 'sine', gain: 0.08, delay: 0.1 });
  }

  // Occasional distant birdsong while the garden is open.
  function scheduleBirdsong() {
    if (birdTimer) return;
    const chirp = () => {
      if (!muted && Math.random() < 0.75) {
        const base = 2400 + Math.random() * 1400;
        const notes = 2 + Math.floor(Math.random() * 3);
        for (let i = 0; i < notes; i++) {
          tone(base * (1 + Math.random() * 0.18), 0.09,
            { type: 'sine', gain: 0.028, delay: i * 0.13, slideTo: base * 0.82 });
        }
      }
      birdTimer = setTimeout(chirp, 3800 + Math.random() * 5200);
    };
    birdTimer = setTimeout(chirp, 1600);
  }

  global.DC = global.DC || {};
  global.DC.audio = {
    ensureAudio, setMuted, isMuted, footstep, bump, collectFragment,
    collectKey, collectInk, openChest, gateOpens, sting, beeBuzzNear,
    fountainSplash, click, winFanfare,
  };
})(typeof window !== 'undefined' ? window : globalThis);
