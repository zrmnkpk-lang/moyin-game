/* ============================================================================
 * 《墨隐 · 寒鸦寨 3D》 - 模块 05: 武侠分层合成音效 (SFX) 与三态动态古风配乐
 * 延续原版 36 条音频事件并强化兵器金石感、泼墨低频质感、材质脚步与古琴/箫/战鼓配乐
 * ============================================================================ */
(function () {
  const M = (globalThis.MOYIN = globalThis.MOYIN || {});
  const { U } = M;

  const A = (M.A = {
    ctx: null,
    master: null,
    muted: false,
    nextNote: 0.8,
    nextDrum: 0,
    lastIdx: 4,
    lastPlay: {},
    noiseBuf: null,
  });

  A.init = function () {
    if (A.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (A.ctx = new AC());
    A.master = ctx.createGain();
    A.master.gain.value = 0.56;

    // Subtle cavernous mountain-valley delay/reverb tail
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.24;
    const fb = ctx.createGain();
    fb.gain.value = 0.24;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1800;

    A.master.connect(ctx.destination);
    A.master.connect(delay);
    delay.connect(lp);
    lp.connect(fb);
    fb.connect(delay);
    lp.connect(ctx.destination);

    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, len);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    A.noiseBuf = buf;
  };

  A.resume = function () {
    if (A.ctx && A.ctx.state === "suspended") A.ctx.resume();
  };

  A.setMuted = function (m) {
    A.muted = m;
    if (A.master) A.master.gain.value = m ? 0 : 0.56;
  };

  function osc(freq, dur, o = {}) {
    const ctx = A.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (o.delay || 0);
    const node = ctx.createOscillator();
    node.type = o.type || "sine";
    const jitter = o.jitter ? 1 + (Math.random() - 0.5) * o.jitter : 1;
    node.frequency.setValueAtTime(freq * jitter, t);
    if (o.to) node.frequency.exponentialRampToValueAtTime(Math.max(20, o.to * jitter), t + dur);
    const g = ctx.createGain();
    const vol = o.gain !== undefined ? o.gain : 0.28;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + (o.attack || 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    node.connect(g);
    g.connect(A.master);
    node.start(t);
    node.stop(t + dur + 0.04);
  }

  function noise(dur, o = {}) {
    const ctx = A.ctx;
    if (!ctx || !A.noiseBuf) return;
    const t = ctx.currentTime + (o.delay || 0);
    const src = ctx.createBufferSource();
    src.buffer = A.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = o.type || "bandpass";
    f.frequency.setValueAtTime(o.f || 1000, t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(Math.max(40, o.to), t + dur);
    f.Q.value = o.q || 1.1;
    const g = ctx.createGain();
    const vol = o.gain !== undefined ? o.gain : 0.28;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + (o.attack || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(A.master);
    src.start(t, Math.random() * 0.45);
    src.stop(t + dur + 0.04);
  }

  // Authentic resonant Guqin (古琴) plucked string voice
  function guqin(freq, gain, delay = 0) {
    const ctx = A.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o1 = ctx.createOscillator();
    o1.type = "triangle";
    o1.frequency.setValueAtTime(freq * 1.016, t);
    o1.frequency.exponentialRampToValueAtTime(freq, t + 0.075);
    const o2 = ctx.createOscillator();
    o2.type = "sine";
    o2.frequency.value = freq * 2.0;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.85);
    const g2 = ctx.createGain();
    g2.gain.value = 0.24;
    o1.connect(g);
    o2.connect(g2);
    g2.connect(g);
    g.connect(A.master);
    o1.start(t);
    o2.start(t);
    o1.stop(t + 1.9);
    o2.stop(t + 1.9);
  }

  const SFX = {
    swing:     () => { noise(0.16, { f: 980, to: 2800, q: 1.3, gain: 0.24 }); osc(280, 0.11, { type: "triangle", to: 140, gain: 0.07, jitter: 0.1 }); },
    swing3:    () => { noise(0.32, { f: 480, to: 3200, q: 0.85, gain: 0.34 }); osc(190, 0.28, { type: "triangle", to: 75, gain: 0.18 }); },
    eswing:    () => noise(0.15, { f: 560, to: 1600, q: 1.4, gain: 0.16 }),
    ewind:     () => noise(0.11, { f: 280, to: 520, q: 2.2, gain: 0.06 }),
    hit:       () => { noise(0.09, { f: 1900, to: 360, q: 0.8, gain: 0.36 }); osc(155, 0.12, { type: "triangle", to: 55, gain: 0.34, jitter: 0.12 }); },
    hit2:      () => { noise(0.18, { f: 1500, to: 180, q: 0.7, gain: 0.45 }); osc(115, 0.24, { type: "triangle", to: 42, gain: 0.44, jitter: 0.1 }); },
    hurt:      () => { noise(0.15, { f: 700, to: 140, q: 0.8, gain: 0.42 }); osc(92, 0.26, { type: "sawtooth", to: 46, gain: 0.26 }); },
    block:     () => { osc(1260, 0.10, { type: "square", to: 680, gain: 0.14 }); noise(0.08, { f: 4200, q: 2.0, gain: 0.25 }); },
    parry:     () => {
      // Iconic Longquan Ancient Sword Resonance Clang!
      osc(1760, 0.58, { type: "triangle", gain: 0.32 });
      osc(2637, 0.72, { type: "sine", gain: 0.22, delay: 0.015 });
      osc(3520, 0.45, { type: "sine", gain: 0.12, delay: 0.025 });
      noise(0.07, { f: 6500, q: 1.1, gain: 0.28 });
    },
    break:     () => { osc(310, 0.38, { type: "sawtooth", to: 52, gain: 0.34 }); noise(0.28, { f: 950, to: 110, q: 0.7, gain: 0.38 }); },
    dodge:     () => noise(0.19, { f: 420, to: 1450, q: 0.9, gain: 0.19 }),
    perfect:   () => { osc(1318, 0.36, { type: "sine", gain: 0.18 }); osc(1975, 0.32, { type: "sine", gain: 0.11, delay: 0.04 }); },
    qi:        () => { noise(0.46, { f: 340, to: 2600, q: 0.85, gain: 0.36 }); osc(240, 0.42, { type: "sawtooth", to: 720, gain: 0.12 }); },
    cast:      () => { osc(82, 0.30, { type: "sine", to: 175, gain: 0.32 }); noise(0.30, { f: 220, to: 980, q: 1.0, gain: 0.22 }); },
    boom:      () => { noise(0.65, { f: 920, to: 55, q: 0.5, gain: 0.62 }); osc(68, 0.62, { type: "sine", to: 28, gain: 0.64 }); },
    die:       () => { noise(0.42, { f: 1100, to: 95, q: 0.6, gain: 0.34 }); osc(140, 0.45, { type: "triangle", to: 48, gain: 0.26 }); },
    bossdie:   () => { noise(1.45, { f: 1200, to: 38, q: 0.5, gain: 0.72 }); osc(88, 1.45, { type: "sawtooth", to: 24, gain: 0.48 }); guqin(110, 0.45, 0.25); },
    spawn:     () => noise(0.42, { f: 160, to: 640, q: 1.4, gain: 0.22 }),
    aim:       () => osc(960, 0.08, { type: "square", gain: 0.06 }),
    shot:      () => { noise(0.09, { f: 2600, to: 850, q: 2.0, gain: 0.28 }); osc(250, 0.09, { type: "triangle", to: 115, gain: 0.16 }); },
    thunk:     () => noise(0.06, { f: 920, q: 3.0, gain: 0.22 }),
    slam:      () => { noise(0.38, { f: 520, to: 48, q: 0.6, gain: 0.52 }); osc(62, 0.42, { type: "sine", to: 28, gain: 0.55 }); },
    bosswind:  () => { osc(62, 0.52, { type: "sawtooth", to: 115, gain: 0.22 }); osc(124, 0.48, { type: "triangle", to: 98, gain: 0.12 }); },
    bossswing: () => noise(0.32, { f: 280, to: 2400, q: 0.8, gain: 0.44 }),
    bossdash:  () => noise(0.32, { f: 480, to: 3100, q: 0.7, gain: 0.38 }),
    bossqi:    () => { noise(0.26, { f: 720, to: 1900, q: 1.0, gain: 0.32 }); osc(310, 0.22, { type: "sawtooth", to: 145, gain: 0.14 }); },
    ring:      () => { osc(56, 0.72, { type: "sine", to: 125, gain: 0.52 }); noise(0.52, { f: 320, to: 1550, q: 0.6, gain: 0.32 }); },
    leap:      () => noise(0.52, { f: 320, to: 1500, q: 0.7, gain: 0.32 }),
    roar:      () => { osc(72, 1.25, { type: "sawtooth", to: 38, gain: 0.48 }); noise(1.05, { f: 420, to: 75, q: 0.6, gain: 0.52 }); },
    loot:      () => { guqin(587.3, 0.32); guqin(880, 0.34, 0.09); },
    pill:      () => { guqin(659.3, 0.32); guqin(987.8, 0.42, 0.1); },
    search:    () => noise(0.05, { f: 1650, q: 3.0, gain: 0.08 }),
    gate:      () => { guqin(220, 0.52); guqin(329.6, 0.58, 0.14); guqin(440, 0.75, 0.28); },
    banner:    () => { guqin(196, 0.65); osc(72, 0.35, { type: "sine", to: 38, gain: 0.35 }); },
    water:     () => noise(0.22, { f: 1450, to: 580, q: 0.7, gain: 0.12 }),
    step_earth:() => noise(0.06, { f: 420, to: 180, q: 1.2, gain: 0.05 }),
    step_stone:() => noise(0.05, { f: 1200, to: 520, q: 1.8, gain: 0.06 }),
    step_wood: () => { noise(0.05, { f: 680, to: 260, q: 1.4, gain: 0.07 }); osc(140, 0.05, { type: "triangle", to: 75, gain: 0.05 }); },
    win:       () => [392, 523.25, 587.33, 783.99].forEach((f, i) => guqin(f, 0.65, i * 0.16)),
  };

  A.play = function (name) {
    if (!A.ctx || A.muted) return;
    const fn = SFX[name];
    if (!fn) return;
    const now = A.ctx.currentTime;
    if (A.lastPlay[name] !== undefined && now - A.lastPlay[name] < 0.035) return;
    A.lastPlay[name] = now;
    fn();
  };

  // A-Yu Pentatonic Scale (A2..G4)
  const SCALE = [110, 130.81, 146.83, 164.81, 196, 220, 261.63, 293.66, 329.63, 392];

  A.music = function (dt, mood) {
    if (!A.ctx || A.muted) return;
    A.nextNote -= dt;
    A.nextDrum -= dt;
    if (A.nextNote <= 0) {
      const step = U.pick([-2, -1, -1, 1, 1, 2, 0]);
      A.lastIdx = U.clamp(A.lastIdx + step, 0, SCALE.length - 1);
      const mult = mood === "boss" ? 0.5 : 1.0;
      guqin(SCALE[A.lastIdx] * mult, mood === "calm" ? 0.13 : 0.18);
      if (U.chance(0.28)) {
        guqin(SCALE[U.clamp(A.lastIdx + 2, 0, SCALE.length - 1)], 0.08, 0.18);
      }
      A.nextNote = mood === "calm" ? U.rnd(0.95, 2.2) : mood === "boss" ? U.rnd(0.22, 0.48) : U.rnd(0.35, 0.78);
    }
    if (mood !== "calm" && A.nextDrum <= 0) {
      osc(68, 0.24, { type: "sine", to: 34, gain: 0.48 });
      noise(0.05, { f: 320, q: 1.0, gain: 0.13 });
      if (U.chance(0.42)) osc(68, 0.16, { type: "sine", to: 38, gain: 0.28, delay: 0.12 });
      A.nextDrum = mood === "boss" ? 0.44 : 0.58;
    }
  };
})();
