/* ============================================================================
 * 《墨隐 · 寒鸦寨 3D》 - 模块 03: AAA 四重水墨场景建筑、植被、流溪与氛围粒子
 * 竹林(溪流/残碑/风动竹海) -> 乱石山道(斧劈皴绝壁/苍松/墨障1) ->
 * 寒鸦货栈(木栅/货车/书架/悬灯/牌坊墨障2) -> 演武正殿(重檐飞檐/八卦阵/宝匣/撤离阵)
 * ============================================================================ */
(function () {
  const M = (globalThis.MOYIN = globalThis.MOYIN || {});
  const THREE = globalThis.THREE;
  const { U, W, TX } = M;

  const WORLD = (M.WORLD = {});

  function addCastShadow(mesh, cast = true, recv = true) {
    mesh.castShadow = cast;
    mesh.receiveShadow = recv;
    return mesh;
  }

  function makeRockGeo(radius, hScale, seed, detail = 2) {
    const rand = U.rng(seed);
    const geo = new THREE.IcosahedronGeometry(radius, detail);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const n1 = Math.sin(x * 1.45 + seed) * Math.cos(z * 1.35 - seed * 0.7);
      const n2 = Math.sin(y * 2.1 + x * 0.8 + seed * 1.9);
      const ridge = 0.78 + 0.34 * Math.abs(n1 + 0.45 * n2);
      x *= ridge * (0.94 + rand() * 0.12);
      z *= ridge * (0.94 + rand() * 0.12);
      y *= ridge * hScale;
      if (y < -radius * 0.3) y = -radius * 0.3;
      pos.setXYZ(i, x, y, z);
    }
    geo.computeVertexNormals();
    return geo;
  }

  // Sweeping concave upturned Chinese Hip-and-Gable Roof (重檐歇山飞檐黑瓦)
  function makeChineseRoof(width, depth, ridgeH, matTile, matGold) {
    const grp = new THREE.Group();
    const nx = 28, nz = 16;
    const hw = width * 0.5, hd = depth * 0.5;
    const ridgeHalf = Math.max(1.2, hw - hd * 0.52);

    const verts = [];
    const uvs = [];
    const indices = [];
    for (let ix = 0; ix <= nx; ix++) {
      const u = (ix / nx) * 2 - 1;
      const x = u * hw;
      for (let iz = 0; iz <= nz; iz++) {
        const v = (iz / nz) * 2 - 1;
        const z = v * hd;
        const dxHip = Math.max(0, Math.abs(x) - ridgeHalf) / Math.max(0.5, hw - ridgeHalf);
        const dzSlope = Math.abs(z) / hd;
        const s = Math.max(dxHip, dzSlope);
        // Concave Chinese roof sweep (反宇举折)
        const curve = ridgeH * Math.pow(Math.max(0, 1 - s), 1.52);
        // Dramatic upturned flying corner eaves (翘角飞檐)
        const cornerLift = 1.65 * Math.pow(Math.abs(u), 3.1) * Math.pow(Math.abs(v), 2.5);
        // Subtle corrugated barrel tile ripples
        const rib = 0.06 * Math.abs(Math.sin(x * 4.2)) * (0.4 + 0.6 * s);
        const y = curve + cornerLift + rib;
        verts.push(x, y, z);
        uvs.push((u + 1) * 0.5, (v + 1) * 0.5);
      }
    }
    for (let ix = 0; ix < nx; ix++) {
      for (let iz = 0; iz < nz; iz++) {
        const a = ix * (nz + 1) + iz;
        const b = (ix + 1) * (nz + 1) + iz;
        const c = (ix + 1) * (nz + 1) + (iz + 1);
        const d = ix * (nz + 1) + (iz + 1);
        indices.push(a, d, b, b, d, c);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const roofMesh = addCastShadow(new THREE.Mesh(geo, matTile), true, true);
    grp.add(roofMesh);

    // Underside dark timber eave soffit for thickness
    const soffit = new THREE.Mesh(geo, TX.makeInkPBR({ color: 0x2a1d14, roughness: 0.9, side: THREE.BackSide, inkRim: 0.3 }));
    soffit.position.y = -0.22;
    grp.add(soffit);

    // Main gold-trimmed roof ridge beam & twin sculpted Chiwen (正脊与鸱吻)
    const ridge = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(ridgeHalf * 2 + 0.8, 0.55, 0.52), matGold));
    ridge.position.y = ridgeH + 0.22;
    grp.add(ridge);

    for (const sgn of [-1, 1]) {
      const chiwen = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.35, 0.48), matGold));
      chiwen.position.set(sgn * (ridgeHalf + 0.35), ridgeH + 0.78, 0);
      chiwen.rotation.z = sgn * -0.22;
      grp.add(chiwen);
    }
    return grp;
  }

  function makeCliffPine(scale, seed, matBark, matNeedles) {
    const rand = U.rng(seed);
    const grp = new THREE.Group();
    // Curved gnarled trunk using TubeGeometry
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0.4 * scale, 1.4 * scale, 0.2 * scale),
      new THREE.Vector3(1.1 * scale, 2.7 * scale, -0.2 * scale),
      new THREE.Vector3(2.0 * scale, 3.6 * scale, 0.15 * scale),
    ]);
    const trunk = addCastShadow(new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.22 * scale, 7, false), matBark));
    grp.add(trunk);

    const b2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.75 * scale, 2.0 * scale, 0.0),
      new THREE.Vector3(-0.3 * scale, 2.5 * scale, 0.65 * scale),
      new THREE.Vector3(-1.1 * scale, 2.8 * scale, 0.9 * scale),
    ]);
    grp.add(addCastShadow(new THREE.Mesh(new THREE.TubeGeometry(b2, 8, 0.12 * scale, 6, false), matBark)));

    const pads = [
      [2.1 * scale, 3.85 * scale, 0.15 * scale, 1.8 * scale, 0.45 * scale],
      [1.1 * scale, 3.25 * scale, -0.75 * scale, 1.45 * scale, 0.38 * scale],
      [-1.15 * scale, 2.95 * scale, 0.95 * scale, 1.35 * scale, 0.36 * scale],
      [2.8 * scale, 3.45 * scale, 0.55 * scale, 1.15 * scale, 0.30 * scale],
    ];
    for (const [px, py, pz, r, h] of pads) {
      const pad = addCastShadow(new THREE.Mesh(makeRockGeo(r, h / r, seed + ((px * 10) | 0), 2), matNeedles));
      pad.position.set(px, py, pz);
      grp.add(pad);
    }
    grp.rotation.y = rand() * U.TAU;
    return grp;
  }

  function makeCrateCluster(w, d, seed, matWood, matDark) {
    const rand = U.rng(seed);
    const grp = new THREE.Group();
    const h = Math.min(w, d) * 0.56;
    const base = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(w * 0.94, h, d * 0.94), matWood));
    base.position.y = h * 0.5;
    grp.add(base);
    // Corner wooden frame rails
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, h + 0.04, 0.18), matDark);
        post.position.set(sx * (w * 0.46), h * 0.5, sz * (d * 0.46));
        grp.add(post);
      }
    }
    const strap = new THREE.Mesh(new THREE.BoxGeometry(w * 0.97, 0.18, d * 0.97), matDark);
    strap.position.y = h * 0.55;
    grp.add(strap);

    const nTop = w > 4.2 ? 2 : 1;
    for (let i = 0; i < nTop; i++) {
      const tw = w * (0.38 + rand() * 0.12);
      const td = d * (0.40 + rand() * 0.12);
      const th = h * (0.58 + rand() * 0.22);
      const top = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(tw, th, td), matWood));
      top.position.set((i === 0 ? -0.18 : 0.22) * w, h + th * 0.5, (rand() - 0.5) * d * 0.25);
      top.rotation.y = (rand() - 0.5) * 0.5;
      grp.add(top);
    }
    return grp;
  }

  function makeBarrel(r, matWood, matIron) {
    const grp = new THREE.Group();
    const pts = [
      new THREE.Vector2(0, 0), new THREE.Vector2(r * 0.78, 0),
      new THREE.Vector2(r * 0.94, 0.55), new THREE.Vector2(r * 0.96, 1.05),
      new THREE.Vector2(r * 0.80, 1.62), new THREE.Vector2(0, 1.62),
    ];
    const body = addCastShadow(new THREE.Mesh(new THREE.LatheGeometry(pts, 14), matWood));
    grp.add(body);
    for (const hy of [0.35, 1.25]) {
      const hoop = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.96, r * 0.96, 0.11, 14, 1, true), matIron);
      hoop.position.y = hy;
      grp.add(hoop);
    }
    return grp;
  }

  function makeSupplyCart(w, d, matWood, matDark, matSack) {
    const grp = new THREE.Group();
    const bed = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.22, d * 0.62), matWood));
    bed.position.y = 1.05;
    grp.add(bed);
    for (const sgn of [-1, 1]) {
      const rail = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, 0.56, 0.12), matWood));
      rail.position.set(0, 1.42, sgn * d * 0.30);
      grp.add(rail);
      const shaft = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.11, 0.11), matDark));
      shaft.position.set(w * 0.52, 0.90, sgn * d * 0.22);
      shaft.rotation.z = -0.14;
      grp.add(shaft);
      // 12-Spoke Wooden Wheel
      const wz = sgn * d * 0.38;
      const wheel = new THREE.Group();
      wheel.position.set(0, 1.02, wz);
      const rim = addCastShadow(new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.08, 8, 22), matDark));
      wheel.add(rim);
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.26, 10), matDark);
      hub.rotation.x = Math.PI * 0.5;
      wheel.add(hub);
      for (let sp = 0; sp < 6; sp++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.06, 0.06), matWood);
        spoke.rotation.z = (sp * Math.PI) / 6;
        wheel.add(spoke);
      }
      grp.add(wheel);
    }
    // Piled burlap sacks
    for (let i = 0; i < 6; i++) {
      const sack = addCastShadow(new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), matSack));
      sack.scale.set(1.3, 0.68, 0.92);
      sack.position.set(-1.3 + (i % 3) * 1.25, 1.42 + (i >= 3 ? 0.52 : 0), ((i % 2) - 0.5) * 0.65);
      sack.rotation.y = i * 0.6;
      grp.add(sack);
    }
    return grp;
  }

  function makeLantern(kind, mats) {
    const grp = new THREE.Group();
    if (kind === "stone") {
      grp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.38, 1.05), mats.stoneLight)).translateY(0.19));
      grp.add(addCastShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.26, 1.1, 8), mats.stoneLight)).translateY(0.92));
      grp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.92), mats.stoneLight)).translateY(1.52));
      const core = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.68, 0.58), mats.lanternGlow);
      core.position.y = 1.92;
      grp.add(core);
      const cap = addCastShadow(new THREE.Mesh(new THREE.ConeGeometry(0.84, 0.55, 4), mats.stoneDark));
      cap.position.y = 2.52;
      cap.rotation.y = Math.PI * 0.25;
      grp.add(cap);
      const pl = new THREE.PointLight(0xffb54a, 6.5, 14, 1.8);
      pl.position.y = 2.0;
      grp.add(pl);
    } else {
      grp.add(addCastShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 3.2, 8), mats.woodDark)).translateY(1.6));
      grp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.1, 0.1), mats.woodDark)).translateX(0.38).translateY(3.05));
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), mats.lanternGlow);
      bulb.scale.set(0.85, 1.32, 0.85);
      bulb.position.set(0.72, 2.66, 0);
      grp.add(bulb);
      const pl = new THREE.PointLight(0xffaa3d, 7.5, 16, 1.8);
      pl.position.set(0.72, 2.6, 0);
      grp.add(pl);
    }
    return grp;
  }

  // Container factory (陶罐 / 木箱 / 书架 / 黑金宝匣) with animated lid & pulse ring!
  WORLD.makeContainer = function (kind, mats) {
    const root = new THREE.Group();
    const out = { root, kind, lid: null, extras: [] };

    if (kind === "jar") {
      const pts = [
        new THREE.Vector2(0, 0), new THREE.Vector2(0.32, 0), new THREE.Vector2(0.46, 0.26),
        new THREE.Vector2(0.48, 0.58), new THREE.Vector2(0.34, 0.86), new THREE.Vector2(0.24, 0.98),
        new THREE.Vector2(0.30, 1.08), new THREE.Vector2(0, 1.08),
      ];
      root.add(addCastShadow(new THREE.Mesh(new THREE.LatheGeometry(pts, 16), mats.jar)));
      const lid = addCastShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.12, 14), mats.woodDark));
      lid.position.y = 1.12;
      root.add(lid);
      out.lid = lid;
      out.lidHome = new THREE.Vector3(0, 1.12, 0);
      out.lidOpen = new THREE.Vector3(0.55, 0.08, 0.35);
    } else if (kind === "chest") {
      root.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.72, 0.96), mats.woodMid)).translateY(0.36));
      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 0.72, -0.48);
      const lidMesh = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.28, 0.96), mats.woodMid));
      lidMesh.position.set(0, 0.14, 0.48);
      lidPivot.add(lidMesh);
      root.add(lidPivot);
      root.add(new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.12), mats.gold).translateY(0.68).translateZ(0.49));
      out.lid = lidPivot;
    } else if (kind === "shelf") {
      for (const sx of [-1.2, 0, 1.2]) {
        for (const sz of [-0.36, 0.36]) {
          root.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), mats.woodDark)).translateX(sx).translateY(1.1).translateZ(sz));
        }
      }
      for (const sy of [0.35, 1.0, 1.65]) {
        root.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.09, 0.82), mats.woodMid)).translateY(sy));
      }
      for (let i = 0; i < 8; i++) {
        const scroll = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.56, 8), i % 2 ? mats.paper : mats.red);
        scroll.rotation.x = Math.PI * 0.5;
        scroll.position.set(-1.0 + i * 0.28, 1.14 + (i % 2) * 0.65, 0);
        root.add(scroll);
        out.extras.push(scroll);
      }
      const roof = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(2.95, 0.16, 1.25), mats.roofTile));
      roof.position.y = 2.3;
      roof.rotation.x = 0.22;
      root.add(roof);
    } else {
      // Ornate Black-and-Gold Treasure Vault Chest (宝匣)
      root.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.88, 1.15), mats.inkArmor)).translateY(0.44));
      for (const gy of [0.08, 0.86]) {
        root.add(new THREE.Mesh(new THREE.BoxGeometry(1.82, 0.09, 1.22), mats.gold).translateY(gy));
      }
      const lidPivot = new THREE.Group();
      lidPivot.position.set(0, 0.88, -0.575);
      const lidBox = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.32, 1.15), mats.inkArmor));
      lidBox.position.set(0, 0.16, 0.575);
      lidPivot.add(lidBox);
      const seal = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.68), new THREE.MeshBasicMaterial({ map: TX.sealBaoTex, side: THREE.DoubleSide }));
      seal.rotation.x = -Math.PI * 0.5;
      seal.position.set(0, 0.34, 0.575);
      lidPivot.add(seal);
      root.add(lidPivot);
      const glow = new THREE.PointLight(0xffb844, 6.0, 10, 2);
      glow.position.y = 1.6;
      root.add(glow);
      out.lid = lidPivot;
    }

    // Golden pulsing loot indicator ring
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xc8a048, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false });
    const pulse = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.22, 32), ringMat);
    pulse.rotation.x = -Math.PI * 0.5;
    pulse.position.y = 0.08;
    root.add(pulse);
    out.pulse = pulse;

    const progMat = new THREE.MeshBasicMaterial({ color: 0xd9261c, transparent: true, opacity: 0.92, side: THREE.DoubleSide, depthWrite: false });
    const prog = new THREE.Mesh(new THREE.RingGeometry(1.26, 1.48, 32, 1, 0, Math.PI * 2), progMat);
    prog.rotation.x = -Math.PI * 0.5;
    prog.position.y = 0.12;
    prog.visible = false;
    root.add(prog);
    out.prog = prog;

    return out;
  };

  function makeInkGate(gateDef, mats) {
    const grp = new THREE.Group();
    const gx = gateDef.x;
    const baseY = W.terrainY(gx, 0);
    grp.position.set(gx, baseY, 0);

    const span = 12.5;
    const pillarsGrp = new THREE.Group();
    grp.add(pillarsGrp);

    for (const sgn of [-1, 1]) {
      const pz = sgn * (span * 0.5);
      if (gateDef.style === "pillars") {
        pillarsGrp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.9, 1.7), mats.stoneDark)).translateY(0.45).translateZ(pz));
        pillarsGrp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.25, 6.8, 1.25), mats.stoneDark)).translateY(4.0).translateZ(pz));
        pillarsGrp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.65, 1.75), mats.stoneDark)).translateY(7.6).translateZ(pz));
        pillarsGrp.add(new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.45, 1.32), mats.red).translateY(2.1).translateZ(pz));
        pillarsGrp.add(new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.45, 1.32), mats.red).translateY(6.0).translateZ(pz));
      } else {
        pillarsGrp.add(addCastShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.78, 0.9, 12), mats.stoneLight)).translateY(0.45).translateZ(pz));
        pillarsGrp.add(addCastShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 7.6, 12), mats.woodMid)).translateY(4.5).translateZ(pz));
      }
    }
    if (gateDef.style === "archway") {
      pillarsGrp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.62, span + 3.2), mats.woodDark)).translateY(6.4));
      pillarsGrp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.75, span + 4.4), mats.woodDark)).translateY(8.2));
      const archRoof = makeChineseRoof(span + 5.6, 3.6, 1.5, mats.roofTile, mats.gold);
      archRoof.rotation.y = Math.PI * 0.5;
      archRoof.position.y = 8.4;
      pillarsGrp.add(archRoof);
    }

    // Animated GLSL swirling ink barrier curtain (scales down & dissolves when cleared!)
    const barrierGrp = new THREE.Group();
    grp.add(barrierGrp);
    const barrierMat = TX.makeInkBarrierMat();
    const fullSpan = W.wallZ * 2;
    const curtain1 = new THREE.Mesh(new THREE.PlaneGeometry(fullSpan, 9.5), barrierMat);
    curtain1.rotation.y = Math.PI * 0.5;
    curtain1.position.y = 4.6;
    barrierGrp.add(curtain1);
    const curtain2 = new THREE.Mesh(new THREE.PlaneGeometry(fullSpan, 8.2), barrierMat);
    curtain2.rotation.y = Math.PI * 0.5;
    curtain2.position.set(0.35, 4.1, 0);
    barrierGrp.add(curtain2);

    // Floating luminous vermilion "封" talisman seal facing cleanly West (-X) and East (+X) unmirrored!
    const sealMat = new THREE.MeshBasicMaterial({ map: TX.sealFengTex, transparent: true, side: THREE.FrontSide });
    const sealW = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.65), sealMat);
    sealW.rotation.y = -Math.PI * 0.5;
    sealW.position.set(-0.62, 4.6, 0);
    barrierGrp.add(sealW);
    const sealE = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.65), sealMat);
    sealE.rotation.y = Math.PI * 0.5;
    sealE.position.set(0.62, 4.6, 0);
    barrierGrp.add(sealE);

    const glow = new THREE.PointLight(0xe32b1e, 9.0, 16, 1.6);
    glow.position.set(0, 4.6, 0);
    barrierGrp.add(glow);

    return { root: grp, barrierGrp, barrierMat, seal: sealW, seal2: sealE, glow, id: gateDef.id };
  }

  // --------------------------------------------------------------------------
  // Build Complete 4-Zone AAA 3D Scene
  // --------------------------------------------------------------------------
  WORLD.buildScene = function (scene) {
    TX.init();
    const env = new THREE.Group();
    scene.add(env);

    // Shared AAA Ink-Wash PBR Materials
    const mats = {
      ground:      TX.makeInkPBR({ map: TX.groundColor, bumpMap: TX.groundBump, bumpScale: 0.14, roughness: 0.92, inkRim: 0.12, paperRim: 0.08 }),
      rock:        TX.makeInkPBR({ map: TX.rockColor, bumpMap: TX.rockBump, bumpScale: 0.28, roughness: 0.90, inkRim: 0.68, paperRim: 0.18 }),
      cliff:       TX.makeInkPBR({ map: TX.rockColor, bumpMap: TX.rockBump, bumpScale: 0.35, color: 0xbcbec4, roughness: 0.92, inkRim: 0.72, paperRim: 0.15 }),
      stoneLight:  TX.makeInkPBR({ color: 0xc2bcb0, bumpMap: TX.rockBump, bumpScale: 0.10, roughness: 0.86, inkRim: 0.52 }),
      stoneDark:   TX.makeInkPBR({ color: 0x3b3e45, bumpMap: TX.rockBump, bumpScale: 0.14, roughness: 0.85, inkRim: 0.58 }),
      bambooStem:  TX.makeInkPBR({ map: TX.bambooColor, bumpMap: TX.bambooBump, bumpScale: 0.08, roughness: 0.68, inkRim: 0.55, sway: 0.28 }),
      bambooLeaf:  TX.makeInkPBR({ color: 0x2a4536, roughness: 0.78, side: THREE.DoubleSide, inkRim: 0.45, sway: 0.35 }),
      pineBark:    TX.makeInkPBR({ map: TX.woodColor, bumpMap: TX.woodBump, bumpScale: 0.16, color: 0x5c4632, roughness: 0.92, inkRim: 0.65 }),
      pineLeaf:    TX.makeInkPBR({ color: 0x1a2822, bumpMap: TX.rockBump, bumpScale: 0.12, roughness: 0.88, inkRim: 0.62, sway: 0.12 }),
      woodMid:     TX.makeInkPBR({ map: TX.woodColor, bumpMap: TX.woodBump, bumpScale: 0.12, roughness: 0.84, inkRim: 0.55 }),
      woodDark:    TX.makeInkPBR({ map: TX.woodColor, bumpMap: TX.woodBump, bumpScale: 0.12, color: 0x624d3b, roughness: 0.86, inkRim: 0.58 }),
      sack:        TX.makeInkPBR({ color: 0xd9cdb3, bumpMap: TX.wallBump, bumpScale: 0.08, roughness: 0.92, inkRim: 0.45 }),
      roofTile:    TX.makeInkPBR({ map: TX.roofColor, bumpMap: TX.roofBump, bumpScale: 0.18, roughness: 0.48, metalness: 0.18, inkRim: 0.55, paperRim: 0.24 }),
      wallWhite:   TX.makeInkPBR({ map: TX.wallColor, bumpMap: TX.wallBump, bumpScale: 0.08, roughness: 0.90, inkRim: 0.42 }),
      red:         TX.makeInkPBR({ color: 0x981c15, bumpMap: TX.woodBump, bumpScale: 0.06, roughness: 0.52, metalness: 0.08, inkRim: 0.58, paperRim: 0.20 }),
      gold:        TX.makeInkPBR({ color: 0xd0a74a, roughness: 0.36, metalness: 0.68, inkRim: 0.42, paperRim: 0.28 }),
      iron:        TX.makeInkPBR({ color: 0x262930, roughness: 0.48, metalness: 0.58, inkRim: 0.52 }),
      inkArmor:    TX.makeInkPBR({ color: 0x1d1e24, roughness: 0.52, metalness: 0.35, inkRim: 0.55 }),
      jar:         TX.makeInkPBR({ color: 0x725943, bumpMap: TX.wallBump, bumpScale: 0.08, roughness: 0.72, inkRim: 0.55 }),
      paper:       TX.makeInkPBR({ color: 0xeae2cd, roughness: 0.88, inkRim: 0.35 }),
      lanternGlow: new THREE.MeshStandardMaterial({ color: 0xffd584, emissive: 0xffa630, emissiveIntensity: 2.2, roughness: 0.4 }),
    };
    WORLD.mats = mats;

    // 1. Monumental Painted Chinese Landscape Sky Dome
    const sky = TX.makeSkyDome();
    scene.add(sky.mesh);

    // 2. Sculpted 3D Terrain Mesh (220 x 76 vertices -> 160m x 52m)
    const tGeo = new THREE.PlaneGeometry(W.w, W.halfZ * 2, 200, 68);
    tGeo.rotateX(-Math.PI * 0.5);
    tGeo.translate(W.w * 0.5, 0, 0);
    const tPos = tGeo.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      const x = tPos.getX(i), z = tPos.getZ(i);
      tPos.setY(i, W.terrainY(x, z));
    }
    tGeo.computeVertexNormals();
    const terrain = addCastShadow(new THREE.Mesh(tGeo, mats.ground), false, true);
    env.add(terrain);

    // 3. Zone 1 Animated Flowing Ink-Blue Mountain Stream + Stepping Stones
    const streamMat = TX.makeStreamWaterMat();
    const sVerts = [], sUvs = [], sIdx = [];
    const sSegs = 64;
    for (let i = 0; i <= sSegs; i++) {
      const f = i / sSegs;
      const z = -W.halfZ + f * W.halfZ * 2;
      const cx = W.streamX(z);
      sVerts.push(cx - 2.95, -0.15, z, cx + 2.95, -0.15, z);
      sUvs.push(0, f, 1, f);
    }
    for (let i = 0; i < sSegs; i++) {
      const a = i * 2;
      sIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute("position", new THREE.Float32BufferAttribute(sVerts, 3));
    sGeo.setAttribute("uv", new THREE.Float32BufferAttribute(sUvs, 2));
    sGeo.setIndex(sIdx);
    sGeo.computeVertexNormals();
    const streamMesh = new THREE.Mesh(sGeo, streamMat);
    streamMesh.renderOrder = 1;
    env.add(streamMesh);

    // Zone 1 stepping flagstones across trail & stream
    const rand = U.rng(4242);
    for (let i = 0; i < 24; i++) {
      const fx = 3.2 + i * 1.55;
      const fz = Math.sin(fx * 0.14) * 1.4;
      const fy = Math.max(-0.14, W.terrainY(fx, fz));
      const stone = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.16, 0.92), mats.stoneLight), false, true);
      stone.position.set(fx, fy + 0.04, fz);
      stone.rotation.y = (rand() - 0.5) * 0.35;
      env.add(stone);
    }

    // 4. GPU-Instanced Swaying Bamboo Forest (Zone 1 Borders + Tactical Groves + Zone 2 Edge)
    const stalkTransforms = [];
    const leafTransforms = [];
    const dummy = new THREE.Object3D();

    const addBambooCluster = (cx, cz, count, baseH, spread) => {
      for (let i = 0; i < count; i++) {
        const a = rand() * U.TAU;
        const d = rand() * spread;
        const bx = cx + Math.cos(a) * d;
        const bz = cz + Math.sin(a) * d;
        const by = W.terrainY(bx, bz);
        const h = baseH * (0.72 + rand() * 0.45);
        const r = 0.72 + rand() * 0.45;
        const lx = (rand() - 0.5) * 0.14;
        const lz = (rand() - 0.5) * 0.14;
        dummy.position.set(bx, by, bz);
        dummy.rotation.set(lx, rand() * U.TAU, lz);
        dummy.scale.set(r, h, r);
        dummy.updateMatrix();
        stalkTransforms.push(dummy.matrix.clone());

        // 5 arching ink-green bamboo leaf clusters per stalk
        for (let li = 0; li < 5; li++) {
          const ly = by + h * (0.50 + rand() * 0.48);
          dummy.position.set(bx + lz * h * 0.4, ly, bz + lx * h * 0.4);
          dummy.rotation.set(-0.35 - rand() * 0.4, rand() * U.TAU, (rand() - 0.5) * 0.5);
          const ls = 0.8 + rand() * 0.75;
          dummy.scale.set(ls, ls, ls);
          dummy.updateMatrix();
          leafTransforms.push(dummy.matrix.clone());
        }
      }
    };

    // North & South Zone 1 lush bamboo walls + West entry curtain (clear behind spawn corridor!)
    for (let x = 2.0; x < 40; x += 2.1) {
      addBambooCluster(x, -20.5 - rand() * 3.5, 4, 11.5, 1.7);
      addBambooCluster(x,  20.5 + rand() * 3.5, 4, 9.8, 1.7);
    }
    for (let z = -22; z <= 22; z += 2.6) {
      if (Math.abs(z) < 7.5) continue;
      addBambooCluster(0.8 + rand() * 1.2, z, 3, 10.5, 1.2);
    }
    for (const o of W.obstacles) {
      if (o.kind === "bamboo") {
        addBambooCluster(o.x, o.z, 7, o.z < 0 ? 10.2 : 8.2, o.r * 0.82);
      }
    }

    // Subtle AAA Sunlit Volumetric God-Ray Shafts slanting across Bamboo Grove & Main Hall Plaza!
    const rayMat = new THREE.MeshBasicMaterial({
      color: 0xfef4d8,
      transparent: true,
      opacity: 0.055,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    for (const [rx, ry, rz, rw, rh] of [
      [19, 7, -4, 4.5, 18], [32, 8, 5, 5.0, 18], [62, 11, -3, 5.5, 20],
      [100, 12, -2, 5.0, 20], [139, 15, -4, 8.0, 24],
    ]) {
      const ray = new THREE.Mesh(new THREE.CylinderGeometry(rw * 0.4, rw, rh, 12, 1, true), rayMat);
      ray.position.set(rx, ry, rz);
      ray.rotation.set(0.28, 0, -0.35);
      env.add(ray);
    }

    const stalkGeo = new THREE.CylinderGeometry(0.068, 0.105, 1.0, 7);
    stalkGeo.translate(0, 0.5, 0);
    const stalkInst = new THREE.InstancedMesh(stalkGeo, mats.bambooStem, stalkTransforms.length);
    stalkInst.castShadow = true;
    stalkInst.receiveShadow = true;
    stalkTransforms.forEach((m, i) => stalkInst.setMatrixAt(i, m));
    env.add(stalkInst);

    // Multi-blade bamboo leaf spray merged geometry
    const leafBlades = [];
    for (let b = 0; b < 5; b++) {
      const ang = (b - 2) * 0.38;
      const g = new THREE.BufferGeometry();
      const len = 1.45, wid = 0.18;
      const p = [0, 0, 0, len * 0.45, 0.06, wid, len, -0.18, 0, 0, 0, 0, len, -0.18, 0, len * 0.45, 0.06, -wid];
      g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
      g.rotateY(ang);
      g.computeVertexNormals();
      leafBlades.push(g);
    }
    const leafGeo = globalThis.THREE_MERGE(leafBlades);
    const leafInst = new THREE.InstancedMesh(leafGeo, mats.bambooLeaf, leafTransforms.length);
    leafInst.castShadow = true;
    leafTransforms.forEach((m, i) => leafInst.setMatrixAt(i, m));
    env.add(leafInst);

    // 5. Landmark: Weathered "寒鸦寨" Carved Stone Stele
    const steleGrp = new THREE.Group();
    const stY = W.terrainY(38.2, -9.2);
    steleGrp.position.set(38.2, stY, -9.2);
    steleGrp.rotation.y = 0.42;
    steleGrp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.5, 1.2), mats.stoneDark)).translateY(0.25));
    steleGrp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.32, 3.8, 0.56), mats.stoneLight)).translateY(2.25));
    const stFront = new THREE.Mesh(new THREE.PlaneGeometry(1.18, 3.45), new THREE.MeshStandardMaterial({ map: TX.steleTex, roughness: 0.88 }));
    stFront.position.set(0, 2.3, 0.295);
    steleGrp.add(stFront);
    const stBack = stFront.clone();
    stBack.rotation.y = Math.PI;
    stBack.position.z = -0.295;
    steleGrp.add(stBack);
    env.add(steleGrp);

    // 6. Zone 2 Towering Axe-Cut Canyon Cliffs, Ancient Stone Steps & Gnarled Pines
    for (let x = 41.5; x < 79.5; x += 4.2) {
      const cyN = W.terrainY(x, -21.5);
      const cN = addCastShadow(new THREE.Mesh(makeRockGeo(4.8 + rand() * 1.4, 2.2 + rand() * 0.6, (x * 13) | 0, 2), mats.cliff));
      cN.position.set(x, cyN + 3.2, -22.2 - rand() * 1.8);
      cN.rotation.y = rand() * U.TAU;
      env.add(cN);

      const cyS = W.terrainY(x, 21.5);
      const cS = addCastShadow(new THREE.Mesh(makeRockGeo(4.2 + rand() * 1.2, 1.55 + rand() * 0.45, (x * 17 + 7) | 0, 2), mats.cliff));
      cS.position.set(x, cyS + 1.8, 22.0 + rand() * 1.8);
      cS.rotation.y = rand() * U.TAU;
      env.add(cS);
    }

    // Ascending ancient stone staircase through Mountain Pass
    for (let i = 0; i < 28; i++) {
      const sx = 41.5 + i * 1.32;
      const sz = Math.sin(sx * 0.11) * 1.1;
      const sy = W.terrainY(sx, sz);
      const step = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.28, 5.6), mats.stoneLight), false, true);
      step.position.set(sx, sy + 0.04, sz);
      env.add(step);
    }

    // Gnarled Ink Cliff Pines perched above Mountain Pass
    for (const [px, pz, sc, sd] of [[51, -18.5, 1.5, 701], [69, -19.0, 1.7, 702], [60, 19.2, 1.35, 703]]) {
      const pine = makeCliffPine(sc, sd, mats.pineBark, mats.pineLeaf);
      pine.position.set(px, W.terrainY(px, pz) + 4.2, pz);
      env.add(pine);
    }

    // 7. Zone 3 Sharpened Timber Palisades, Watch Posts & Stronghold Lanterns
    const palLogs = [];
    for (const sideZ of [-20.5, 20.5]) {
      for (let x = 80.6; x < 117.6; x += 0.72) {
        const y = W.terrainY(x, sideZ);
        const h = (sideZ < 0 ? 5.2 : 4.0) + rand() * 0.7;
        dummy.position.set(x, y + h * 0.5, sideZ);
        dummy.rotation.set(0, rand() * U.TAU, 0);
        dummy.scale.set(1, h, 1);
        dummy.updateMatrix();
        palLogs.push(dummy.matrix.clone());
      }
      // Horizontal binding rails
      for (const hy of [1.4, 3.1]) {
        const rail = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(37.2, 0.28, 0.26), mats.woodDark));
        rail.position.set(99.0, W.terrainY(99.0, sideZ) + hy, sideZ + (sideZ < 0 ? 0.35 : -0.35));
        env.add(rail);
      }
    }
    const logGeo = new THREE.CylinderGeometry(0.28, 0.34, 1.0, 7);
    const palInst = new THREE.InstancedMesh(logGeo, mats.woodMid, palLogs.length);
    palInst.castShadow = true;
    palInst.receiveShadow = true;
    palLogs.forEach((m, i) => palInst.setMatrixAt(i, m));
    env.add(palInst);

    // Warehouse Lantern Posts
    for (const [lx, lz] of [[96, -18], [108, -18], [115.2, -6.5], [115.2, 6.5]]) {
      const lp = makeLantern("wood", mats);
      lp.position.set(lx, W.terrainY(lx, lz), lz);
      lp.rotation.y = lz < 0 ? Math.PI * 0.5 : -Math.PI * 0.5;
      env.add(lp);
    }

    // 8. Place ALL World Obstacles (Rocks, Crates, Barrels, Cart, Pillars, Lamps)
    for (let i = 0; i < W.obstacles.length; i++) {
      const o = W.obstacles[i];
      if (o.kind === "rock") {
        const y = W.terrainY(o.x, o.z);
        const rk = addCastShadow(new THREE.Mesh(makeRockGeo(o.r, 0.78, 800 + i, 2), mats.rock));
        rk.position.set(o.x, y + o.r * 0.32, o.z);
        rk.rotation.y = rand() * U.TAU;
        env.add(rk);
        if (o.r > 1.6) {
          const sub = addCastShadow(new THREE.Mesh(makeRockGeo(o.r * 0.48, 0.65, 850 + i, 1), mats.rock));
          const ang = rand() * U.TAU;
          sub.position.set(o.x + Math.cos(ang) * o.r * 0.9, y + o.r * 0.16, o.z + Math.sin(ang) * o.r * 0.9);
          env.add(sub);
        }
      } else if (o.kind === "crate") {
        const cx = o.x + o.w * 0.5, cz = o.z + o.d * 0.5;
        const c = makeCrateCluster(o.w, o.d, 900 + i, mats.woodMid, mats.woodDark);
        c.position.set(cx, W.terrainY(cx, cz), cz);
        env.add(c);
      } else if (o.kind === "barrel") {
        const b = makeBarrel(o.r, mats.woodMid, mats.iron);
        b.position.set(o.x, W.terrainY(o.x, o.z), o.z);
        env.add(b);
      } else if (o.kind === "cart") {
        const cx = o.x + o.w * 0.5, cz = o.z + o.d * 0.5;
        const cart = makeSupplyCart(o.w, o.d, mats.woodMid, mats.woodDark, mats.sack);
        cart.position.set(cx, W.terrainY(cx, cz), cz);
        env.add(cart);
      } else if (o.kind === "pillar") {
        const py = W.terrainY(o.x, o.z);
        const pGrp = new THREE.Group();
        pGrp.position.set(o.x, py, o.z);
        pGrp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.55, 1.6), mats.stoneLight)).translateY(0.27));
        pGrp.add(addCastShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.50, 0.58, 7.6, 16), mats.red)).translateY(4.35));
        pGrp.add(new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.56, 0.25, 16), mats.gold).translateY(7.85));
        pGrp.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.36, 1.45), mats.woodDark)).translateY(8.25));
        env.add(pGrp);
      } else if (o.kind === "lamp") {
        const lp = makeLantern("stone", mats);
        lp.position.set(o.x, W.terrainY(o.x, o.z), o.z);
        env.add(lp);
      }
    }

    // 9. Zone 4: Grand Huizhou Courtyard Walls & Centerpiece 寒鸦正殿 (Cold-Crow Main Hall!)
    const plazaY = W.terrainY(139, 0);
    // Courtyard walls (South, East, West-N/S wings)
    for (const [wx, wz, ww, wd] of [
      [139,  22.5, 42.5, 1.0],
      [159.5, 0.0,  1.0, 46.0],
      [118.2, -14.8, 1.0, 17.5],
      [118.2,  14.8, 1.0, 17.5],
    ]) {
      const wMesh = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(ww, 3.6, wd), mats.wallWhite));
      wMesh.position.set(wx, plazaY + 1.8, wz);
      env.add(wMesh);
      const cap = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(ww + 0.5, 0.42, wd + 0.5), mats.roofTile));
      cap.position.set(wx, plazaY + 3.78, wz);
      env.add(cap);
    }

    // 寒鸦正殿 Main Hall Group on elevated North Terrace (z = -20.5)
    const hall = new THREE.Group();
    hall.position.set(139.5, plazaY, -20.8);
    // Stone terrace platform
    hall.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(36.0, 2.2, 10.6), mats.stoneLight)).translateY(1.1));
    // Triple grand stone staircases facing South (+Z) with central dragon ramp
    for (const sx of [-7.2, 0.0, 7.2]) {
      const sw = sx === 0 ? 5.0 : 3.8;
      for (let st = 0; st < 7; st++) {
        const sd = 3.5 - (st / 7) * 2.8;
        const step = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(sw, 0.32, sd), mats.stoneLight));
        step.position.set(sx, st * 0.31 + 0.16, 5.3 + sd * 0.5);
        hall.add(step);
      }
      for (const sgn of [-1, 1]) {
        const cheek = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.72, 3.8), mats.stoneLight));
        cheek.position.set(sx + sgn * (sw * 0.5 + 0.18), 1.15, 7.0);
        cheek.rotation.x = 0.54;
        hall.add(cheek);
      }
    }
    // Stone balustrades along terrace front
    for (const [x0, x1] of [[-17.2, -9.8], [-4.6, -3.1], [3.1, 4.6], [9.8, 17.2]]) {
      const len = x1 - x0;
      const rail = addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(len, 0.92, 0.28), mats.stoneLight));
      rail.position.set((x0 + x1) * 0.5, 2.66, 5.1);
      hall.add(rail);
    }
    // Palace dark wooden core wall, crimson doors, glowing lattice windows
    hall.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(26.0, 6.4, 6.8), mats.woodDark)).translateY(5.4).translateZ(-1.0));
    hall.add(new THREE.Mesh(new THREE.BoxGeometry(5.6, 4.6, 0.26), mats.red).translateY(4.5).translateZ(2.45));
    hall.add(new THREE.Mesh(new THREE.BoxGeometry(6.1, 4.9, 0.18), mats.gold).translateY(4.6).translateZ(2.40));
    for (const wx of [-8.2, -5.2, 5.2, 8.2]) {
      hall.add(new THREE.Mesh(new THREE.BoxGeometry(1.9, 2.2, 0.18), mats.lanternGlow).translateX(wx).translateY(4.8).translateZ(2.45));
    }
    // 6 Grand Vermilion Front Colonnade Pillars + Golden Brackets
    for (let i = 0; i < 6; i++) {
      const px = -12.0 + i * 4.8;
      hall.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.45, 1.1), mats.stoneLight)).translateX(px).translateY(2.42).translateZ(3.65));
      hall.add(addCastShadow(new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 6.0, 14), mats.red)).translateX(px).translateY(5.6).translateZ(3.65));
      hall.add(new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.45, 0.95), mats.gold).translateX(px).translateY(8.5).translateZ(3.65));
    }
    hall.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(27.5, 0.68, 0.72), mats.woodDark)).translateY(8.85).translateZ(3.65));
    // Illuminated Gold "寒鸦殿" Signboard Plaque
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.75, 0.24), new THREE.MeshStandardMaterial({ map: TX.plaqueTex, roughness: 0.4, metalness: 0.35, emissive: 0x5c3c0e, emissiveIntensity: 0.4 }));
    plaque.position.set(0, 10.3, 4.45);
    hall.add(plaque);

    // Sweeping Double-Eave Upturned Black-Tile Roof (重檐歇山飞檐黑瓦)
    const roofLow = makeChineseRoof(33.5, 12.6, 2.8, mats.roofTile, mats.gold);
    roofLow.position.set(0, 8.35, -0.1);
    hall.add(roofLow);

    hall.add(addCastShadow(new THREE.Mesh(new THREE.BoxGeometry(21.0, 2.4, 5.4), mats.woodDark)).translateY(10.8).translateZ(-0.6));

    const roofTop = makeChineseRoof(27.0, 10.2, 4.5, mats.roofTile, mats.gold);
    roofTop.position.set(0, 11.4, -0.5);
    hall.add(roofTop);

    // Warm grand interior bounce light
    const hallGlow = new THREE.PointLight(0xffb454, 12.0, 24, 1.5);
    hallGlow.position.set(0, 5.5, 4.5);
    hall.add(hallGlow);
    env.add(hall);

    // 10. Two Animated GLSL Ink-Seal Gates
    const gateObjs = W.gates.map((g) => {
      const go = makeInkGate(g, mats);
      env.add(go.root);
      return go;
    });

    // 11. Animated Glowing Jade & Vermilion Bagua Extraction Array (八卦撤离阵)
    const exitGrp = new THREE.Group();
    exitGrp.position.set(W.exit.x, W.terrainY(W.exit.x, W.exit.z) + 0.08, W.exit.z);
    const exitMat = TX.makeExtractionMat();
    const exitDisc = new THREE.Mesh(new THREE.PlaneGeometry(W.exit.r * 2.15, W.exit.r * 2.15), exitMat);
    exitDisc.rotation.x = -Math.PI * 0.5;
    exitGrp.add(exitDisc);
    const exitGlyph = new THREE.Mesh(
      new THREE.PlaneGeometry(2.8, 2.8),
      new THREE.MeshBasicMaterial({ map: TX.makeCalligraphyTex("撤", { w: 256, h: 256, color: "#ee2a1e", fontSize: 180, glow: "#ff5533" }), transparent: true, depthWrite: false })
    );
    exitGlyph.rotation.x = -Math.PI * 0.5;
    exitGlyph.position.y = 0.04;
    exitGrp.add(exitGlyph);
    // Vertical glowing jade spirit beam
    const exitBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(W.exit.r * 0.85, W.exit.r * 0.95, 9.0, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x2da878, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false })
    );
    exitBeam.position.y = 4.5;
    exitGrp.add(exitBeam);
    const exitLight = new THREE.PointLight(0x32d492, 9.0, 16, 1.6);
    exitLight.position.y = 2.0;
    exitGrp.add(exitLight);
    exitGrp.visible = false;
    env.add(exitGrp);

    // 12. AAA Ambient Floating Particles (Bamboo Leaves, Sunlit Dust Motes, Lantern Sparks, Dark Ink Wisps)
    const pCount = 340;
    const pPos = new Float32Array(pCount * 3);
    const pCol = new Float32Array(pCount * 3);
    const pMeta = [];
    const cTmp = new THREE.Color();
    for (let i = 0; i < pCount; i++) {
      const px = rand() * W.w;
      const pz = (rand() - 0.5) * 44;
      const py = W.terrainY(px, pz) + 0.6 + rand() * 8.5;
      pPos[i * 3] = px;
      pPos[i * 3 + 1] = py;
      pPos[i * 3 + 2] = pz;
      if (px < 45) cTmp.setHex(0x355c42);       // Drifting ink-green bamboo leaves
      else if (px < 82) cTmp.setHex(0xdfd5bc);  // Sunlit xuan-paper mist motes
      else if (px < 118) cTmp.setHex(0xffb852); // Warm warehouse lantern embers
      else cTmp.setHex(rand() < 0.7 ? 0x181820 : 0xc4251c); // Ominous Boss hall ink & crimson motes
      pCol[i * 3] = cTmp.r;
      pCol[i * 3 + 1] = cTmp.g;
      pCol[i * 3 + 2] = cTmp.b;
      pMeta.push({ ph: rand() * U.TAU, spd: 0.4 + rand() * 0.9, drift: (rand() - 0.5) * 0.9 });
    }
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute("position", new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute("color", new THREE.BufferAttribute(pCol, 3));
    const pMat = new THREE.PointsMaterial({
      size: 0.42,
      map: TX.wispTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const ambientPoints = new THREE.Points(pGeo, pMat);
    env.add(ambientPoints);

    return {
      env,
      sky,
      streamMat,
      gateObjs,
      exitGrp,
      exitMat,
      exitBeam,
      ambientPoints,
      pMeta,
      updateAmbient(time, dt, state) {
        sky.mat.uniforms.uTime.value = time;
        streamMat.uniforms.uTime.value = time;
        for (const wm of TX._windMats) wm.userData.uTime.value = time;

        // Animate floating ambient leaves / embers / ink motes
        const arr = ambientPoints.geometry.attributes.position.array;
        for (let i = 0; i < pCount; i++) {
          const m = pMeta[i];
          arr[i * 3] += Math.sin(time * 0.7 + m.ph) * dt * 0.55;
          arr[i * 3 + 1] += (m.drift > 0 ? 0.25 : -0.32) * m.spd * dt;
          arr[i * 3 + 2] += Math.cos(time * 0.6 + m.ph) * dt * 0.4;
          const gy = W.terrainY(arr[i * 3], arr[i * 3 + 2]);
          if (arr[i * 3 + 1] < gy + 0.3) arr[i * 3 + 1] = gy + 8.5;
          if (arr[i * 3 + 1] > gy + 10.5) arr[i * 3 + 1] = gy + 0.8;
        }
        ambientPoints.geometry.attributes.position.needsUpdate = true;

        // Sync gates
        if (state) {
          for (let i = 0; i < gateObjs.length; i++) {
            const go = gateObjs[i];
            const gs = state.gates[i];
            go.barrierGrp.visible = gs.anim > 0.01;
            if (go.barrierGrp.visible) {
              go.barrierMat.uniforms.uTime.value = time;
              go.barrierMat.uniforms.uOpacity.value = gs.anim;
              go.barrierGrp.scale.y = 0.2 + 0.8 * gs.anim;
              go.seal.position.y = 4.6 + Math.sin(time * 2.1) * 0.28;
              go.seal2.position.y = go.seal.position.y;
              go.glow.intensity = 9.0 * gs.anim;
            }
          }
          // Sync extraction array
          exitGrp.visible = !!state.exitOn;
          if (exitGrp.visible) {
            exitMat.uniforms.uTime.value = time;
            exitMat.uniforms.uProg.value = U.clamp(state.extractT / 3.0, 0, 1);
            exitBeam.material.opacity = 0.12 + 0.14 * (state.extractT / 3.0) + 0.04 * Math.sin(time * 3);
          }
        }
      },
    };
  };
})();
