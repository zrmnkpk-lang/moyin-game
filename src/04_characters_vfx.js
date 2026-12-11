/* ============================================================================
 * 《墨隐 · 寒鸦寨 3D》 - 模块 04: AAA 3D ARPG 角色精雕、弹簧布料物理、丝滑动作融合与特效
 * 1. 精雕人形体态（锥形肌肉四肢、手绘水墨五官贴图、分层飘逸发丝、分片活动下摆、腰悬剑鞘、翘头武靴）
 * 2. 多节弹簧物理链（马尾、朱砂双飘带、寨主破浪大氅、八支寒鸦黑羽随速度/挥斩真实惯性甩动）
 * 3. ARPG 指数阻尼动作融合（蓄势-爆发-残心收招三连斩、背剑疾奔、锁敌侧步、弹反震刀、腾空墨爆）
 * ============================================================================ */
(function () {
  const M = (globalThis.MOYIN = globalThis.MOYIN || {});
  const THREE = globalThis.THREE;
  const { U, W, TX } = M;

  const CH = (M.CH = {});

  function shadow(m, c = true, r = true) {
    m.castShadow = c;
    m.receiveShadow = r;
    return m;
  }

  // Smooth exponential damping for bone Euler rotations (eliminates robotic snapping!)
  function damp(cur, target, lambda, dt) {
    return cur + (target - cur) * (1 - Math.exp(-lambda * dt));
  }

  function dampRot(obj, rx, ry, rz, lambda, dt) {
    const k = 1 - Math.exp(-lambda * dt);
    obj.rotation.x += (rx - obj.rotation.x) * k;
    obj.rotation.y += (ry - obj.rotation.y) * k;
    obj.rotation.z += (rz - obj.rotation.z) * k;
  }

  function phase(t, start, end) {
    const u = U.clamp((t - start) / (end - start), 0, 1);
    return u * u * (3 - 2 * u);
  }

  const contactPoint = new THREE.Vector3();

  function groundRig(c, lift, dt) {
    c.rigRoot.position.y = 0;
    c.root.updateMatrixWorld(true);
    let clearance = Infinity;
    const measure = () => {
      const ground = W.terrainY(contactPoint.x, contactPoint.z);
      clearance = Math.min(clearance, contactPoint.y - ground);
    };
    if (c.mesh) {
      for (const index of c.soleVertices) {
        c.mesh.getVertexPosition(index, contactPoint).applyMatrix4(c.mesh.matrixWorld);
        measure();
      }
    } else {
      for (const leg of [c.legL, c.legR]) {
        for (const z of [-0.035, 0.055, 0.15]) {
          contactPoint.set(0, -0.07, z).applyMatrix4(leg.an.matrixWorld);
          measure();
        }
      }
    }
    const correction = U.clamp(0.022 - clearance, -0.32, 0.38);
    const height = damp(c.groundOffset ?? correction, correction, 24, dt);
    c.groundOffset = height;
    c.rigRoot.position.y = height + lift;
  }

  // Keep a few real heel, midsole and toe vertices for skinning the ground contacts.
  function findSoleVertices(position) {
    const samples = new Map();
    for (let i = 0; i < position.count; i++) {
      const y = position.getY(i);
      if (y > 0.12) continue;
      const key = `${Math.sign(position.getX(i))}:${Math.floor(position.getZ(i) / 0.04)}`;
      if (!samples.has(key) || y < position.getY(samples.get(key))) samples.set(key, i);
    }
    return [...samples.values()];
  }

  // Multi-Segment Spring-Physics Cloth/Hair Chain (drives ponytail, silk ribbons, Boss cape!)
  class SpringChain {
    constructor(parent, count, segLen, widTop, widBot, mat, opts = {}) {
      this.segs = [];
      this.segLen = segLen;
      this.stiffness = opts.stiffness || 14;
      this.damping = opts.damping || 6.5;
      this.baseTiltX = opts.baseTiltX || 0.12;
      this.baseTiltZ = opts.baseTiltZ || 0.0;
      this.wavePhase = opts.phase || 0;
      this.thickness = opts.thickness || 0.012;
      this.velX = new Float32Array(count);
      this.velZ = new Float32Array(count);
      this.angX = new Float32Array(count);
      this.angZ = new Float32Array(count);

      let curParent = parent;
      for (let i = 0; i < count; i++) {
        const piv = new THREE.Group();
        if (i > 0) piv.position.y = -segLen;
        curParent.add(piv);

        const t0 = i / count, t1 = (i + 1) / count;
        const w0 = U.lerp(widTop, widBot, t0);
        const w1 = U.lerp(widTop, widBot, t1);
        const geo = new THREE.BufferGeometry();
        const th = this.thickness * (1 - 0.35 * t0);
        // Sculpted tapered ribbon prism (clean silhouette from all angles!)
        const p = [
          -w0, 0, th,    w0, 0, th,    w1, -segLen, th * 0.7,   -w1, -segLen, th * 0.7,
          -w0, 0, -th,   w0, 0, -th,   w1, -segLen, -th * 0.7,  -w1, -segLen, -th * 0.7,
        ];
        const idx = [
          0, 3, 1, 1, 3, 2, // front
          5, 6, 4, 4, 6, 7, // back
          0, 4, 3, 3, 4, 7, // left edge
          1, 2, 5, 5, 2, 6, // right edge
        ];
        const v0 = 1 - t0, v1 = 1 - t1;
        geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute([
          0, v0,  1, v0,  1, v1,  0, v1,
          0, v0,  1, v0,  1, v1,  0, v1,
        ], 2));
        geo.setIndex(idx);
        geo.computeVertexNormals();
        const mesh = shadow(new THREE.Mesh(geo, mat), opts.castShadow !== false, false);
        piv.add(mesh);

        this.segs.push(piv);
        curParent = piv;
      }
    }

    update(dt, time, fwdSpd, turnRate, burst = 0) {
      const n = this.segs.length;
      for (let i = 0; i < n; i++) {
        const w = (i + 1) / n;
        const flutter = Math.sin(time * (6.8 + fwdSpd * 0.45) - i * 0.85 + this.wavePhase);
        const flutter2 = Math.cos(time * 4.3 - i * 0.65 + this.wavePhase * 1.7);
        // Forward movement blows cloth backward (+X rotation tilts hanging cloth toward -Z back!)
        const tgtX =
          (i === 0 ? this.baseTiltX : 0.04) +
          U.clamp(fwdSpd * 0.055, 0, 0.42) * (0.65 + 0.55 * w) +
          burst * 0.25 +
          flutter * (0.045 + fwdSpd * 0.014) * w;
        // Turning whips cloth sideways via centrifugal lag!
        const tgtZ =
          (i === 0 ? this.baseTiltZ : 0) +
          U.clamp(turnRate * 0.12, -0.55, 0.55) * w +
          flutter2 * (0.035 + fwdSpd * 0.01) * w;

        const accX = (tgtX - this.angX[i]) * this.stiffness - this.velX[i] * this.damping;
        const accZ = (tgtZ - this.angZ[i]) * this.stiffness - this.velZ[i] * this.damping;
        this.velX[i] += accX * dt;
        this.velZ[i] += accZ * dt;
        this.angX[i] = U.clamp(this.angX[i] + this.velX[i] * dt, -0.4, 1.15);
        this.angZ[i] = U.clamp(this.angZ[i] + this.velZ[i] * dt, -0.85, 0.85);

        this.segs[i].rotation.x = this.angX[i];
        this.segs[i].rotation.z = this.angZ[i];
      }
    }
  }

  // Real-Time Dual-Tone 3D Ink-Wash Weapon Slash Ribbon Trail
  class RibbonTrail {
    constructor(scene, maxSegs = 18, colorHex = 0x141418) {
      this.max = maxSegs;
      this.pts = [];
      this.age = 0;
      const vCount = maxSegs * 2;
      this.posArr = new Float32Array(vCount * 3);
      this.colArr = new Float32Array(vCount * 4);
      const idx = [];
      for (let i = 0; i < maxSegs - 1; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      this.geo = new THREE.BufferGeometry();
      this.geo.setAttribute("position", new THREE.BufferAttribute(this.posArr, 3));
      this.geo.setAttribute("color", new THREE.BufferAttribute(this.colArr, 4));
      this.geo.setIndex(idx);
      this.mat = new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      this.mesh = new THREE.Mesh(this.geo, this.mat);
      this.mesh.frustumCulled = false;
      this.mesh.renderOrder = 9;
      this.outerColor = new THREE.Color(colorHex);
      this.innerColor = new THREE.Color(0x0d0e12);
      scene.add(this.mesh);
    }

    push(baseVec, tipVec, outerHex, innerHex = 0x0d0e12, dt = 1 / 60) {
      if (dt <= 0) return;
      this.age += dt;
      const last = this.pts[0];
      // Teleports and animation resets must not draw a ribbon across the map.
      if (last && last.b.distanceToSquared(baseVec) > 16) this.clear();
      if (this.pts[0] && this.age - this.pts[0].at < 1 / 75) return;
      if (outerHex !== undefined) this.outerColor.setHex(outerHex);
      this.innerColor.setHex(innerHex);
      this.pts.unshift({ b: baseVec.clone(), t: tipVec.clone(), cOut: this.outerColor.clone(), cIn: this.innerColor.clone(), at: this.age });
      if (this.pts.length > this.max) this.pts.pop();
      this.trim();
      this._sync();
    }

    trim() {
      while (this.pts.length && this.age - this.pts[this.pts.length - 1].at > 0.22) this.pts.pop();
    }

    decay(dt = 1 / 60) {
      if (dt <= 0 || !this.pts.length) return;
      this.age += dt;
      this.trim();
      this._sync();
    }

    clear() {
      this.pts.length = 0;
      this.mesh.visible = false;
    }

    _sync() {
      const n = this.pts.length;
      if (n < 2) { this.mesh.visible = false; return; }
      this.mesh.visible = true;
      for (let i = 0; i < this.max; i++) {
        const p = this.pts[Math.min(i, n - 1)];
        const fade = i < n ? Math.pow(Math.max(0, 1 - (this.age - p.at) / 0.22), 1.45) : 0;
        const o3 = i * 6;
        this.posArr[o3]     = p.b.x; this.posArr[o3 + 1] = p.b.y; this.posArr[o3 + 2] = p.b.z;
        this.posArr[o3 + 3] = p.t.x; this.posArr[o3 + 4] = p.t.y; this.posArr[o3 + 5] = p.t.z;
        const o4 = i * 8;
        this.colArr[o4]     = p.cIn.r;  this.colArr[o4 + 1] = p.cIn.g;  this.colArr[o4 + 2] = p.cIn.b;  this.colArr[o4 + 3] = fade * 0.32;
        this.colArr[o4 + 4] = p.cOut.r; this.colArr[o4 + 5] = p.cOut.g; this.colArr[o4 + 6] = p.cOut.b; this.colArr[o4 + 7] = fade * 0.92;
      }
      this.geo.attributes.position.needsUpdate = true;
      this.geo.attributes.color.needsUpdate = true;
    }

    dispose(scene) {
      scene.remove(this.mesh);
      this.geo.dispose();
      this.mat.dispose();
    }
  }
  CH.RibbonTrail = RibbonTrail;

  // Sculpted Curved Feather Mesh
  function makeFeather(len, wid, mat) {
    const g = new THREE.BufferGeometry();
    const verts = [], idx = [];
    const segs = 7;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const w = wid * Math.sin(t * Math.PI * 0.9 + 0.1) * (1 - 0.32 * t * t);
      const y = t * len;
      const curve = -Math.sin(t * Math.PI) * len * 0.14;
      verts.push(-w, y, curve, w, y, curve);
    }
    for (let i = 0; i < segs; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return shadow(new THREE.Mesh(g, mat), true, false);
  }

  // Sculpted Curved Hair Lock Mesh (organic bangs & side locks!)
  function makeHairLock(len, wid, curveZ, curveX, mat) {
    const pts = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5;
      pts.push(new THREE.Vector3(curveX * t * t, -len * t, curveZ * Math.sin(t * Math.PI * 0.85)));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const geo = new THREE.TubeGeometry(curve, 8, wid, 6, false);
    // Taper to razor hair tip!
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const frac = U.clamp(-pos.getY(i) / Math.max(0.01, len), 0, 1);
      const center = curve.getPoint(frac);
      const scale = Math.pow(1 - frac * 0.92, 0.85);
      pos.setXYZ(
        i,
        center.x + (pos.getX(i) - center.x) * scale,
        pos.getY(i),
        center.z + (pos.getZ(i) - center.z) * scale * 0.6
      );
    }
    geo.computeVertexNormals();
    return shadow(new THREE.Mesh(geo, mat), true, false);
  }

  // Tapered Anatomical Limb Builder via LatheGeometry (Zero uniform-cylinder matchsticks!)
  function makeSculptedLimb(profilePairs, mat, segs = 12, scaleX = 1, scaleZ = 1) {
    const pts = profilePairs.map(([r, y]) => new THREE.Vector2(r, y));
    const geo = new THREE.LatheGeometry(pts, segs);
    if (scaleX !== 1 || scaleZ !== 1) geo.scale(scaleX, 1, scaleZ);
    geo.computeVertexNormals();
    return shadow(new THREE.Mesh(geo, mat));
  }

  // Sculpted Chinese Upturned Martial Boot (翘头武靴, ZERO rectangular boxes!)
  function makeMartialBoot(b, matBoot, matSole) {
    const grp = new THREE.Group();
    const vamp = shadow(new THREE.Mesh(new THREE.CapsuleGeometry(0.056 * b, 0.14, 6, 10), matBoot));
    vamp.rotation.x = Math.PI * 0.5;
    vamp.scale.set(0.95, 1.0, 0.72);
    vamp.position.set(0, -0.02, 0.045);
    const toe = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.052 * b, 10, 8), matBoot));
    toe.scale.set(0.92, 0.68, 1.15);
    toe.position.set(0, -0.014, 0.125);
    const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.058 * b, 0.145, 4, 8), matSole);
    sole.rotation.x = Math.PI * 0.5;
    sole.scale.set(0.96, 1.0, 0.25);
    sole.position.set(0, -0.055, 0.048);
    grp.add(vamp, toe, sole);
    return grp;
  }

  // Shared subtle radial aura glint texture for hero & boss blade tips
  let _glintTex = null;
  function getGlintTex() {
    if (_glintTex) return _glintTex;
    const cv = document.createElement("canvas");
    cv.width = cv.height = 64;
    const ctx = cv.getContext("2d");
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,255,255,0.95)");
    g.addColorStop(0.28, "rgba(255,255,255,0.45)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    _glintTex = new THREE.CanvasTexture(cv);
    return _glintTex;
  }

  // Sculpted Weapons with Enhanced Silhouettes & Gleam!
  function buildWeapon(kind) {
    const grp = new THREE.Group();
    const baseMarker = new THREE.Object3D();
    const tipMarker = new THREE.Object3D();
    grp.add(baseMarker, tipMarker);

    const mBladeDark = TX.makeInkPBR({ color: 0x20242c, roughness: 0.22, metalness: 0.88, inkRim: 0.45, paperRim: 0.45 });
    const mSteel     = TX.makeInkPBR({ color: 0xa4acb8, roughness: 0.20, metalness: 0.90, inkRim: 0.35, paperRim: 0.45 });
    const mGold      = TX.makeInkPBR({ color: 0xd9b04e, roughness: 0.30, metalness: 0.78, inkRim: 0.35 });
    const mRed       = TX.makeInkPBR({ color: 0xa61f16, roughness: 0.58, inkRim: 0.45 });
    const mWood      = TX.makeInkPBR({ map: TX.woodColor, color: 0x5c422c, roughness: 0.84, inkRim: 0.50 });

    if (kind === "sword") {
      // 「墨痕」玄铁唐横刀/墨剑 (1.24m elegant tapered diamond blade + gleaming edge + bronze ring pommel + silk tassel!)
      const bShape = new THREE.Shape();
      bShape.moveTo(0, -0.028);
      bShape.lineTo(0.92, -0.022);
      bShape.lineTo(1.08, 0.004);
      bShape.lineTo(0.90, 0.025);
      bShape.lineTo(0, 0.028);
      bShape.closePath();
      const blade = shadow(new THREE.Mesh(new THREE.ExtrudeGeometry(bShape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.003, bevelSegments: 1 }), mBladeDark));
      blade.rotation.y = -Math.PI * 0.5;
      blade.position.set(0.006, 0, 0.10);
      const edge = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.011, 0.96), mSteel);
      edge.position.set(0, -0.026, 0.58);
      const guard = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.048, 0.028, 12), mGold));
      guard.rotation.x = Math.PI * 0.5;
      guard.scale.set(0.65, 1.0, 1.35);
      guard.position.z = 0.09;
      const grip = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.020, 0.25, 10), mRed));
      grip.rotation.x = Math.PI * 0.5;
      grip.position.z = -0.045;
      const pom = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 8, 14), mGold);
      pom.position.z = -0.19;
      const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.020, 0.16, 8), mRed);
      tassel.rotation.x = -Math.PI * 0.5;
      tassel.position.z = -0.29;
      const glint = new THREE.Sprite(new THREE.SpriteMaterial({
        map: getGlintTex(), color: 0xe6eef8, transparent: true, opacity: 0.48, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      glint.scale.set(0.24, 0.24, 1);
      glint.position.set(0, 0, 1.16);
      grp.add(blade, edge, guard, grip, pom, tassel, glint);
      baseMarker.position.set(0, 0, 0.14);
      tipMarker.position.set(0, 0, 1.24);
    } else if (kind === "saber") {
      const shape = new THREE.Shape();
      shape.moveTo(0, -0.022); shape.lineTo(0.84, -0.04); shape.lineTo(0.98, 0.048);
      shape.lineTo(0.68, 0.078); shape.lineTo(0.62, 0.042); shape.lineTo(0.56, 0.070); shape.lineTo(0, 0.036);
      shape.closePath();
      const blade = shadow(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 }), mSteel));
      blade.rotation.y = -Math.PI * 0.5;
      blade.position.set(0.009, 0, 0.08);
      const guard = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.032), mBladeDark));
      guard.position.z = 0.08;
      const grip = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, 0.24, 8), mRed));
      grip.rotation.x = Math.PI * 0.5;
      grip.position.z = -0.05;
      grp.add(blade, guard, grip);
      baseMarker.position.set(0, 0, 0.12);
      tipMarker.position.set(0, 0, 1.06);
    } else if (kind === "crossbow") {
      const stock = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.082, 0.72), mWood));
      stock.position.z = 0.24;
      const prodCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-0.44, 0, 0.32), new THREE.Vector3(-0.22, 0, 0.54),
        new THREE.Vector3(0, 0, 0.58), new THREE.Vector3(0.22, 0, 0.54), new THREE.Vector3(0.44, 0, 0.32),
      ]);
      const prod = shadow(new THREE.Mesh(new THREE.TubeGeometry(prodCurve, 14, 0.020, 6, false), mBladeDark));
      const stringMaterial = new THREE.LineBasicMaterial({ color: 0x4d4d46 });
      const stringPath = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-0.44, 0.015, 0.32), new THREE.Vector3(0, 0.015, 0.38), new THREE.Vector3(0.44, 0.015, 0.32),
      ]);
      const str = new THREE.Line(stringPath, stringMaterial);
      str.frustumCulled = false;
      const trig = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.092, 0.16), mGold);
      trig.position.set(0, 0.01, 0.14);
      const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.007, 0.52, 6), mRed);
      bolt.rotation.x = Math.PI * 0.5;
      bolt.position.set(0, 0.055, 0.36);
      grp.add(stock, prod, str, trig, bolt);
      grp.userData.str = str; grp.userData.bolt = bolt;
      baseMarker.position.set(0, 0.05, 0.58);
      tipMarker.position.set(0, 0.05, 0.68);
    } else if (kind === "axe") {
      const shaft = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.032, 1.72, 10), mWood));
      shaft.rotation.x = Math.PI * 0.5;
      shaft.position.z = 0.58;
      const collar = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.16, 0.24), mGold));
      collar.position.z = 1.22;
      const headShape = new THREE.Shape();
      headShape.moveTo(0, -0.10);
      headShape.quadraticCurveTo(0.34, -0.36, 0.46, -0.38);
      headShape.quadraticCurveTo(0.54, 0, 0.46, 0.38);
      headShape.quadraticCurveTo(0.34, 0.36, 0, 0.10);
      headShape.closePath();
      const head = shadow(new THREE.Mesh(new THREE.ExtrudeGeometry(headShape, { depth: 0.032, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 }), mSteel));
      head.rotation.set(0, Math.PI * 0.5, -Math.PI * 0.5);
      head.position.set(0.016, 0, 1.22);
      const spike = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.25, 6), mBladeDark));
      spike.position.set(0, -0.20, 1.22);
      spike.rotation.x = Math.PI;
      grp.add(shaft, collar, head, spike);
      baseMarker.position.set(0, 0, 0.96);
      tipMarker.position.set(0, 0.44, 1.44);
    } else if (kind === "greatsword") {
      const mGlowVein = new THREE.MeshBasicMaterial({ color: 0xff2c1e });
      const shape = new THREE.Shape();
      shape.moveTo(0, -0.052); shape.lineTo(1.56, -0.095); shape.lineTo(1.84, 0.055);
      shape.lineTo(1.46, 0.135); shape.lineTo(0, 0.082);
      shape.closePath();
      const blade = shadow(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.030, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 }), mBladeDark));
      blade.rotation.y = -Math.PI * 0.5;
      blade.position.set(0.015, 0, 0.14);
      const vein = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.024, 1.38), mGlowVein);
      vein.position.set(0, 0.015, 0.94);
      const guard = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.32, 0.095), mGold));
      guard.position.z = 0.12;
      const grip = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.028, 0.44, 10), mBladeDark));
      grip.rotation.x = Math.PI * 0.5;
      grip.position.z = -0.12;
      const tassel = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.26, 8), mRed));
      tassel.rotation.x = -Math.PI * 0.5;
      tassel.position.z = -0.46;
      const flare = new THREE.Sprite(new THREE.SpriteMaterial({
        map: getGlintTex(), color: 0xff3b24, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false,
      }));
      flare.scale.set(0.46, 0.46, 1);
      flare.position.set(0, 0.04, 1.88);
      grp.add(blade, vein, guard, grip, tassel, flare);
      baseMarker.position.set(0, 0, 0.25);
      tipMarker.position.set(0, 0, 2.02);
    }

    return { group: grp, base: baseMarker, tip: tipMarker };
  }

  // --------------------------------------------------------------------------
  // AAA 52-Bone Rigged Hero Loader (from art/characters/player_model/base_basic_pbr.glb)
  // Full SkinnedMesh + PBR Ink-Wash Shader + Mocap Walk Cycle + Sculpted Sword & 10-Finger Poses
  // --------------------------------------------------------------------------
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function loadDataTex(uri, isSRGB) {
    const img = new Image();
    const tex = new THREE.Texture(img);
    tex.flipY = false; // glTF UV origin is top-left!
    tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    img.onload = () => { tex.needsUpdate = true; };
    img.src = uri;
    return tex;
  }

  function createRiggedPlayer(scene) {
    const D = M.PLAYER_GLB_DATA;
    const root = new THREE.Group();
    const rigRoot = new THREE.Group();
    root.add(rigRoot);

    // 1. Reconstruct Skinned BufferGeometry (2,687 verts, 3,740 tris, top-4 normalized skin weights)
    const geo = new THREE.BufferGeometry();
    const posArr = new Float32Array(b64ToBytes(D.pos).buffer);
    const nrmArr = new Float32Array(b64ToBytes(D.nrm).buffer);
    const uvArr  = new Float32Array(b64ToBytes(D.uv).buffer);
    const idxArr = new Uint16Array(b64ToBytes(D.idx).buffer);
    const siArr  = new Uint16Array(b64ToBytes(D.si).buffer);
    const swArr  = new Float32Array(b64ToBytes(D.sw).buffer);

    geo.setAttribute("position", new THREE.BufferAttribute(posArr, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nrmArr, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(siArr, 4));
    geo.setAttribute("skinWeight", new THREE.BufferAttribute(swArr, 4));
    geo.setIndex(new THREE.BufferAttribute(idxArr, 1));
    geo.computeBoundingSphere();

    // 2. Reconstruct 52-Bone Mixamo Humanoid Armature + Exact Inverse Bind Matrices
    const armature = new THREE.Group();
    armature.name = "Armature";
    const bones = [];
    const boneIdx = {};
    const restLocalQ = [];
    const restLocalPos = [];
    const restWorldQ = [];
    const restWorldQInv = [];

    for (let i = 0; i < D.joints.length; i++) {
      const jd = D.joints[i];
      const b = new THREE.Bone();
      b.name = jd.name;
      b.position.set(jd.t[0], jd.t[1], jd.t[2]);
      b.quaternion.set(jd.r[0], jd.r[1], jd.r[2], jd.r[3]).normalize();
      b.scale.set(jd.s[0], jd.s[1], jd.s[2]);
      bones.push(b);
      boneIdx[jd.name] = i;
      restLocalQ.push(b.quaternion.clone());
      restLocalPos.push(b.position.clone());
    }
    for (let i = 0; i < D.joints.length; i++) {
      const p = D.joints[i].p;
      if (p >= 0) {
        bones[p].add(bones[i]);
        restWorldQ[i] = restWorldQ[p].clone().multiply(restLocalQ[i]);
      } else {
        armature.add(bones[i]);
        restWorldQ[i] = restLocalQ[i].clone();
      }
      restWorldQInv[i] = restWorldQ[i].clone().invert();
    }

    const ibmFloats = new Float32Array(b64ToBytes(D.ibm).buffer);
    const ibms = [];
    for (let i = 0; i < bones.length; i++) {
      ibms.push(new THREE.Matrix4().fromArray(ibmFloats, i * 16));
    }
    const skeleton = new THREE.Skeleton(bones, ibms);

    // 3. PBR Textures + Custom Ink-Wash Silhouette Rim Material
    const baseTex = loadDataTex(D.tex.base, true);
    const normTex = loadDataTex(D.tex.norm, false);
    const mrTex   = loadDataTex(D.tex.mr, false);

    const heroMat = TX.makeInkPBR({
      color: 0xffffff,
      map: baseTex,
      normalMap: normTex,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: mrTex,
      metalnessMap: mrTex,
      roughness: 0.94,
      metalness: 0.30,
      side: THREE.DoubleSide,
      inkRim: 0.34,
      paperRim: 0.22,
    });

    const mesh = new THREE.SkinnedMesh(geo, heroMat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false; // prevent culling during aerial jumps / whirlwind spins!
    rigRoot.add(armature);
    rigRoot.add(mesh);
    armature.updateMatrixWorld(true);
    mesh.bind(skeleton, new THREE.Matrix4());

    // 4. Mount Sculpted Tang Sword 「墨痕」 cleanly inside RightHand palm!
    const weap = buildWeapon("sword");
    const swordMount = new THREE.Group();
    swordMount.position.set(0.0, 0.068, 0.028);
    // Align sword +Z along RightHand +X (out thumb/index side of fist), sharp edge outward!
    swordMount.rotation.set(0, Math.PI * 0.5, Math.PI);
    swordMount.add(weap.group);
    bones[boneIdx.RightHand].add(swordMount);

    // 5. Pre-decode Built-in 32-Frame In-Place Mocap Locomotion Clip ('human_000089')
    const walkHipsPos = new Float32Array(b64ToBytes(D.walk.hipsPos).buffer);
    const walkRotI16  = new Int16Array(b64ToBytes(D.walk.rots).buffer);
    const walkN = D.walk.n;
    const walkDur = D.walk.dur;
    const nJ = bones.length;
    const walkQuats = [];
    for (let f = 0; f < walkN; f++) {
      const fq = [];
      for (let j = 0; j < nJ; j++) {
        const o = (f * nJ + j) * 4;
        fq.push(new THREE.Quaternion(
          walkRotI16[o] / 32767,
          walkRotI16[o + 1] / 32767,
          walkRotI16[o + 2] / 32767,
          walkRotI16[o + 3] / 32767
        ).normalize());
      }
      walkQuats.push(fq);
    }

    // 6. Pre-bake Authentic 10-Finger Martial Hand Poses (Right: Sword Grip Fist, Left: 剑诀 Sword-Finger Mudra!)
    const fingerRestTargets = new Array(nJ).fill(null);
    const setFingerCurl = (name, rx, ry = 0, rz = 0) => {
      const i = boneIdx[name];
      if (i === undefined) return;
      const q = restLocalQ[i].clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, "XYZ")));
      fingerRestTargets[i] = q;
    };
    // Right Hand: tight martial sword grip curling all 4 fingers + thumb around hilt!
    for (const fn of ["Index", "Middle", "Ring", "Pinky"]) {
      setFingerCurl(`RightHand${fn}1`, 1.15);
      setFingerCurl(`RightHand${fn}2`, 1.38);
      setFingerCurl(`RightHand${fn}3`, 1.00);
    }
    setFingerCurl("RightHandThumb1", 0.55, 0.25, -0.35);
    setFingerCurl("RightHandThumb2", 0.65);
    setFingerCurl("RightHandThumb3", 0.50);
    // Left Hand: iconic Chinese Wuxia 剑诀 (index & middle extended straight, ring & pinky curled under thumb!)
    for (const fn of ["Index", "Middle"]) {
      setFingerCurl(`LeftHand${fn}1`, 0.04);
      setFingerCurl(`LeftHand${fn}2`, 0.04);
      setFingerCurl(`LeftHand${fn}3`, 0.03);
    }
    for (const fn of ["Ring", "Pinky"]) {
      setFingerCurl(`LeftHand${fn}1`, 1.32);
      setFingerCurl(`LeftHand${fn}2`, 1.48);
      setFingerCurl(`LeftHand${fn}3`, 1.05);
    }
    setFingerCurl("LeftHandThumb1", 0.65, -0.35, 0.45);
    setFingerCurl("LeftHandThumb2", 0.62);
    setFingerCurl("LeftHandThumb3", 0.40);

    // Apply finger poses immediately so even frame 0 is posed!
    for (let i = 0; i < nJ; i++) {
      if (fingerRestTargets[i]) bones[i].quaternion.copy(fingerRestTargets[i]);
    }

    // 7. Grounded Ink Contact Shadow Disc & 3D Dual-Tone Weapon Ribbon Trail
    const shBlob = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55, 1.55),
      new THREE.MeshBasicMaterial({ map: TX.wispTex, color: 0x101014, transparent: true, opacity: 0.46, depthWrite: false })
    );
    shBlob.rotation.x = -Math.PI * 0.5;
    shBlob.position.y = 0.03;
    root.add(shBlob);

    const trail = new RibbonTrail(scene, 18, 0xd8dce4);
    const targetQ = bones.map((b) => b.quaternion.clone());
    const flashMats = [heroMat];

    return {
      isRiggedGLB: true,
      root, rigRoot, armature, mesh, skeleton, bones, boneIdx, soleVertices: findSoleVertices(geo.attributes.position),
      restLocalQ, restLocalPos, restWorldQ, restWorldQInv,
      targetQ, fingerRestTargets,
      walkQuats, walkHipsPos, walkN, walkDur, walkPhase: 0,
      weap, swordMount, trail, role: "player", scale: 1.0, flashMats,
      prevFace: 0,
      _basePos: new THREE.Vector3(),
      _tipPos: new THREE.Vector3(),
      _hipTargetPos: new THREE.Vector3(restLocalPos[0].x, restLocalPos[0].y, restLocalPos[0].z),
      setFlash(hex, intensity) {
        for (const m of flashMats) {
          if (m.emissive) { m.emissive.setHex(hex); m.emissiveIntensity = intensity; }
        }
      },
      setOpacity(a) {
        const tr = a < 0.99;
        for (const m of flashMats) { m.transparent = tr; m.opacity = a; }
        weap.group.visible = a > 0.04;
      },
      dispose() {
        scene.remove(root);
        if (trail) trail.dispose(scene);
        geo.dispose();
        baseTex.dispose(); normTex.dispose(); mrTex.dispose();
      },
    };
  }

  // Scratch math objects for zero-GC 60fps skeletal animation
  const _animEul = new THREE.Euler(0, 0, 0, "YXZ");
  const _animDQ  = new THREE.Quaternion();
  const _animTmpQ = new THREE.Quaternion();

  // --------------------------------------------------------------------------
  // AAA 52-Bone Skeletal ARPG Animation Engine (Real Mocap Sprint + 11 Martial Combat States)
  // --------------------------------------------------------------------------
  function animateRiggedPlayer(c, p, time, dt) {
    const B = c.boneIdx;
    const tQ = c.targetQ;
    const nJ = c.bones.length;

    // Bind-pose-invariant Character-Space Rotation Helper:
    // Applies intuitive character-space Euler (rx, ry, rz) on top of bone's rest T-pose!
    //   +rx: lean/pitch forward (legs: -rx lifts forward, +rx bends knee back)
    //   +ry: twist left (RightArm +ry sweeps across chest, RightForeArm +ry bends elbow; LeftArm/ForeArm -ry)
    //   +rz: tilt right (RightArm +rz drops arm to side; LeftArm -rz drops arm to side)
    const setDelta = (name, rx, ry, rz, order = "YXZ") => {
      const i = B[name];
      if (i === undefined) return;
      _animEul.set(rx, ry, rz, order);
      _animDQ.setFromEuler(_animEul);
      tQ[i].copy(c.restLocalQ[i]).multiply(c.restWorldQInv[i]).multiply(_animDQ).multiply(c.restWorldQ[i]);
    };

    // Blend a character-space delta onto an existing bone target quaternion (for layering upper body over mocap!)
    const blendDelta = (name, rx, ry, rz, weight, order = "YXZ") => {
      const i = B[name];
      if (i === undefined) return;
      _animEul.set(rx, ry, rz, order);
      _animDQ.setFromEuler(_animEul);
      _animTmpQ.copy(c.restLocalQ[i]).multiply(c.restWorldQInv[i]).multiply(_animDQ).multiply(c.restWorldQ[i]);
      tQ[i].slerp(_animTmpQ, weight);
    };

    // Start from clean rest pose + authentic 10-finger martial hand poses (sword fist + 剑诀)
    for (let i = 0; i < nJ; i++) {
      tQ[i].copy(c.fingerRestTargets[i] || c.restLocalQ[i]);
    }
    const baseHip = c.restLocalPos[0];
    c._hipTargetPos.copy(baseHip);

    const moveFac = U.clamp((p.spd || 0) / 10.2, 0, 1);
    const breath = Math.sin(time * 2.5);
    const sinF = Math.sin(p.face || 0), cosF = Math.cos(p.face || 0);
    const locFwd = (p.vx || 0) * sinF + (p.vz || 0) * cosF;
    const locSide = (p.vx || 0) * (-cosF) + (p.vz || 0) * sinF;
    const lateral = U.clamp(Math.abs(locSide) / Math.max(0.15, p.spd || 0), 0, 1);
    const isStrafe = p.ready && lateral > 0.53;
    const gaitRate = (locFwd < -0.35 && !isStrafe ? -1 : 1) * (0.55 + 1.35 * moveFac);
    if (p.state === "idle" && moveFac > 0.025) {
      c.walkPhase = (c.walkPhase + dt * gaitRate + c.walkDur) % c.walkDur;
    }
    const gait = c.walkPhase / c.walkDur * U.TAU;
    const sampleWalk = () => {
      const frame = c.walkPhase / c.walkDur * (c.walkN - 1);
      const index = Math.floor(frame);
      const next = Math.min(index + 1, c.walkN - 1);
      for (let i = 0; i < nJ; i++) {
        if (c.fingerRestTargets[i]) continue;
        tQ[i].copy(c.walkQuats[index][i]).slerp(c.walkQuats[next][i], frame - index);
      }
      const hp = c.walkHipsPos;
      c._hipTargetPos.set(baseHip.x + U.lerp(hp[index * 3], hp[next * 3], frame - index) * 0.65,
        U.lerp(hp[index * 3 + 1], hp[next * 3 + 1], frame - index), baseHip.z);
    };

    let blend = 14;
    let emitTrail = false;
    let trailOut = 0xece4d0, trailIn = 0x121218;
    let rigSpinY = 0, lift = 0;

    // ==================== State Machine ====================
    if (p.dead) {
      blend = 16;
      const buckle = phase(p.deadT, 0, 0.32);
      const fall = phase(p.deadT, 0.26, 0.94);
      const d = buckle * 0.38 + fall * 0.62;
      c._hipTargetPos.set(baseHip.x - fall * 0.12, baseHip.y - buckle * 0.43 - fall * 0.27, baseHip.z + fall * 0.26);
      setDelta("Hips", 0.44 * buckle + 1.00 * fall, 0.18 * d, 0.26 * fall);
      setDelta("Spine", 0.22 * d, 0, 0);
      setDelta("Spine1", 0.18 * d, 0, 0);
      setDelta("Head", -0.35 * d, 0.25 * d, 0.2 * d);
      setDelta("RightArm", -0.25, 0.35, 0.72);
      setDelta("RightForeArm", 0, 0.45, 0);
      setDelta("LeftArm", -0.35, -0.30, -0.65);
      setDelta("LeftForeArm", 0, -0.55, 0);
      setDelta("LeftUpLeg", -0.68 * buckle + 0.55 * fall, 0.15, 0.14);
      setDelta("LeftLeg", 1.35 * buckle - 0.68 * fall, 0, 0);
      setDelta("RightUpLeg", 0.48 * buckle - 0.4 * fall, -0.15, -0.14);
      setDelta("RightLeg", 1.48 * buckle - 1.02 * fall, 0, 0);

    } else if (p.state === "dodge") {
      blend = 36;
      const f = U.clamp(p.t / p.dodgeDur, 0, 1);
      const tuck = phase(f, 0, 0.23) * (1 - phase(f, 0.61, 1));
      const side = Math.sin(p.dodgeAngle), fwd = Math.cos(p.dodgeAngle);
      const depth = 0.24 * tuck;
      c._hipTargetPos.set(baseHip.x + side * tuck * 0.09, baseHip.y - 0.14 - depth, baseHip.z);
      setDelta("Hips", 0.24 * fwd * tuck, -0.24 + side * 0.26, -side * 0.34 * tuck);
      setDelta("Spine", 0.24, 0.14, 0);
      setDelta("Spine1", 0.22, 0.14, 0);
      setDelta("Spine2", 0.18, 0.12, 0);
      setDelta("Neck", -0.28, 0, 0);
      setDelta("Head", -0.30, 0.08, 0);
      // Right arm & sword swept aerodynamically behind flank
      setDelta("RightShoulder", 0, -0.15, 0.10);
      setDelta("RightArm", 0.72, -0.32, 0.92);
      setDelta("RightForeArm", 0, 0.25, 0);
      setDelta("RightHand", 0.25, -1.15, 0.20);
      // Left arm driving forward for Qinggong balance
      setDelta("LeftShoulder", 0, -0.15, -0.08);
      setDelta("LeftArm", -0.78, -0.22, -0.95);
      setDelta("LeftForeArm", 0, -0.95, 0);
      // Low athletic sprint-lunge legs
      setDelta("LeftUpLeg", -0.44 - 0.62 * fwd * tuck, 0.06, 0.13 - 0.38 * side * tuck);
      setDelta("LeftLeg", 0.6 + 0.7 * tuck, 0, 0);
      setDelta("LeftFoot", -0.22, 0, 0);
      setDelta("RightUpLeg", 0.18 + 0.60 * fwd * tuck, -0.08, -0.13 - 0.38 * side * tuck);
      setDelta("RightLeg", 0.5 + 0.42 * tuck, 0, 0);
      setDelta("RightFoot", 0.40, 0, 0);

    } else if (p.state === "cast") {
      // Skill E · 墨爆: Airborne Somersault Plunge Slam!
      blend = 26;
      emitTrail = p.t >= 0.18 && p.t <= 0.35;
      trailOut = 0xe32b1e; trailIn = 0x141418;
      const f = U.clamp(p.t / 0.50, 0, 1);
      if (f < 0.56) {
        const u = f / 0.56;
        const arc = Math.sin(u * Math.PI);
        lift = arc * 1.05;
        c._hipTargetPos.set(baseHip.x, baseHip.y - 0.10 - arc * 0.13, baseHip.z);
        setDelta("Hips", -0.25 + u * 0.75, -0.15, 0);
        setDelta("Spine", -0.12 + u * 0.35, 0, 0);
        setDelta("Spine2", -0.14 + u * 0.30, 0, 0);
        setDelta("Head", -0.25, 0, 0);
        // Both arms raised high gripping sword overhead for plunge!
        setDelta("RightShoulder", 0, 0.15, -0.25);
        setDelta("RightArm", -0.35, 0.45, -1.15);
        setDelta("RightForeArm", 0, 0.65, 0);
        setDelta("RightHand", -0.35, 0.15, 0);
        setDelta("LeftShoulder", 0, -0.15, 0.22);
        setDelta("LeftArm", -0.45, -0.55, 0.95);
        setDelta("LeftForeArm", 0, -0.85, 0);
        // Dynamic tucked airborne knees
        setDelta("LeftUpLeg", -0.95, 0.06, 0.12);
        setDelta("LeftLeg", 1.45, 0, 0);
        setDelta("RightUpLeg", -0.35, -0.06, -0.12);
        setDelta("RightLeg", 1.15, 0, 0);
      } else {
        // Impact superhero ground-slam crouch!
        const recover = phase(p.t, 0.32, 0.50);
        c._hipTargetPos.set(baseHip.x, U.lerp(0.56, 0.86, recover), baseHip.z);
        setDelta("Hips", 0.35, 0.20, 0);
        setDelta("Spine", 0.25, 0.10, 0);
        setDelta("Spine1", 0.20, 0.10, 0);
        setDelta("Spine2", 0.15, 0.10, 0);
        setDelta("Head", -0.42, -0.15, 0);
        // Sword driven straight down into ground in front of right knee!
        setDelta("RightShoulder", 0, 0.18, 0.12);
        setDelta("RightArm", -0.88, 0.15, 0.96);
        setDelta("RightForeArm", 0, 0.25, 0);
        setDelta("RightHand", 1.18, -0.18, 0);
        setDelta("LeftArm", 0.35, 0.45, -0.78);
        setDelta("LeftForeArm", 0, -0.55, 0);
        setDelta("LeftUpLeg", -1.15, 0.08, 0.16);
        setDelta("LeftLeg", 1.55, 0, 0);
        setDelta("LeftFoot", -0.42, 0, 0);
        setDelta("RightUpLeg", 0.68, -0.08, -0.16);
        setDelta("RightLeg", 1.22, 0, 0);
        setDelta("RightFoot", 0.35, 0, 0);
      }

    } else if (p.state === "attack" && p.swing) {
      // 3-Hit Martial Sword Combo (Anticipation -> Explosive Torso-Driven Strike -> 残心 Follow-through!)
      blend = 30;
      const f = U.clamp(p.t / p.swing.dur, 0, 1);
      emitTrail = p.t >= p.swing.a0 - 0.018 && p.t <= p.swing.a1 + 0.045;

      if (p.combo === 0) {
        // Combo 1: 「横斩」Right-to-Left Sweeping Horizontal Cut
        if (f < 0.25) {
          const a = U.ease.out(f / 0.25);
          c._hipTargetPos.set(baseHip.x, 0.86, baseHip.z);
          setDelta("Hips", 0.08, -0.42 * a, 0);
          setDelta("Spine", 0.10, -0.25 * a, 0);
          setDelta("Spine1", 0.08, -0.25 * a, 0);
          setDelta("Spine2", 0.06, -0.22 * a, 0);
          setDelta("Head", -0.10, 0.85 * a, 0);
          setDelta("RightShoulder", 0, -0.25 * a, 0.05);
          setDelta("RightArm", -0.15, -0.75 * a, 0.28);
          setDelta("RightForeArm", 0, 0.55 * a, 0);
          setDelta("RightHand", 0.15, -0.25, 0.35);
          setDelta("LeftArm", -0.55, -0.55, -0.72);
          setDelta("LeftForeArm", 0, -1.10, 0);
          setDelta("LeftUpLeg", -0.48, 0.10, 0.12); setDelta("LeftLeg", 0.58, 0, 0);
          setDelta("RightUpLeg", 0.44, -0.18, -0.12); setDelta("RightLeg", 0.32, 0, 0);
        } else {
          const s = U.ease.outCubic(U.clamp((f - 0.25) / 0.45, 0, 1));
          c._hipTargetPos.set(baseHip.x, 0.85, baseHip.z);
          setDelta("Hips", 0.14, U.lerp(-0.42, 0.38, s), 0);
          setDelta("Spine", 0.12, U.lerp(-0.25, 0.28, s), 0);
          setDelta("Spine1", 0.10, U.lerp(-0.25, 0.28, s), 0);
          setDelta("Spine2", 0.08, U.lerp(-0.22, 0.28, s), 0);
          setDelta("Head", -0.16, U.lerp(0.85, -0.78, s), 0);
          setDelta("RightShoulder", 0, U.lerp(-0.25, 0.32, s), 0.10);
          setDelta("RightArm", 0.22, U.lerp(-0.75, 1.55, s), U.lerp(0.28, 0.52, s));
          setDelta("RightForeArm", 0, U.lerp(0.55, 0.25, s), 0);
          setDelta("RightHand", 0.08, 0.35, -0.25);
          setDelta("LeftArm", 0.38 * s, 0.52 * s, -0.82);
          setDelta("LeftForeArm", 0, -0.62, 0);
          setDelta("LeftUpLeg", -0.58, 0.08, 0.12); setDelta("LeftLeg", 0.68, 0, 0); setDelta("LeftFoot", -0.14, 0, 0);
          setDelta("RightUpLeg", 0.54, -0.15, -0.12); setDelta("RightLeg", 0.26, 0, 0); setDelta("RightFoot", 0.22, 0, 0);
        }

      } else if (p.combo === 1) {
        // Combo 2: 「回风挑斩」Low-Left to High-Right Rising Flowing Slash!
        trailOut = 0xf2e8d4;
        if (f < 0.22) {
          const a = U.ease.out(f / 0.22);
          c._hipTargetPos.set(baseHip.x, 0.82, baseHip.z);
          setDelta("Hips", 0.16, 0.42 * a, 0);
          setDelta("Spine", 0.14, 0.26 * a, 0);
          setDelta("Spine1", 0.12, 0.24 * a, 0);
          setDelta("Spine2", 0.08, 0.24 * a, 0);
          setDelta("Head", -0.18, -0.72 * a, 0);
          setDelta("RightArm", -0.20, 1.35, 0.92);
          setDelta("RightForeArm", 0, 0.45, 0);
          setDelta("RightHand", 0.35, 0.30, 0.25);
          setDelta("LeftArm", -0.42, -0.30, -0.95);
          setDelta("LeftForeArm", 0, -0.85, 0);
          setDelta("LeftUpLeg", -0.52, 0.06, 0.12); setDelta("LeftLeg", 0.68, 0, 0);
          setDelta("RightUpLeg", 0.46, -0.12, -0.12); setDelta("RightLeg", 0.34, 0, 0);
        } else {
          const s = U.ease.outCubic(U.clamp((f - 0.22) / 0.46, 0, 1));
          c._hipTargetPos.set(baseHip.x, 0.92 + Math.sin(s * Math.PI) * 0.08, baseHip.z);
          setDelta("Hips", U.lerp(0.16, -0.06, s), U.lerp(0.42, -0.45, s), 0);
          setDelta("Spine", U.lerp(0.14, -0.06, s), U.lerp(0.26, -0.28, s), 0);
          setDelta("Spine1", U.lerp(0.12, -0.05, s), U.lerp(0.24, -0.26, s), 0);
          setDelta("Spine2", U.lerp(0.08, -0.04, s), U.lerp(0.24, -0.28, s), 0);
          setDelta("Head", 0.06, U.lerp(-0.72, 0.82, s), 0);
          setDelta("RightShoulder", 0, U.lerp(0.20, -0.25, s), U.lerp(0.12, -0.22, s));
          setDelta("RightArm", U.lerp(-0.20, -0.35, s), U.lerp(1.35, -0.55, s), U.lerp(0.92, -0.72, s));
          setDelta("RightForeArm", 0, U.lerp(0.45, 0.22, s), 0);
          setDelta("RightHand", -0.28, -0.25, -0.32);
          setDelta("LeftArm", -0.35, 0.25, -0.78);
          setDelta("LeftForeArm", 0, -0.82, 0);
          setDelta("LeftUpLeg", 0.34, 0.08, 0.10); setDelta("LeftLeg", 0.28, 0, 0);
          setDelta("RightUpLeg", -0.56, -0.08, -0.10); setDelta("RightLeg", 0.62, 0, 0);
        }

      } else {
        // Combo 3 (Heavy): 「墨龙旋风斩」Leaping 360° Ink & Vermilion Whirlwind Finisher!
        trailOut = 0xe32b1e; trailIn = 0x16161c;
        const spin = phase(p.t, p.swing.a0 - 0.055, p.swing.a1 + 0.055);
        rigSpinY = spin * U.TAU;
        const leap = Math.sin(Math.min(1, f / 0.82) * Math.PI);
        lift = leap * 0.53;
        c._hipTargetPos.set(baseHip.x, 0.88 - leap * 0.05, baseHip.z);
        setDelta("Hips", 0.22, 0.25, 0);
        setDelta("Spine", 0.14, 0.22, 0);
        setDelta("Spine1", 0.12, 0.20, 0);
        setDelta("Spine2", 0.08, 0.22, 0);
        setDelta("Head", -0.18, -0.45, 0);
        // Wide horizontal centrifugal sword extension!
        setDelta("RightShoulder", 0, 0.25, -0.05);
        setDelta("RightArm", 0.05, 0.65, 0.18);
        setDelta("RightForeArm", 0, 0.18, 0);
        setDelta("RightHand", 0.08, 0.25, 0);
        setDelta("LeftArm", -0.25, -0.25, -0.28);
        setDelta("LeftForeArm", 0, -0.55, 0);
        setDelta("LeftUpLeg", -0.62, 0.06, 0.16); setDelta("LeftLeg", 0.95, 0, 0);
        setDelta("RightUpLeg", 0.42, -0.06, -0.16); setDelta("RightLeg", 0.85, 0, 0);
      }

    } else if ((p.parryFxT || 0) > 0) {
      blend = 34;
      const elapsed = 0.34 - p.parryFxT;
      const deflect = phase(elapsed, 0, 0.075);
      const settle = phase(elapsed, 0.13, 0.34);
      emitTrail = elapsed > 0.02 && elapsed < 0.15;
      trailOut = 0xffd268; trailIn = 0xc82218;
      c._hipTargetPos.set(baseHip.x, 0.88, baseHip.z);
      setDelta("Hips", -0.04, 0.36, 0);
      setDelta("Spine", -0.06, 0.22, 0);
      setDelta("Spine2", -0.05, 0.24, 0);
      setDelta("Head", 0.06, -0.65, 0);
      setDelta("RightShoulder", 0, -0.18, -0.22);
      setDelta("RightArm", U.lerp(-0.62, -0.50, deflect), U.lerp(0.86, -0.47, deflect) + settle * 0.64, U.lerp(0.62, -0.62, deflect) + settle * 0.52);
      setDelta("RightForeArm", 0, 1.12 - deflect * 0.76 + settle * 0.25, 0);
      setDelta("RightHand", -0.52 + deflect * 0.42, -0.20, 0.25);
      setDelta("LeftArm", -0.55, 0.35, -0.55);
      setDelta("LeftForeArm", 0, -0.75, 0);
      setDelta("LeftUpLeg", -0.45, 0.10, 0.12); setDelta("LeftLeg", 0.56, 0, 0);
      setDelta("RightUpLeg", 0.48, -0.16, -0.12); setDelta("RightLeg", 0.32, 0, 0);

    } else if ((p.qFxT || 0) > 0) {
      // Skill Q · 墨痕剑气: Crisp Iaido Quick-Draw Horizontal Wave Slash!
      blend = 32;
      const elapsed = 0.36 - p.qFxT;
      emitTrail = elapsed < 0.17;
      trailOut = 0xf2e8d4; trailIn = 0x16161c;
      const s = phase(elapsed, 0, 0.14);
      c._hipTargetPos.set(baseHip.x, 0.83, baseHip.z);
      setDelta("Hips", 0.18, U.lerp(0.55, -0.48, s), 0);
      setDelta("Spine", 0.14, U.lerp(0.32, -0.30, s), 0);
      setDelta("Spine2", 0.10, U.lerp(0.30, -0.32, s), 0);
      setDelta("Head", -0.18, U.lerp(-0.92, 0.88, s), 0);
      setDelta("RightShoulder", 0, U.lerp(0.28, -0.28, s), 0.08);
      setDelta("RightArm", 0.12, U.lerp(1.42, -0.72, s), 0.36);
      setDelta("RightForeArm", 0, U.lerp(0.55, 0.16, s), 0);
      setDelta("RightHand", 0.05, 0.20, -0.18);
      setDelta("LeftArm", -0.35, -0.45, -0.92);
      setDelta("LeftForeArm", 0, -1.15, 0);
      setDelta("LeftUpLeg", -0.62, 0.08, 0.14); setDelta("LeftLeg", 0.72, 0, 0);
      setDelta("RightUpLeg", 0.58, -0.16, -0.14); setDelta("RightLeg", 0.35, 0, 0);

    } else if (p.state === "stagger") {
      const reaction = p.reaction || { kind: "light", duration: 0.24, angle: 0 };
      const f = 1 - p.t / reaction.duration;
      const impact = (1 - phase(f, 0.13, 0.97)) * (reaction.kind === "break" ? 1.35 : reaction.kind === "heavy" ? 1 : 0.65);
      const side = Math.sin(reaction.angle);
      blend = 31;
      c._hipTargetPos.set(baseHip.x + side * impact * 0.075, 0.90 - 0.1 * impact, baseHip.z);
      setDelta("Hips", -0.24 * impact, 0.18 * side * impact, -0.12 * side * impact);
      setDelta("Spine", -0.20 * impact, 0.13 * side * impact, 0);
      setDelta("Spine1", -0.16 * impact, 0, 0);
      setDelta("Spine2", -0.14 * impact, 0, 0);
      setDelta("Head", -0.25 * impact, -0.18 * side, 0.12 * side);
      setDelta("RightArm", -0.24 - 0.22 * impact, -0.35 * impact, 0.92 - 0.51 * impact);
      setDelta("RightForeArm", 0, 0.75, 0);
      setDelta("LeftArm", -0.30 - 0.22 * impact, 0.35 * impact, -0.94 + 0.54 * impact);
      setDelta("LeftForeArm", 0, -0.75, 0);
      setDelta("LeftUpLeg", -0.32, 0.08, 0.12); setDelta("LeftLeg", 0.48, 0, 0);
      setDelta("RightUpLeg", 0.34, -0.08, -0.12); setDelta("RightLeg", 0.42, 0, 0);

    } else if (p.guardOn) {
      // Grounded Diagonal Sword-Block Martial Guard Stance!
      blend = 22;
      const gSw = Math.sin(gait) * 0.58 * moveFac;
      const sideSw = Math.sin(gait) * locSide / 10.2 * 0.54;
      const recoil = p.blockFxT > 0 ? Math.sin(Math.PI * (1 - p.blockFxT / 0.16)) : 0;
      const raise = phase(p.guardT || 0, 0, 0.105);
      c._hipTargetPos.set(baseHip.x, 0.83 - recoil * 0.055 + Math.abs(Math.cos(gait)) * 0.052 * moveFac, baseHip.z);
      setDelta("Hips", 0.10, -0.28, 0);
      setDelta("Spine", 0.08, 0.10, 0);
      setDelta("Spine2", 0.06, 0.12, 0);
      setDelta("Head", -0.12, 0.08, 0);
      // Right hand holds sword diagonally across chest; left hand braces near wrist!
      setDelta("RightShoulder", 0, 0.22, 0.04);
      setDelta("RightArm", -0.32 - raise * 0.30 + recoil * 0.22, 0.42 + raise * 0.50, 0.9 - raise * 0.28);
      setDelta("RightForeArm", 0, 0.78 + raise * 0.54 - recoil * 0.35, 0);
      setDelta("RightHand", -0.32 - raise * 0.36, 0.25, 0.36 + recoil * 0.15);
      setDelta("LeftShoulder", 0, -0.22, -0.04);
      setDelta("LeftArm", -0.58, -0.82, -0.68);
      setDelta("LeftForeArm", 0, -1.25, 0);
      setDelta("LeftUpLeg", -0.39 + gSw, 0.10, 0.14 + sideSw); setDelta("LeftLeg", 0.52 + Math.max(0, -gSw), 0, 0); setDelta("LeftFoot", -0.16 - gSw * 0.5, 0, 0);
      setDelta("RightUpLeg", 0.33 - gSw, -0.18, -0.14 + sideSw); setDelta("RightLeg", 0.39 + Math.max(0, gSw), 0, 0); setDelta("RightFoot", 0.08 + gSw * 0.5, 0, 0);

    } else if (p.isSearching) {
      // Natural One-Knee Crouch Loot Animation!
      blend = 12;
      c._hipTargetPos.set(baseHip.x, 0.55, baseHip.z);
      setDelta("Hips", 0.22, 0.12, 0);
      setDelta("Spine", 0.20, 0, 0);
      setDelta("Spine1", 0.16, 0, 0);
      setDelta("Spine2", 0.12, 0, 0);
      setDelta("Head", 0.12, -0.10, 0);
      // Left hand reaches forward to rummage container; right hand rests sword low
      const rummage = Math.sin(time * 9);
      setDelta("LeftArm", -0.79 + rummage * 0.16, -0.25 + Math.cos(time * 9) * 0.18, -0.88);
      setDelta("LeftForeArm", 0, -0.65 - rummage * 0.22, 0);
      setDelta("LeftHand", -0.14, 0.15, rummage * 0.14);
      setDelta("RightArm", 0.35, -0.20, 1.05);
      setDelta("RightForeArm", 0, 0.55, 0);
      setDelta("RightHand", 0.35, -0.45, 0);
      setDelta("LeftUpLeg", -1.18, 0.08, 0.14); setDelta("LeftLeg", 1.58, 0, 0); setDelta("LeftFoot", -0.38, 0, 0);
      setDelta("RightUpLeg", 0.62, -0.10, -0.14); setDelta("RightLeg", 1.38, 0, 0); setDelta("RightFoot", 0.65, 0, 0);

    } else if (moveFac > 0.035 && !isStrafe) {
      blend = 18;
      sampleWalk();
      c._hipTargetPos.y -= 0.035 * moveFac;
      const swCyc = gait;
      const lean = locFwd < -0.35 ? -0.11 : 0.16;
      blendDelta("Spine", lean * moveFac, 0, 0, 0.72);
      blendDelta("Spine1", 0.16 * moveFac, -Math.cos(swCyc) * 0.12 * moveFac, 0, 0.72);
      blendDelta("Spine2", 0.14 * moveFac, -Math.cos(swCyc) * 0.14 * moveFac, 0, 0.75);
      blendDelta("Neck", -0.22 * moveFac, 0, 0, 0.85);
      blendDelta("Head", -0.20 * moveFac, 0, 0, 0.85);
      // Right Arm: iconic Wuxia 「背剑疾奔」 sword trailing cleanly diagonally back-right behind hip!
      setDelta("RightShoulder", 0, -0.18, 0.10);
      setDelta("RightArm", (locFwd < -0.35 ? 0.08 : 0.66) * moveFac + Math.sin(swCyc) * 0.18, -0.32, 0.96);
      setDelta("RightForeArm", 0, 0.24, 0);
      setDelta("RightHand", -0.14, U.lerp(-0.55, -1.32, moveFac), 0.12);
      // Left Arm: energetic athletic counter-pump!
      blendDelta("LeftShoulder", 0, 0, -0.08, 0.6);
      blendDelta("LeftArm", -Math.sin(swCyc) * 0.68 * moveFac - 0.15, -0.12, -1.06, 0.72);
      blendDelta("LeftForeArm", 0, -0.95 - Math.max(0, Math.sin(swCyc)) * 0.35, 0, 0.80);

    } else if (moveFac > 0.035 && isStrafe) {
      // Lock-On Directional Combat Strafe (eyes & blade locked onto target!)
      blend = 18;
      const cyc = gait;
      const dir = locSide > 0 ? 1 : -1;
      const sLat = Math.sin(cyc) * dir * U.lerp(0.12, 0.46, moveFac) * lateral;
      const lSwing = Math.max(0, Math.cos(cyc) * dir);
      const rSwing = Math.max(0, -Math.cos(cyc) * dir);
      c._hipTargetPos.set(baseHip.x + sLat * 0.08, 0.88 + Math.abs(Math.cos(cyc)) * 0.035, baseHip.z);
      setDelta("Hips", 0.10, -0.22, -dir * 0.08);
      setDelta("Spine", 0.08, 0.12, 0);
      setDelta("Spine2", 0.06, 0.14, 0);
      setDelta("Head", -0.08, -0.04, 0);
      setDelta("RightShoulder", 0, -0.08, 0.10);
      setDelta("RightArm", 0.25, -0.25, 1.02);
      setDelta("RightForeArm", 0, 0.55, 0);
      setDelta("RightHand", 0.28, -0.22, 0);
      setDelta("LeftShoulder", 0, -0.10, -0.08);
      setDelta("LeftArm", -0.45, -0.45, -0.98);
      setDelta("LeftForeArm", 0, -1.25, 0);
      setDelta("LeftUpLeg", -0.25 - lSwing * 0.34, 0.10, 0.18 + sLat); setDelta("LeftLeg", 0.28 + lSwing * 0.65, 0, 0);
      setDelta("RightUpLeg", 0.10 - rSwing * 0.38, -0.10, -0.18 + sLat); setDelta("RightLeg", 0.24 + rSwing * 0.65, 0, 0);
      setDelta("LeftFoot", -lSwing * 0.25, 0.08, -sLat * 0.28);
      setDelta("RightFoot", -rSwing * 0.25, -0.08, -sLat * 0.28);

    } else {
      // Heroic Coiled Wuxia Combat Idle Stance (侧身三七步 · 剑诀低剑待机 + 呼吸律动!)
      blend = 10;
      c._hipTargetPos.set(baseHip.x, (p.ready ? 0.87 : 0.91) + breath * 0.012, baseHip.z);
      setDelta("Hips", 0.04, -0.28, 0);
      setDelta("Spine", 0.04, 0.10, 0);
      setDelta("Spine1", 0.03 + breath * 0.015, 0.10, 0);
      setDelta("Spine2", 0.03 + breath * 0.018, 0.12, 0);
      setDelta("Neck", -0.04, -0.04, 0);
      setDelta("Head", -0.03, -0.04 + Math.sin(time * 0.85) * 0.06, 0);
      // Right Arm: poised low-outward by right flank gripping 「墨痕」 clear of legs!
      setDelta("RightShoulder", 0, -0.12, 0.10 + breath * 0.02);
      setDelta("RightArm", 0.26 + breath * 0.025, -0.44, 1.02);
      setDelta("RightForeArm", 0, 0.32, 0);
      setDelta("RightHand", 0.42, -0.58, 0.08);
      // Left Arm: raised in classic Chinese Wuxia 剑诀 sword-finger poise!
      setDelta("LeftShoulder", 0, -0.08, -0.10 - breath * 0.02);
      setDelta("LeftArm", (p.ready ? -0.44 : -0.15) + breath * 0.025, -0.42, -1.04);
      setDelta("LeftForeArm", 0, p.ready ? -1.28 : -0.73, 0);
      setDelta("LeftHand", -0.18, 0.12, 0.22);
      // Grounded asymmetric martial stance (left foot forward, right braced behind)
      setDelta("LeftUpLeg", -0.28, 0.12, 0.10);
      setDelta("LeftLeg", 0.36, 0, 0);
      setDelta("LeftFoot", -0.08, 0, 0);
      setDelta("RightUpLeg", 0.24, -0.22, -0.12);
      setDelta("RightLeg", 0.30, 0, 0);
      setDelta("RightFoot", -0.06, 0, 0);
    }

    if (p.pillFxT > 0 && p.state === "idle" && !p.guardOn && !p.isSearching && !p.qFxT && !p.parryFxT) {
      const elapsed = 0.40 - p.pillFxT;
      const drink = phase(elapsed, 0, 0.105) * (1 - phase(elapsed, 0.23, 0.40));
      blendDelta("LeftArm", -1.30, -0.78, -0.68, drink);
      blendDelta("LeftForeArm", -0.55, -1.45, 0.13, drink);
      blendDelta("LeftHand", 0.38, 0.25, -0.25, drink);
      blendDelta("Head", -0.16, 0.16, 0, drink);
    }
    if (p.extracting && p.state === "idle" && moveFac < 0.05 && !p.guardOn && !p.isSearching && !p.qFxT && !p.parryFxT) {
      blendDelta("RightArm", -0.60, 0.42, 0.96, 0.85);
      blendDelta("RightForeArm", 0, 1.10, 0, 0.85);
      blendDelta("RightHand", -0.80, -0.42, 0.12, 0.85);
      blendDelta("LeftForeArm", 0, -1.24, 0, 0.85);
      blendDelta("Head", 0.10, 0, 0, 0.75);
    }

    const k = 1 - Math.exp(-blend * dt);
    for (let i = 0; i < nJ; i++) {
      c.bones[i].quaternion.slerp(tQ[i], k);
    }
    c.bones[0].position.lerp(c._hipTargetPos, k);
    c.rigRoot.rotation.y = rigSpinY;
    groundRig(c, lift, dt);

    // Update 3D Dual-Tone Blade Slash Ribbon Trail directly from Rigged RightHand Sword!
    if (c.trail) {
      if (emitTrail && !p.dead) {
        c.weap.base.getWorldPosition(c._basePos);
        c.weap.tip.getWorldPosition(c._tipPos);
        c.trail.push(c._basePos, c._tipPos, trailOut, trailIn, dt);
      } else {
        c.trail.decay(dt);
      }
    }
  }

  // --------------------------------------------------------------------------
  // Build AAA Stylized Articulated 3D ARPG Character Rig
  // --------------------------------------------------------------------------
  CH.createCharacter = function (role, scene) {
    if (role === "player" && M.PLAYER_GLB_DATA) {
      return createRiggedPlayer(scene);
    }
    const specs = {
      player: { scale: 1.0,  bulk: 0.95, skin: 0xe5cab0, weapon: "sword",      trailHex: 0xd8dce4 },
      bandit: { scale: 0.98, bulk: 1.04, skin: 0xc99f7c, weapon: "saber",      trailHex: 0x383c44 },
      archer: { scale: 0.96, bulk: 0.90, skin: 0xdfc2a6, weapon: "crossbow",   trailHex: 0x8e1b14 },
      brute:  { scale: 1.20, bulk: 1.38, skin: 0xb68663, weapon: "axe",        trailHex: 0x1e2028 },
      boss:   { scale: 1.35, bulk: 1.18, skin: 0xd8c8b6, weapon: "greatsword", trailHex: 0xd9241a },
    }[role];

    const root = new THREE.Group();
    const rigRoot = new THREE.Group();
    rigRoot.scale.setScalar(specs.scale);
    root.add(rigRoot);

    const flashMats = [];
    const track = (m) => { flashMats.push(m); return m; };

    const mSkin   = track(TX.makeInkPBR({ color: specs.skin, roughness: 0.74, inkRim: 0.44 }));
    const mFace   = role === "player"
      ? track(TX.makeInkPBR({ map: TX.faceHero, roughness: 0.70, inkRim: 0.38 }))
      : role === "bandit"
      ? track(TX.makeInkPBR({ map: TX.faceBandit, roughness: 0.76, inkRim: 0.42 }))
      : role === "brute"
      ? track(TX.makeInkPBR({ map: TX.faceBrute, roughness: 0.78, inkRim: 0.45 }))
      : mSkin;
    const mHair   = track(TX.makeInkPBR({ color: 0x14151a, roughness: 0.52, metalness: 0.12, inkRim: 0.35, paperRim: 0.25 }));
    const mSilver = track(TX.makeInkPBR({ color: 0xc8c6be, roughness: 0.48, inkRim: 0.40 }));
    const mRed    = track(TX.makeInkPBR({ color: 0xa41d15, roughness: 0.54, inkRim: 0.52, paperRim: 0.22 }));
    const mGold   = track(TX.makeInkPBR({ color: 0xd6ae4c, roughness: 0.32, metalness: 0.78, inkRim: 0.36, paperRim: 0.30 }));
    const mIron   = track(TX.makeInkPBR({ color: 0x2c3038, roughness: 0.38, metalness: 0.70, inkRim: 0.52, paperRim: 0.28 }));
    const mDark   = track(TX.makeInkPBR({ color: 0x1b1d24, roughness: 0.74, inkRim: 0.52 }));
    const mOchre  = track(TX.makeInkPBR({ color: 0x947034, roughness: 0.78, inkRim: 0.50 }));
    const mSlate  = track(TX.makeInkPBR({ color: 0x45535e, roughness: 0.74, inkRim: 0.52 }));
    const mIvory  = track(TX.makeInkPBR({ color: 0xeee6d4, roughness: 0.78, inkRim: 0.42 }));
    const mSole   = track(TX.makeInkPBR({ color: 0xd8d0be, roughness: 0.88, inkRim: 0.30 }));

    let mTorso, mSleeve, mForearm, mPants, mShin, mBoot;
    if (role === "player") {
      // Crisp luminous ivory upper martial jacket; signature white-to-ink-black splash gradient belongs cleanly on lower skirt panels & back coat tail!
      mTorso   = mIvory;
      mSleeve  = mIvory;
      mForearm = mDark;
      mPants   = mDark;
      mShin    = track(TX.makeInkPBR({ color: 0x24262e, roughness: 0.80, inkRim: 0.50 }));
      mBoot    = mHair;
    } else if (role === "bandit") {
      mTorso   = track(TX.makeInkPBR({ map: TX.banditQuilt, bumpMap: TX.banditQuiltBump, bumpScale: 0.05, roughness: 0.85, inkRim: 0.56 }));
      mSleeve  = mSkin;
      mForearm = track(TX.makeInkPBR({ color: 0xa89d8a, roughness: 0.88, inkRim: 0.48 }));
      mPants   = track(TX.makeInkPBR({ color: 0x393d44, roughness: 0.84, inkRim: 0.52 }));
      mShin    = mOchre;
      mBoot    = track(TX.makeInkPBR({ color: 0x5c462e, roughness: 0.88, inkRim: 0.48 }));
    } else if (role === "archer") {
      mTorso   = track(TX.makeInkPBR({ map: TX.lamellar, bumpMap: TX.lamellarBump, bumpScale: 0.06, roughness: 0.72, inkRim: 0.54 }));
      mSleeve  = mSlate;
      mForearm = track(TX.makeInkPBR({ color: 0x3b2d20, roughness: 0.76, inkRim: 0.50 }));
      mPants   = mSlate;
      mShin    = track(TX.makeInkPBR({ color: 0xd0c6b2, roughness: 0.84, inkRim: 0.45 }));
      mBoot    = mHair;
    } else if (role === "brute") {
      mTorso   = mIron;
      mSleeve  = mSkin;
      mForearm = mIron;
      mPants   = track(TX.makeInkPBR({ color: 0x4c463e, roughness: 0.84, inkRim: 0.55 }));
      mShin    = mIron;
      mBoot    = mHair;
    } else {
      mTorso   = track(TX.makeInkPBR({ map: TX.dragonScale, bumpMap: TX.dragonScaleBump, bumpScale: 0.06, roughness: 0.52, metalness: 0.32, inkRim: 0.54, paperRim: 0.22 }));
      mSleeve  = mDark;
      mForearm = mIron;
      mPants   = mDark;
      mShin    = mIron;
      mBoot    = mHair;
    }

    const b = specs.bulk;

    // 1. Pelvis / Hips Root
    const hips = new THREE.Group();
    hips.position.y = 0.93;
    rigRoot.add(hips);
    hips.add(makeSculptedLimb([[0.125 * b, -0.05], [0.155 * b, 0.02], [0.140 * b, 0.11]], mPants, 14, 1.06, 0.76));

    // 2. Sculpted Athletic Spine + Chest (separate waist & upper chest pivots for real martial torso twist!)
    const spine = new THREE.Group();
    spine.position.y = 0.08;
    hips.add(spine);
    spine.add(makeSculptedLimb([
      [0.132 * b, -0.02], [0.128 * b, 0.10], [0.158 * b, 0.24],
    ], mTorso, 16, 1.06, 0.76));

    const chest = new THREE.Group();
    chest.position.y = 0.22;
    spine.add(chest);
    chest.add(makeSculptedLimb([
      [0.156 * b, -0.02], [0.205 * b, 0.14], [0.222 * b, 0.28], [0.135 * b, 0.35], [0.068 * b, 0.37],
    ], mTorso, 16, 1.08, 0.75));

    // 3. Neck & Sculpted Head with Painted Stylized Wuxia Face!
    const neck = new THREE.Group();
    neck.position.set(0, 0.35, 0);
    chest.add(neck);
    neck.add(makeSculptedLimb([[0.062 * b, -0.01], [0.052 * b, 0.05], [0.054 * b, 0.11]], mSkin, 10));

    const head = new THREE.Group();
    head.position.set(0, 0.14, 0.006);
    neck.add(head);
    const skull = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.112, 20, 16), mFace));
    // Align u=0.5 front face cleanly onto local +Z!
    skull.rotation.y = -Math.PI * 0.5;
    skull.scale.set(0.95, 1.08, 0.88);
    head.add(skull);

    // 4. Sculpted Tapered Anatomical Arms (Smooth Rounded Deltoid -> Bicep -> Elbow -> Bracer Forearm -> Hand)
    const makeArm = (sgn) => {
      const sh = new THREE.Group();
      sh.position.set(sgn * 0.200 * b, 0.265, 0);
      chest.add(sh);
      sh.add(makeSculptedLimb([
        [0.044 * b, -0.28], [0.056 * b, -0.15], [0.072 * b, -0.02], [0.062 * b, 0.045], [0.024 * b, 0.066],
      ], mSleeve, 12, 1.0, 0.94));

      const el = new THREE.Group();
      el.position.y = -0.28;
      sh.add(el);
      el.add(makeSculptedLimb([
        [0.036 * b, -0.25], [0.046 * b, -0.14], [0.054 * b, -0.04], [0.042 * b, 0.02],
      ], mForearm, 12, 0.96, 0.96));

      const hand = new THREE.Group();
      hand.position.y = -0.26;
      el.add(hand);
      const palm = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.042 * b, 10, 8), mSkin));
      palm.scale.set(0.82, 1.18, 0.65);
      hand.add(palm);
      return { sh, el, hand };
    };
    const armL = makeArm(1);
    const armR = makeArm(-1);

    const weap = buildWeapon(specs.weapon);
    armR.hand.add(weap.group);

    // 5. Sculpted Tapered Legs + Martial Boots (Zero Box Feet!)
    const makeLeg = (sgn) => {
      const hip = new THREE.Group();
      hip.position.set(sgn * 0.112 * b, -0.01, 0);
      hips.add(hip);
      hip.add(makeSculptedLimb([
        [0.056 * b, -0.45], [0.072 * b, -0.24], [0.088 * b, -0.05], [0.068 * b, 0.03],
      ], mPants, 12, 0.96, 1.04));

      const kn = new THREE.Group();
      kn.position.y = -0.45;
      hip.add(kn);
      kn.add(makeSculptedLimb([
        [0.042 * b, -0.42], [0.062 * b, -0.22], [0.058 * b, -0.04], [0.048 * b, 0.02],
      ], mShin, 12, 0.94, 1.04));

      const an = new THREE.Group();
      an.position.y = -0.42;
      kn.add(an);
      an.add(makeMartialBoot(b, mBoot, mSole));
      return { hip, kn, an };
    };
    const legL = makeLeg(1);
    const legR = makeLeg(-1);

    // Dynamic Spring-Physics Chains & Articulated Coat Panels!
    const chains = [];
    const skirtPanels = [];
    const feathers = [];
    let bossLight = null;

    // Helper: hinged articulated flared coat skirt panel (swings cleanly with legs, zero clipping!)
    const addCoatPanel = (x, z, ry, wTop, wBot, len, mat, legRef) => {
      const piv = new THREE.Group();
      piv.position.set(x, 0.05, z);
      piv.rotation.y = ry;
      const geo = new THREE.BufferGeometry();
      const th = 0.015;
      const p = [
        -wTop, 0, th,   wTop, 0, th,   wBot, -len, th + 0.09,  -wBot, -len, th + 0.09,
        -wTop, 0, -th,  wTop, 0, -th,  wBot, -len, -th + 0.09, -wBot, -len, -th + 0.09,
      ];
      const idx = [0, 3, 1, 1, 3, 2, 5, 6, 4, 4, 6, 7, 0, 4, 3, 3, 4, 7, 1, 2, 5, 5, 2, 6];
      geo.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
      geo.setIndex(idx);
      geo.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0], 2));
      geo.computeVertexNormals();
      piv.add(shadow(new THREE.Mesh(geo, mat)));
      hips.add(piv);
      skirtPanels.push({ piv, legRef, baseX: 0.06 });
      return piv;
    };

    // ==================== Role-Specific Sculpted Costumes ====================
    if (role === "player") {
      const mSkirt = track(TX.makeInkPBR({ map: TX.playerTunic, roughness: 0.72, inkRim: 0.50 }));
      const mShawl = track(TX.makeInkPBR({ map: TX.craneShawl, roughness: 0.65, inkRim: 0.52, paperRim: 0.24 }));

      // 4 Articulated Split White-to-Ink-Black Wuxia Coat Panels (never clip legs!)
      addCoatPanel( 0.07,  0.12,  0.22, 0.10, 0.17, 0.62, mSkirt, legL);
      addCoatPanel(-0.07,  0.12, -0.22, 0.10, 0.17, 0.62, mSkirt, legR);
      addCoatPanel( 0.16, -0.02,  1.45, 0.11, 0.16, 0.58, mSkirt, legL);
      addCoatPanel(-0.16, -0.02, -1.45, 0.11, 0.16, 0.58, mSkirt, legR);
      // Flowing multi-segment back coat tail driven by SpringChain!
      const backCoatPiv = new THREE.Group();
      backCoatPiv.position.set(0, 0.04, -0.13);
      hips.add(backCoatPiv);
      chains.push(new SpringChain(backCoatPiv, 3, 0.22, 0.16, 0.24, mSkirt, { stiffness: 16, damping: 7, baseTiltX: 0.16, phase: 0.4 }));

      // Draped Crane-Cloud Embroidered Half-Shawl hugging left shoulder cleanly!
      const shGeo = new THREE.SphereGeometry(0.18, 16, 12, 0, Math.PI * 1.45, 0, Math.PI * 0.64);
      const shawl = shadow(new THREE.Mesh(shGeo, mShawl));
      shawl.scale.set(0.95, 1.18, 0.92);
      shawl.position.set(0.12, 0.25, 0.0);
      shawl.rotation.z = -0.24;
      chest.add(shawl);

      // Crisp V-Cross-Collar Lapels (交领右衽)
      const lapL = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.34, 0.024), mIvory));
      lapL.position.set(0.035, 0.20, 0.135); lapL.rotation.z = -0.32;
      const lapR = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.26, 0.020), mIvory));
      lapR.position.set(-0.045, 0.22, 0.130); lapR.rotation.z = 0.32;
      chest.add(lapL, lapR);

      // Layered Vermilion Sash + Antique Bronze Ink Seal + Sculpted Hip Scabbard (腰间墨鞘)!
      spine.add(makeSculptedLimb([[0.155, -0.04], [0.148, 0.04], [0.150, 0.11]], mRed, 16, 1.08, 0.80));
      spine.add(shadow(new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.062, 0.024), mGold)).translateX(0.115).translateY(-0.04).translateZ(0.14));
      // Hip Scabbard strapped diagonally at left waist (+X = left hip)
      const scab = new THREE.Group();
      scab.position.set(0.20, 0.02, -0.02);
      scab.rotation.set(0.45, 0.12, -0.15);
      scab.add(shadow(new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.052, 1.02), mDark)));
      scab.add(new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.060, 0.08), mGold).translateZ(0.48));
      scab.add(new THREE.Mesh(new THREE.BoxGeometry(0.040, 0.060, 0.07), mGold).translateZ(-0.48));
      hips.add(scab);

      // Twin 5-Segment Spring-Physics Vermilion Silk Ribbons (whip dramatically during combos!)
      for (const sgn of [-1, 1]) {
        const rp = new THREE.Group();
        rp.position.set(sgn * 0.095, 0.04, -0.14);
        hips.add(rp);
        chains.push(new SpringChain(rp, 5, 0.165, 0.024, 0.036, mRed, { stiffness: 11, damping: 4.8, baseTiltX: 0.24, baseTiltZ: sgn * 0.16, phase: sgn * 1.4, thickness: 0.008 }));
      }
      // Front crimson seal tassel
      const ftPiv = new THREE.Group();
      ftPiv.position.set(0.115, -0.06, 0.14);
      spine.add(ftPiv);
      chains.push(new SpringChain(ftPiv, 3, 0.13, 0.016, 0.010, mRed, { stiffness: 15, damping: 5.5, baseTiltX: -0.08, phase: 2.2, thickness: 0.006 }));

      // Volumetric Sculpted Wuxia Hair + Sweeping Bangs + 4-Segment Spring High Ponytail!
      const hCap = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.124, 16, 14), mHair));
      hCap.scale.set(0.96, 1.06, 1.04);
      hCap.position.set(0, 0.026, -0.018);
      head.add(hCap);
      // Asymmetric sweeping bangs & cheek framing locks
      head.add(makeHairLock(0.14, 0.026, 0.025, -0.035, mHair).translateY(0.11).translateZ(0.092));
      head.add(makeHairLock(0.22, 0.024, 0.018,  0.025, mHair).translateX( 0.088).translateY(0.08).translateZ(0.045));
      head.add(makeHairLock(0.22, 0.024, 0.018, -0.025, mHair).translateX(-0.088).translateY(0.08).translateZ(0.045));
      // Topknot bun + silver hairpin + crimson hair tie
      head.add(shadow(new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), mHair)).translateY(0.145).translateZ(-0.048));
      head.add(new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.004, 0.22, 8), mSilver).rotateZ(Math.PI * 0.5).translateY(0.15).translateZ(-0.048));
      head.add(new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.011, 8, 14), mRed).rotateX(Math.PI * 0.42).translateY(0.122).translateZ(-0.062));
      const ptPiv = new THREE.Group();
      ptPiv.position.set(0, 0.118, -0.095);
      head.add(ptPiv);
      chains.push(new SpringChain(ptPiv, 4, 0.16, 0.042, 0.012, mHair, { stiffness: 13, damping: 5.2, baseTiltX: 0.26, phase: 0.8, thickness: 0.028 }));
      const hrPiv = new THREE.Group();
      hrPiv.position.set(0.03, 0.11, -0.095);
      head.add(hrPiv);
      chains.push(new SpringChain(hrPiv, 3, 0.13, 0.014, 0.018, mRed, { stiffness: 10, damping: 4.5, baseTiltX: 0.30, baseTiltZ: 0.22, phase: 1.9, thickness: 0.006 }));

    } else if (role === "bandit") {
      // Crow-feather boiled-leather left pauldron + folded neck scarf + spiky hair + fluttering red headband!
      const pau = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10), mDark));
      pau.scale.set(1.05, 0.72, 1.12);
      pau.position.set(0.24, 0.30, 0);
      chest.add(pau);
      for (let i = 0; i < 4; i++) {
        const f = makeFeather(0.25, 0.036, mHair);
        f.position.set(0.29, 0.27, (i - 1.5) * 0.05);
        f.rotation.z = -1.18;
        chest.add(f);
      }
      chest.add(shadow(new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.042, 8, 16), mHair)).rotateX(Math.PI * 0.5).translateY(0.35));
      spine.add(makeSculptedLimb([[0.165, -0.04], [0.162, 0.04], [0.165, 0.11]], mOchre, 14, 1.08, 0.80));
      addCoatPanel(0, 0.14, 0, 0.08, 0.11, 0.34, mOchre, legL);

      head.add(shadow(new THREE.Mesh(new THREE.SphereGeometry(0.122, 14, 12), mHair)).translateY(0.026).translateZ(-0.016));
      head.add(new THREE.Mesh(new THREE.TorusGeometry(0.116, 0.018, 6, 16), mRed).rotateX(Math.PI * 0.5).translateY(0.055));
      for (let i = 0; i < 5; i++) {
        head.add(makeHairLock(0.14, 0.022, -0.06, (i - 2) * 0.03, mHair).translateY(0.14).translateZ(-0.03).rotateX(-1.8));
      }
      const hbPiv = new THREE.Group();
      hbPiv.position.set(0, 0.055, -0.115);
      head.add(hbPiv);
      chains.push(new SpringChain(hbPiv, 3, 0.12, 0.016, 0.010, mRed, { stiffness: 10, damping: 4.5, baseTiltX: 0.45, phase: 1.1, thickness: 0.006 }));

    } else if (role === "archer") {
      // Narrow-brimmed woven bamboo hat + 3 crow feathers + face half-mask + capelet + hip quiver with red bolts!
      const mHat = track(TX.makeInkPBR({ map: TX.woodColor, color: 0x7d6c52, roughness: 0.86, inkRim: 0.55 }));
      const hat = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.17, 24), mHat));
      hat.position.set(0, 0.135, 0);
      head.add(hat);
      for (let i = 0; i < 3; i++) {
        const f = makeFeather(0.24, 0.030, mHair);
        f.position.set(0.03, 0.18, -0.02);
        f.rotation.set(-0.2, 0, -0.32 - i * 0.28);
        head.add(f);
      }
      head.add(shadow(new THREE.Mesh(new THREE.SphereGeometry(0.118, 14, 12), mHair)).translateY(0.02).translateZ(-0.01));
      head.add(shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.088, 0.095, 14), mSlate)).translateY(-0.028).translateZ(0.014));
      chest.add(shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.28, 0.26, 16, 1, true), mDark)).translateY(0.24));
      const quiver = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.45, 10), mOchre));
      quiver.position.set(0.09, 0.12, -0.18);
      quiver.rotation.z = 0.62;
      spine.add(quiver);
      addCoatPanel(0, 0.12, 0, 0.14, 0.18, 0.42, mSlate, legL);
      addCoatPanel(0, -0.12, Math.PI, 0.14, 0.18, 0.42, mSlate, legR);

    } else if (role === "brute") {
      // Heavy 2-Tier Wrought-Iron Pauldrons + Embossed Bronze Taotie Shield + Rope/Chains + Armored Tassets!
      for (const sgn of [-1, 1]) {
        for (let t = 0; t < 2; t++) {
          const p = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.16 - t * 0.02, 14, 10), mIron));
          p.scale.set(1.02, 0.66, 1.15);
          p.position.set(sgn * (0.28 * b + t * 0.045), 0.31 - t * 0.075, 0);
          p.rotation.z = sgn * -(0.28 + t * 0.26);
          chest.add(p);
        }
      }
      const mTaotie = track(TX.makeInkPBR({ map: TX.taotie, bumpMap: TX.taotieBump, bumpScale: 0.07, roughness: 0.35, metalness: 0.76, inkRim: 0.42 }));
      const shield = shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.15, 0.048, 20), mTaotie));
      shield.rotation.x = Math.PI * 0.5;
      shield.position.set(0, 0.04, 0.165 * b);
      spine.add(shield);
      spine.add(shadow(new THREE.Mesh(new THREE.TorusGeometry(0.195 * b, 0.036, 8, 18), mIvory)).rotateX(Math.PI * 0.5).translateY(0.02));
      addCoatPanel(0, 0.15 * b, 0, 0.11, 0.14, 0.46, mRed, legL);
      addCoatPanel( 0.21 * b, 0,  Math.PI * 0.5, 0.13, 0.16, 0.44, mPants, legL);
      addCoatPanel(-0.21 * b, 0, -Math.PI * 0.5, 0.13, 0.16, 0.44, mPants, legR);
      // Wild beard + bronze forehead circlet + spring braided mane
      head.add(shadow(new THREE.Mesh(new THREE.SphereGeometry(0.125, 14, 12), mHair)).translateY(0.03).translateZ(-0.015));
      head.add(shadow(new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), mHair)).translateY(-0.055).translateZ(0.04));
      head.add(new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.018, 6, 16), mGold).rotateX(Math.PI * 0.5).translateY(0.055));
      const manePiv = new THREE.Group();
      manePiv.position.set(0, 0.04, -0.11);
      head.add(manePiv);
      chains.push(new SpringChain(manePiv, 3, 0.16, 0.065, 0.025, mHair, { stiffness: 16, damping: 7, baseTiltX: 0.18, thickness: 0.035 }));

    } else if (role === "boss") {
      // 寒鸦寨主 · 厉青崖: Fractured Bone Crow-Beak Mask + Glowing Crimson Eyes + Gold Dragon Pauldrons + 8 Oscillating Raven Feathers + 3-Panel Multi-Segment Spring Obsidian Cape!
      const mMask = track(TX.makeInkPBR({ map: TX.boneMaskTex, roughness: 0.50, inkRim: 0.48 }));
      const mGlowEye = new THREE.MeshBasicMaterial({ color: 0xff2618 });
      const mCape = track(TX.makeInkPBR({ color: 0x15161c, roughness: 0.72, inkRim: 0.52, paperRim: 0.20 }));

      const mask = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.118, 16, 14), mMask));
      mask.scale.set(0.92, 0.90, 0.72);
      mask.position.set(0, 0.012, 0.054);
      head.add(mask);
      const beak = shadow(new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.16, 8), mMask));
      beak.rotation.x = Math.PI * 0.62;
      beak.position.set(0, -0.026, 0.148);
      head.add(beak);
      for (const sgn of [-1, 1]) {
        const sock = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), mHair);
        sock.scale.set(1.35, 0.7, 0.5);
        sock.position.set(sgn * 0.042, 0.025, 0.118);
        head.add(sock);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 8, 6), mGlowEye);
        eye.scale.set(1.35, 0.52, 0.52);
        eye.position.set(sgn * 0.042, 0.025, 0.128);
        head.add(eye);
      }
      // Silver-streaked mane + iron crown
      head.add(shadow(new THREE.Mesh(new THREE.SphereGeometry(0.128, 14, 12), mHair)).translateY(0.032).translateZ(-0.02));
      head.add(shadow(new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.09, 12), mIron)).translateY(0.155).translateZ(-0.02));
      head.add(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.005, 0.22, 6), mGold).rotateZ(Math.PI * 0.5).translateY(0.165).translateZ(-0.02));
      const bHairPiv = new THREE.Group();
      bHairPiv.position.set(0, 0.04, -0.115);
      head.add(bHairPiv);
      chains.push(new SpringChain(bHairPiv, 4, 0.16, 0.085, 0.032, mHair, { stiffness: 14, damping: 6, baseTiltX: 0.20, thickness: 0.025 }));
      chains.push(new SpringChain(bHairPiv, 3, 0.16, 0.024, 0.010, mSilver, { stiffness: 12, damping: 5, baseTiltX: 0.24, baseTiltZ: 0.12, phase: 1.5, thickness: 0.012 }));

      // Gold Dragon-Scale Shoulder Pauldrons & Ivory Cross-Collar
      for (const sgn of [-1, 1]) {
        const gp = shadow(new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), mGold));
        gp.scale.set(1.05, 0.72, 1.16);
        gp.position.set(sgn * 0.28, 0.30, 0);
        chest.add(gp);
      }
      const bColL = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.34, 0.024), mIvory));
      bColL.position.set(0.04, 0.20, 0.148); bColL.rotation.z = -0.32;
      const bColR = shadow(new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.30, 0.024), mIvory));
      bColR.position.set(-0.04, 0.22, 0.144); bColR.rotation.z = 0.32;
      chest.add(bColL, bColR);

      // Vermilion Waist Sash + Gold Buckle + Articulated Obsidian Warlord Skirt
      spine.add(makeSculptedLimb([[0.175, -0.04], [0.168, 0.05], [0.172, 0.13]], mRed, 16, 1.08, 0.80));
      spine.add(new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.082, 0.032), mGold).translateY(0.04).translateZ(0.16));
      addCoatPanel( 0.09, 0.14,  0.24, 0.12, 0.21, 0.74, mCape, legL);
      addCoatPanel(-0.09, 0.14, -0.24, 0.12, 0.21, 0.74, mCape, legR);

      // 8 Dramatic Independently Oscillating Black Crow-Feather Plumes
      const fan = new THREE.Group();
      fan.position.set(0, 0.28, -0.14);
      chest.add(fan);
      for (let i = 0; i < 8; i++) {
        const sgn = i < 4 ? 1 : -1;
        const k = i % 4;
        const fp = new THREE.Group();
        fp.add(makeFeather(0.56 + (3 - k) * 0.085, 0.062, mHair));
        fp.position.set(sgn * (0.08 + k * 0.045), 0.03 - k * 0.03, 0);
        fp.rotation.z = sgn * -(0.26 + k * 0.30);
        fp.rotation.x = -0.26;
        fp.userData.baseZ = fp.rotation.z;
        fan.add(fp);
        feathers.push(fp);
      }

      // 3-Panel Multi-Segment Billowing Spring Obsidian Cloak!
      for (const [cx, wid, ph] of [[-0.22, 0.13, 0.2], [0, 0.21, 1.1], [0.22, 0.13, 2.0]]) {
        const cp = new THREE.Group();
        cp.position.set(cx, 0.32, -0.16);
        chest.add(cp);
        chains.push(new SpringChain(cp, 5, 0.27, wid, wid * 1.32, mCape, { stiffness: 10, damping: 4.6, baseTiltX: 0.22, baseTiltZ: cx * 0.45, phase: ph, thickness: 0.012 }));
      }

      bossLight = new THREE.PointLight(0xd9241a, 2.0, 11, 1.8);
      bossLight.position.set(0, 1.5, 0);
      rigRoot.add(bossLight);
    }

    // Grounded Ink Contact Shadow Disc
    const shBlob = new THREE.Mesh(
      new THREE.PlaneGeometry(1.55 * specs.scale, 1.55 * specs.scale),
      new THREE.MeshBasicMaterial({ map: TX.wispTex, color: 0x101014, transparent: true, opacity: 0.48, depthWrite: false })
    );
    shBlob.rotation.x = -Math.PI * 0.5;
    shBlob.position.y = 0.035;
    root.add(shBlob);

    const trail = role === "player" || role === "boss" || role === "bandit"
      ? new RibbonTrail(scene, role === "player" ? 18 : 14, specs.trailHex)
      : null;

    return {
      root, rigRoot, hips, spine, chest, neck, head, armL, armR, legL, legR, weap,
      chains, skirtPanels, feathers, bossLight, trail, role, scale: specs.scale, flashMats,
      prevFace: 0,
      _basePos: new THREE.Vector3(),
      _tipPos: new THREE.Vector3(),
      setFlash(hex, intensity) {
        for (const m of flashMats) {
          if (m.emissive) { m.emissive.setHex(hex); m.emissiveIntensity = intensity; }
        }
      },
      setOpacity(a) {
        const tr = a < 0.99;
        for (const m of flashMats) { m.transparent = tr; m.opacity = a; }
      },
      dispose() {
        scene.remove(root);
        if (trail) trail.dispose(scene);
      },
    };
  };

  // --------------------------------------------------------------------------
  // AAA 3D ARPG Pose-Blended Skeletal Animation Engine (Player)
  // --------------------------------------------------------------------------
  CH.animatePlayer = function (c, p, time, dt = 0.016) {
    if (c.isRiggedGLB) {
      return animateRiggedPlayer(c, p, time, dt);
    }
    const turnRate = U.angDiff(c.prevFace, p.face || 0) / Math.max(0.004, dt);
    c.prevFace = p.face || 0;

    const moveFac = U.clamp((p.spd || 0) / 9.5, 0, 1);
    const cyc = time * 12.2;
    const breath = Math.sin(time * 2.6);

    // Compute local forward & strafe speed when locked-on for authentic directional footwork!
    const sinF = Math.sin(p.face || 0), cosF = Math.cos(p.face || 0);
    const locFwd = (p.vx || 0) * sinF + (p.vz || 0) * cosF;
    const locSide = (p.vx || 0) * (-cosF) + (p.vz || 0) * sinF;
    const isStrafe = Math.abs(locSide) > Math.abs(locFwd) * 0.75 && moveFac > 0.2;

    // Target pose variables (damped smoothly into every joint!)
    let blend = 14;
    let hipY = 0.87, hipRx = 0, hipRy = 0, hipRz = 0;
    let spRx = 0.05, spRy = 0, spRz = 0;
    let chRx = 0.04, chRy = 0, chRz = 0;
    let hdRx = 0, hdRy = 0;
    let lSh = [0, 0, 0], lEl = -0.5, rSh = [0, 0, 0], rEl = -0.45, wp = [0.22, 0, 0];
    let lHip = [0, 0, 0], lKn = 0.15, lAn = 0;
    let rHip = [0, 0, 0], rKn = 0.15, rAn = 0;

    let emitTrail = false;
    let trailOut = 0xece4d0, trailIn = 0x121218;
    let clothBurst = 0;

    if (p.dead) {
      blend = 8;
      const d = U.clamp((p.deadT || 0) * 1.8, 0, 1);
      hipY = U.lerp(0.87, 0.17, d);
      hipRx = d * 1.48;
      lSh = [-0.4, 0, 0.95 * d]; rSh = [-0.4, 0, -0.95 * d];
      lKn = 0.25; rKn = 0.35;
    } else if (p.state === "dodge") {
      // Acrobatic Wuxia Qinggong Slide-Dash (燕子抄水!)
      blend = 26;
      clothBurst = 2.0;
      hipY = 0.60;
      spRx = 0.42; chRx = 0.36; hdRx = -0.52;
      hipRy = -0.35; chRy = 0.25;
      rSh = [0.85, -0.3, -0.45]; rEl = -0.25; wp = [0.45, 0, 0];
      lSh = [-0.95, 0.3, 0.55]; lEl = -0.65;
      lHip = [-0.95, 0, 0.08]; lKn = 1.15;
      rHip = [0.85, 0, -0.08]; rKn = 0.35;
    } else if (p.state === "attack" && p.swing) {
      blend = 30;
      clothBurst = 1.6;
      const f = U.clamp(p.t / p.swing.dur, 0, 1);
      emitTrail = p.t >= p.swing.a0 * 0.55 && p.t <= p.swing.a1 + 0.10;

      if (p.combo === 0) {
        // Combo 1: 3-Phase Diagonal Slash (Anticipation -> Explosive Cut -> Follow-through)
        if (f < 0.24) {
          const a = U.ease.out(f / 0.24);
          hipY = 0.80; spRy = -0.55 * a; chRy = -0.65 * a; spRx = 0.14;
          rSh = [-1.45 * a, -0.4, -1.25 * a]; rEl = -0.55;
          lSh = [-0.65, 0.4, 0.45]; lEl = -0.95;
          lHip = [-0.45, 0, 0]; lKn = 0.55; rHip = [0.42, 0, 0]; rKn = 0.25;
        } else {
          const s = U.ease.outCubic(U.clamp((f - 0.24) / 0.45, 0, 1));
          hipY = 0.82; spRy = U.lerp(-0.55, 0.55, s); chRy = U.lerp(-0.65, 0.82, s); spRx = 0.22;
          rSh = [-1.18, 0.35, U.lerp(-1.25, 1.15, s)]; rEl = -0.22; wp = [0.08, 0, -0.38];
          lSh = [0.45 * s, -0.3, 0.72]; lEl = -0.55;
          lHip = [-0.55, 0, 0]; lKn = 0.65; rHip = [0.55, 0, 0]; rKn = 0.20;
        }
      } else if (p.combo === 1) {
        // Combo 2: Reverse Upward Flowing Cleave (回风挑斩!)
        trailOut = 0xf2e8d4;
        if (f < 0.22) {
          const a = U.ease.out(f / 0.22);
          hipY = 0.78; spRy = 0.62 * a; chRy = 0.72 * a; spRx = 0.24;
          rSh = [-0.65, 0.55, 1.15]; rEl = -0.35;
          lSh = [-0.85, -0.3, 0.5]; lEl = -0.7;
          lHip = [-0.42, 0, 0]; lKn = 0.58; rHip = [0.48, 0, 0]; rKn = 0.28;
        } else {
          const s = U.ease.outCubic(U.clamp((f - 0.22) / 0.46, 0, 1));
          hipY = 0.88 + Math.sin(s * Math.PI) * 0.10;
          spRy = U.lerp(0.62, -0.58, s); chRy = U.lerp(0.72, -0.78, s); spRx = U.lerp(0.24, -0.05, s);
          rSh = [U.lerp(-0.65, -2.05, s), -0.35, U.lerp(1.15, -1.05, s)]; rEl = -0.20; wp = [-0.15, 0, 0.42];
          lSh = [-0.35, 0.25, 0.85]; lEl = -0.65;
          lHip = [0.35, 0, 0]; lKn = 0.25; rHip = [-0.55, 0, 0]; rKn = 0.58;
        }
      } else {
        // Combo 3 (Heavy): Leaping 360° Ink & Vermilion Whirlwind Finisher!
        trailOut = 0xe32b1e; trailIn = 0x16161c;
        clothBurst = 2.8;
        const spin = U.ease.outCubic(U.clamp((f - 0.14) / 0.58, 0, 1));
        hipY = 0.86 + Math.sin(Math.min(1, f / 0.82) * Math.PI) * 0.68;
        hipRy = spin * U.TAU;
        spRx = 0.26; chRx = 0.14;
        rSh = [-1.42, 0.15, -1.35]; rEl = -0.15; wp = [0.02, 0, -0.18];
        lSh = [-1.15, -0.25, 1.15]; lEl = -0.45;
        lHip = [-0.52, 0, 0.14]; lKn = 0.85; rHip = [0.42, 0, -0.14]; rKn = 0.72;
      }
    } else if (p.state === "cast") {
      // Skill E · 墨爆: High Athletic Somersault Plunge Slam!
      blend = 28;
      clothBurst = 3.0;
      emitTrail = true; trailOut = 0xe32b1e; trailIn = 0x141418;
      const f = U.clamp(p.t / 0.5, 0, 1);
      if (f < 0.56) {
        const up = Math.sin((f / 0.56) * Math.PI);
        hipY = 0.90 + up * 1.38;
        spRx = -0.35 + f * 1.4;
        rSh = [-2.75, 0.15, -0.2]; rEl = -0.25;
        lSh = [-2.65, -0.15, 0.2]; lEl = -0.35;
        wp = [0.35, 0, 0];
        lHip = [-0.75, 0, 0]; lKn = 1.25; rHip = [0.35, 0, 0]; rKn = 0.85;
      } else {
        hipY = 0.54; spRx = 0.42; chRx = 0.28;
        rSh = [-0.85, 0.2, -0.12]; rEl = -0.35; wp = [1.28, 0, 0];
        lSh = [-0.45, -0.2, 0.75]; lEl = -0.55;
        lHip = [-0.95, 0, 0.1]; lKn = 1.45; rHip = [0.75, 0, -0.1]; rKn = 0.95;
      }
    } else if ((p.parryFxT || 0) > 0) {
      // Dramatic Perfect Parry Sword-Deflection Riposte Flourish!
      blend = 34;
      clothBurst = 2.2;
      emitTrail = true; trailOut = 0xffd268; trailIn = 0xc82218;
      hipY = 0.84; spRy = 0.58; chRy = 0.48; spRx = -0.12;
      rSh = [-1.95, 0.35, -0.95]; rEl = -0.22; wp = [-0.25, 0, 0.35];
      lSh = [-0.75, -0.4, 0.95]; lEl = -0.55;
      lHip = [-0.42, 0, 0.08]; lKn = 0.52; rHip = [0.46, 0, -0.08]; rKn = 0.26;
    } else if (p.state === "stagger") {
      blend = 20;
      hipY = 0.80; spRx = -0.32; chRx = -0.22;
      lSh = [-0.55, 0, 0.95]; lEl = -0.5;
      rSh = [-0.55, 0, -0.95]; rEl = -0.5;
      lHip = [-0.3, 0, 0]; lKn = 0.45; rHip = [0.35, 0, 0]; rKn = 0.35;
    } else if (p.guardOn) {
      // Grounded Martial Guard Stance (sword angled diagonally across chest!)
      blend = 24;
      hipY = 0.78 + Math.abs(Math.sin(cyc * 0.6)) * 0.03 * moveFac;
      hipRy = -0.28; spRy = -0.18; chRy = 0.14; spRx = 0.14;
      rSh = [-1.28, 0.58, 0.42]; rEl = -1.25; wp = [0.15, 0.85, 1.38];
      lSh = [-1.12, -0.45, -0.18]; lEl = -1.15;
      const gSw = Math.sin(cyc * 0.65) * 0.35 * moveFac;
      lHip = [-0.48 + gSw, 0, 0.08]; lKn = 0.62; rHip = [0.42 - gSw, 0, -0.08]; rKn = 0.42;
    } else if (p.isSearching) {
      // Kneeling Crouch Loot Animation!
      blend = 12;
      hipY = 0.54; spRx = 0.42; chRx = 0.25;
      lSh = [-0.95 + Math.sin(time * 8) * 0.12, 0.25, -0.15]; lEl = -0.75;
      rSh = [0.35, -0.2, -0.35]; rEl = -0.55; wp = [0.45, 0, 0];
      lHip = [-1.1, 0, 0.12]; lKn = 1.65; rHip = [0.65, 0, -0.12]; rKn = 1.25;
    } else if (moveFac > 0.12) {
      // Fluid Wuxia Sprint (背剑疾奔) or Lock-On Directional Strafe!
      blend = 18;
      const sgnF = locFwd < -1.0 ? -1 : 1;
      const sw = Math.sin(cyc) * (isStrafe ? 0.52 : 0.84) * moveFac * sgnF;
      hipY = 0.86 + Math.abs(Math.sin(cyc)) * 0.095 * moveFac;
      hipRy = isStrafe ? 0 : Math.cos(cyc) * 0.18 * moveFac;
      spRx = isStrafe ? 0.14 : 0.28 * moveFac;
      chRx = isStrafe ? 0.08 : 0.16 * moveFac;
      chRy = isStrafe ? (locSide > 0 ? -0.24 : 0.24) : -Math.cos(cyc) * 0.24 * moveFac;
      hdRx = -(spRx + chRx) * 0.72;

      // Iconic Wuxia Sword-Trailing Run Arm + Counter-Swinging Left Arm!
      rSh = [0.68 * moveFac + sw * 0.22, -0.28, -0.36];
      rEl = -0.26;
      wp = [0.42, 0, -0.15];
      lSh = [-sw * 0.85 - 0.15, 0.15, 0.28];
      lEl = -0.78 - 0.35 * Math.max(0, -sw);

      if (isStrafe) {
        const sLat = Math.sin(cyc) * 0.38;
        lHip = [-0.25, 0, 0.12 + sLat]; lKn = 0.45 + Math.max(0, -sLat) * 0.6;
        rHip = [-0.25, 0, -0.12 - sLat]; rKn = 0.45 + Math.max(0, sLat) * 0.6;
      } else {
        lHip = [sw - 0.08, 0, 0.04]; lKn = Math.max(0.14, -sw * 1.15 + 0.22); lAn = -lKn * 0.35;
        rHip = [-sw - 0.08, 0, -0.04]; rKn = Math.max(0.14, sw * 1.15 + 0.22); rAn = -rKn * 0.35;
      }
    } else {
      // Heroic Coiled Wuxia Combat Idle Stance (3/4 asymmetric predator silhouette + breathing!)
      blend = 10;
      hipY = 0.86 + breath * 0.015;
      hipRy = -0.26;
      spRx = 0.06; spRy = 0.16;
      chRx = 0.04 + breath * 0.02; chRy = 0.18;
      hdRy = -0.08 + Math.sin(time * 0.9) * 0.06;
      // Right hand carries sword diagonally poised low-side; left hand raised in martial sword-finger mudra!
      rSh = [0.34 + breath * 0.03, -0.32, -0.32]; rEl = -0.38; wp = [0.32, 0.12, -0.12];
      lSh = [-0.52 + breath * 0.03, 0.42, 0.24]; lEl = -1.05;
      // Asymmetric grounded combat stance legs (left foot forward, right braced behind)
      lHip = [-0.28, 0.08, 0.08]; lKn = 0.34; lAn = -0.06;
      rHip = [0.24, -0.18, -0.10]; rKn = 0.28; rAn = -0.12;
    }

    // Apply smooth exponential damping to all skeletal joints!
    c.hips.position.y = damp(c.hips.position.y, hipY, blend, dt);
    if (p.state === "attack" && p.combo === 2) {
      c.hips.rotation.y = hipRy; // allow full 360° whirlwind rotation without wrap artifact
      c.hips.rotation.x = damp(c.hips.rotation.x, hipRx, blend, dt);
      c.hips.rotation.z = damp(c.hips.rotation.z, hipRz, blend, dt);
    } else {
      dampRot(c.hips, hipRx, hipRy, hipRz, blend, dt);
    }
    dampRot(c.spine, spRx, spRy, spRz, blend, dt);
    dampRot(c.chest, chRx, chRy, chRz, blend, dt);
    dampRot(c.head, hdRx, hdRy, 0, blend, dt);
    dampRot(c.armL.sh, lSh[0], lSh[1], lSh[2], blend, dt);
    dampRot(c.armL.el, lEl, 0, 0, blend, dt);
    dampRot(c.armR.sh, rSh[0], rSh[1], rSh[2], blend, dt);
    dampRot(c.armR.el, rEl, 0, 0, blend, dt);
    dampRot(c.weap.group, wp[0], wp[1], wp[2], blend, dt);
    dampRot(c.legL.hip, lHip[0], lHip[1], lHip[2], blend, dt);
    dampRot(c.legL.kn, lKn, 0, 0, blend, dt);
    dampRot(c.legL.an, lAn, 0, 0, blend, dt);
    dampRot(c.legR.hip, rHip[0], rHip[1], rHip[2], blend, dt);
    dampRot(c.legR.kn, rKn, 0, 0, blend, dt);
    dampRot(c.legR.an, rAn, 0, 0, blend, dt);

    // Articulated skirt panels dynamically lift with legs (ZERO thigh clipping!)
    for (const sp of c.skirtPanels) {
      const lx = sp.legRef ? sp.legRef.hip.rotation.x : 0;
      sp.piv.rotation.x = damp(sp.piv.rotation.x, sp.baseX + Math.min(0, lx) * 0.72 - moveFac * 0.14, 16, dt);
    }

    // Update all multi-segment spring-physics hair & silk ribbon chains!
    for (const ch of c.chains) ch.update(dt, time, p.spd || 0, turnRate, clothBurst);

    // Update 3D Dual-Tone Blade Slash Trail
    if (c.trail) {
      c.root.updateMatrixWorld(true);
      if (emitTrail && !p.dead) {
        c.weap.base.getWorldPosition(c._basePos);
        c.weap.tip.getWorldPosition(c._tipPos);
        c.trail.push(c._basePos, c._tipPos, trailOut, trailIn, dt);
      } else {
        c.trail.decay(dt);
      }
    }
  };

  // --------------------------------------------------------------------------
  // AAA 3D ARPG Pose-Blended Enemy & Boss Animation Engine
  // --------------------------------------------------------------------------
  // Poses use local joint angles. Attacks blend from the stance through a
  // readable wind-up, strike and recovery on the simulation's existing clock.
  const enemyStances = {
    bandit: { spine: [0.15, 0.15, 0], rightArm: [0.26, -0.23, -0.36], rightElbow: -0.58 },
    archer: { hips: [0, -0.20, 0], chest: [0, 0.13, 0], rightArm: [-0.91, 0.15, -0.32], rightElbow: -0.56, leftArm: [-0.74, -0.38, 0.30], leftElbow: -0.69 },
    brute: { spine: [0.11, -0.18, 0], rightArm: [-0.57, -0.25, -0.47], rightElbow: -1.15, weapon: [0.52, 0, 0] },
    boss: { hips: [0, -0.22, 0], spine: [0.08, 0.18, 0], chest: [0.05, 0.12, 0], rightArm: [0.43, -0.32, -0.48], rightElbow: -0.27, leftArm: [0.29, 0.23, 0.33], leftElbow: -0.87, weapon: [0.48, 0, -0.15] },
  };
  const overhead = { height: 0.95, spine: [-0.21, 0, 0], chest: [-0.18, 0, 0], head: [-0.12, 0, 0], rightArm: [-2.57, 0.19, -0.28], leftArm: [-2.39, -0.19, 0.30], rightElbow: -0.46, leftElbow: -0.58, weapon: [0.2, 0, 0] };
  const groundStrike = { height: 0.65, hips: [0.17, 0, 0], spine: [0.38, 0, 0], chest: [0.23, 0, 0], head: [-0.19, 0, 0], rightArm: [-0.73, 0.16, -0.16], leftArm: [-0.65, -0.16, 0.16], rightElbow: -0.24, leftElbow: -0.33, weapon: [0.70, 0, 0], leftLeg: [-0.64, 0.05, 0.15], leftKnee: 0.89, rightLeg: [0.30, -0.07, -0.14], rightKnee: 0.57 };
  const enemyAttacks = {
    bandit: {
      ready: { height: 0.78, hips: [0.09, -0.25, 0], spine: [0.16, -0.38, 0], chest: [0.02, -0.36, 0], head: [-0.09, 0.66, 0], rightArm: [-2.00, -0.32, -0.68], rightElbow: -0.68, leftArm: [-0.76, 0.30, 0.52], leftElbow: -0.90, leftLeg: [-0.38, 0.1, 0.1], leftKnee: 0.55 },
      strike: { height: 0.76, hips: [0.12, 0.30, 0], spine: [0.28, 0.51, 0], chest: [0.13, 0.56, 0], head: [-0.17, -0.66, 0], rightArm: [-0.81, 0.48, 0.54], rightElbow: -0.20, leftArm: [0.31, 0.27, 0.81], leftKnee: 0.66 },
      trail: true,
    },
    brute: { ready: overhead, strike: groundStrike },
    sweep: {
      ready: { height: 0.76, hips: [0.11, -0.42, 0], spine: [0.10, -0.49, 0], chest: [0.03, -0.47, 0], head: [-0.16, 0.78, 0], rightArm: [-1.22, -0.37, -1.19], rightElbow: -0.35, leftArm: [-0.47, -0.19, 0.63], leftKnee: 0.66 },
      strike: { height: 0.78, hips: [0.12, 0.34, 0], spine: [0.22, 0.53, 0], chest: [0.02, 0.61, 0], head: [-0.17, -0.75, 0], rightArm: [-1.18, 0.39, 0.93], rightElbow: -0.14, leftArm: [0.36, 0.31, 0.68] },
      trail: true,
    },
    thrust: {
      ready: { height: 0.69, spine: [0.28, -0.34, 0], chest: [0.13, -0.22, 0], rightArm: [-0.47, -0.11, -0.28], rightElbow: -1.28, leftArm: [-1.05, 0, 0.47], leftLeg: [-0.62, 0.09, 0.11], leftKnee: 0.87, rightLeg: [0.47, -0.12, -0.12] },
      strike: { height: 0.75, hips: [0.19, 0, 0], spine: [0.36, 0.18, 0], chest: [0.18, 0.15, 0], head: [-0.37, -0.19, 0], rightArm: [-1.11, 0.01, -0.09], rightElbow: -0.06, leftArm: [0.47, 0.14, 0.49], weapon: [-0.78, 0, 0], rightLeg: [0.67, 0, -0.12] },
      trail: true,
    },
    wave3: {
      ready: { height: 0.77, spine: [0.23, -0.33, 0], chest: [0.06, -0.47, 0], rightArm: [-1.48, -0.23, -0.98], rightElbow: -0.51, leftArm: [-0.70, 0, 0.65] },
      strike: { spine: [0.20, 0.44, 0], chest: [0.09, 0.47, 0], rightArm: [-0.99, 0.32, 0.82], rightElbow: -0.23, weapon: [0.18, 0, 0.12] },
      trail: true,
    },
    spin: {
      ready: { height: 0.73, spine: [0.27, -0.46, 0], chest: [0.16, -0.50, 0], rightArm: [-0.97, -0.47, -0.93], leftArm: [-0.85, 0.24, 0.64] },
      strike: { height: 0.84, hips: [0.08, 0, 0.12], spine: [0.12, 0.12, 0.14], rightArm: [-1.26, 0, -1.33], rightElbow: -0.11, leftArm: [-1.03, 0.2, 0.92], leftElbow: -0.44, weapon: [0.22, 0, 0] },
      trail: true,
    },
    ring: { ready: overhead, strike: groundStrike },
    leap: { ready: { ...overhead, height: 0.71, leftLeg: [-0.61, 0, 0.14], leftKnee: 0.95, rightLeg: [0.28, 0, -0.15], rightKnee: 0.75 }, strike: groundStrike },
  };

  function mixEnemyPose(pose, target, weight) {
    for (const key in target) {
      const dest = target[key];
      if (Array.isArray(dest)) {
        const angles = pose[key];
        for (let i = 0; i < angles.length; i++) angles[i] = U.lerp(angles[i], dest[i], weight);
      } else {
        pose[key] = U.lerp(pose[key], dest, weight);
      }
    }
  }

  const armDown = new THREE.Vector3(0, -1, 0);
  const armReach = new THREE.Vector3(), armPole = new THREE.Vector3(), armUpper = new THREE.Vector3(), armLower = new THREE.Vector3();
  const supportTarget = new THREE.Vector3();
  const armAim = new THREE.Quaternion(), armTarget = new THREE.Quaternion(), weaponAim = new THREE.Quaternion();

  function reachWithLeftHand(c, gripZ, weight) {
    if (weight <= 0) return;
    const { sh, el, hand } = c.armL;
    const upper = -el.position.y, lower = -hand.position.y;
    supportTarget.set(0, -0.038, gripZ);
    c.weap.group.localToWorld(supportTarget);
    sh.parent.worldToLocal(supportTarget);
    armReach.subVectors(supportTarget, sh.position);
    const distance = U.clamp(armReach.length(), 0.10, upper + lower - 0.008);
    armReach.normalize();
    armPole.set(0.48, -1, -0.15);
    armPole.addScaledVector(armReach, -armPole.dot(armReach)).normalize();
    const along = (upper * upper - lower * lower + distance * distance) / (2 * distance);
    armUpper.copy(armReach).multiplyScalar(along).addScaledVector(armPole, Math.sqrt(Math.max(0, upper * upper - along * along)));
    armLower.copy(armReach).multiplyScalar(distance).sub(armUpper);
    armAim.setFromUnitVectors(armDown, armUpper.normalize());
    armTarget.copy(armAim).invert();
    armLower.applyQuaternion(armTarget).normalize();
    armTarget.setFromUnitVectors(armDown, armLower);
    sh.quaternion.slerp(armAim, weight);
    el.quaternion.slerp(armTarget, weight);
  }

  CH.animateEnemy = function (c, e, time, dt = 0.016, leapLift = 0) {
    const turnRate = U.angDiff(c.prevFace, e.face) / Math.max(0.004, dt);
    c.prevFace = e.face;
    const boss = e.type === "boss";
    const speed = Math.min(e.T.spd * 1.2, Math.hypot(e.vx || 0, e.vz || 0));
    const move = U.clamp(speed / e.T.spd, 0, 1);
    const sin = Math.sin(e.face), cos = Math.cos(e.face);
    const forward = U.clamp(((e.vx || 0) * sin + (e.vz || 0) * cos) / e.T.spd, -1, 1);
    const side = U.clamp((-(e.vx || 0) * cos + (e.vz || 0) * sin) / e.T.spd, -1, 1);
    const cadence = e.type === "brute" ? 8.1 : boss ? 8.7 : 11.2;
    c.gaitPhase = ((c.gaitPhase ?? e.seed * U.TAU) + dt * cadence * (0.40 + 0.60 * move)) % U.TAU;
    const swing = Math.sin(c.gaitPhase);
    const lLift = Math.max(0, Math.cos(c.gaitPhase)) * move;
    const rLift = Math.max(0, -Math.cos(c.gaitPhase)) * move;
    const breath = Math.sin(time * 2.3 + e.seed * 5);
    const pose = {
      height: 0.88 + Math.abs(Math.cos(c.gaitPhase)) * move * 0.035 + breath * 0.010,
      hips: [0.04, swing * 0.11 * move, side * 0.09],
      spine: [0.11 + forward * 0.16, -swing * 0.12 * move, -side * 0.09],
      chest: [0.03, swing * 0.10 * move, 0],
      head: [-0.08, 0, 0],
      leftArm: [-0.24 + swing * 0.38 * move, 0.19, 0.33], leftElbow: -0.63,
      rightArm: [0.19 - swing * 0.28 * move, -0.21, -0.34], rightElbow: -0.47,
      weapon: [0.22, 0, 0],
      leftLeg: [-0.15 + swing * 0.66 * forward - lLift * 0.21, 0.08, 0.10 + swing * side * 0.43],
      rightLeg: [0.09 - swing * 0.66 * forward - rLift * 0.21, -0.07, -0.10 - swing * side * 0.43],
      leftKnee: 0.26 + lLift * 0.71, rightKnee: 0.24 + rLift * 0.71,
    };
    mixEnemyPose(pose, enemyStances[e.type], 1);
    pose.spine[0] += forward * (e.type === "brute" ? 0.14 : 0.10);
    let blend = 16, emitTrail = false, clothBurst = 0, draw = 0, aimForward = 0, reloadGrip = 0, recoil = 0;
    const p2 = e.phase === 2;
    const attack = enemyAttacks[boss ? (e.pat?.name || e.recoverFrom) : e.type];
    if (e.dead) {
      const kneel = phase(e.deadT, 0, boss ? 0.48 : 0.22);
      const fall = phase(e.deadT, boss ? 0.45 : 0.18, boss ? 1.15 : 0.63);
      blend = 21;
      mixEnemyPose(pose, { height: 0.88 - kneel * 0.36 - fall * 0.34, hips: [kneel * 0.29 + fall * 1.08, 0.10, fall * 0.24], spine: [0.24 * kneel, 0, 0], head: [0.28 * fall, 0, 0.18], rightArm: [-0.59 + fall * 0.56, 0, -0.72], leftArm: [-0.67, 0, 0.71], leftLeg: [-0.75 + fall * 0.46, 0, 0.12], rightLeg: [0.47, 0, -0.15], leftKnee: 1.28 - fall * 0.62, rightKnee: 1.54 - fall * 0.97 }, kneel);
    } else if (e.state === "spawn") {
      const f = phase(1 - e.t / (boss ? 1.6 : 0.9), 0, 0.84);
      mixEnemyPose(pose, { ...groundStrike, head: [0.38, 0, 0], rightArm: [-0.43, 0, -0.62] }, 1 - f);
      clothBurst = (1 - f) * 0.7;
    } else if (e.state === "stagger" || (e.state === "recover" && e.recoverFrom === "parried")) {
      const opened = e.staggerKind === "parry" || boss;
      const reeling = 1 - phase(1 - e.t / (e.staggerDur || e.recoverDur || 0.28), 0.11, 1);
      blend = 31;
      mixEnemyPose(pose, { height: 0.74, spine: [-0.43, -0.17, -0.21], chest: [-0.24, -0.16, 0], head: [-0.22, 0.18, 0.22], rightArm: [-0.84, -0.39, opened ? -1.28 : -0.67], leftArm: [-0.87, 0.26, 0.84], leftKnee: 0.58, rightKnee: 0.71 }, reeling);
      clothBurst = reeling * 1.6;
    } else if (e.state === "broken") {
      const stand = phase(2.4 - e.t, 1.92, 2.4);
      mixEnemyPose(pose, { ...groundStrike, height: 0.49 + breath * 0.014, head: [0.33, -0.08, 0], rightArm: [-0.54, -0.10, -0.62], leftKnee: 1.48, rightKnee: 1.35 }, 1 - stand);
    } else if (e.state === "enrage") {
      const elapsed = 1.6 - e.t;
      const rise = phase(elapsed, 0.18, 0.60);
      const settle = phase(elapsed, 1.04, 1.6);
      mixEnemyPose(pose, groundStrike, 1 - settle);
      mixEnemyPose(pose, { height: 0.95, spine: [-0.24, 0, 0], chest: [-0.22, 0, 0], head: [-0.41, 0, 0], rightArm: [-1.22, -0.23, -1.30], leftArm: [-1.44, 0.11, 1.18], rightElbow: -0.21, leftElbow: -0.24 }, rise * (1 - settle));
      clothBurst = rise * (1 - settle) * 2.6;
    } else if (e.type === "archer") {
      const aim = { height: 0.82, spine: [0.11, 0.08, 0], chest: [0.03, 0.10, 0], head: [-0.06, -0.08, 0], rightArm: [-1.19, 0.20, 0.04], rightElbow: -0.56, leftArm: [-1.42, -0.30, 0.08], leftElbow: -0.38, leftLeg: [-0.29, 0.07, 0.09], leftKnee: 0.44 };
      if (e.state === "aim") {
        draw = phase(1 - e.t / e.T.aim, 0.18, 0.70);
        aimForward = phase(1 - e.t / e.T.aim, 0, 0.55);
        mixEnemyPose(pose, aim, aimForward);
      } else if (e.state === "recover") {
        const elapsed = e.T.recover - e.t;
        recoil = 1 - phase(elapsed, 0.04, 0.21);
        aimForward = recoil;
        const reload = phase(elapsed, 0.13, 0.42) * (1 - phase(elapsed, 1.15, 1.59));
        reloadGrip = reload;
        mixEnemyPose(pose, aim, recoil);
        pose.rightElbow -= recoil * 0.30;
        pose.spine[0] -= recoil * 0.17;
        mixEnemyPose(pose, { height: 0.79, head: [0.31, -0.10, 0], rightArm: [-0.53, 0.15, -0.35], rightElbow: -0.94, leftArm: [-0.68, -0.41, 0.13], leftElbow: -0.93, weapon: [0.59, 0.12, 0.12] }, reload);
        draw = phase(elapsed, 0.57, 1.17);
      }
    } else if (attack && e.state === "windup") {
      const duration = boss ? e.pat.wind * (p2 ? 0.8 : 1) : e.T.windup;
      const f = 1 - e.t / duration;
      mixEnemyPose(pose, attack.ready, phase(f, 0, 0.76));
      pose.rightArm[0] += Math.sin(time * 34) * phase(f, 0.55, 1) * 0.032;
      if (e.pat?.name !== "leap") {
        mixEnemyPose(pose, attack.strike, phase(duration - e.t, duration - 0.060, duration) * 0.34);
      }
    } else if (attack && e.state === "active") {
      blend = 45;
      const duration = boss ? (e.pat.name === "ring" && !p2 ? 0.4 : e.pat.hit) : e.T.active;
      const elapsed = Math.max(0, duration - e.t);
      const name = boss ? e.pat.name : e.type;
      let strike = phase(elapsed, -0.050, Math.min(duration * 0.58, 0.125));
      if (name === "wave3") {
        const wave = Math.min(2, Math.floor(elapsed / 0.28));
        const reset = phase(elapsed - wave * 0.28, 0.085, 0.265);
        strike = 1 - reset * (wave === 2 ? 0.42 : 1);
      }
      if (name === "ring") strike = (1 - phase(elapsed, 0.08, 0.33)) + (p2 ? phase(elapsed, 0.34, 0.40) : 0);
      if (name === "leap") strike = phase(elapsed, duration - 0.15, duration);
      mixEnemyPose(pose, attack.ready, 1);
      mixEnemyPose(pose, attack.strike, strike);
      if (name === "wave3" && e.seq % 2 === 0) {
        pose.spine[1] *= -1; pose.chest[1] *= -1; pose.rightArm[2] *= -0.82;
      }
      if (name === "spin") {
        pose.leftLeg[0] -= 0.33 * Math.sin(elapsed * 18);
        pose.rightLeg[0] += 0.33 * Math.sin(elapsed * 18);
      }
      emitTrail = !!attack.trail && (name !== "wave3" || strike > 0.37);
      clothBurst = 0.55 + strike * (boss ? 2.05 : 1.2);
    } else if (attack && e.state === "recover") {
      const duration = boss ? e.recoverDur : e.T.recover;
      const elapsed = duration - e.t;
      mixEnemyPose(pose, attack.strike, 1 - phase(elapsed, duration * 0.12, duration * 0.93));
      if (e.type === "brute") {
        const pull = phase(elapsed, 0.20, 0.42) * (1 - phase(elapsed, 0.63, 1.02));
        pose.rightElbow -= 0.74 * pull;
        pose.spine[0] -= 0.37 * pull;
      }
    }

    if (boss) {
      const fan = (p2 ? 1.25 : 1) + (e.state === "enrage" ? clothBurst * 0.14 : 0);
      for (const feather of c.feathers) {
        const z = feather.userData.baseZ;
        feather.rotation.z = damp(feather.rotation.z, z * fan + Math.sin(time * (p2 ? 11 : 4.2) + z * 4) * (p2 ? 0.065 : 0.028), 16, dt);
      }
      if (c.bossLight) c.bossLight.intensity = p2 ? 9.5 + Math.sin(time * 9) * 3 : 2.2 + clothBurst;
    }
    c.hips.position.y = damp(c.hips.position.y, pose.height, blend, dt);
    for (const [joint, angles] of [[c.hips, pose.hips], [c.spine, pose.spine], [c.chest, pose.chest], [c.head, pose.head],
      [c.armL.sh, pose.leftArm], [c.armR.sh, pose.rightArm], [c.weap.group, pose.weapon],
      [c.legL.hip, pose.leftLeg], [c.legR.hip, pose.rightLeg]]) {
      dampRot(joint, angles[0], angles[1], angles[2], blend, dt);
    }
    dampRot(c.armL.el, pose.leftElbow, 0, 0, blend, dt);
    dampRot(c.armR.el, pose.rightElbow, 0, 0, blend, dt);
    for (const [leg, hip, knee, lift] of [[c.legL, pose.leftLeg, pose.leftKnee, lLift], [c.legR, pose.rightLeg, pose.rightKnee, rLift]]) {
      dampRot(leg.kn, knee, 0, 0, blend, dt);
      dampRot(leg.an, U.clamp(-hip[0] - knee + lift * 0.22, -0.85, 0.72), 0, -hip[2] * 0.67, blend, dt);
    }
    for (const panel of c.skirtPanels) {
      const flex = panel.legRef ? Math.min(0, panel.legRef.hip.rotation.x) * 0.65 : 0;
      panel.piv.rotation.x = damp(panel.piv.rotation.x, panel.baseX + flex, 14, dt);
    }
    for (const chain of c.chains) chain.update(dt, time, speed, turnRate, clothBurst);
    groundRig(c, leapLift, dt);
    if (e.type === "archer") {
      const { group } = c.weap;
      const { str, bolt } = group.userData;
      const vertices = str.geometry.attributes.position;
      vertices.setZ(1, U.lerp(0.38, 0.14, draw));
      vertices.needsUpdate = true;
      bolt.visible = draw > 0.70;
      if (!e.dead && e.state !== "stagger" && e.state !== "spawn") {
        group.parent.getWorldQuaternion(weaponAim).invert();
        _animEul.set(U.lerp(0.32, -0.08 * recoil, aimForward), e.face, 0.08 * (1 - aimForward), "YXZ");
        _animDQ.setFromEuler(_animEul);
        group.quaternion.slerp(weaponAim.multiply(_animDQ), U.lerp(0.8, 1, aimForward) * (1 - reloadGrip * 0.58));
        reachWithLeftHand(c, U.lerp(0.25, 0.11, reloadGrip), 0.84);
      }
    } else if (e.type === "brute" && ["windup", "active", "recover"].includes(e.state)) {
      const grip = e.state === "windup" ? phase(1 - e.t / e.T.windup, 0, 0.5) :
        e.state === "recover" ? 1 - phase(1 - e.t / e.T.recover, 0.62, 1) : 1;
      reachWithLeftHand(c, 0.32, grip * 0.75);
    }
    if (c.trail) {
      if (emitTrail && !e.hidden) {
        c.weap.base.getWorldPosition(c._basePos);
        c.weap.tip.getWorldPosition(c._tipPos);
        c.trail.push(c._basePos, c._tipPos, boss ? (p2 ? 0xff2c1e : 0xc42016) : 0x9aa2ad, 0x16161c, dt);
      } else if (e.hidden) c.trail.clear();
      else c.trail.decay(dt);
    }
  };


  // --------------------------------------------------------------------------
  // AAA 3D Combat VFX Manager (Ink Domes, Shockwaves, Waves, Telegraphs, Sparks)
  // --------------------------------------------------------------------------
  CH.createVFXManager = function (scene) {
    const grp = new THREE.Group();
    scene.add(grp);
    const pools = {};

    function get(key, factory) {
      const p = (pools[key] = pools[key] || { list: [], used: 0 });
      if (p.used >= p.list.length) {
        const obj = factory();
        grp.add(obj);
        p.list.push(obj);
      }
      const o = p.list[p.used++];
      o.visible = true;
      return o;
    }

    function beginFrame() {
      for (const k in pools) {
        pools[k].used = 0;
        for (const o of pools[k].list) o.visible = false;
      }
    }

    const decals = [];
    let decalIdx = 0;
    for (let i = 0; i < 60; i++) {
      const d = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: TX.splatTex, transparent: true, opacity: 0.72, depthWrite: false })
      );
      d.rotation.x = -Math.PI * 0.5;
      d.visible = false;
      d.renderOrder = 2;
      grp.add(d);
      decals.push(d);
    }

    const cresGeo = (function () {
      const verts = [], idx = [];
      const segs = 20;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const a = -1.28 + 2.56 * t;
        const outerR = 1.75;
        const innerR = 0.82 + 0.38 * Math.abs(t - 0.5) * 2;
        const archY = Math.cos(a * 0.8) * 0.42;
        verts.push(
          Math.sin(a) * outerR, archY, Math.cos(a) * outerR,
          Math.sin(a) * innerR, archY * 0.25, Math.cos(a) * innerR - 0.52
        );
      }
      for (let i = 0; i < segs; i++) {
        const a = i * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      return g;
    })();

    const sectorFactory = () => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.05, 1.0, 28, 1, 0, Math.PI),
        new THREE.MeshBasicMaterial({ color: 0xb81d14, transparent: true, opacity: 0.25, side: THREE.DoubleSide, depthWrite: false })
      );
      m.rotation.x = -Math.PI * 0.5;
      m.renderOrder = 4;
      return m;
    };

    const ringFactory = () => {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.84, 1.0, 36),
        new THREE.MeshBasicMaterial({ color: 0x16161c, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
      );
      m.rotation.x = -Math.PI * 0.5;
      m.renderOrder = 5;
      return m;
    };

    const domeFactory = () => new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14, 0, U.TAU, 0, Math.PI * 0.52),
      new THREE.MeshBasicMaterial({ color: 0x121218, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false })
    );

    return {
      reset() {
        for (const d of decals) d.visible = false;
        decalIdx = 0;
        beginFrame();
      },
      sync(state, time) {
        beginFrame();

        while (state.decals.length) {
          const dec = state.decals.shift();
          const m = decals[decalIdx++ % decals.length];
          m.visible = true;
          const gy = W.terrainY(dec.x, dec.z);
          m.position.set(dec.x, gy + 0.055, dec.z);
          m.scale.setScalar(dec.r * 2.5);
          m.rotation.z = dec.seed * U.TAU;
          m.material.opacity = Math.min(0.85, dec.a);
        }

        // Player Dash Ink-Shadow Afterimages (stylized silhouette wisps!)
        for (const tr of state.player.trail) {
          const g = get("ghost", () => new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, 0.36, 1.48, 12),
            new THREE.MeshBasicMaterial({ color: 0x161820, transparent: true, opacity: 0.4, depthWrite: false })
          ));
          g.position.set(tr.x, W.terrainY(tr.x, tr.z) + 0.78, tr.z);
          g.rotation.y = tr.face;
          g.material.opacity = (tr.life / 0.22) * 0.46;
        }

        // Guard / Parry Shield Arc
        if (state.player.guardOn && !state.player.dead) {
          const isParry = state.player.guardT <= 0.20;
          const sh = get("guardHalo", () => {
            const m = new THREE.Mesh(
              new THREE.RingGeometry(0.75, 0.94, 24, 1, -1.1, 2.2),
              new THREE.MeshBasicMaterial({ color: 0x16161c, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false })
            );
            m.rotation.x = -Math.PI * 0.5;
            return m;
          });
          const p = state.player;
          sh.position.set(p.x, W.terrainY(p.x, p.z) + 1.02, p.z);
          sh.rotation.z = p.face - Math.PI * 0.5;
          sh.material.color.setHex(isParry ? 0xe82e1e : 0x1d1f26);
          sh.material.opacity = isParry ? 0.95 : 0.55;
        }

        // Enemy & Boss Ground Attack Telegraphs + "危" Billboard
        for (const e of state.enemies) {
          if (e.dead) continue;
          const ey = W.terrainY(e.x, e.z) + 0.085;
          if (e.state === "windup") {
            if (e.type === "bandit") {
              const s = get("teleDisc", sectorFactory);
              s.position.set(e.x, ey, e.z);
              s.scale.setScalar(e.T.reach);
              s.rotation.z = e.face - Math.PI * 0.5;
              s.material.color.setHex(0xb81d14);
              s.material.opacity = 0.14 + 0.22 * (1 - e.t / e.T.windup);
            } else if (e.type === "brute") {
              const prog = U.clamp(1 - e.t / e.T.windup, 0, 1);
              const ay = W.terrainY(e.ax, e.az) + 0.085;
              const d = get("teleFull", () => new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI * 0.5), new THREE.MeshBasicMaterial({ color: 0xb81d14, transparent: true, opacity: 0.25, depthWrite: false })));
              d.position.set(e.ax, ay, e.az); d.scale.setScalar(e.T.rad); d.material.opacity = 0.14 + 0.24 * prog;
              const r = get("ring", ringFactory);
              r.position.set(e.ax, ay + 0.02, e.az); r.scale.setScalar(Math.max(0.2, e.T.rad * prog)); r.material.color.setHex(0xd9261c);
            } else if (e.type === "boss" && e.pat) {
              const pn = e.pat.name;
              const prog = U.clamp(1 - e.t / (e.pat.wind * (e.phase === 2 ? 0.8 : 1)), 0, 1);
              if (pn === "sweep" || pn === "spin") {
                const rad = pn === "sweep" ? 7.2 : 5.2;
                const d = get("teleFull", () => new THREE.Mesh(new THREE.CircleGeometry(1, 32).rotateX(-Math.PI * 0.5), new THREE.MeshBasicMaterial({ color: 0xb81d14, transparent: true, opacity: 0.25, depthWrite: false })));
                d.position.set(e.x, ey, e.z); d.scale.setScalar(rad); d.material.opacity = 0.14 + 0.22 * prog;
              } else if (pn === "thrust") {
                const ln = get("teleLine", () => new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI * 0.5), new THREE.MeshBasicMaterial({ color: 0xc42016, transparent: true, opacity: 0.35, depthWrite: false })));
                ln.scale.set(2.6, 1, 18.0);
                ln.position.set(e.x + Math.sin(e.face) * 9.0, ey, e.z + Math.cos(e.face) * 9.0);
                ln.rotation.y = e.face;
                ln.material.opacity = 0.18 + 0.34 * prog;
              } else if (pn === "ring" || pn === "leap") {
                const tx = pn === "leap" ? e.tx : e.x;
                const tz = pn === "leap" ? e.ty : e.z;
                const ty = W.terrainY(tx, tz) + 0.09;
                const rad = pn === "leap" ? 6.0 : 3.2;
                const r = get("ring", ringFactory);
                r.position.set(tx, ty, tz); r.scale.setScalar(rad); r.material.color.setHex(0xe32418);
                const sp = get("wei", () => new THREE.Sprite(new THREE.SpriteMaterial({ map: TX.dangerWeiTex, transparent: true, depthTest: false })));
                sp.position.set(tx, ty + 3.9, tz); sp.scale.set(2.2, 2.2, 1);
              }
            }
          } else if (e.type === "archer" && e.state === "aim") {
            const prog = U.clamp(1 - e.t / e.T.aim, 0, 1);
            const ln = get("aimLine", () => new THREE.Mesh(new THREE.PlaneGeometry(0.12, 1).rotateX(-Math.PI * 0.5), new THREE.MeshBasicMaterial({ color: 0xd9241a, transparent: true, opacity: 0.75, depthWrite: false })));
            ln.scale.set(1, 1, 22);
            ln.position.set(e.x + Math.sin(e.face) * 11, ey + 1.15, e.z + Math.cos(e.face) * 11);
            ln.rotation.y = e.face; ln.material.opacity = 0.25 + 0.55 * prog;
          }

          if (e.type === "boss" && e.state === "broken") {
            for (let oi = 0; oi < 3; oi++) {
              const a = time * 4.5 + (oi / 3) * U.TAU;
              const orb = get("brkOrb", () => new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color: 0xe8281c })));
              orb.position.set(e.x + Math.cos(a) * 1.45, ey + 2.8 + Math.sin(a * 2) * 0.2, e.z + Math.sin(a) * 1.45);
            }
          }
        }

        // Boss Unblockable Shockwave Ink Rings
        for (const rg of state.rings) {
          const fade = 1 - rg.r / rg.max;
          const ry = W.terrainY(rg.x, rg.z) + 0.14;
          const r1 = get("ring", ringFactory);
          r1.position.set(rg.x, ry, rg.z); r1.scale.setScalar(Math.max(0.5, rg.r));
          r1.material.color.setHex(0x14141a); r1.material.opacity = 0.35 + 0.6 * fade;
          const r2 = get("ring", ringFactory);
          r2.position.set(rg.x, ry + 0.05, rg.z); r2.scale.setScalar(Math.max(0.6, rg.r + 0.35));
          r2.material.color.setHex(0xd9241a); r2.material.opacity = 0.4 + 0.55 * fade;
        }

        // 3D Projectiles (Q 墨痕剑气 / Boss 三连月牙 / Bolts)
        for (const s of state.shots) {
          if (s.dead) continue;
          const sy = W.terrainY(s.x, s.z) + 1.25;
          if (s.kind === "qi" || s.kind === "cres") {
            const wv = get("wave_" + s.kind, () => {
              const g = new THREE.Group();
              const main = new THREE.Mesh(cresGeo, new THREE.MeshBasicMaterial({ color: s.kind === "qi" ? 0x15161c : 0x9c1c14, transparent: true, opacity: 0.94, side: THREE.DoubleSide, depthWrite: false }));
              const rim = new THREE.Mesh(cresGeo, new THREE.MeshBasicMaterial({ color: s.kind === "qi" ? 0xd9261c : 0x16161c, transparent: true, opacity: 0.62, side: THREE.DoubleSide, depthWrite: false }));
              rim.scale.set(1.14, 1.14, 1.14); rim.position.z = -0.2;
              g.add(main, rim);
              return g;
            });
            wv.position.set(s.x, sy, s.z); wv.rotation.y = s.ang; wv.scale.setScalar(s.kind === "qi" ? 1.2 : 0.98);
          } else {
            const bt = get("bolt", () => {
              const g = new THREE.Group();
              const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.85, 6).rotateX(Math.PI * 0.5), new THREE.MeshBasicMaterial({ color: 0x18181e }));
              const fletch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.02, 0.22), new THREE.MeshBasicMaterial({ color: 0xd9261c }));
              fletch.position.z = -0.35;
              g.add(shaft, fletch); g.userData.shaft = shaft;
              return g;
            });
            bt.position.set(s.x, sy, s.z); bt.rotation.y = s.ang;
            bt.userData.shaft.material.color.setHex(s.reflected ? 0xe82a1e : 0x18181e);
          }
        }

        // 3D Particles + Translucent Ink-Explosion Shock Dome!
        for (const pt of state.parts) {
          const j = pt.life / pt.max;
          const py = W.terrainY(pt.x, pt.z);
          if (pt.t === "ink") {
            const sp = get("pInk", () => new THREE.Mesh(new THREE.SphereGeometry(1, 7, 6), new THREE.MeshBasicMaterial({ color: 0x141418, transparent: true, depthWrite: false })));
            sp.material.color.set(pt.c); sp.material.opacity = Math.min(1, j * 1.6);
            sp.scale.setScalar(pt.r * (0.4 + 0.6 * j)); sp.position.set(pt.x, py + pt.y, pt.z);
          } else if (pt.t === "ring") {
            const rad = U.lerp(pt.r1, pt.r0, j);
            const r = get("ring", ringFactory);
            r.position.set(pt.x, py + 0.14, pt.z); r.scale.setScalar(Math.max(0.15, rad));
            r.material.color.set(pt.c); r.material.opacity = j * 0.9;
            // Big AoE blasts also spawn a dramatic 3D translucent ink shock dome!
            if (pt.r1 > 4.5) {
              const dm = get("dome", domeFactory);
              dm.position.set(pt.x, py + 0.04, pt.z);
              dm.scale.set(rad * 0.72, rad * 0.42, rad * 0.72);
              dm.material.color.set(pt.c);
              dm.material.opacity = j * 0.34;
            }
          } else if (pt.t === "spark") {
            const sp = get("spark", () => new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.65), new THREE.MeshBasicMaterial({ color: 0xfff0b8, transparent: true })));
            sp.position.set(pt.x, py + pt.y, pt.z);
            sp.rotation.y = Math.atan2(pt.vx, pt.vz); sp.material.opacity = j;
          } else if (pt.t === "dust" || pt.t === "ripple") {
            const r = get("ring", ringFactory);
            const rad = pt.t === "ripple" ? U.lerp(pt.r1, pt.r0, j) : pt.r * (1.8 - j * 0.7);
            r.position.set(pt.x, py + 0.08, pt.z); r.scale.setScalar(Math.max(0.1, rad));
            r.material.color.setHex(pt.t === "ripple" ? 0xf2ece0 : 0x626268);
            r.material.opacity = j * (pt.t === "ripple" ? 0.78 : 0.35);
          }
        }
      },
    };
  };
})();
