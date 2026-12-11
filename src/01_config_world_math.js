/* ============================================================================
 * 《墨隐 · 寒鸦寨 3D》 - 模块 01: 数学工具、3D 地形高度场与全关卡配置
 * 完整继承原版 墨隐.html 的 4 区域、波次、搜刮、战斗数值并升级为真 3D 立体尺度
 * 1 米 = 25 原版逻辑单位 -> 全图 160m × 52m，海拔 0m -> +9.4m
 * ============================================================================ */
(function () {
  const M = (globalThis.MOYIN = globalThis.MOYIN || {});
  const TAU = Math.PI * 2;

  const U = (M.U = {
    TAU,
    clamp: (v, a, b) => (v < a ? a : v > b ? b : v),
    lerp: (a, b, t) => a + (b - a) * t,
    smoothstep(e0, e1, x) {
      const t = Math.max(0, Math.min(1, (x - e0) / Math.max(1e-6, e1 - e0)));
      return t * t * (3 - 2 * t);
    },
    approach: (v, target, step) =>
      v < target ? Math.min(target, v + step) : Math.max(target, v - step),
    rnd: (a, b) => a + Math.random() * (b - a),
    chance: (p) => Math.random() < p,
    pick: (arr) => arr[(Math.random() * arr.length) | 0],
    angDiff(a, b) {
      let d = (b - a) % TAU;
      if (d > Math.PI) d -= TAU;
      if (d < -Math.PI) d += TAU;
      return d;
    },
    turnTo(a, b, maxStep) {
      const d = U.angDiff(a, b);
      return Math.abs(d) <= maxStep ? b : a + Math.sign(d) * maxStep;
    },
    rng(seed) {
      let s = seed | 0;
      return () => {
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    },
    ease: {
      out: (t) => 1 - (1 - t) * (1 - t),
      outCubic: (t) => 1 - Math.pow(1 - t, 3),
      inOut: (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2),
    },
  });

  // Coordinate conversion helper from original 4000x1300 to 3D meters (X: 0..160, Z: -26..+26)
  const S = 1 / 25;
  const ox = (x) => x * S;
  const oz = (y) => (y - 650) * S;

  const W = (M.W = {
    S,
    w: 160,       // X: 0 .. 160m
    halfZ: 26,    // Z: -26 (North / Hall) .. +26 (South)
    wallZ: 21.2,  // Playable Z limit (-21.2 .. +21.2)
    hallZ: -15.5, // North Main Hall terrace starts here

    areas: [
      { id: 0, name: "竹林", sub: "寒鸦寨 · 外围", x0: 0, x1: 40 },
      { id: 1, name: "山道", sub: "第一重 · 乱石坡", x0: 40, x1: 80 },
      { id: 2, name: "货栈", sub: "第二重 · 囤货处", x0: 80, x1: 118 },
      { id: 3, name: "殿前", sub: "演武场 · 寒鸦正殿", x0: 118, x1: 160 },
    ],

    gates: [
      { x: 80, open: false, id: 1, style: "pillars" },
      { x: 118, open: false, id: 2, style: "archway" },
    ],

    arenas: {
      1: { x0: 42.4, x1: 77.6, z0: -19.4, z1: 19.4 },
      2: { x0: 82.4, x1: 115.6, z0: -19.4, z1: 19.4 },
      3: { x0: 120.4, x1: 157.6, z0: -14.2, z1: 19.4 },
    },

    start: { x: 7.5, z: 0.0 },
    bossSpawn: { x: 141.0, z: -2.0 },
    vaultSpawn: { x: 139.5, z: -11.6 },
    exit: { x: 152.2, z: 2.2, r: 3.8 },

    waves: {
      1: {
        trigger: 45.5,
        name: "山道伏兵",
        defs: [
          [["bandit", 60.0, -5.2], ["bandit", 62.4, 6.0]],
          [["bandit", 71.5, -6.0], ["bandit", 71.5, 6.8], ["archer", 75.2, 0.2]],
        ],
      },
      2: {
        trigger: 86.4,
        name: "货栈守卫",
        defs: [
          [["bandit", 96.0, -7.2], ["bandit", 98.8, 8.4], ["archer", 108.0, 2.0]],
          [["brute", 111.5, 4.2], ["archer", 106.0, -9.2], ["archer", 107.2, 14.5], ["bandit", 93.2, 2.0]],
        ],
      },
      3: {
        trigger: 126.4,
        name: "寒鸦寨主",
        defs: [[["boss", 141.0, -2.0]]],
      },
    },

    containerDefs: [
      { kind: "jar",   x: ox(230),  z: oz(300) },
      { kind: "chest", x: ox(780),  z: oz(960) },
      { kind: "jar",   x: ox(1130), z: oz(1060) },
      { kind: "chest", x: ox(2240), z: oz(1020) },
      { kind: "chest", x: ox(2840), z: oz(1070) },
      { kind: "shelf", x: ox(2560), z: oz(220) },
      { kind: "shelf", x: ox(3070), z: oz(1090) },
      { kind: "jar",   x: ox(3900), z: oz(350) },
    ],

    lootTable: {
      jar:   { coins: [20, 60],   items: [["pill", 0.3], ["jade", 0.12]], time: 1.1 },
      chest: { coins: [60, 150],  items: [["pill", 0.55], ["ink1", 0.2], ["jade", 0.25]], time: 1.4 },
      shelf: { coins: [30, 80],   items: [["ink1", 0.5], ["ink2", 0.35], ["book", 0.3]], time: 1.6 },
      vault: { coins: [300, 420], items: [["ink3", 1.0], ["pill", 1.0]], time: 2.0 },
    },

    itemDefs: {
      pill: { name: "回气丹",      val: 0,   ch: "丹" },
      jade: { name: "青玉佩",      val: 180, ch: "玉" },
      book: { name: "旧刀谱",      val: 120, ch: "谱" },
      ink1: { name: "墨宝·残帖",   val: 150, ch: "帖" },
      ink2: { name: "墨宝·山水图", val: 260, ch: "画" },
      ink3: { name: "墨宝·寒鸦图", val: 520, ch: "鸦" },
    },

    KIND_NAME: { jar: "陶罐", chest: "木箱", shelf: "书架", vault: "宝匣" },

    streamX(z) {
      return 18.8 + Math.sin((z + 26.0) * 0.1375) * 1.9;
    },

    inWater(x, z) {
      return x < 34 && Math.abs(x - W.streamX(z)) < 2.2;
    },

    terrainY(x, z) {
      let y = 0.0;
      // Zone 2 mountain pass ascent (0m -> +5.0m)
      y += 5.0 * U.smoothstep(40.0, 77.5, x);
      // Zone 3 fortified yard gentle rise (+5.0m -> +6.8m)
      y += 1.8 * U.smoothstep(82.5, 114.5, x);
      // Zone 4 plaza threshold (+6.8m -> +7.2m)
      y += 0.4 * U.smoothstep(116.5, 121.0, x);

      // Sunken winding bamboo creek bed in Zone 1
      if (x < 33.0) {
        const d = Math.abs(x - W.streamX(z));
        if (d < 3.5) {
          y -= 0.62 * (1.0 - U.smoothstep(0.95, 3.5, d));
        }
      }
      // Subtle organic ground relief outside the paved plaza
      if (x < 116.5) {
        y += 0.15 * Math.sin(x * 0.19 + z * 0.14) * Math.cos(z * 0.21);
        // Gently raised canyon shoulders near borders
        const edge = Math.max(0, Math.abs(z) - 17.8);
        y += Math.pow(edge, 1.4) * 0.22;
      }
      return y;
    },

    surfaceMaterialAt(x, z) {
      if (W.inWater(x, z)) return "water";
      if (x < 40) return "earth";
      if (x < 80) return "stone";
      if (x < 118) return "wood";
      return "stone";
    },

    areaAt(x) {
      for (let i = W.areas.length - 1; i >= 0; i--) {
        if (x >= W.areas[i].x0) return W.areas[i];
      }
      return W.areas[0];
    },

    build() {
      const rand = U.rng(20240607);
      const obs = [];
      const addC = (x, z, r, kind) => obs.push({ t: "c", x, z, r, kind });
      const addR = (x, z, w, d, kind) => obs.push({ t: "r", x, z, w, d, kind });

      // Zone 1 rocks
      addC(25.6, -9.6, 1.75, "rock");
      addC(35.2,  5.2, 1.45, "rock");
      addC(13.2, 11.2, 1.30, "rock");
      addC(22.4,  2.8, 0.96, "rock");
      // Zone 2 tactical boulders (clear central stone stairs!)
      addC(51.6, -12.4, 2.35, "rock");
      addC(57.2,  12.0, 2.60, "rock");
      addC(68.4, -10.0, 2.00, "rock");
      addC(73.2,   9.2, 1.70, "rock");
      addC(62.8,   5.8, 1.35, "rock");
      addC(47.2,   5.4, 1.15, "rock");
      // Zone 2 edge bamboo
      addC(54.4, -18.4, 1.35, "bamboo");
      addC(76.0,  17.6, 1.45, "bamboo");
      addC(44.0, -16.4, 1.20, "bamboo");
      // Zone 3 warehouse crates, barrels, cart
      addR(91.6, -15.2, 5.2, 4.0, "crate");
      addR(104.0,  9.2, 6.0, 4.4, "crate");
      addR(96.8,  -2.0, 3.6, 3.6, "crate");
      addR(86.8,   6.4, 3.2, 3.2, "crate");
      addR(107.6, -17.2, 6.8, 3.36, "cart");
      addC(111.6, -8.4, 1.12, "barrel");
      addC(114.0, -6.4, 1.04, "barrel");
      addC(99.2, -12.8, 1.12, "barrel");
      // Zone 4 main hall terrace, 4 vermilion pillars, 2 stone lamps
      addR(118.0, -26.0, 42.0, 10.5, "hall");
      addC(131.6, -8.4, 1.05, "pillar");
      addC(146.8, -8.4, 1.05, "pillar");
      addC(131.6,  9.2, 1.05, "pillar");
      addC(146.8,  9.2, 1.05, "pillar");
      addC(121.6, -12.8, 0.72, "lamp");
      addC(121.6,  13.6, 0.72, "lamp");
      // Zone 1 Stele
      addC(38.2, -9.2, 1.1, "stele");

      // Procedural inner bamboo groves in Zone 1 avoiding spawn/containers/path
      const keepClear = [
        { x: W.start.x, z: W.start.z, r: 4.5 },
        ...W.containerDefs.map((c) => ({ x: c.x, z: c.z, r: 3.6 })),
        { x: 38.2, z: -9.2, r: 4.0 },
      ];
      let placed = 0, tries = 0;
      while (placed < 14 && tries++ < 600) {
        const north = rand() < 0.5;
        const bx = 3.2 + rand() * 34.5;
        const bz = north ? -19.5 + rand() * 5.2 : 14.3 + rand() * 5.2;
        const br = 1.1 + rand() * 0.55;
        const hit = (v) => Math.hypot(v.x - bx, v.z - bz) < (v.r || 0) + br + 1.2;
        if (!obs.some(hit) && !keepClear.some(hit)) {
          addC(bx, bz, br, "bamboo");
          placed++;
        }
      }

      W.obstacles = obs;
      W.bamboo = obs.filter((o) => o.kind === "bamboo");
      return W;
    },

    collide(ent, gates) {
      const r = ent.r;
      for (let i = 0; i < W.obstacles.length; i++) {
        const o = W.obstacles[i];
        if (o.t === "c") {
          const dx = ent.x - o.x;
          const dz = ent.z - o.z;
          const m = o.r + r;
          const d2 = dx * dx + dz * dz;
          if (d2 < m * m) {
            const d = Math.sqrt(d2) || 0.001;
            const k = (m - d) / d;
            ent.x += dx * k;
            ent.z += dz * k;
          }
        } else {
          const cx = U.clamp(ent.x, o.x, o.x + o.w);
          const cz = U.clamp(ent.z, o.z, o.z + o.d);
          const dx = ent.x - cx;
          const dz = ent.z - cz;
          const d2 = dx * dx + dz * dz;
          if (d2 < r * r) {
            if (d2 < 1e-6) {
              const dl = ent.x - o.x;
              const dr = o.x + o.w - ent.x;
              const dt = ent.z - o.z;
              const db = o.z + o.d - ent.z;
              const mn = Math.min(dl, dr, dt, db);
              if (mn === dl) ent.x = o.x - r;
              else if (mn === dr) ent.x = o.x + o.w + r;
              else if (mn === dt) ent.z = o.z - r;
              else ent.z = o.z + o.d + r;
            } else {
              const d = Math.sqrt(d2);
              const k = (r - d) / d;
              ent.x += dx * k;
              ent.z += dz * k;
            }
          }
        }
      }
      if (gates) {
        for (let i = 0; i < gates.length; i++) {
          const g = gates[i];
          if (!g.open && Math.abs(ent.x - g.x) < r + 0.7) {
            ent.x = ent.x < g.x ? g.x - 0.7 - r : g.x + 0.7 + r;
          }
        }
      }
      ent.x = U.clamp(ent.x, 1.6 + r, W.w - 1.6 - r);
      ent.z = U.clamp(ent.z, -W.wallZ + r, W.wallZ - r);
    },

    blocked(x, z, r) {
      for (let i = 0; i < W.obstacles.length; i++) {
        const o = W.obstacles[i];
        if (o.kind === "bamboo") continue;
        if (o.t === "c") {
          if (Math.hypot(x - o.x, z - o.z) < o.r + r * 0.5) return true;
        } else if (
          x > o.x - r * 0.5 &&
          x < o.x + o.w + r * 0.5 &&
          z > o.z - r * 0.5 &&
          z < o.z + o.d + r * 0.5
        ) {
          return true;
        }
      }
      return false;
    },
  });
})();
