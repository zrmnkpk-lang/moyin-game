/* ============================================================================
 * 《墨隐 · 寒鸦寨 3D》 - 模块 06: 完整 3D 第三人称动作战斗、锁敌相机、AI、搜刮与 UI
 * ============================================================================ */
(function () {
  const M = (globalThis.MOYIN = globalThis.MOYIN || {});
  const THREE = globalThis.THREE;
  const { U, W, TX, WORLD, CH, A } = M;

  // Player & Enemy combat parameters (scaled to metric 3D meters: 1m = 25 orig units!)
  const P_CFG = {
    speed: 10.2,
    r: 0.62,
    maxHp: 100,
    maxSt: 100,
    stRegen: 32,
    stDelay: 0.55,
    dodgeCost: 24,
    dodgeDur: 0.24,
    dodgeSpeed: 28.5,
    iframe: 0.32,
    atkCost: 11,
    parryWin: 0.20,
    q: { cd: 5, cost: 20, dmg: 34 },
    e: { cd: 10, cost: 30, dmg: 32, rad: 8.2 },
    pillHeal: 40,
    pillCd: 0.8,
  };

  const SWINGS = [
    { dur: 0.27, a0: 0.07, a1: 0.19, range: 3.7, arc: 2.2, dmg: 16, kb: 6.2, lunge: 4.8, heavy: false },
    { dur: 0.27, a0: 0.07, a1: 0.19, range: 3.9, arc: 2.2, dmg: 16, kb: 6.2, lunge: 4.8, heavy: false },
    { dur: 0.46, a0: 0.16, a1: 0.30, range: 5.0, arc: 5.8, dmg: 30, kb: 13.5, lunge: 2.5, heavy: true },
  ];

  const E_TYPES = {
    bandit: { name: "山贼刀客", r: 0.62, hp: 52, spd: 5.5, range: 3.2, reach: 4.0, arc: 2.0, dmg: 12, cost: 14, windup: 0.55, active: 0.14, recover: 0.7 },
    archer: { name: "寨中弩手", r: 0.58, hp: 38, spd: 4.5, range: 25.5, aim: 0.9, recover: 1.7, dmg: 13, cost: 10, shotSpd: 26.5 },
    brute:  { name: "重甲斧卫", r: 0.90, hp: 135, spd: 3.6, range: 3.8, rad: 4.2, dmg: 26, cost: 36, windup: 1.0, active: 0.16, recover: 1.1 },
    boss:   { name: "寒鸦寨主 · 厉青崖", r: 1.05, hp: 700, spd: 6.1 },
  };

  const BOSS_PAT = {
    sweep:  { wind: 0.72, hit: 0.20, track: 0.50, turn: 3.2, rec: 0.8 },
    thrust: { wind: 0.62, hit: 0.30, track: 0.55, turn: 4.2, rec: 0.9 },
    wave3:  { wind: 0.60, hit: 0.90, track: 0.80, turn: 5.2, rec: 0.7 },
    spin:   { wind: 0.70, hit: 1.50, track: 0.50, turn: 3.0, rec: 1.2 },
    ring:   { wind: 0.85, hit: 0.95, track: 0.30, turn: 2.2, rec: 0.8 },
    leap:   { wind: 0.75, hit: 0.55, track: 0.60, turn: 0.0, rec: 1.0 },
  };

  // Helper FX emitters
  const fx = {
    ink(S, x, z, n, dx, dz, spd, r0, r1, c = "#141418") {
      for (let i = 0; i < n; i++) {
        const ang = dx || dz ? Math.atan2(dx, dz) + U.rnd(-0.95, 0.95) : U.rnd(0, U.TAU);
        const sp = spd * U.rnd(0.28, 1.0);
        S.parts.push({ t: "ink", x, y: U.rnd(0.7, 1.5), z, vx: Math.sin(ang) * sp, vy: U.rnd(1.5, 4.5), vz: Math.cos(ang) * sp, r: U.rnd(r0, r1), life: U.rnd(0.26, 0.62), max: 0.62, c });
      }
    },
    text(S, x, z, str, c = "#1c1c22", size = 20) {
      S.texts.push({ x: x + U.rnd(-0.4, 0.4), y: W.terrainY(x, z) + 2.35, z: z + U.rnd(-0.4, 0.4), str, c, size, life: 0.95, max: 0.95 });
    },
    decal(S, x, z, r, a = 0.55) {
      if (S.decals.length < 24) S.decals.push({ x, z, r, a, seed: Math.random() });
    },
    ring(S, x, z, r0, r1, life, c = "#16161c") {
      S.parts.push({ t: "ring", x, z, r0, r1, life, max: life, c });
    },
    spark(S, x, z, n) {
      for (let i = 0; i < n; i++) {
        const a = U.rnd(0, U.TAU);
        const sp = U.rnd(5.5, 16.0);
        S.parts.push({ t: "spark", x, y: 1.25, z, vx: Math.sin(a) * sp, vy: U.rnd(1.0, 4.5), vz: Math.cos(a) * sp, life: U.rnd(0.14, 0.30), max: 0.30 });
      }
    },
    dust(S, x, z, n) {
      for (let i = 0; i < n; i++) {
        const a = U.rnd(0, U.TAU);
        const sp = U.rnd(1.0, 3.8);
        S.parts.push({ t: "dust", x: x + U.rnd(-0.3, 0.3), z: z + U.rnd(-0.3, 0.3), vx: Math.sin(a) * sp, vz: Math.cos(a) * sp, r: U.rnd(0.25, 0.55), life: U.rnd(0.3, 0.55), max: 0.55 });
      }
    },
  };

  function rollLoot(kind) {
    const def = W.lootTable[kind];
    const out = { coins: Math.round(U.rnd(def.coins[0], def.coins[1])), items: [] };
    for (const [id, prob] of def.items) if (U.chance(prob)) out.items.push(id);
    return out;
  }

  function spendSt(p, amt) {
    p.st = Math.max(0, p.st - amt);
    p.stDelay = P_CFG.stDelay;
  }

  function newState() {
    const S = {
      t: 0,
      time: 0,
      player: {
        x: W.start.x, z: W.start.z, r: P_CFG.r, face: Math.PI * 0.5,
        vx: 0, vz: 0, kx: 0, kz: 0, hp: P_CFG.maxHp, maxHp: P_CFG.maxHp,
        st: P_CFG.maxSt, maxSt: P_CFG.maxSt, stDelay: 0,
        state: "idle", t: 0, combo: -1, comboT: 0, swing: null, hitSet: null,
        ddx: 0, ddz: 0, dodgeAngle: 0, dodgeDur: P_CFG.dodgeDur, iframe: 0, invuln: 0, guardT: 9, guardOn: false,
        parryLock: 0, parryFxT: 0, qFxT: 0, dodgeBonusT: 0, cdQ: 0, cdE: 0, cdPill: 0, lock: 0,
        pillFxT: 0, blockFxT: 0, reaction: null, extracting: false, ready: false,
        pills: 1, spd: 0, flash: 0, dead: false, deadT: 0, stepT: 0, isSearching: false, trail: [],
      },
      enemies: [],
      shots: [],
      rings: [],
      parts: [],
      texts: [],
      decals: [],
      snd: [],
      gates: W.gates.map((g) => ({ x: g.x, open: false, id: g.id, anim: 1 })),
      containers: W.containerDefs.map((c) => ({
        kind: c.kind, x: c.x, z: c.z, r: 1.05, progress: 0, searched: false,
        time: W.lootTable[c.kind].time, loot: rollLoot(c.kind), openT: 0, born: 1,
      })),
      area: W.areas[0],
      phase: "explore",
      waveId: 0,
      waveIdx: 0,
      waveDelay: 0,
      cleared: {},
      boss: null,
      bossT: 0,
      exitOn: false,
      extractT: 0,
      fogT: -1,
      fogMax: 90,
      fogWarn: false,
      over: null,
      overT: 0,
      hitstop: 0,
      shake: 0,
      hurtFlash: 0,
      fovBoost: 0,
      near: null,
      searching: null,
      lockedTarget: null,
      stats: { kills: 0, parries: 0, dodges: 0, perfect: 0, dmgTaken: 0, dmgDealt: 0, searched: 0 },
      coins: 0,
      items: [],
      banners: [],
      objective: "搜刮竹林 · 潜入寒鸦寨",
      log: [],
    };
    return S;
  }

  function bagValue(S) {
    let v = S.coins;
    for (const id of S.items) v += W.itemDefs[id].val;
    return v;
  }

  // -------------------- Combat Logic --------------------
  function startAttack(S, p, chain = false) {
    p.combo = chain || p.comboT > 0 ? (p.combo + 1) % 3 : 0;
    p.swing = SWINGS[p.combo];
    p.t = 0;
    p.state = "attack";
    p.hitSet = new Set();
    p.comboT = 0;
    p.guardOn = false;
    spendSt(p, P_CFG.atkCost);
    S.snd.push(p.combo === 2 ? "swing3" : "swing");
    if (p.combo === 2) S.fovBoost = Math.max(S.fovBoost, 5);
  }

  function startDodge(S, p, mx, mz) {
    const len = Math.hypot(mx, mz);
    if (len > 0.2) {
      p.ddx = mx / len; p.ddz = mz / len;
      if (!S.lockedTarget) p.face = Math.atan2(p.ddx, p.ddz);
    }
    else { p.ddx = Math.sin(p.face); p.ddz = Math.cos(p.face); }
    p.dodgeAngle = U.angDiff(p.face, Math.atan2(p.ddx, p.ddz));
    p.state = "dodge";
    p.t = 0;
    p.iframe = P_CFG.iframe;
    p.guardOn = false;
    p.swing = null;
    p.trail = [];
    spendSt(p, P_CFG.dodgeCost);
    S.stats.dodges++;
    S.fovBoost = Math.max(S.fovBoost, 8);
    fx.dust(S, p.x, p.z, 5);
    S.snd.push("dodge");
  }

  function fireShot(S, cfg) {
    const s = {
      kind: cfg.kind, team: cfg.team, x: cfg.x, z: cfg.z,
      vx: Math.sin(cfg.ang) * cfg.spd, vz: Math.cos(cfg.ang) * cfg.spd,
      ang: cfg.ang, r: cfg.r, life: cfg.life, dmg: cfg.dmg, cost: cfg.cost || 0,
      unblockable: !!cfg.unblockable, heavy: !!cfg.heavy, pierce: !!cfg.pierce,
      kb: cfg.kb || 0, stun: cfg.stun || 0, poise: cfg.poise,
      owner: cfg.owner || null, hitSet: new Set(), dead: false, reflected: false,
    };
    S.shots.push(s);
    return s;
  }

  function castQ(S, p) {
    p.cdQ = P_CFG.q.cd;
    p.qFxT = 0.36;
    spendSt(p, P_CFG.q.cost);
    p.guardOn = false;
    fireShot(S, {
      kind: "qi", team: 0, x: p.x + Math.sin(p.face) * 1.1, z: p.z + Math.cos(p.face) * 1.1,
      ang: p.face, spd: 26.0, r: 1.65, life: 0.72, dmg: P_CFG.q.dmg,
      kb: 8.8, stun: 0.4, poise: 30, heavy: true, pierce: true, owner: p,
    });
    S.shake = Math.max(S.shake, 0.25);
    S.snd.push("qi");
    fx.text(S, p.x, p.z, "墨痕", "#1a1a20", 22);
  }

  function castE(S, p) {
    p.state = "cast";
    p.t = 0;
    p.castDone = false;
    p.cdE = P_CFG.e.cd;
    p.invuln = 0.42;
    p.guardOn = false;
    p.swing = null;
    spendSt(p, P_CFG.e.cost);
    S.snd.push("cast");
  }

  function triggerBoom(S, p) {
    const R = P_CFG.e.rad;
    for (const e of S.enemies) {
      if (e.dead || e.invuln > 0 || e.hidden) continue;
      const dx = e.x - p.x, dz = e.z - p.z;
      const dist = Math.hypot(dx, dz) || 1;
      if (dist - e.r <= R) {
        hurtEnemy(S, e, P_CFG.e.dmg, { dx: dx / dist, dz: dz / dist, kb: 16.5, stun: 1.4, heavy: true, poise: 60 });
      }
    }
    fx.ring(S, p.x, p.z, 1.0, R, 0.46, "#141418");
    fx.ring(S, p.x, p.z, 0.4, R * 0.72, 0.36, "#c42016");
    fx.ink(S, p.x, p.z, 36, 0, 0, 18.0, 0.14, 0.36);
    fx.decal(S, p.x, p.z, R * 0.68, 0.58);
    S.shake = Math.max(S.shake, 0.75);
    S.fovBoost = Math.max(S.fovBoost, 10);
    S.hitstop = Math.max(S.hitstop, 0.07);
    S.snd.push("boom");
    fx.text(S, p.x, p.z, "墨爆", "#b81d14", 26);
  }

  function killPlayer(S) {
    const p = S.player;
    if (p.dead) return;
    p.hp = 0; p.dead = true; p.deadT = 0; p.state = "dead"; p.guardOn = false;
    S.over = "dead"; S.overT = 1.8; S.shake = 0.8; S.hitstop = 0.12;
    fx.ink(S, p.x, p.z, 32, 0, 0, 15, 0.14, 0.34, "#8e1b14");
    fx.decal(S, p.x, p.z, 2.2, 0.62);
    S.snd.push("die");
  }

  function hurtPlayer(S, dmg, o = {}) {
    const p = S.player;
    if (p.dead || S.over) return "none";
    if (p.iframe > 0) {
      if (p.dodgeBonusT <= 0) {
        p.dodgeBonusT = 0.5;
        p.st = Math.min(p.maxSt, p.st + 14);
        S.stats.perfect++;
        fx.text(S, p.x, p.z, "闪", "#2a8560", 26);
        S.snd.push("perfect");
      }
      return "dodge";
    }
    if (p.invuln > 0) return "none";
    const atkAng = Math.atan2(o.sx - p.x, o.sz - p.z);
    if (p.guardOn && !o.unblockable && Math.abs(U.angDiff(p.face, atkAng)) < 1.95) {
      if (p.guardT <= P_CFG.parryWin && p.parryLock <= 0) {
        p.parryLock = 0.6;
        p.parryFxT = 0.34;
        p.guardT = 0.21;
        p.st = Math.min(p.maxSt, p.st + 18);
        S.stats.parries++;
        fx.text(S, p.x, p.z, "弹反", "#c82218", 30);
        fx.spark(S, p.x + Math.sin(atkAng) * 0.8, p.z + Math.cos(atkAng) * 0.8, 16);
        S.hitstop = Math.max(S.hitstop, 0.10);
        S.shake = Math.max(S.shake, 0.45);
        S.fovBoost = Math.max(S.fovBoost, -6);
        S.snd.push("parry");
        return "parry";
      }
      p.st -= o.cost || dmg;
      p.stDelay = P_CFG.stDelay;
      const chip = Math.round(dmg * (o.heavy ? 0.3 : 0.15));
      p.hp -= chip;
      S.stats.dmgTaken += chip;
      const kb = (o.kb || 8) * 0.35;
      p.kx -= Math.sin(atkAng) * kb;
      p.kz -= Math.cos(atkAng) * kb;
      fx.spark(S, p.x + Math.sin(atkAng) * 0.7, p.z + Math.cos(atkAng) * 0.7, 7);
      if (p.st <= 0) {
        p.st = 0; p.guardOn = false; p.state = "stagger"; p.t = 0.85;
        p.reaction = { kind: "break", duration: p.t, angle: U.angDiff(p.face, atkAng) };
        fx.text(S, p.x, p.z, "破防", "#b81d14", 26);
        S.snd.push("break");
        S.shake = Math.max(S.shake, 0.55);
      } else {
        p.blockFxT = 0.16;
        fx.text(S, p.x, p.z, "格挡", "#444", 19);
        S.snd.push("block");
        S.shake = Math.max(S.shake, 0.22);
      }
      if (p.hp <= 0) killPlayer(S);
      return "block";
    }
    p.hp -= dmg;
    S.stats.dmgTaken += dmg;
    p.flash = 0.22;
    const kb = o.kb || 8;
    p.kx -= Math.sin(atkAng) * kb;
    p.kz -= Math.cos(atkAng) * kb;
    p.guardOn = false; p.swing = null; p.state = "stagger"; p.t = o.heavy ? 0.42 : 0.24;
    p.reaction = { kind: o.heavy ? "heavy" : "light", duration: p.t, angle: U.angDiff(p.face, atkAng) };
    fx.ink(S, p.x, p.z, 10, -Math.sin(atkAng), -Math.cos(atkAng), 11, 0.08, 0.22, "#9c1e16");
    fx.decal(S, p.x, p.z, U.rnd(0.5, 0.9), 0.38);
    S.hitstop = Math.max(S.hitstop, 0.06);
    S.shake = Math.max(S.shake, o.heavy ? 0.65 : 0.42);
    S.hurtFlash = 1.0;
    S.snd.push("hurt");
    if (p.hp <= 0) killPlayer(S);
    return "hit";
  }

  function breakBoss(S, b) {
    b.state = "broken"; b.t = 2.4; b.pat = null; b.hidden = false; b.poise = 0;
    fx.text(S, b.x, b.z, "破绽！", "#d9241a", 34);
    fx.ring(S, b.x, b.z, 0.8, 5.2, 0.52, "#c82218");
    S.hitstop = Math.max(S.hitstop, 0.12);
    S.shake = Math.max(S.shake, 0.65);
    S.snd.push("break");
  }

  function hurtEnemy(S, e, dmg, o = {}) {
    if (e.dead || e.invuln > 0 || e.hidden) return false;
    if (e.type === "boss" && e.state === "enrage") return false;
    const mult = e.type === "boss" && e.state === "broken" ? 1.5 : 1.0;
    const realDmg = Math.round(dmg * mult);
    e.hp -= realDmg;
    e.flash = 0.15;
    const kb = (o.kb || 0) * (e.type === "boss" ? 0.12 : e.type === "brute" ? 0.5 : 1.0);
    e.kx += (o.dx || 0) * kb;
    e.kz += (o.dz || 0) * kb;
    fx.ink(S, e.x, e.z, o.heavy ? 14 : 8, o.dx || 0, o.dz || 0, o.heavy ? 13 : 9, 0.08, o.heavy ? 0.28 : 0.19);
    fx.text(S, e.x, e.z, String(realDmg), e.type === "boss" && e.state === "broken" ? "#c82218" : "#18181f", o.heavy ? 26 : 20);
    S.stats.dmgDealt += realDmg;
    S.hitstop = Math.max(S.hitstop, o.heavy ? 0.07 : 0.04);
    S.shake = Math.max(S.shake, o.heavy ? 0.42 : 0.22);
    S.snd.push(o.heavy ? "hit2" : "hit");

    if (e.hp <= 0) {
      e.dead = true; e.hp = 0; e.state = "dead"; e.deadT = 0; e.hidden = false;
      S.stats.kills++;
      if (S.lockedTarget === e) S.lockedTarget = null;
      fx.ink(S, e.x, e.z, e.type === "boss" ? 65 : 24, 0, 0, e.type === "boss" ? 22 : 14, 0.12, e.type === "boss" ? 0.44 : 0.30);
      fx.decal(S, e.x, e.z, e.type === "boss" ? 5.2 : e.r * 2.4, 0.62);
      S.shake = Math.max(S.shake, e.type === "boss" ? 0.95 : 0.38);
      S.hitstop = Math.max(S.hitstop, e.type === "boss" ? 0.24 : 0.06);
      S.snd.push(e.type === "boss" ? "bossdie" : "die");
      return true;
    }
    if (e.type === "boss") {
      e.poise -= o.poise !== undefined ? o.poise : realDmg * 0.8;
      if (e.poise <= 0 && e.state !== "broken") breakBoss(S, e);
      return true;
    }
    if (e.state !== "active" && e.state !== "spawn" && !(e.type === "brute" && !o.heavy)) {
      const st = o.stun || 0.28;
      if (e.state !== "stagger" || st > e.t) {
        e.state = "stagger"; e.t = st; e.staggerDur = st; e.staggerKind = o.heavy ? "heavy" : "hit";
      }
    }
    return true;
  }

  function spawnEnemy(S, type, x, z, arena) {
    const T = E_TYPES[type];
    const e = {
      type, T, x, z, r: T.r, face: -Math.PI * 0.5, hp: T.hp, maxHp: T.hp,
      state: "spawn", t: 0.9, invuln: 0.9, kx: 0, kz: 0, flash: 0, vx: 0, vz: 0,
      atkCd: U.rnd(0.2, 0.8), arena, didHit: false, dead: false, deadT: 0,
      side: U.chance(0.5) ? 1 : -1, seed: Math.random(), spd: 0,
    };
    if (type === "boss") {
      e.name = T.name; e.t = 1.6; e.invuln = 1.6; e.poise = 100; e.maxPoise = 100;
      e.phase = 1; e.pat = null; e.last = null; e.gap = 0.8; e.hidden = false; e.parried = false;
    }
    S.enemies.push(e);
    S.snd.push("spawn");
    fx.ring(S, x, z, 0.4, e.r * 3.4, 0.7, "#14141a");
    fx.ink(S, x, z, 14, 0, 0, 8, 0.08, 0.24);
    return e;
  }

  function updateEnemyAI(S, e, dt) {
    if (e.dead) { e.deadT += dt; return; }
    e.flash = Math.max(0, e.flash - dt);
    e.invuln = Math.max(0, e.invuln - dt);
    e.spd = 0;
    e.x += e.kx * dt; e.z += e.kz * dt;
    const damp = Math.exp(-9 * dt);
    e.kx *= damp; e.kz *= damp;

    const p = S.player;
    const dx = p.x - e.x, dz = p.z - e.z;
    const dist = Math.hypot(dx, dz) || 1;
    const angToP = Math.atan2(dx, dz);

    if (e.type === "bandit") {
      e.atkCd -= dt;
      if (e.state === "spawn" || e.state === "stagger") { e.t -= dt; if (e.t <= 0) e.state = "chase"; }
      else if (e.state === "chase") {
        e.face = U.turnTo(e.face, angToP, 7 * dt);
        if (!p.dead) {
          if (dist <= e.T.range && e.atkCd <= 0) { e.state = "windup"; e.t = e.T.windup; S.snd.push("ewind"); }
          else {
            const fwd = dist > e.T.range * 0.8 ? e.T.spd : 0;
            const stf = dist < 9.2 ? 0.5 : 0;
            const sx = -Math.cos(angToP) * e.side, sz = Math.sin(angToP) * e.side;
            e.x += (Math.sin(angToP) * fwd + sx * e.T.spd * stf) * dt;
            e.z += (Math.cos(angToP) * fwd + sz * e.T.spd * stf) * dt;
            e.spd = fwd + e.T.spd * stf;
          }
        }
      } else if (e.state === "windup") {
        if (e.t > e.T.windup * 0.4) e.face = U.turnTo(e.face, angToP, 3.2 * dt);
        e.t -= dt;
        if (e.t <= 0) { e.state = "active"; e.t = e.T.active; e.didHit = false; S.snd.push("eswing"); }
      } else if (e.state === "active") {
        if (!e.didHit && dist <= e.T.reach + p.r && Math.abs(U.angDiff(e.face, angToP)) <= e.T.arc * 0.5) {
          const res = hurtPlayer(S, e.T.dmg, { sx: e.x, sz: e.z, cost: e.T.cost, kb: 10.5 });
          if (res !== "none") e.didHit = true;
          if (res === "parry") {
            e.state = "stagger"; e.t = e.staggerDur = 1.3; e.staggerKind = "parry";
            e.kx -= Math.sin(angToP) * 9.5; e.kz -= Math.cos(angToP) * 9.5;
          }
        }
        e.t -= dt;
        if (e.t <= 0 && e.state === "active") { e.state = "recover"; e.t = e.T.recover; e.atkCd = U.rnd(0.25, 0.7); }
      } else if (e.state === "recover") { e.t -= dt; if (e.t <= 0) e.state = "chase"; }
    } else if (e.type === "archer") {
      e.atkCd -= dt;
      if (e.state === "spawn" || e.state === "stagger") { e.t -= dt; if (e.t <= 0) e.state = "chase"; }
      else if (e.state === "chase") {
        e.face = U.turnTo(e.face, angToP, 7 * dt);
        if (!p.dead) {
          if (e.atkCd <= 0 && dist < e.T.range) { e.state = "aim"; e.t = e.T.aim; S.snd.push("aim"); }
          else {
            let mx = 0, mz = 0;
            if (dist < 10) { mx = -Math.sin(angToP); mz = -Math.cos(angToP); }
            else if (dist > 17) { mx = Math.sin(angToP); mz = Math.cos(angToP); }
            else { mx = -Math.cos(angToP) * e.side * 0.5; mz = Math.sin(angToP) * e.side * 0.5; }
            e.x += mx * e.T.spd * dt; e.z += mz * e.T.spd * dt; e.spd = e.T.spd * Math.hypot(mx, mz);
          }
        }
      } else if (e.state === "aim") {
        if (e.t > e.T.aim * 0.4) e.face = U.turnTo(e.face, angToP, 4 * dt);
        e.t -= dt;
        if (e.t <= 0) {
          fireShot(S, { kind: "bolt", team: 1, x: e.x + Math.sin(e.face) * 0.8, z: e.z + Math.cos(e.face) * 0.8, ang: e.face, spd: e.T.shotSpd, r: 0.35, life: 1.4, dmg: e.T.dmg, cost: e.T.cost, owner: e });
          S.snd.push("shot");
          e.state = "recover"; e.t = e.T.recover;
        }
      } else if (e.state === "recover") { e.t -= dt; if (e.t <= 0) { e.state = "chase"; e.atkCd = U.rnd(0.3, 0.8); } }
    } else if (e.type === "brute") {
      e.atkCd -= dt;
      if (e.state === "spawn" || e.state === "stagger") { e.t -= dt; if (e.t <= 0) e.state = "chase"; }
      else if (e.state === "chase") {
        e.face = U.turnTo(e.face, angToP, 4 * dt);
        if (!p.dead) {
          if (dist <= e.T.range && e.atkCd <= 0) { e.state = "windup"; e.t = e.T.windup; S.snd.push("ewind"); }
          else if (dist > e.T.range * 0.7) { e.x += Math.sin(angToP) * e.T.spd * dt; e.z += Math.cos(angToP) * e.T.spd * dt; e.spd = e.T.spd; }
        }
      } else if (e.state === "windup") {
        if (e.t > e.T.windup * 0.5) e.face = U.turnTo(e.face, angToP, 2.2 * dt);
        e.ax = e.x + Math.sin(e.face) * 2.0; e.az = e.z + Math.cos(e.face) * 2.0;
        e.t -= dt;
        if (e.t <= 0) {
          e.state = "active"; e.t = e.T.active; e.didHit = false;
          S.shake = Math.max(S.shake, 0.45);
          fx.ring(S, e.ax, e.az, 0.8, e.T.rad, 0.32, "#141418");
          fx.ink(S, e.ax, e.az, 16, 0, 0, 13, 0.08, 0.28);
          fx.decal(S, e.ax, e.az, e.T.rad * 0.6, 0.35);
          S.snd.push("slam");
        }
      } else if (e.state === "active") {
        if (!e.didHit && Math.hypot(p.x - e.ax, p.z - e.az) <= e.T.rad + p.r * 0.5) {
          const res = hurtPlayer(S, e.T.dmg, { sx: e.ax, sz: e.az, cost: e.T.cost, heavy: true, kb: 15 });
          if (res !== "none") e.didHit = true;
          if (res === "parry") { e.state = "stagger"; e.t = e.staggerDur = 1.6; e.staggerKind = "parry"; }
        }
        e.t -= dt;
        if (e.t <= 0 && e.state === "active") { e.state = "recover"; e.t = e.T.recover; e.atkCd = U.rnd(0.4, 0.9); }
      } else if (e.state === "recover") { e.t -= dt; if (e.t <= 0) e.state = "chase"; }
    } else if (e.type === "boss") {
      const p2 = e.phase === 2;
      if (e.phase === 1 && e.hp <= e.maxHp * 0.55 && (e.state === "chase" || e.state === "recover" || e.state === "windup")) {
        e.state = "enrage"; e.t = 1.6; e.invuln = 1.6; e.roared = false; e.pat = null; e.hidden = false;
        S.banners.push({ text: "墨煞缠身", sub: "寒鸦寨主狂怒", kind: "boss" });
        S.snd.push("roar");
        return;
      }
      if (e.state === "chase") e.poise = Math.min(e.maxPoise, e.poise + 12 * dt);
      if (e.state === "spawn") { e.t -= dt; e.face = U.turnTo(e.face, angToP, 3 * dt); if (e.t <= 0) { e.state = "chase"; e.gap = 0.5; } }
      else if (e.state === "broken") { e.t -= dt; if (e.t <= 0) { e.state = "chase"; e.poise = e.maxPoise; e.gap = 0.5; } }
      else if (e.state === "enrage") {
        e.t -= dt;
        if (!e.roared && e.t <= 1.0) {
          e.roared = true; S.shake = Math.max(S.shake, 0.85);
          fx.ring(S, e.x, e.z, 1.2, 10.0, 0.5, "#141418");
          fx.ring(S, e.x, e.z, 0.5, 6.8, 0.4, "#c82218");
          fx.ink(S, e.x, e.z, 36, 0, 0, 20, 0.14, 0.36);
          S.snd.push("boom");
          hurtPlayer(S, 8, { sx: e.x, sz: e.z, unblockable: true, kb: 20 });
        }
        if (e.t <= 0) { e.phase = 2; e.state = "chase"; e.gap = 0.4; e.poise = e.maxPoise; }
      } else if (e.state === "chase") {
        e.face = U.turnTo(e.face, angToP, 5 * dt);
        if (!p.dead) {
          e.gap -= dt;
          const sp = e.T.spd * (p2 ? 1.2 : 1.0);
          if (dist > 4.8) { e.x += Math.sin(angToP) * sp * dt; e.z += Math.cos(angToP) * sp * dt; e.spd = sp; }
          if (e.gap <= 0) {
            const cands = [];
            if (dist < 8.4) { cands.push("sweep", "sweep"); if (p2) cands.push("spin", "ring"); }
            if (dist >= 6.8) { cands.push("thrust", "wave3"); if (p2) cands.push("leap", "ring"); }
            if (dist > 13.2) cands.push("wave3", "thrust");
            const filt = cands.filter((k) => k !== e.last);
            const pick = U.pick(filt.length ? filt : cands);
            e.last = pick;
            const cfg = BOSS_PAT[pick];
            e.pat = { name: pick, ...cfg };
            e.state = "windup"; e.t = cfg.wind * (p2 ? 0.8 : 1.0);
            e.seq = 0; e.tick = 0; e.parried = false; e.tx = p.x; e.ty = p.z;
            S.snd.push("bosswind");
          }
        }
      } else if (e.state === "windup") {
        const pt = e.pat;
        if (e.t > pt.wind * pt.track) {
          if (pt.turn) e.face = U.turnTo(e.face, angToP, pt.turn * dt);
          if (pt.name === "leap") { e.tx = p.x; e.ty = p.z; }
        }
        e.t -= dt;
        if (e.t <= 0) {
          e.state = "active"; e.didHit = false; e.tick = 0; e.seq = 0;
          e.t = pt.hit;
          if (pt.name === "sweep") S.snd.push("bossswing");
          else if (pt.name === "thrust") S.snd.push("bossdash");
          else if (pt.name === "ring") {
            S.rings.push({ x: e.x, z: e.z, r: 1.2, spd: 16.0, max: 23.0, hit: false, dmg: 18 });
            S.snd.push("ring");
            e.ringsLeft = p2 ? 2 : 1; e.t = p2 ? pt.hit : 0.4;
          } else if (pt.name === "leap") {
            const ar = e.arena;
            e.tx = U.clamp(e.tx, ar.x0, ar.x1); e.ty = U.clamp(e.ty, ar.z0, ar.z1);
            e.hidden = true; e.invuln = pt.hit;
            e.leapFromX = e.x; e.leapFromZ = e.z;
            fx.ink(S, e.x, e.z, 20, 0, 0, 12, 0.12, 0.32);
            e.x = e.tx; e.z = e.ty;
            S.snd.push("leap");
          }
        }
      } else if (e.state === "active") {
        const pn = e.pat.name;
        e.t -= dt; e.tick -= dt;
        const finish = () => {
          e.state = "recover";
          e.t = e.parried ? 0.5 : BOSS_PAT[pn].rec * (p2 ? 0.85 : 1.0);
          e.recoverDur = e.t; e.recoverFrom = e.parried ? "parried" : pn;
          e.pat = null; e.hidden = false; e.parried = false;
        };
        if (e.poise <= 0 && pn !== "leap") { breakBoss(S, e); return; }
        if (pn === "sweep") {
          if (!e.didHit && dist <= 7.0 + p.r && Math.abs(U.angDiff(e.face, angToP)) <= 1.5) {
            const res = hurtPlayer(S, 20, { sx: e.x, sz: e.z, cost: 22, kb: 12.8 });
            if (res !== "none") e.didHit = true;
            if (res === "parry") { e.poise -= 45; e.parried = true; e.t = 0; }
          }
          if (e.t <= 0) finish();
        } else if (pn === "thrust") {
          e.x += Math.sin(e.face) * 56 * dt; e.z += Math.cos(e.face) * 56 * dt;
          if (!e.didHit && dist <= 1.9 + p.r) {
            const res = hurtPlayer(S, 24, { sx: e.x - Math.sin(e.face) * 1.5, sz: e.z - Math.cos(e.face) * 1.5, cost: 26, kb: 15 });
            if (res !== "none") e.didHit = true;
            if (res === "parry") { e.poise -= 45; e.parried = true; e.x -= Math.sin(e.face) * 2.0; e.z -= Math.cos(e.face) * 2.0; e.t = 0; }
          }
          if (e.t <= 0) finish();
        } else if (pn === "wave3") {
          const el = e.pat.hit - e.t;
          while (e.seq < 3 && el >= e.seq * 0.28) {
            const a = angToP + (e.seq === 1 ? -0.17 : e.seq === 2 ? 0.17 : 0);
            fireShot(S, { kind: "cres", team: 1, x: e.x + Math.sin(a) * 1.3, z: e.z + Math.cos(a) * 1.3, ang: a, spd: 21, r: 1.4, life: 1.25, dmg: 15, cost: 12, kb: 9, owner: e });
            S.snd.push("bossqi");
            e.seq++;
          }
          if (e.t <= 0) finish();
        } else if (pn === "spin") {
          e.face += 11 * dt;
          if (dist > 1.6) { e.x += Math.sin(angToP) * 8.2 * dt; e.z += Math.cos(angToP) * 8.2 * dt; }
          if (e.tick <= 0 && dist <= 5.2 + p.r) {
            const res = hurtPlayer(S, 9, { sx: e.x, sz: e.z, cost: 9, kb: 8.5 });
            e.tick = 0.30;
            if (res === "parry") e.poise -= 20;
          }
          if (e.t <= 0) finish();
        } else if (pn === "ring") {
          if (e.ringsLeft > 1 && e.t <= 0.55) {
            S.rings.push({ x: e.x, z: e.z, r: 1.2, spd: 16.0, max: 23.0, hit: false, dmg: 18 });
            S.snd.push("ring"); e.ringsLeft--;
          }
          if (e.t <= 0) finish();
        } else if (pn === "leap" && e.t <= 0) {
          e.hidden = false; S.shake = Math.max(S.shake, 0.85);
          fx.ring(S, e.x, e.z, 0.8, 6.2, 0.38, "#141418");
          fx.ink(S, e.x, e.z, 34, 0, 0, 19, 0.14, 0.36);
          fx.decal(S, e.x, e.z, 4.2, 0.52);
          S.snd.push("slam");
          if (Math.hypot(p.x - e.x, p.z - e.z) <= 6.2 + p.r) {
            hurtPlayer(S, 28, { sx: e.x, sz: e.z, unblockable: true, heavy: true, kb: 17 });
          }
          finish();
        }
      } else if (e.state === "recover") { e.t -= dt; if (e.t <= 0) { e.state = "chase"; e.gap = p2 ? U.rnd(0.3, 0.6) : U.rnd(0.6, 1.0); } }
    }

    if (!e.hidden) W.collide(e, null);
    if (e.arena) {
      e.x = U.clamp(e.x, e.arena.x0, e.arena.x1);
      e.z = U.clamp(e.z, e.arena.z0, e.arena.z1);
    }
  }

  function stepSimulation(S, dt, inp) {
    S.snd.length = 0;
    if (S.hitstop > 0) { S.hitstop -= dt; dt *= 0.08; }
    S.motionDt = dt;
    S.t += dt;
    S.shake = Math.max(0, S.shake - dt * 2.2);
    S.hurtFlash = Math.max(0, S.hurtFlash - dt * 2.2);
    S.fovBoost = U.approach(S.fovBoost, 0, dt * 24);

    // Update particles & floating combat texts
    for (let i = S.parts.length - 1; i >= 0; i--) {
      const pt = S.parts[i];
      pt.life -= dt;
      if (pt.life <= 0) { S.parts.splice(i, 1); continue; }
      if (pt.t === "ink" || pt.t === "spark" || pt.t === "dust") {
        pt.x += pt.vx * dt; pt.z += pt.vz * dt;
        if (pt.vy !== undefined) { pt.y = Math.max(0.08, pt.y + pt.vy * dt); pt.vy -= 14 * dt; }
        const d = Math.exp(-(pt.t === "ink" ? 5.5 : 3.5) * dt);
        pt.vx *= d; pt.vz *= d;
      }
    }
    for (let i = S.texts.length - 1; i >= 0; i--) {
      S.texts[i].life -= dt;
      S.texts[i].y += 1.45 * dt;
      if (S.texts[i].life <= 0) S.texts.splice(i, 1);
    }

    if (S.over) {
      S.overT -= dt;
      if (S.player.dead) S.player.deadT += dt;
      for (const e of S.enemies) if (e.dead) e.deadT += dt;
      return;
    }
    S.time += dt;

    // 1. Update Player
    const p = S.player;
    p.flash = Math.max(0, p.flash - dt);
    p.iframe = Math.max(0, p.iframe - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    p.cdQ = Math.max(0, p.cdQ - dt);
    p.cdE = Math.max(0, p.cdE - dt);
    p.cdPill = Math.max(0, p.cdPill - dt);
    p.lock = Math.max(0, p.lock - dt);
    p.parryLock = Math.max(0, p.parryLock - dt);
    p.parryFxT = Math.max(0, p.parryFxT - dt);
    p.qFxT = Math.max(0, p.qFxT - dt);
    p.pillFxT = Math.max(0, p.pillFxT - dt);
    p.blockFxT = Math.max(0, p.blockFxT - dt);
    p.dodgeBonusT = Math.max(0, p.dodgeBonusT - dt);
    p.comboT = Math.max(0, p.comboT - dt);

    if (p.dead) { p.deadT += dt; return; }

    // Validate Lock-On target
    if (S.lockedTarget && (S.lockedTarget.dead || S.lockedTarget.hidden || Math.hypot(S.lockedTarget.x - p.x, S.lockedTarget.z - p.z) > 32)) {
      S.lockedTarget = null;
    }

    p.x += p.kx * dt; p.z += p.kz * dt;
    const kd = Math.exp(-10 * dt);
    p.kx *= kd; p.kz *= kd;

    let mx = inp.mx, mz = inp.mz;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }

    // Facing orientation: Lock-on target -> or combat camera aim -> or movement vector!
    if (S.lockedTarget) {
      const targetAng = Math.atan2(S.lockedTarget.x - p.x, S.lockedTarget.z - p.z);
      p.face = U.turnTo(p.face, targetAng, 16 * dt);
    } else if (p.state === "attack" || p.guardOn || inp.aimForce) {
      p.face = U.turnTo(p.face, inp.camYaw, 18 * dt);
    } else if (ml > 0.15 && p.state === "idle") {
      p.face = U.turnTo(p.face, Math.atan2(mx, mz), 14 * dt);
    }

    if (p.state === "stagger") {
      p.t -= dt; if (p.t <= 0) p.state = "idle";
    } else if (p.state === "dodge") {
      p.t += dt;
      p.trail.push({ x: p.x, z: p.z, face: p.face, life: 0.22 });
      if (p.t >= P_CFG.dodgeDur) { p.state = "idle"; p.lock = 0.06; }
    } else if (p.state === "attack") {
      const sw = p.swing;
      p.t += dt;
      if (p.t >= sw.a0 && p.t <= sw.a1) {
        for (const e of S.enemies) {
          if (e.dead || e.invuln > 0 || e.hidden || p.hitSet.has(e)) continue;
          const dx = e.x - p.x, dz = e.z - p.z;
          const dist = Math.hypot(dx, dz);
          if (dist - e.r <= sw.range && (dist < 1.2 || Math.abs(U.angDiff(p.face, Math.atan2(dx, dz))) <= sw.arc * 0.5)) {
            p.hitSet.add(e);
            hurtEnemy(S, e, sw.dmg, { dx: dx / (dist || 1), dz: dz / (dist || 1), kb: sw.kb, stun: sw.heavy ? 0.5 : 0.28, heavy: sw.heavy, poise: sw.dmg * 0.8 });
          }
        }
      }
      if (p.t >= sw.a1) {
        if (inp.dodge && p.st > 0) startDodge(S, p, mx, mz);
        else if (inp.skillE && p.cdE <= 0 && p.st > 0) castE(S, p);
        else if (inp.skillQ && p.cdQ <= 0 && p.st > 0) { castQ(S, p); p.state = "idle"; p.lock = 0.2; p.swing = null; }
        else if (inp.guard && p.st > 0) { p.state = "idle"; p.swing = null; p.comboT = 0.4; }
        else if (inp.attack && p.st > 0 && p.t >= sw.a1 + 0.04) startAttack(S, p, true);
        else if (p.t >= sw.dur) { p.state = "idle"; p.comboT = 0.55; p.swing = null; }
      }
    } else if (p.state === "cast") {
      p.t += dt;
      if (p.t >= 0.28 && !p.castDone) { p.castDone = true; triggerBoom(S, p); }
      if (p.t >= 0.50) p.state = "idle";
    }

    if (p.state === "idle" && p.lock <= 0) {
      if (inp.dodge && p.st > 0) startDodge(S, p, mx, mz);
      else if (inp.skillE && p.cdE <= 0 && p.st > 0) castE(S, p);
      else if (inp.skillQ && p.cdQ <= 0 && p.st > 0) { castQ(S, p); p.lock = 0.2; }
      else if (inp.attack && p.st > 0) startAttack(S, p);
    }

    if (p.state === "idle") {
      const gOn = !!inp.guard && p.st > 0 && p.lock <= 0;
      if (gOn && !p.guardOn) p.guardT = 0;
      p.guardOn = gOn;
      if (p.guardOn) p.guardT += dt;
    } else if (p.state !== "dodge") {
      p.guardOn = false;
    }

    if (inp.pill && p.pills > 0 && p.cdPill <= 0 && p.state === "idle" && p.hp < p.maxHp) {
      p.pills--; p.cdPill = P_CFG.pillCd;
      p.pillFxT = 0.40;
      const heal = Math.min(P_CFG.pillHeal, p.maxHp - p.hp);
      p.hp += heal;
      fx.text(S, p.x, p.z, "+" + heal, "#2b8a60", 24);
      fx.ring(S, p.x, p.z, 0.3, 2.0, 0.52, "#2b8a60");
      S.snd.push("pill");
    }

    let vx = 0, vz = 0;
    if (p.state === "dodge") { vx = p.ddx * P_CFG.dodgeSpeed; vz = p.ddz * P_CFG.dodgeSpeed; }
    else if (p.state === "attack") {
      const sw = p.swing;
      if (p.t < sw.a1) { vx = Math.sin(p.face) * sw.lunge + mx * P_CFG.speed * 0.25; vz = Math.cos(p.face) * sw.lunge + mz * P_CFG.speed * 0.25; }
      else { vx = mx * P_CFG.speed * 0.3; vz = mz * P_CFG.speed * 0.3; }
    } else if (p.state === "idle") {
      const sp = P_CFG.speed * (p.guardOn ? 0.42 : 1.0);
      vx = mx * sp; vz = mz * sp;
    }
    const px = p.x, pz = p.z;
    p.x += vx * dt; p.z += vz * dt;
    W.collide(p, S.gates);
    const wantedSpeed = Math.hypot(vx, vz);
    const movement = wantedSpeed > 0 ? U.clamp(((p.x - px) * vx + (p.z - pz) * vz) / (dt * wantedSpeed ** 2), 0, 1) : 0;
    p.vx = vx * movement; p.vz = vz * movement;
    p.spd = Math.hypot(p.vx, p.vz);

    // Material-aware footsteps & shallow bamboo creek splash ripples!
    p.stepT -= dt;
    if (p.stepT <= 0 && (p.spd > 2.2 || p.state === "dodge")) {
      const surf = W.surfaceMaterialAt(p.x, p.z);
      if (surf === "water") {
        p.stepT = 0.18;
        S.parts.push({ t: "ripple", x: p.x, z: p.z, r0: 0.2, r1: 1.4, life: 0.62, max: 0.62 });
        S.snd.push("water");
      } else {
        p.stepT = 0.31;
        S.snd.push("step_" + surf);
      }
    }

    for (let i = p.trail.length - 1; i >= 0; i--) {
      p.trail[i].life -= dt;
      if (p.trail[i].life <= 0) p.trail.splice(i, 1);
    }
    if (p.stDelay > 0) p.stDelay -= dt;
    else if (p.st < p.maxSt) p.st = Math.min(p.maxSt, p.st + P_CFG.stRegen * (p.guardOn ? 0.3 : 1.0) * dt);

    // 2. Update Enemies & Separation
    for (const e of S.enemies) {
      const ex = e.x, ez = e.z;
      updateEnemyAI(S, e, dt);
      // Knockback and teleport use their own poses. Gait follows accepted chase displacement.
      e.vx = e.spd > 0 ? (e.x - ex) / dt : 0;
      e.vz = e.spd > 0 ? (e.z - ez) / dt : 0;
    }
    for (let i = 0; i < S.enemies.length; i++) {
      const a = S.enemies[i];
      if (a.dead || a.hidden) continue;
      for (let j = i + 1; j < S.enemies.length; j++) {
        const b = S.enemies[j];
        if (b.dead || b.hidden) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz) || 0.01, m = a.r + b.r;
        if (d < m) { const ov = (m - d) * 0.5; a.x -= (dx / d) * ov; a.z -= (dz / d) * ov; b.x += (dx / d) * ov; b.z += (dz / d) * ov; }
      }
      if (!p.dead && p.state !== "dodge") {
        const dx = a.x - p.x, dz = a.z - p.z, d = Math.hypot(dx, dz) || 0.01, m = a.r + p.r;
        if (d < m) { const ov = m - d; a.x += (dx / d) * ov * 0.7; a.z += (dz / d) * ov * 0.7; p.x -= (dx / d) * ov * 0.3; p.z -= (dz / d) * ov * 0.3; }
      }
    }

    // 3. Update Projectiles & Boss Unblockable Rings
    for (const s of S.shots) {
      if (s.dead) continue;
      s.life -= dt;
      if (s.life <= 0) { s.dead = true; continue; }
      s.x += s.vx * dt; s.z += s.vz * dt;
      if (s.x < 0 || s.x > W.w || Math.abs(s.z) > W.wallZ) { s.dead = true; continue; }
      if (s.kind !== "qi" && W.blocked(s.x, s.z, s.r)) { s.dead = true; fx.ink(S, s.x, s.z, 5, 0, 0, 6, 0.06, 0.14); S.snd.push("thunk"); continue; }
      if (s.team === 1) {
        if (!p.dead && !s.passed && Math.hypot(p.x - s.x, p.z - s.z) <= s.r + p.r) {
          const res = hurtPlayer(S, s.dmg, { sx: p.x - s.vx, sz: p.z - s.vz, cost: s.cost, unblockable: s.unblockable, kb: s.kb || 8 });
          if (res === "dodge") s.passed = true;
          else if (res === "parry" && s.kind === "bolt") {
            s.team = 0; s.dmg = 42; s.vx = -s.vx * 1.25; s.vz = -s.vz * 1.25; s.ang = Math.atan2(s.vx, s.vz); s.life = 1.2; s.reflected = true;
          } else if (res !== "none") s.dead = true;
        }
      } else {
        for (const e of S.enemies) {
          if (e.dead || e.invuln > 0 || e.hidden || s.hitSet.has(e)) continue;
          if (Math.hypot(e.x - s.x, e.z - s.z) <= s.r + e.r) {
            s.hitSet.add(e);
            const sp = Math.hypot(s.vx, s.vz) || 1;
            hurtEnemy(S, e, s.dmg, { dx: s.vx / sp, dz: s.vz / sp, kb: s.kb, stun: s.stun, heavy: s.heavy, poise: s.poise });
            if (!s.pierce) { s.dead = true; break; }
          }
        }
      }
    }
    if (S.shots.some((s) => s.dead)) S.shots = S.shots.filter((s) => !s.dead);

    for (const rg of S.rings) {
      rg.r += rg.spd * dt;
      if (!rg.hit && !p.dead && Math.abs(Math.hypot(p.x - rg.x, p.z - rg.z) - rg.r) < 0.95) {
        if (hurtPlayer(S, rg.dmg, { sx: rg.x, sz: rg.z, unblockable: true, kb: 9 }) !== "none") rg.hit = true;
      }
    }
    if (S.rings.some((r) => r.r >= r.max)) S.rings = S.rings.filter((r) => r.r < r.max);
    if (S.enemies.some((e) => e.dead && e.deadT > 2.6)) S.enemies = S.enemies.filter((e) => !(e.dead && e.deadT > 2.6));

    // 4. Area Progression, Wave Triggers, Gate Opening & Extraction Fog!
    const area = W.areaAt(p.x);
    if (area !== S.area) {
      S.area = area;
      S.banners.push({ text: area.name, sub: area.sub, kind: "area" });
      S.snd.push("banner");
    }
    for (const g of S.gates) g.anim = U.approach(g.anim, g.open ? 0 : 1, dt * 1.4);

    if (S.phase === "explore") {
      for (const wid of [1, 2, 3]) {
        const wdef = W.waves[wid];
        if (!S.cleared[wid] && p.x > wdef.trigger) {
          S.phase = "fight"; S.waveId = wid; S.waveIdx = 0; S.waveDelay = 0; S.bossT = 0;
          if (wid === 3) {
            S.gates[1].open = false;
            S.objective = "击败寒鸦寨主 · 厉青崖";
            S.banners.push({ text: "寒鸦寨主", sub: "厉青崖", kind: "boss" });
          } else {
            S.objective = wid === 1 ? "击退山道伏兵" : "击退货栈守卫";
            S.banners.push({ text: wdef.name, sub: wid === 1 ? "第一重" : "第二重", kind: "fight" });
          }
          S.snd.push("bosswind");
          break;
        }
      }
    }

    const spawnWaveBatch = (wid, batchIdx) => {
      const ar = W.arenas[wid];
      for (const [tp, ex, ez] of W.waves[wid].defs[batchIdx]) {
        const en = spawnEnemy(S, tp, ex, ez, ar);
        if (tp === "boss") S.boss = en;
      }
    };

    const clearWave = () => {
      const wid = S.waveId;
      S.cleared[wid] = true; S.phase = "explore"; S.waveId = 0;
      if (wid === 1) {
        S.gates[0].open = true; S.objective = "墨障已散 · 前往货栈";
        S.banners.push({ text: "墨障已散", sub: "前路已通", kind: "clear" }); S.snd.push("gate");
      } else if (wid === 2) {
        S.gates[1].open = true; S.objective = "墨障已散 · 踏入演武场";
        S.banners.push({ text: "墨障已散", sub: "寨主就在殿前", kind: "clear" }); S.snd.push("gate");
      } else if (wid === 3) {
        S.gates[1].open = true; S.phase = "extract"; S.exitOn = true; S.fogT = S.fogMax;
        S.objective = "搜刮宝匣 · 速入右侧撤离阵";
        S.banners.push({ text: "寨主伏诛", sub: "墨雾将至 · 速撤", kind: "clear" });
        S.containers.push({
          kind: "vault", x: W.vaultSpawn.x, z: W.vaultSpawn.z, r: 1.3, progress: 0, searched: false,
          time: W.lootTable.vault.time, loot: rollLoot("vault"), openT: 0, born: 0,
        });
        S.snd.push("gate");
      }
    };

    if (S.phase === "fight") {
      const wid = S.waveId, wdef = W.waves[wid];
      if (S.waveIdx === 0) { spawnWaveBatch(wid, 0); S.waveIdx = 1; }
      else if (wid === 3) {
        if (S.boss && S.boss.dead) { S.bossT += dt; if (S.bossT > 1.8) clearWave(); }
      } else {
        const alive = S.enemies.filter((e) => !e.dead).length;
        if (alive === 0) {
          if (S.waveIdx < wdef.defs.length) {
            S.waveDelay += dt;
            if (S.waveDelay > 0.7) { spawnWaveBatch(wid, S.waveIdx++); S.waveDelay = 0; S.snd.push("bosswind"); }
          } else clearWave();
        }
      }
    }

    p.extracting = false;
    if (S.phase === "extract") {
      S.fogT -= dt;
      if (S.fogT <= 20 && !S.fogWarn) {
        S.fogWarn = true;
        S.banners.push({ text: "墨雾将至", sub: "速入撤离阵", kind: "fight" });
        S.snd.push("bosswind");
      }
      if (S.fogT <= 0) {
        S.fogT = 0; p.hp -= 7 * dt; S.hurtFlash = Math.max(S.hurtFlash, 0.55);
        if (p.hp <= 0) killPlayer(S);
      }
      if (!p.dead && Math.hypot(p.x - W.exit.x, p.z - W.exit.z) < W.exit.r) {
        p.extracting = true;
        S.extractT += dt;
        if (S.extractT >= 3.0) { S.over = "win"; S.overT = 1.3; S.snd.push("win"); }
      } else {
        S.extractT = Math.max(0, S.extractT - dt * 2.0);
      }
    }

    // 5. Loot Container Interaction (Hold F)
    let near = null, bestD = 1e9;
    for (const c of S.containers) {
      c.born = Math.min(1, c.born + dt * 1.5);
      if (c.searched) { c.openT += dt; continue; }
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < 3.4 && d < bestD) { bestD = d; near = c; }
    }
    S.near = near;
    p.ready = !!S.lockedTarget || S.phase === "fight";
    S.searching = null;
    p.isSearching = false;
    if (near && inp.interact && p.state === "idle" && !p.dead) {
      S.searching = near;
      p.isSearching = true;
      near.progress += dt / near.time;
      if (Math.random() < dt * 10) S.snd.push("search");
      if (near.progress >= 1) {
        near.searched = true; near.progress = 1; S.stats.searched++; S.coins += near.loot.coins;
        const got = ["铜钱 +" + near.loot.coins];
        fx.text(S, near.x, near.z, "+" + near.loot.coins + " 铜钱", "#8c6818", 22);
        for (const id of near.loot.items) {
          const d = W.itemDefs[id];
          if (id === "pill") {
            if (p.pills < 3) { p.pills++; got.push(d.name + " ×1"); fx.text(S, near.x, near.z, "得 " + d.name, "#2b8a60", 22); }
            else { S.coins += 60; got.push("丹药已满，折价 60"); }
          } else {
            S.items.push(id); got.push(`${d.name}（${d.val}）`); fx.text(S, near.x, near.z, "得 " + d.name, "#b81d14", 24);
          }
        }
        S.log.push({ kind: near.kind, name: W.KIND_NAME[near.kind], got });
        fx.ring(S, near.x, near.z, 0.5, 2.6, 0.45, "#a68230");
        S.snd.push("loot");
      }
    }
    for (const c of S.containers) {
      if (c !== S.searching && !c.searched && c.progress > 0) c.progress = Math.max(0, c.progress - dt * 1.5);
    }
  }

  // --------------------------------------------------------------------------
  // Boot Application: Renderer, Lighting, Camera, Input & HUD Loop
  // --------------------------------------------------------------------------
  const REC_KEY = "moyin3d.record.v1";
  const loadRec = () => {
    try { return Object.assign({ best: 0, total: 0, runs: 0, wins: 0, deaths: 0 }, JSON.parse(localStorage.getItem(REC_KEY) || "{}")); }
    catch { return { best: 0, total: 0, runs: 0, wins: 0, deaths: 0 }; }
  };
  const saveRec = (r) => { try { localStorage.setItem(REC_KEY, JSON.stringify(r)); } catch {} };

  M.boot = function () {
    W.build();

    const cv = document.getElementById("cv");
    const fxCv = document.getElementById("fx");
    const fxCtx = fxCv.getContext("2d");

    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, powerPreference: "high-performance" });
    renderer.setClearColor(TX.C.PAPER);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(TX.C.PAPER_FOG, 0.0085);

    const camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.15, 420);

    // AAA 3-Point Atmospheric Ink-Wash Lighting Rig with Dynamic Tracking Soft Shadows!
    const hemi = new THREE.HemisphereLight(0xfaf4e4, 0x4b585c, 1.35);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff5e0, 2.35);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 110;
    const sc = 34;
    sun.shadow.camera.left = -sc; sun.shadow.camera.right = sc;
    sun.shadow.camera.top = sc; sun.shadow.camera.bottom = -sc;
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.035;
    scene.add(sun);
    scene.add(sun.target);

    const rimSun = new THREE.DirectionalLight(0xc8d8e6, 0.72);
    rimSun.position.set(-20, 18, 25);
    scene.add(rimSun);

    // Build AAA 4-Zone World, Player Rig & VFX Pool
    const world = WORLD.buildScene(scene);
    const playerRig = CH.createCharacter("player", scene);
    scene.add(playerRig.root);
    const vfx = CH.createVFXManager(scene);

    // Dynamic enemy rigs & container meshes maps
    const enemyRigs = new Map();
    let containerMeshes = [];
    let containerStateRef = null;

    // Subtle procedural xuan-paper grain overlay pattern for 2D FX canvas
    const grainCv = document.createElement("canvas");
    grainCv.width = grainCv.height = 256;
    const gctx = grainCv.getContext("2d");
    const gr = U.rng(31337);
    for (let i = 0; i < 4200; i++) {
      gctx.fillStyle = `rgba(60,46,26,${0.015 + gr() * 0.04})`;
      gctx.fillRect(gr() * 256, gr() * 256, 1.4, 1.4);
    }
    for (let i = 0; i < 120; i++) {
      const x = gr() * 256, y = gr() * 256, a = gr() * U.TAU, l = 6 + gr() * 20;
      gctx.strokeStyle = `rgba(75,58,34,${0.03 + gr() * 0.05})`;
      gctx.lineWidth = 0.7;
      gctx.beginPath(); gctx.moveTo(x, y); gctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); gctx.stroke();
    }

    // Resize handling
    let vw = 1, vh = 1, dpr = 1;
    function onResize() {
      vw = window.innerWidth; vh = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      renderer.setPixelRatio(dpr);
      renderer.setSize(vw, vh, false);
      cv.style.width = vw + "px"; cv.style.height = vh + "px";
      fxCv.width = Math.round(vw * dpr); fxCv.height = Math.round(vh * dpr);
      fxCv.style.width = vw + "px"; fxCv.style.height = vh + "px";
      camera.aspect = vw / vh;
      camera.updateProjectionMatrix();
    }
    onResize();
    window.addEventListener("resize", onResize);

    // DOM Cache
    const el = {};
    for (const id of [
      "hud", "hpFill", "hpTxt", "stFill", "stTxt", "skQ", "skE", "skR", "pillN", "obj", "mark",
      "coins", "items", "boss", "bossName", "bossFill", "poiseFill", "prompt", "banner", "bnMain",
      "bnSub", "fog", "title", "pause", "result", "resTitle", "resSub", "resStats", "resLoot",
      "record", "strip", "camTag", "lockBadge",
    ]) el[id] = document.getElementById(id);

    const rec = loadRec();
    el.record.textContent = rec.runs ? `累计带出 ${rec.total} · 单次最高 ${rec.best} · 入寨 ${rec.runs} 次（全身而退 ${rec.wins}）` : "";

    function showScreen(name) {
      el.title.classList.toggle("hidden", name !== "title");
      el.pause.classList.toggle("hidden", name !== "pause");
      el.result.classList.toggle("hidden", name !== "result");
      el.hud.classList.toggle("hidden", name === "title");
    }
    showScreen("title");

    // Game & Camera State
    let S = null;
    let mode = "title";
    let camMode = "tps"; // 'tps' (3D third-person over-the-shoulder) | 'high' (elevated cinematic action)
    let camYaw = Math.PI * 0.5; // Looking East (+X) along bamboo trail!
    let camPitch = 0.28;
    const camPos = new THREE.Vector3();
    const camLook = new THREE.Vector3();
    const tmpV = new THREE.Vector3();

    const keys = {};
    let mouseDownL = false, mouseDownR = false, dragging = false;
    const oneShot = { dodge: false, skillQ: false, skillE: false, pill: false };
    let bannerCD = 0;

    function toggleLockOn() {
      if (!S || mode !== "play") return;
      if (S.lockedTarget) { S.lockedTarget = null; return; }
      const p = S.player;
      let best = null, bestD = 26;
      for (const e of S.enemies) {
        if (e.dead || e.hidden) continue;
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d < bestD) { bestD = d; best = e; }
      }
      S.lockedTarget = best;
    }

    function safePointerLock() {
      if (!cv.requestPointerLock) return;
      try {
        const res = cv.requestPointerLock();
        if (res && typeof res.catch === "function") res.catch(() => {});
      } catch {}
    }

    function snapCameraToPlayer() {
      if (!S) return;
      const p = S.player;
      const py = W.terrainY(p.x, p.z);
      const dist = S.waveId === 3 ? 8.6 : 6.8;
      camPos.set(
        U.clamp(p.x - Math.sin(camYaw) * Math.cos(camPitch) * dist, 1.2, W.w - 1.2),
        Math.max(py + 1.5, py + 2.0 + Math.sin(camPitch) * dist),
        U.clamp(p.z - Math.cos(camYaw) * Math.cos(camPitch) * dist, -W.wallZ - 1.5, W.wallZ + 1.5)
      );
      camLook.set(p.x + Math.sin(camYaw) * 3.0, py + 1.65, p.z + Math.cos(camYaw) * 3.0);
    }

    function startGame() {
      A.init(); A.resume();
      for (const rig of enemyRigs.values()) rig.dispose();
      enemyRigs.clear();
      vfx.reset();
      S = newState();
      playerRig.trail?.clear();
      playerRig.groundOffset = undefined;
      camYaw = Math.PI * 0.5;
      camPitch = 0.28;
      snapCameraToPlayer();
      mode = "play";
      bannerCD = 0;
      for (const k in keys) keys[k] = false;
      mouseDownL = mouseDownR = false;
      showScreen("hud");
      safePointerLock();
    }

    function setPaused(p) {
      if (p && mode === "play") {
        mode = "pause"; showScreen("pause");
        if (document.pointerLockElement) document.exitPointerLock();
      } else if (!p && mode === "pause") {
        mode = "play"; showScreen("hud");
        safePointerLock();
      }
    }

    function showResult() {
      if (document.pointerLockElement) document.exitPointerLock();
      const win = S.over === "win";
      const val = bagValue(S);
      const r = loadRec();
      r.runs++;
      if (win) { r.wins++; r.total += val; r.best = Math.max(r.best, val); }
      else r.deaths++;
      saveRec(r);
      el.resTitle.textContent = win ? "全身而退" : "身死道消";
      el.resTitle.className = win ? "win" : "dead";
      el.resSub.textContent = win ? `带出价值 ${val} 铜钱` : `行囊尽失（${val} 铜钱）`;
      const mins = Math.floor(S.time / 60), secs = String(Math.floor(S.time % 60)).padStart(2, "0");
      el.resStats.innerHTML = [
        ["用时", `${mins}分${secs}秒`], ["击杀", S.stats.kills], ["弹反", S.stats.parries],
        ["完美闪避", S.stats.perfect], ["搜刮", S.stats.searched + " 处"], ["受伤", Math.round(S.stats.dmgTaken)],
      ].map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("");
      el.resLoot.innerHTML = S.log.length
        ? S.log.map((l) => `<div class="lg"><span>${l.name}</span><em>${l.got.join("、")}</em></div>`).join("")
        : '<div class="lg"><em>行囊空空</em></div>';
      showScreen("result");
    }

    // Input Listeners
    window.addEventListener("keydown", (ev) => {
      if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(ev.code)) ev.preventDefault();
      if (!ev.repeat) {
        keys[ev.code] = true;
        if (mode === "play") {
          if (ev.code === "Space") oneShot.dodge = true;
          else if (ev.code === "KeyQ") oneShot.skillQ = true;
          else if (ev.code === "KeyE") oneShot.skillE = true;
          else if (ev.code === "KeyR") oneShot.pill = true;
          else if (ev.code === "Tab" || ev.code === "KeyV") toggleLockOn();
          else if (ev.code === "KeyC") {
            camMode = camMode === "tps" ? "high" : "tps";
            el.camTag.textContent = camMode === "tps" ? "越肩3D视角 (C切换)" : "高空水墨视角 (C切换)";
          } else if (ev.shiftKey && ev.code === "Digit1") {
            S.player.x = 12; S.player.z = 2; camYaw = Math.PI * 0.45; camPitch = 0.24; snapCameraToPlayer();
          } else if (ev.shiftKey && ev.code === "Digit2") {
            S.player.x = 52; S.player.z = 0; camYaw = Math.PI * 0.5; camPitch = 0.25; snapCameraToPlayer();
          } else if (ev.shiftKey && ev.code === "Digit3") {
            S.enemies.length = 0; S.cleared[1] = true; S.gates[0].open = true; S.gates[0].anim = 0; S.phase = "explore"; S.waveId = 0;
            S.player.x = 92; S.player.z = 0; camYaw = Math.PI * 0.5; camPitch = 0.30; snapCameraToPlayer();
          } else if (ev.shiftKey && ev.code === "Digit4") {
            S.enemies.length = 0; S.cleared[1] = true; S.cleared[2] = true;
            S.gates[0].open = true; S.gates[0].anim = 0; S.gates[1].open = true; S.gates[1].anim = 0;
            S.phase = "explore"; S.waveId = 0;
            S.player.x = 139.2; S.player.z = 11.2; S.player.face = Math.PI;
            camYaw = Math.PI; camPitch = 0.22; snapCameraToPlayer();
          } else if (ev.shiftKey && ev.code === "Digit5") {
            S.player.hp = S.player.maxHp = 9999;
          }
        }
        if (ev.code === "Escape" || ev.code === "KeyP") {
          if (mode === "play") setPaused(true);
          else if (mode === "pause") setPaused(false);
        } else if (ev.code === "KeyM") {
          A.setMuted(!A.muted);
        } else if (ev.code === "Enter" && (mode === "title" || mode === "over")) {
          startGame();
        }
      }
    });
    window.addEventListener("keyup", (ev) => { keys[ev.code] = false; });
    window.addEventListener("mousemove", (ev) => {
      if (mode !== "play") return;
      if (document.pointerLockElement === cv || dragging) {
        camYaw -= ev.movementX * 0.0028;
        camPitch = U.clamp(camPitch + ev.movementY * 0.0022, -0.15, 0.85);
      }
    });
    cv.addEventListener("mousedown", (ev) => {
      A.resume();
      if (mode !== "play") return;
      if (ev.button === 1) { ev.preventDefault(); toggleLockOn(); return; }
      if (!document.pointerLockElement) safePointerLock();
      if (ev.button === 0) mouseDownL = true;
      else if (ev.button === 2) mouseDownR = true;
    });
    window.addEventListener("mouseup", (ev) => {
      if (ev.button === 0) mouseDownL = false;
      else if (ev.button === 2) mouseDownR = false;
      dragging = false;
    });
    window.addEventListener("contextmenu", (ev) => ev.preventDefault());
    window.addEventListener("blur", () => { for (const k in keys) keys[k] = false; mouseDownL = mouseDownR = false; });

    document.getElementById("btnStart").addEventListener("click", startGame);
    document.getElementById("btnResume").addEventListener("click", () => setPaused(false));
    document.getElementById("btnRestart").addEventListener("click", startGame);
    document.getElementById("btnAgain").addEventListener("click", startGame);

    function syncContainers() {
      if (!S) {
        for (const cm of containerMeshes) cm.root.visible = false;
        return;
      }
      if (containerStateRef !== S || containerMeshes.length !== S.containers.length) {
        containerStateRef = S;
        for (const cm of containerMeshes) scene.remove(cm.root);
        containerMeshes = S.containers.map((c) => {
          const obj = WORLD.makeContainer(c.kind, WORLD.mats);
          obj.root.position.set(c.x, W.terrainY(c.x, c.z), c.z);
          scene.add(obj.root);
          return obj;
        });
      }
      for (let i = 0; i < S.containers.length; i++) {
        const c = S.containers[i], m = containerMeshes[i];
        m.root.visible = c.born > 0.01;
        m.root.scale.setScalar(0.5 + 0.5 * c.born);
        if (c.kind === "jar" && m.lid) {
          m.lid.position.lerpVectors(m.lidHome, m.lidOpen, c.searched ? 1 : 0);
        } else if ((c.kind === "chest" || c.kind === "vault") && m.lid) {
          m.lid.rotation.x = c.searched ? -1.15 : 0;
        } else if (c.kind === "shelf") {
          for (let j = 3; j < m.extras.length; j++) m.extras[j].visible = !c.searched;
        }
        m.pulse.visible = !c.searched;
        if (!c.searched) {
          const u = (S.time * 0.8 + c.x * 0.1) % 1;
          m.pulse.scale.setScalar(0.85 + u * 0.55);
          m.pulse.material.opacity = 0.65 * (1 - u);
          m.prog.visible = c.progress > 0;
          if (c.progress > 0) m.prog.scale.setScalar(0.8 + c.progress * 0.35);
        } else {
          m.prog.visible = false;
        }
      }
    }

    function syncHUD(dt) {
      const p = S.player;
      el.hpFill.style.width = `${(Math.max(0, p.hp) / p.maxHp) * 100}%`;
      el.hpTxt.textContent = Math.max(0, Math.ceil(p.hp));
      el.hpFill.classList.toggle("low", p.hp <= 30);
      el.stFill.style.width = `${(p.st / p.maxSt) * 100}%`;
      el.stTxt.textContent = Math.round(p.st);
      el.stFill.classList.toggle("low", p.st < 22);
      el.skQ.style.setProperty("--cd", (p.cdQ / P_CFG.q.cd).toFixed(3));
      el.skQ.classList.toggle("ready", p.cdQ <= 0);
      el.skE.style.setProperty("--cd", (p.cdE / P_CFG.e.cd).toFixed(3));
      el.skE.classList.toggle("ready", p.cdE <= 0);
      el.pillN.textContent = p.pills;
      el.skR.classList.toggle("empty", p.pills === 0);
      el.coins.textContent = `铜钱 ${S.coins}`;
      const counts = {};
      for (const id of S.items) counts[id] = (counts[id] || 0) + 1;
      el.items.innerHTML = Object.keys(counts).map((id) => `<span class="it"><b>${W.itemDefs[id].ch}</b>${W.itemDefs[id].name}×${counts[id]}</span>`).join("");
      el.obj.textContent = S.objective;
      el.mark.style.left = `${U.clamp((p.x / W.w) * 100, 0, 100).toFixed(1)}%`;
      el.strip.querySelectorAll(".seg").forEach((s, i) => s.classList.toggle("on", i === S.area.id));

      const b = S.boss, bOn = !!(b && !b.dead && S.waveId === 3);
      el.boss.classList.toggle("hidden", !bOn);
      if (bOn) {
        el.bossName.textContent = b.name;
        el.bossFill.style.width = `${(b.hp / b.maxHp) * 100}%`;
        el.poiseFill.style.width = `${(Math.max(0, b.poise) / b.maxPoise) * 100}%`;
        el.boss.classList.toggle("broken", b.state === "broken");
        el.boss.classList.toggle("p2", b.phase === 2);
      }

      let pr = "";
      if (!S.over) {
        if (S.near && !S.near.searched) pr = `按住 <kbd>F</kbd> 搜刮 ${W.KIND_NAME[S.near.kind]}`;
        else if (S.exitOn && Math.hypot(p.x - W.exit.x, p.z - W.exit.z) < W.exit.r) pr = `撤离中 · 稳住身形 ${Math.max(0, 3 - S.extractT).toFixed(1)} 秒`;
        else if (S.searching) pr = "搜刮中…";
        else if (S.phase === "extract" && S.fogT < 25) pr = "墨雾将至 · 速入右侧撤离阵";
      }
      el.prompt.innerHTML = pr;
      el.prompt.classList.toggle("hidden", !pr);

      const fogOn = S.fogT >= 0 && !S.over;
      el.fog.classList.toggle("hidden", !fogOn);
      if (fogOn) {
        el.fog.textContent = `墨雾 ${Math.ceil(S.fogT)} 秒`;
        el.fog.classList.toggle("warn", S.fogT <= 20);
      }

      el.lockBadge.classList.toggle("hidden", !S.lockedTarget);
      if (S.lockedTarget) el.lockBadge.textContent = `锁定：${S.lockedTarget.T.name}`;

      bannerCD -= dt;
      if (bannerCD <= 0 && S.banners.length) {
        const bn = S.banners.shift();
        el.bnMain.textContent = bn.text;
        el.bnSub.textContent = bn.sub || "";
        el.banner.className = "show " + bn.kind;
        void el.banner.offsetWidth;
        el.banner.classList.add("go");
        bannerCD = 2.1;
      }
    }

    function drawOverlay2D(time) {
      fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fxCtx.clearRect(0, 0, vw, vh);

      // Subtle Xuan-paper texture & warm ink-scroll vignette
      fxCtx.fillStyle = fxCtx.createPattern(grainCv, "repeat");
      fxCtx.fillRect(0, 0, vw, vh);
      const vg = fxCtx.createRadialGradient(vw * 0.5, vh * 0.5, Math.min(vw, vh) * 0.38, vw * 0.5, vh * 0.5, Math.max(vw, vh) * 0.78);
      vg.addColorStop(0, "rgba(38,30,20,0)");
      vg.addColorStop(1, "rgba(34,26,18,0.34)");
      fxCtx.fillStyle = vg;
      fxCtx.fillRect(0, 0, vw, vh);

      if (!S) return;

      // Floating 3D-projected ink damage numbers & combat callouts
      fxCtx.textAlign = "center";
      fxCtx.textBaseline = "middle";
      fxCtx.lineJoin = "round";
      for (const tx of S.texts) {
        tmpV.set(tx.x, tx.y, tx.z).project(camera);
        if (tmpV.z > 1) continue;
        const sx = (tmpV.x * 0.5 + 0.5) * vw;
        const sy = (-tmpV.y * 0.5 + 0.5) * vh;
        fxCtx.globalAlpha = Math.min(1, (tx.life / tx.max) * 2.1);
        fxCtx.font = `bold ${tx.size}px ${TX.FONT}`;
        fxCtx.lineWidth = 4;
        fxCtx.strokeStyle = "rgba(236,228,208,0.92)";
        fxCtx.strokeText(tx.str, sx, sy);
        fxCtx.fillStyle = tx.c;
        fxCtx.fillText(tx.str, sx, sy);
      }
      fxCtx.globalAlpha = 1;

      // Crimson Target Lock-On Diamond Reticle
      if (S.lockedTarget && !S.lockedTarget.dead && !S.lockedTarget.hidden) {
        const lt = S.lockedTarget;
        tmpV.set(lt.x, W.terrainY(lt.x, lt.z) + (lt.type === "boss" ? 1.8 : 1.25), lt.z).project(camera);
        if (tmpV.z < 1) {
          const sx = (tmpV.x * 0.5 + 0.5) * vw;
          const sy = (-tmpV.y * 0.5 + 0.5) * vh;
          fxCtx.save();
          fxCtx.translate(sx, sy);
          fxCtx.rotate(Math.PI * 0.25 + Math.sin(time * 4) * 0.08);
          fxCtx.strokeStyle = "#e32b1e";
          fxCtx.lineWidth = 2.6;
          fxCtx.strokeRect(-11, -11, 22, 22);
          fxCtx.fillStyle = "#f2e8d4";
          fxCtx.fillRect(-3, -3, 6, 6);
          fxCtx.restore();
        }
      }

      // Hurt / Low-HP Crimson Vignette
      const p = S.player;
      let redA = S.hurtFlash * 0.52;
      if (p.hp < 30 && !p.dead) redA = Math.max(redA, 0.18 + 0.10 * Math.sin(time * 5.2));
      if (p.dead) redA = Math.max(redA, 0.56);
      if (redA > 0.01) {
        const rg = fxCtx.createRadialGradient(vw * 0.5, vh * 0.5, Math.min(vw, vh) * 0.28, vw * 0.5, vh * 0.5, Math.max(vw, vh) * 0.72);
        rg.addColorStop(0, "rgba(130,18,12,0)");
        rg.addColorStop(1, `rgba(130,18,12,${Math.min(0.8, redA)})`);
        fxCtx.fillStyle = rg;
        fxCtx.fillRect(0, 0, vw, vh);
      }

      // Extracting Ink-Fog Encroachment
      if (S.fogT >= 0) {
        const m = 1 - S.fogT / S.fogMax;
        fxCtx.fillStyle = `rgba(14,14,18,${0.08 + 0.45 * m})`;
        fxCtx.fillRect(0, 0, vw, vh);
      }
    }

    // Main Render & Simulation Loop
    let lastNow = performance.now();
    let manualClock = false;
    function tick(now, render = true, fixedDt) {
      const dt = fixedDt ?? Math.min(0.033, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      const time = now * 0.001;

      if (mode === "title") {
        // Cinematic AAA Title Screen Showcase: Unobstructed Hero 3/4 portrait framed on open right half of screen!
        const hx = 14.1, hz = 3.5, hy = W.terrainY(hx, hz);
        playerRig.root.visible = true;
        playerRig.root.position.set(hx, hy, hz);
        playerRig.root.rotation.y = -0.28;
        playerRig.setOpacity(1); playerRig.setFlash(0x000000, 0);
        CH.animatePlayer(playerRig, { spd: 0, vx: 0, vz: 0, face: -0.28, state: "idle", dead: false, guardOn: false, t: 0 }, time, dt);

        // Camera offset leftward so hero stands clearly on right half (~70% screen X), completely clear of left title panel!
        const orb = Math.sin(time * 0.25) * 0.32;
        camera.position.set(11.6 + orb, hy + 1.55 + Math.cos(time * 0.2) * 0.10, 7.4);
        camera.lookAt(12.6, hy + 1.08, 2.2);
        sun.position.set(32, 42, 24);
        sun.target.position.set(14, 1, 3);
        sun.target.updateMatrixWorld();

        syncContainers();
        world.updateAmbient(time, dt, null);
        if (render) { renderer.render(scene, camera); drawOverlay2D(time); }
      } else {
        if (mode === "play") {
          // Camera-relative WASD vector
          const fwdIn = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
          const rightIn = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
          const fx = Math.sin(camYaw), fz = Math.cos(camYaw);
          const rx = -Math.cos(camYaw), rz = Math.sin(camYaw);

          const inp = {
            mx: fx * fwdIn + rx * rightIn,
            mz: fz * fwdIn + rz * rightIn,
            camYaw,
            aimForce: mouseDownL || mouseDownR,
            attack: mouseDownL,
            guard: mouseDownR,
            interact: !!keys.KeyF,
            dodge: oneShot.dodge,
            skillQ: oneShot.skillQ,
            skillE: oneShot.skillE,
            pill: oneShot.pill,
          };
          oneShot.dodge = oneShot.skillQ = oneShot.skillE = oneShot.pill = false;

          stepSimulation(S, dt, inp);
          for (const snd of S.snd) A.play(snd);
          A.music(dt, S.phase === "fight" ? (S.waveId === 3 ? "boss" : "fight") : S.phase === "extract" ? "fight" : "calm");
          syncHUD(dt);
          if (S.over && S.overT <= 0) { mode = "over"; showResult(); }
        }

        // Sync Player 3D Rig
        const p = S.player;
        const motionDt = mode === "play" ? S.motionDt : 0;
        const motionTime = S.t;
        const py = W.terrainY(p.x, p.z);
        playerRig.root.position.set(p.x, py, p.z);
        playerRig.root.rotation.y = p.face;
        playerRig.setOpacity(p.dead ? Math.max(0, 1 - p.deadT / 1.4) : p.iframe > 0 ? 0.52 : 1.0);
        playerRig.setFlash(0xb81f16, p.flash > 0 ? Math.min(0.40, p.flash * 2.0) : 0);
        CH.animatePlayer(playerRig, p, motionTime, motionDt);

        // Sync Enemy 3D Rigs
        const seen = new Set();
        for (const e of S.enemies) {
          seen.add(e);
          let rig = enemyRigs.get(e);
          if (!rig) {
            rig = CH.createCharacter(e.type, scene);
            scene.add(rig.root);
            enemyRigs.set(e, rig);
          }
          let x = e.x, z = e.z, air = 0, leapOpacity = e.hidden ? 0 : 1;
          if (e.hidden && e.pat?.name === "leap") {
            const elapsed = e.pat.hit - e.t;
            if (elapsed < 0.13) {
              x = e.leapFromX; z = e.leapFromZ;
              const u = U.clamp(elapsed / 0.13, 0, 1);
              air = 3.0 * u; leapOpacity = 1 - u;
            } else if (e.t < 0.16) {
              const u = U.clamp(e.t / 0.16, 0, 1);
              air = 3.8 * u; leapOpacity = 1 - u;
            }
          }
          rig.root.visible = leapOpacity > 0 && !(e.dead && e.deadT > 1.8);
          rig.root.position.set(x, W.terrainY(x, z), z);
          rig.root.rotation.y = e.face;
          const spFrac = e.state === "spawn" ? U.clamp(1 - e.t / (e.type === "boss" ? 1.6 : 0.9), 0, 1) : 1;
          rig.rigRoot.scale.setScalar(rig.scale * (0.45 + 0.55 * spFrac));
          rig.setOpacity(e.dead ? Math.max(0, 1 - e.deadT / (e.type === "boss" ? 1.68 : 1.15)) : spFrac * leapOpacity);
          if (e.flash > 0) rig.setFlash(0xffffff, Math.min(1.8, e.flash * 9));
          else if (e.type === "boss" && e.phase === 2) rig.setFlash(0xb81a12, 0.35 + 0.2 * Math.sin(time * 7));
          else rig.setFlash(0x000000, 0);
          CH.animateEnemy(rig, e, motionTime, motionDt, air);
        }
        for (const [e, rig] of enemyRigs) {
          if (!seen.has(e)) { rig.dispose(); enemyRigs.delete(e); }
        }

        // Smooth 3D Third-Person Action Camera (or Elevated Cinematic Mode) + Lock-On Tracking!
        if (S.lockedTarget && !S.lockedTarget.dead && !S.lockedTarget.hidden && camMode === "tps") {
          const desiredYaw = Math.atan2(S.lockedTarget.x - p.x, S.lockedTarget.z - p.z);
          camYaw = U.turnTo(camYaw, desiredYaw, 6.5 * dt);
        }

        const targetFov = (camMode === "tps" ? 56 : 44) + S.fovBoost;
        camera.fov = U.lerp(camera.fov, targetFov, 1 - Math.exp(-10 * dt));
        camera.updateProjectionMatrix();

        const shx = S.shake ? (Math.random() - 0.5) * S.shake : 0;
        const shy = S.shake ? (Math.random() - 0.5) * S.shake : 0;

        if (camMode === "tps") {
          const dist = S.waveId === 3 ? 7.6 : 5.5;
          const cx = p.x - Math.sin(camYaw) * Math.cos(camPitch) * dist;
          const cz = p.z - Math.cos(camYaw) * Math.cos(camPitch) * dist;
          const clampedX = U.clamp(cx, 1.2, W.w - 1.2);
          const clampedZ = U.clamp(cz, -W.wallZ - 1.5, W.wallZ + 1.5);
          const minY = W.terrainY(clampedX, clampedZ) + 0.85;
          const cy = Math.max(minY, py + 1.85 + Math.sin(camPitch) * dist);
          camPos.lerp(tmpV.set(clampedX + shx, cy + shy, clampedZ), 1 - Math.exp(-12 * dt));
          const lookY = S.lockedTarget ? (py + 1.55 + W.terrainY(S.lockedTarget.x, S.lockedTarget.z) + 1.35) * 0.5 : py + 1.48;
          const lookX = S.lockedTarget ? U.lerp(p.x, S.lockedTarget.x, 0.35) : p.x + Math.sin(camYaw) * 2.8;
          const lookZ = S.lockedTarget ? U.lerp(p.z, S.lockedTarget.z, 0.35) : p.z + Math.cos(camYaw) * 2.8;
          camLook.lerp(tmpV.set(lookX, lookY, lookZ), 1 - Math.exp(-14 * dt));
        } else {
          // Elevated Classic Ink-Wash Action Camera
          camPos.lerp(tmpV.set(p.x - 10.5 + shx, py + 16.5 + shy, p.z + 15.5), 1 - Math.exp(-8 * dt));
          camLook.lerp(tmpV.set(p.x + 2.0, py + 0.8, p.z - 0.5), 1 - Math.exp(-10 * dt));
        }
        camera.position.copy(camPos);
        camera.lookAt(camLook);

        // Shadow Frustum Dynamically Tracks Player across all 160m for Razor-Sharp Shadows!
        sun.position.set(p.x + 18, py + 38, p.z + 18);
        sun.target.position.set(p.x, py, p.z);
        sun.target.updateMatrixWorld();

        syncContainers();
        vfx.sync(S, time);
        world.updateAmbient(time, dt, S);
        if (render) { renderer.render(scene, camera); drawOverlay2D(time); }
      }
    }

    function frame(now) {
      if (!manualClock) tick(now);
      requestAnimationFrame(frame);
    }

    window.advanceTime = (ms) => {
      manualClock = true;
      const steps = Math.max(1, Math.round(ms / (1000 / 60)));
      for (let i = 0; i < steps; i++) tick(lastNow + 1000 / 60, i === steps - 1, 1 / 60);
    };

    window.render_game_to_text = () => {
      if (mode === "title") return JSON.stringify({ mode });
      const p = S.player;
      const round = (n) => Math.round(n * 100) / 100;
      return JSON.stringify({
        mode, axes: "x toward the stronghold, z across the path, y up",
        area: S.area.name, phase: S.phase, time: round(S.time),
        player: {
          x: round(p.x), z: round(p.z), speed: round(p.spd), hp: p.hp, stamina: round(p.st),
          state: p.state, combo: p.state === "attack" ? p.combo + 1 : null,
          guard: p.guardOn, parry: p.parryFxT > 0, block: p.blockFxT > 0,
          swordWave: p.qFxT > 0, pill: p.pillFxT > 0, searching: p.isSearching, extracting: p.extracting,
          cooldownQ: round(p.cdQ), cooldownE: round(p.cdE), deathTime: round(p.deadT),
          target: S.lockedTarget?.type ?? null, coins: S.coins,
        },
        enemies: S.enemies.map(e => ({
          type: e.type, state: e.state, attack: e.pat?.name ?? (e.state === "recover" ? e.recoverFrom : null),
          x: round(e.x), z: round(e.z), hp: e.hp, hidden: !!e.hidden,
        })),
      });
    };

    // Debug/QA handle on window
    window.__moyin3d = {
      get S() { return S; },
      get mode() { return mode; },
      start: startGame,
      tp(x, z) { if (S) { S.player.x = x; S.player.z = z; } },
      setCam(yaw, pitch, m) { camYaw = yaw; camPitch = pitch; if (m) camMode = m; },
      god() { if (S) S.player.hp = S.player.maxHp = 9999; },
      killAll() { if (S) for (const e of S.enemies) if (!e.dead) hurtEnemy(S, e, 99999, { heavy: true }); },
    };

    requestAnimationFrame(frame);
  };

  window.addEventListener("DOMContentLoaded", M.boot);
})();
