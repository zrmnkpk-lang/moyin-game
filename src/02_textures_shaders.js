/* ============================================================================
 * 《墨隐 · 寒鸦寨 3D》 - 模块 02: AAA 程序化水墨 PBR 纹理与 GLSL 着色器管线
 * 融合真实 PBR 凹凸/法线/高光/实时软阴影 与 中式宣纸水墨轮廓/飞白/留白远山
 * ============================================================================ */
(function () {
  const M = (globalThis.MOYIN = globalThis.MOYIN || {});
  const THREE = globalThis.THREE;
  const { U, W } = M;

  const TX = (M.TX = {});
  TX.FONT = '"STXingkai","STKaiti","KaiTi","FangSong","Noto Serif CJK SC","SimSun",serif';

  // Color tokens
  TX.C = {
    PAPER: 0xece4d0,
    PAPER_FOG: 0xe6dec8,
    INK: 0x16161a,
    INK_SHADOW: 0x1e242e,
    RED: 0x8e1b14,
    RED_GLOW: 0xe32b1e,
    GOLD: 0xc29b45,
    JADE: 0x2da878,
    LANTERN: 0xffb84d,
  };

  function makeCanvas(w, h, drawFn) {
    const cv = document.createElement("canvas");
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext("2d");
    drawFn(ctx, w, h);
    return cv;
  }

  function toTex(cv, repeatX = 1, repeatY = 1, isColor = true) {
    const t = new THREE.CanvasTexture(cv);
    if (isColor) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.repeat.set(repeatX, repeatY);
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  }

  function softBlob(ctx, x, y, r, rgb, a) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${a})`);
    g.addColorStop(0.55, `rgba(${rgb},${a * 0.45})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function dryStroke(ctx, x0, y0, x1, y1, w, rgb, a, rand) {
    ctx.save();
    ctx.strokeStyle = `rgba(${rgb},${a})`;
    ctx.lineCap = "round";
    for (let i = 0; i < 3; i++) {
      ctx.lineWidth = Math.max(0.6, w * (0.45 + rand() * 0.55));
      ctx.beginPath();
      ctx.moveTo(x0 + (rand() - 0.5) * w, y0 + (rand() - 0.5) * w);
      ctx.lineTo(x1 + (rand() - 0.5) * w, y1 + (rand() - 0.5) * w);
      ctx.stroke();
    }
    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // 1. Custom AAA Ink-Wash PBR Material (PBR + Normal/Bump + Soft Shadows + Ink Rim!)
  // --------------------------------------------------------------------------
  TX.makeInkPBR = function (opts) {
    const mat = new THREE.MeshStandardMaterial({
      color: opts.color !== undefined ? opts.color : 0xffffff,
      map: opts.map || null,
      normalMap: opts.normalMap || null,
      normalScale: opts.normalScale || new THREE.Vector2(1, 1),
      roughnessMap: opts.roughnessMap || null,
      metalnessMap: opts.metalnessMap || null,
      bumpMap: opts.bumpMap || null,
      bumpScale: opts.bumpScale !== undefined ? opts.bumpScale : 0.06,
      roughness: opts.roughness !== undefined ? opts.roughness : 0.82,
      metalness: opts.metalness !== undefined ? opts.metalness : 0.05,
      emissive: opts.emissive !== undefined ? new THREE.Color(opts.emissive) : new THREE.Color(0x000000),
      emissiveIntensity: opts.emissiveIntensity || 0,
      transparent: !!opts.transparent,
      opacity: opts.opacity !== undefined ? opts.opacity : 1.0,
      side: opts.side !== undefined ? opts.side : THREE.FrontSide,
      depthWrite: opts.depthWrite !== undefined ? opts.depthWrite : true,
    });

    const rimDark = opts.inkRim !== undefined ? opts.inkRim : 0.58;
    const rimLight = opts.paperRim !== undefined ? opts.paperRim : 0.16;
    const sway = opts.sway || 0.0;

    mat.userData.uTime = { value: 0 };
    if (sway > 0) TX._windMats.push(mat);

    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uInkRim = { value: rimDark };
      shader.uniforms.uPaperRim = { value: rimLight };
      shader.uniforms.uTime = mat.userData.uTime;

      if (sway > 0) {
        shader.vertexShader =
          `uniform float uTime;\n` +
          shader.vertexShader.replace(
            "#include <begin_vertex>",
            `#include <begin_vertex>
            vec4 wpInk = modelMatrix * vec4(transformed, 1.0);
            float hFac = clamp(position.y * 0.14, 0.0, 1.0);
            float wWave = sin(uTime * 1.45 + wpInk.x * 0.42 + wpInk.z * 0.35) * ${sway.toFixed(4)} * hFac * hFac;
            transformed.x += wWave;
            transformed.z += wWave * 0.55;`
          );
      }

      // Inject Chinese Ink-Wash Silhouette Rim + Cool Indigo Shadow Wash + Warm Xuan-Paper Rim!
      shader.fragmentShader =
        `uniform float uInkRim;\nuniform float uPaperRim;\n` +
        shader.fragmentShader.replace(
          "#include <dithering_fragment>",
          `
          vec3 vDirInk = normalize(vViewPosition);
          vec3 nInk = normalize(normal);
          float ndv = clamp(abs(dot(nInk, vDirInk)), 0.0, 1.0);
          // Crisp dark sumi-e ink brush silhouette contour on grazing angles
          float inkEdge = smoothstep(0.36, 0.07, ndv) * uInkRim;
          // Subtle sunlit xuan-paper backlight on top grazing edges
          float topRim = smoothstep(0.45, 0.08, ndv) * clamp(nInk.y * 0.6 + 0.4, 0.0, 1.0) * uPaperRim;
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.055, 0.058, 0.072), inkEdge);
          gl_FragColor.rgb += vec3(0.92, 0.88, 0.78) * topRim * (1.0 - inkEdge);
          #include <dithering_fragment>
          `
        );
    };
    mat.customProgramCacheKey = () => `ink-pbr-${sway > 0 ? "sway" : "std"}`;
    return mat;
  };
  TX._windMats = [];

  // --------------------------------------------------------------------------
  // 2. High-Res Procedural Ink-Wash Texture Library
  // --------------------------------------------------------------------------
  TX.init = function () {
    if (TX.ready) return;
    TX.ready = true;

    // A. Giant 2048x1024 Hand-Painted Chinese Scroll Ground Map + Bump Map
    const gColorCv = makeCanvas(2048, 768, (ctx, cw, ch) => {
      const rand = U.rng(8881);
      const sx = cw / W.w;
      const sz = ch / (W.halfZ * 2);
      const px = (x) => x * sx;
      const pz = (z) => (z + W.halfZ) * sz;

      // Base warm xuan-paper ground
      ctx.fillStyle = "#e6dec8";
      ctx.fillRect(0, 0, cw, ch);

      // Paper fibers & fine grain across entire map
      for (let i = 0; i < 6000; i++) {
        ctx.fillStyle = `rgba(75,58,36,${0.02 + rand() * 0.045})`;
        ctx.fillRect(rand() * cw, rand() * ch, 1 + rand() * 2, 1 + rand() * 2);
      }

      // Soft ink-wash mountain mist washes across terrain
      for (let i = 0; i < 160; i++) {
        softBlob(ctx, rand() * cw, rand() * ch, 55 + rand() * 160, "56,64,60", 0.025 + rand() * 0.04);
      }

      // Zone 1 (0..40m): Bamboo moss & leafy earth
      const z1g = ctx.createLinearGradient(0, 0, px(42), 0);
      z1g.addColorStop(0, "rgba(74,96,76,0.22)");
      z1g.addColorStop(0.85, "rgba(86,102,78,0.16)");
      z1g.addColorStop(1, "rgba(86,102,78,0)");
      ctx.fillStyle = z1g;
      ctx.fillRect(0, 0, px(44), ch);

      // Winding pale trodden dirt path from x=0..118
      for (let x = 0; x < 120; x += 1.4) {
        const zc = Math.sin(x * 0.14) * 1.4;
        softBlob(ctx, px(x), pz(zc), 42 + rand() * 18, "228,217,192", 0.24);
      }

      // Zone 1 pebble stream bed ink shadow
      ctx.lineCap = "round";
      for (const [lw, col] of [[78, "rgba(56,78,86,0.52)"], [54, "rgba(38,56,64,0.42)"]]) {
        ctx.strokeStyle = col;
        ctx.lineWidth = lw;
        ctx.beginPath();
        for (let z = -26.5; z <= 26.5; z += 1.0) {
          const x = W.streamX(z);
          if (z === -26.5) ctx.moveTo(px(x), pz(z));
          else ctx.lineTo(px(x), pz(z));
        }
        ctx.stroke();
      }
      // Crisp fine fallen ink-green bamboo leaves in Zone 1
      for (let i = 0; i < 650; i++) {
        const lx = rand() * px(39);
        const lz = rand() * ch;
        const a = rand() * U.TAU;
        ctx.save();
        ctx.translate(lx, lz);
        ctx.rotate(a);
        ctx.fillStyle = `rgba(38,62,45,${0.28 + rand() * 0.34})`;
        ctx.beginPath();
        ctx.ellipse(0, 0, 2.5 + rand() * 3.8, 0.8 + rand() * 0.7, 0, 0, U.TAU);
        ctx.fill();
        ctx.restore();
      }

      // Zone 2 (40..80m): Rocky ink-slate mountain pass
      const z2g = ctx.createLinearGradient(px(38), 0, px(82), 0);
      z2g.addColorStop(0, "rgba(86,90,98,0)");
      z2g.addColorStop(0.12, "rgba(86,90,98,0.34)");
      z2g.addColorStop(0.88, "rgba(74,78,86,0.36)");
      z2g.addColorStop(1, "rgba(74,78,86,0)");
      ctx.fillStyle = z2g;
      ctx.fillRect(px(38), 0, px(44), ch);
      for (let i = 0; i < 650; i++) {
        const rx = px(40 + rand() * 40);
        const rz = rand() * ch;
        dryStroke(ctx, rx, rz, rx + (rand() - 0.5) * 24, rz + (rand() - 0.5) * 10, 2.2, "36,38,44", 0.25, rand);
      }

      // Zone 3 (80..118m): Warm ochre packed dirt stronghold yard + cart wheel ruts
      const z3g = ctx.createLinearGradient(px(78), 0, px(119), 0);
      z3g.addColorStop(0, "rgba(138,108,64,0)");
      z3g.addColorStop(0.1, "rgba(138,108,64,0.28)");
      z3g.addColorStop(0.9, "rgba(128,98,56,0.30)");
      z3g.addColorStop(1, "rgba(128,98,56,0)");
      ctx.fillStyle = z3g;
      ctx.fillRect(px(78), 0, px(42), ch);
      for (let i = 0; i < 380; i++) {
        const tx = px(81 + rand() * 36);
        const tz = rand() * ch;
        dryStroke(ctx, tx, tz, tx + (rand() - 0.5) * 18, tz + (rand() - 0.5) * 18, 1.6, "112,86,44", 0.32, rand);
      }

      // Zone 4 (118..160m): Grand Flagstone Courtyard Paving + Monumental Hand-Painted Ink Taiji Bagua!
      ctx.fillStyle = "#d9d1bd";
      ctx.fillRect(px(118), 0, px(42), ch);
      const tileW = px(2.4), tileH = sz * 2.4;
      for (let tx = px(118.4); tx < cw - 4; tx += tileW) {
        for (let tz = 6; tz < ch - 6; tz += tileH) {
          const shade = (rand() - 0.5) * 14;
          ctx.fillStyle = `rgb(${215 + shade},${207 + shade},${188 + shade})`;
          ctx.fillRect(tx + 1.5, tz + 1.5, tileW - 3, tileH - 3);
          ctx.strokeStyle = `rgba(38,38,44,${0.18 + rand() * 0.14})`;
          ctx.lineWidth = 1.6;
          ctx.strokeRect(tx + 1, tz + 1, tileW - 2, tileH - 2);
          if (rand() < 0.25) {
            softBlob(ctx, tx + tileW * 0.5, tz + tileH * 0.5, tileW * 0.55, "48,50,56", 0.08);
          }
        }
      }

      // Monumental Ink Taiji Bagua Arena Emblem centered at (x=139.2, z=1.5)
      const bx = px(139.2), bz = pz(1.5), bR = sz * 7.6;
      ctx.save();
      ctx.translate(bx, bz);
      // Square framed border
      ctx.strokeStyle = "rgba(26,26,32,0.48)";
      ctx.lineWidth = 4.5;
      ctx.strokeRect(-bR * 1.18, -bR * 1.18, bR * 2.36, bR * 2.36);
      ctx.lineWidth = 2.0;
      ctx.strokeRect(-bR * 1.24, -bR * 1.24, bR * 2.48, bR * 2.48);

      // Outer ink wash ring
      softBlob(ctx, 0, 0, bR * 1.12, "22,22,28", 0.14);
      ctx.strokeStyle = "rgba(22,22,28,0.78)";
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.arc(0, 0, bR, 0, U.TAU);
      ctx.stroke();
      ctx.lineWidth = 3.0;
      ctx.beginPath();
      ctx.arc(0, 0, bR * 0.62, 0, U.TAU);
      ctx.stroke();

      // Taiji Yin-Yang core
      const tr = bR * 0.60;
      ctx.fillStyle = "rgba(236,228,208,0.85)";
      ctx.beginPath();
      ctx.arc(0, 0, tr, 0, U.TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(26,26,32,0.78)";
      ctx.beginPath();
      ctx.arc(0, 0, tr, -Math.PI * 0.5, Math.PI * 0.5);
      ctx.arc(0, tr * 0.5, tr * 0.5, Math.PI * 0.5, -Math.PI * 0.5, true);
      ctx.arc(0, -tr * 0.5, tr * 0.5, Math.PI * 0.5, -Math.PI * 0.5, false);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(236,228,208,0.92)";
      ctx.beginPath();
      ctx.arc(0, tr * 0.5, tr * 0.13, 0, U.TAU);
      ctx.fill();
      ctx.fillStyle = "rgba(26,26,32,0.84)";
      ctx.beginPath();
      ctx.arc(0, -tr * 0.5, tr * 0.13, 0, U.TAU);
      ctx.fill();

      // 8 Trigrams (八卦三爻)
      const trigrams = [
        [1, 1, 1], [0, 1, 1], [1, 0, 1], [0, 0, 1],
        [1, 1, 0], [0, 1, 0], [1, 0, 0], [0, 0, 0],
      ];
      ctx.strokeStyle = "rgba(22,22,28,0.78)";
      ctx.lineWidth = 6.2;
      ctx.lineCap = "butt";
      for (let i = 0; i < 8; i++) {
        ctx.save();
        ctx.rotate((i / 8) * U.TAU);
        for (let b = 0; b < 3; b++) {
          const ry = bR * 0.72 + b * (bR * 0.088);
          const half = bR * 0.16;
          ctx.beginPath();
          if (trigrams[i][b]) {
            ctx.moveTo(-half, ry);
            ctx.lineTo(half, ry);
          } else {
            ctx.moveTo(-half, ry);
            ctx.lineTo(-half * 0.22, ry);
            ctx.moveTo(half * 0.22, ry);
            ctx.lineTo(half, ry);
          }
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.restore();

      // Border dark ink-wash vignette along canyon walls
      const topG = ctx.createLinearGradient(0, 0, 0, sz * 6.5);
      topG.addColorStop(0, "rgba(22,26,28,0.62)");
      topG.addColorStop(1, "rgba(22,26,28,0)");
      ctx.fillStyle = topG;
      ctx.fillRect(0, 0, cw, sz * 6.5);
      const botG = ctx.createLinearGradient(0, ch, 0, ch - sz * 6.5);
      botG.addColorStop(0, "rgba(22,26,28,0.62)");
      botG.addColorStop(1, "rgba(22,26,28,0)");
      ctx.fillStyle = botG;
      ctx.fillRect(0, ch - sz * 6.5, cw, sz * 6.5);
    });

    const gBumpCv = makeCanvas(1024, 384, (ctx, cw, ch) => {
      const rand = U.rng(5512);
      ctx.fillStyle = "#808080";
      ctx.fillRect(0, 0, cw, ch);
      for (let i = 0; i < 5500; i++) {
        const v = (95 + rand() * 70) | 0;
        ctx.fillStyle = `rgb(${v},${v},${v})`;
        ctx.fillRect(rand() * cw, rand() * ch, 2 + rand() * 5, 2 + rand() * 5);
      }
      // Flagstone cracks in Zone 4
      const xStart = cw * (118 / W.w);
      ctx.strokeStyle = "#222";
      ctx.lineWidth = 2;
      for (let tx = xStart; tx < cw; tx += cw * (2.4 / W.w)) {
        ctx.beginPath(); ctx.moveTo(tx, 0); ctx.lineTo(tx, ch); ctx.stroke();
      }
      for (let ty = 0; ty < ch; ty += ch * (2.4 / 52)) {
        ctx.beginPath(); ctx.moveTo(xStart, ty); ctx.lineTo(cw, ty); ctx.stroke();
      }
    });

    TX.groundColor = toTex(gColorCv, 1, 1, true);
    TX.groundBump = toTex(gBumpCv, 1, 1, false);

    // B. Axe-Cut Chinese Ink Rock / Cliff Texture (斧劈皴) + Bump
    const rockCv = makeCanvas(512, 512, (ctx, w, h) => {
      const rand = U.rng(301);
      ctx.fillStyle = "#7c8086";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 40; i++) {
        softBlob(ctx, rand() * w, rand() * h, 40 + rand() * 110, rand() < 0.5 ? "38,42,48" : "185,180,168", 0.25);
      }
      // Bold diagonal axe-cut ink brush strokes (斧劈皴)
      for (let i = 0; i < 180; i++) {
        const x = rand() * w, y = rand() * h;
        const len = 30 + rand() * 110;
        const ang = 0.95 + (rand() - 0.5) * 0.45;
        dryStroke(ctx, x, y, x + Math.cos(ang) * len, y + Math.sin(ang) * len, 3 + rand() * 7, rand() < 0.7 ? "20,22,28" : "210,204,190", 0.35, rand);
      }
    });
    TX.rockColor = toTex(rockCv, 2, 2, true);
    TX.rockBump = toTex(rockCv, 2, 2, false);

    // C. Chinese Dark-Slate Corrugated Roof Tiles (黑瓦筒瓦) + Bump
    const tileCv = makeCanvas(512, 512, (ctx, w, h) => {
      const rand = U.rng(401);
      ctx.fillStyle = "#22262e";
      ctx.fillRect(0, 0, w, h);
      const cols = 16, rows = 12;
      const cw = w / cols, rh = h / rows;
      for (let c = 0; c < cols; c++) {
        const g = ctx.createLinearGradient(c * cw, 0, (c + 1) * cw, 0);
        g.addColorStop(0, "#12141a");
        g.addColorStop(0.35, "#3a404c");
        g.addColorStop(0.6, "#2c313b");
        g.addColorStop(1, "#101218");
        ctx.fillStyle = g;
        ctx.fillRect(c * cw, 0, cw, h);
      }
      for (let r = 0; r < rows; r++) {
        ctx.fillStyle = "rgba(10,12,16,0.65)";
        ctx.fillRect(0, r * rh, w, 4);
        ctx.fillStyle = "rgba(140,148,160,0.16)";
        ctx.fillRect(0, r * rh + 4, w, 2);
      }
      for (let i = 0; i < 60; i++) {
        softBlob(ctx, rand() * w, rand() * h, 18 + rand() * 35, "45,58,48", 0.14);
      }
    });
    TX.roofColor = toTex(tileCv, 5, 3, true);
    TX.roofBump = toTex(tileCv, 5, 3, false);

    // D. Weathered Stronghold Timber Planks + Wood Grain
    const woodCv = makeCanvas(512, 512, (ctx, w, h) => {
      const rand = U.rng(501);
      ctx.fillStyle = "#7a5b39";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 260; i++) {
        const y = rand() * h;
        ctx.strokeStyle = rand() < 0.6 ? `rgba(42,28,14,${0.18 + rand() * 0.25})` : `rgba(165,134,92,${0.12 + rand() * 0.15})`;
        ctx.lineWidth = 1 + rand() * 3.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(w * 0.33, y + (rand() - 0.5) * 14, w * 0.66, y + (rand() - 0.5) * 14, w, y);
        ctx.stroke();
      }
      // Plank seams
      for (let p = 0; p < 6; p++) {
        ctx.fillStyle = "rgba(20,14,8,0.55)";
        ctx.fillRect(0, (p * h) / 6, w, 3);
      }
    });
    TX.woodColor = toTex(woodCv, 1, 1, true);
    TX.woodBump = toTex(woodCv, 1, 1, false);

    // E. Bamboo Stalk Segmented Grain
    const bamCv = makeCanvas(256, 512, (ctx, w, h) => {
      const rand = U.rng(601);
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, "#273f2f");
      g.addColorStop(0.45, "#4d7055");
      g.addColorStop(1, "#223629");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) {
        const ny = ((i + 0.5) * h) / 6;
        ctx.fillStyle = "#1a281e";
        ctx.fillRect(0, ny - 4, w, 8);
        ctx.fillStyle = "rgba(195,212,182,0.38)";
        ctx.fillRect(0, ny + 4, w, 4);
      }
      for (let i = 0; i < 120; i++) {
        ctx.fillStyle = `rgba(22,36,26,${0.08 + rand() * 0.14})`;
        ctx.fillRect(rand() * w, 0, 1 + rand() * 2, h);
      }
    });
    TX.bambooColor = toTex(bamCv, 1, 2, true);
    TX.bambooBump = toTex(bamCv, 1, 2, false);

    // F. Huizhou Aged Lime-Plaster Courtyard Wall
    const wallCv = makeCanvas(512, 512, (ctx, w, h) => {
      const rand = U.rng(701);
      ctx.fillStyle = "#dfd7c3";
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) {
        softBlob(ctx, rand() * w, rand() * h, 35 + rand() * 90, "74,72,66", 0.05 + rand() * 0.08);
      }
      // Subtle rain water-stains dripping from roof coping
      for (let i = 0; i < 42; i++) {
        const x = rand() * w;
        const len = 60 + rand() * 220;
        const g = ctx.createLinearGradient(x, 0, x, len);
        g.addColorStop(0, "rgba(46,48,52,0.28)");
        g.addColorStop(1, "rgba(46,48,52,0)");
        ctx.fillStyle = g;
        ctx.fillRect(x, 0, 4 + rand() * 14, len);
      }
    });
    TX.wallColor = toTex(wallCv, 3, 1, true);
    TX.wallBump = toTex(wallCv, 3, 1, false);

    // G. Protagonist White-to-Ink-Black Wash Gradient + Crane/Cloud Fabric Texture!
    const pTunicCv = makeCanvas(512, 512, (ctx, w, h) => {
      const rand = U.rng(801);
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0.0, "#efe7d4");
      g.addColorStop(0.55, "#e6ddc7");
      g.addColorStop(0.76, "#55575f");
      g.addColorStop(0.90, "#1a1b20");
      g.addColorStop(1.0, "#101014");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      // Organic sumi-e ink brush bleeding along the hem transition
      for (let i = 0; i < 95; i++) {
        softBlob(ctx, rand() * w, h * (0.64 + rand() * 0.28), 22 + rand() * 48, "18,18,24", 0.34);
      }
      // Delicate woven cloth sheen lines
      ctx.strokeStyle = "rgba(110,98,78,0.08)";
      ctx.lineWidth = 1;
      for (let y = 0; y < h; y += 6) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke();
      }
    });
    TX.playerTunic = toTex(pTunicCv, 1, 1, true);

    // H. Bandit Diamond Quilted Brigand Vest Texture
    const quiltCv = makeCanvas(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#3f4348";
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#1d2024";
      ctx.lineWidth = 3;
      const step = 32;
      for (let i = -h; i < w + h; i += step) {
        ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + h, h); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(i, h); ctx.lineTo(i + h, 0); ctx.stroke();
      }
    });
    TX.banditQuilt = toTex(quiltCv, 2, 2, true);
    TX.banditQuiltBump = toTex(quiltCv, 2, 2, false);

    // I. Archer Laced Bamboo Lamellar Chest Armor
    const lamCv = makeCanvas(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#766144";
      ctx.fillRect(0, 0, w, h);
      const rows = 8, cols = 12;
      const rh = h / rows, cw = w / cols;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 ? "#846d4c" : "#6b573b";
          ctx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 3);
          ctx.strokeStyle = "#261e14";
          ctx.lineWidth = 2;
          ctx.strokeRect(c * cw + 1, r * rh + 1, cw - 2, rh - 3);
        }
        // Horizontal dark lacing cord
        ctx.fillStyle = "#1c1916";
        ctx.fillRect(0, r * rh + rh * 0.45, w, 3);
      }
    });
    TX.lamellar = toTex(lamCv, 1, 1, true);
    TX.lamellarBump = toTex(lamCv, 1, 1, false);

    // J. Brute Embossed Antique Bronze Taotie Beast Shield Texture (饕餮纹)
    const taoCv = makeCanvas(256, 256, (ctx, w, h) => {
      const cx = 128, cy = 128;
      const g = ctx.createRadialGradient(cx, cy, 12, cx, cy, 122);
      g.addColorStop(0, "#d4ae58");
      g.addColorStop(0.65, "#9c7830");
      g.addColorStop(1, "#4a3714");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "#2b1f0b";
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(cx, cy, 114, 0, U.TAU); ctx.stroke();
      // Fierce Taotie brows, glaring eyes, beast nose & curled horns
      ctx.fillStyle = "#231a0d";
      ctx.beginPath(); ctx.ellipse(cx - 42, cy - 12, 22, 12, 0.25, 0, U.TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cx + 42, cy - 12, 22, 12, -0.25, 0, U.TAU); ctx.fill();
      ctx.fillStyle = "#f0c868";
      ctx.beginPath(); ctx.arc(cx - 42, cy - 12, 6, 0, U.TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(cx + 42, cy - 12, 6, 0, U.TAU); ctx.fill();
      ctx.strokeStyle = "#e6be60";
      ctx.lineWidth = 10;
      ctx.beginPath(); ctx.moveTo(cx - 82, cy - 42); ctx.quadraticCurveTo(cx - 40, cy - 68, cx - 10, cy - 30); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx + 82, cy - 42); ctx.quadraticCurveTo(cx + 40, cy - 68, cx + 10, cy - 30); ctx.stroke();
      // Snout & fangs
      ctx.fillStyle = "#b58d3c";
      ctx.fillRect(cx - 22, cy - 6, 44, 46);
      ctx.strokeStyle = "#2b1f0b";
      ctx.lineWidth = 5;
      ctx.strokeRect(cx - 22, cy - 6, 44, 46);
      ctx.fillStyle = "#231a0d";
      ctx.fillRect(cx - 54, cy + 48, 108, 22);
      ctx.fillStyle = "#ebd088";
      for (const fx of [-42, -18, 18, 42]) {
        ctx.beginPath(); ctx.moveTo(cx + fx - 8, cy + 48); ctx.lineTo(cx + fx + 8, cy + 48); ctx.lineTo(cx + fx, cy + 72); ctx.closePath(); ctx.fill();
      }
    });
    TX.taotie = toTex(taoCv, 1, 1, true);
    TX.taotieBump = toTex(taoCv, 1, 1, false);

    // K. Calligraphy Textures (寒鸦寨 stele, 寒鸦殿 plaque, 封 talisman, 宝 vault, 危 danger, 撤 exit)
    TX.makeCalligraphyTex = function (text, opts = {}) {
      const vertical = !!opts.vertical;
      const w = opts.w || (vertical ? 256 : 512);
      const h = opts.h || (vertical ? 512 : 256);
      const cv = makeCanvas(w, h, (ctx) => {
        if (opts.bg) {
          ctx.fillStyle = opts.bg;
          ctx.fillRect(0, 0, w, h);
        }
        if (opts.border) {
          ctx.strokeStyle = opts.border;
          ctx.lineWidth = opts.borderW || 12;
          ctx.strokeRect(14, 14, w - 28, h - 28);
          ctx.lineWidth = 4;
          ctx.strokeRect(28, 28, w - 56, h - 56);
        }
        ctx.fillStyle = opts.color || "#141418";
        ctx.font = `bold ${opts.fontSize || 120}px ${TX.FONT}`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        if (opts.glow) {
          ctx.shadowColor = opts.glow;
          ctx.shadowBlur = 18;
        }
        if (vertical) {
          const chars = Array.from(text);
          const step = (h - 60) / chars.length;
          chars.forEach((ch, i) => ctx.fillText(ch, w * 0.5, 30 + step * (i + 0.5)));
        } else {
          ctx.fillText(text, w * 0.5, h * 0.53);
        }
      });
      return toTex(cv, 1, 1, true);
    };

    TX.steleTex = TX.makeCalligraphyTex("寒鸦寨", { vertical: true, w: 256, h: 640, bg: "#b5afa0", color: "#15161a", fontSize: 138 });
    TX.plaqueTex = TX.makeCalligraphyTex("寒鸦殿", { w: 640, h: 220, bg: "#17171c", border: "#c8a048", color: "#e8c468", fontSize: 122, glow: "#8c651c" });
    TX.sealFengTex = TX.makeCalligraphyTex("封", { w: 256, h: 320, bg: "#a61c14", border: "#f2c868", borderW: 10, color: "#f6eed8", fontSize: 158, glow: "#ff6644" });
    TX.sealBaoTex = TX.makeCalligraphyTex("宝", { w: 256, h: 256, bg: "#961a14", border: "#e2b852", borderW: 8, color: "#f6eed8", fontSize: 140 });
    TX.dangerWeiTex = TX.makeCalligraphyTex("危", { w: 256, h: 256, color: "#e32418", fontSize: 180, glow: "#ff5533" });

    // L. Ink Splatter Decal Texture
    TX.splatTex = toTex(
      makeCanvas(256, 256, (ctx) => {
        const rand = U.rng(919);
        ctx.fillStyle = "rgba(16,16,22,0.92)";
        ctx.shadowColor = "rgba(16,16,22,0.85)";
        ctx.shadowBlur = 10;
        ctx.beginPath();
        const N = 18;
        for (let i = 0; i <= N; i++) {
          const a = (i / N) * U.TAU;
          const r = 72 * (0.65 + rand() * 0.55);
          const x = 128 + Math.cos(a) * r;
          const y = 128 + Math.sin(a) * r * 0.88;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
        ctx.fill();
        ctx.shadowBlur = 0;
        for (let i = 0; i < 24; i++) {
          const a = rand() * U.TAU;
          const d = 66 + rand() * 48;
          ctx.beginPath();
          ctx.arc(128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 2 + rand() * 8, 0, U.TAU);
          ctx.fill();
        }
      }),
      1, 1, true
    );

    // Soft circular ink-wisp particle texture
    TX.wispTex = toTex(
      makeCanvas(128, 128, (ctx) => {
        const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
        g.addColorStop(0, "rgba(255,255,255,1)");
        g.addColorStop(0.42, "rgba(255,255,255,0.55)");
        g.addColorStop(1, "rgba(255,255,255,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
      }),
      1, 1, true
    );

    // M. AAA Stylized Wuxia Character Textures (Crane-Cloud Shawl, Dragon-Scale Gold Armor, Bone Crow Mask, Face Maps!)
    // 1) Embroidered Crane & Ink-Cloud Shawl Texture for Protagonist 墨隐客
    TX.craneShawl = toTex(
      makeCanvas(512, 512, (ctx, w, h) => {
        const rand = U.rng(1101);
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, "#4e5964");
        g.addColorStop(0.55, "#363f48");
        g.addColorStop(1, "#22272e");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        // Subtle woven silk crosshatch
        ctx.strokeStyle = "rgba(220,214,196,0.06)";
        ctx.lineWidth = 1;
        for (let i = 0; i < w; i += 8) {
          ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, h); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(w, i); ctx.stroke();
        }
        // Ink-wash cloud scrolls (祥云暗纹)
        ctx.strokeStyle = "rgba(224,218,200,0.38)";
        ctx.lineWidth = 5;
        for (const [cx, cy, r] of [[150, 320, 48], [260, 220, 56], [360, 340, 44], [210, 140, 36]]) {
          ctx.beginPath();
          ctx.arc(cx, cy, r, Math.PI * 0.15, Math.PI * 1.45);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(cx + r * 0.72, cy + r * 0.15, r * 0.58, Math.PI * 1.1, Math.PI * 2.35);
          ctx.stroke();
        }
        // Stylized soaring ink-silver crane motif
        ctx.strokeStyle = "rgba(236,228,208,0.52)";
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(140, 210); ctx.quadraticCurveTo(230, 130, 340, 175);
        ctx.moveTo(175, 235); ctx.quadraticCurveTo(245, 185, 320, 230);
        ctx.stroke();
        // Dark ink trim hem along bottom
        ctx.fillStyle = "rgba(16,18,22,0.82)";
        ctx.fillRect(0, h - 28, w, 28);
        ctx.fillStyle = "rgba(180,145,75,0.65)";
        ctx.fillRect(0, h - 32, w, 4);
        for (let i = 0; i < 40; i++) softBlob(ctx, rand() * w, rand() * h, 35, "18,20,26", 0.14);
      }),
      1, 1, true
    );

    // 2) Boss Dragon-Scale Obsidian & Gold Trim Armor Texture + Bump
    const dScaleCv = makeCanvas(256, 256, (ctx, w, h) => {
      ctx.fillStyle = "#1d1f26";
      ctx.fillRect(0, 0, w, h);
      const r = 22;
      for (let row = 0; row < 16; row++) {
        for (let col = 0; col < 10; col++) {
          const cx = col * r * 1.4 + (row % 2) * r * 0.7;
          const cy = row * r * 0.82;
          const g = ctx.createRadialGradient(cx, cy - 4, 2, cx, cy, r);
          g.addColorStop(0, "#4c515c");
          g.addColorStop(0.7, "#1e2028");
          g.addColorStop(1, "#0d0e12");
          ctx.fillStyle = g;
          ctx.beginPath(); ctx.arc(cx, cy, r * 0.78, 0, Math.PI); ctx.fill();
          ctx.strokeStyle = "rgba(208,167,74,0.42)";
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    });
    TX.dragonScale = toTex(dScaleCv, 1, 1, true);
    TX.dragonScaleBump = toTex(dScaleCv, 1, 1, false);

    // 3) Boss Fractured Pale Bone Crow-Mask Texture
    TX.boneMaskTex = toTex(
      makeCanvas(256, 256, (ctx, w, h) => {
        const rand = U.rng(1202);
        const g = ctx.createRadialGradient(128, 120, 14, 128, 128, 128);
        g.addColorStop(0, "#ede6d6");
        g.addColorStop(0.68, "#d2c9b6");
        g.addColorStop(1, "#8f8676");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        // Subtle weathered bone striations & dark ink ritual markings
        ctx.strokeStyle = "rgba(24,22,26,0.42)";
        ctx.lineWidth = 2.5;
        for (let i = 0; i < 18; i++) {
          const x = 30 + rand() * 196, y = 20 + rand() * 216;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rand() - 0.5) * 38, y + (rand() - 0.5) * 44); ctx.stroke();
        }
        // Ritual vermilion war-lines under eye sockets
        ctx.strokeStyle = "rgba(156,28,20,0.72)";
        ctx.lineWidth = 5;
        ctx.beginPath(); ctx.moveTo(64, 138); ctx.lineTo(94, 152); ctx.moveTo(192, 138); ctx.lineTo(162, 152); ctx.stroke();
      }),
      1, 1, true
    );

    // 4) Hand-Painted Stylized Ink-Wuxia Face UV Texture (clean front face mapped around SphereGeometry!)
    TX.makeWuxiaFace = function (skinHex, opts = {}) {
      return toTex(
        makeCanvas(512, 256, (ctx, w, h) => {
          ctx.fillStyle = skinHex;
          ctx.fillRect(0, 0, w, h);
          // Soft cheek & jaw ink-wash shading (Front center of Three.js SphereGeometry is u=0.25 if rotated, or u=0.5! We align face at u=0.5!)
          const cx = w * 0.5, cy = h * 0.52;
          softBlob(ctx, cx, cy + 44, 70, "140,95,70", 0.16);
          softBlob(ctx, cx - 34, cy - 6, 22, "120,76,56", 0.12);
          softBlob(ctx, cx + 34, cy - 6, 22, "120,76,56", 0.12);

          // Sharp inked wuxia eyebrows (剑眉)
          ctx.strokeStyle = "#141418";
          ctx.lineWidth = opts.thickBrow ? 7.5 : 5.2;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(cx - 56, cy - 26); ctx.quadraticCurveTo(cx - 32, cy - 34, cx - 14, cy - 22);
          ctx.moveTo(cx + 56, cy - 26); ctx.quadraticCurveTo(cx + 32, cy - 34, cx + 14, cy - 22);
          ctx.stroke();

          // Expressive sharp phoenix/sword eyes (凤目含锋)
          for (const sgn of [-1, 1]) {
            const ex = cx + sgn * 32, ey = cy - 4;
            ctx.fillStyle = "#f4efe4";
            ctx.beginPath();
            ctx.moveTo(ex - sgn * 17, ey + 2);
            ctx.quadraticCurveTo(ex, ey - 10, ex + sgn * 18, ey - 3);
            ctx.quadraticCurveTo(ex, ey + 8, ex - sgn * 17, ey + 2);
            ctx.fill();
            // Ink iris & bright glint
            ctx.fillStyle = "#161820";
            ctx.beginPath(); ctx.arc(ex, ey - 1, 6.2, 0, U.TAU); ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.beginPath(); ctx.arc(ex - 2, ey - 3, 2.0, 0, U.TAU); ctx.fill();
            // Bold calligraphic upper eyeliner
            ctx.strokeStyle = "#121216";
            ctx.lineWidth = 4.2;
            ctx.beginPath();
            ctx.moveTo(ex - sgn * 18, ey + 2);
            ctx.quadraticCurveTo(ex, ey - 11, ex + sgn * 21, ey - 5);
            ctx.stroke();
          }

          // Subtle nose bridge & resolute lips
          ctx.strokeStyle = "rgba(85,54,38,0.45)";
          ctx.lineWidth = 2.6;
          ctx.beginPath(); ctx.moveTo(cx - 2, cy - 8); ctx.lineTo(cx - 4, cy + 16); ctx.lineTo(cx + 4, cy + 18); ctx.stroke();

          ctx.strokeStyle = "rgba(110,56,46,0.72)";
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.moveTo(cx - 14, cy + 38);
          ctx.quadraticCurveTo(cx, cy + (opts.scowl ? 34 : 40), cx + 14, cy + 38);
          ctx.stroke();

          // Optional battle scar or rugged stubble
          if (opts.scar) {
            ctx.strokeStyle = "rgba(148,46,38,0.68)";
            ctx.lineWidth = 3.5;
            ctx.beginPath(); ctx.moveTo(cx + 22, cy - 30); ctx.lineTo(cx + 44, cy + 26); ctx.stroke();
          }
          if (opts.stubble) {
            softBlob(ctx, cx, cy + 48, 46, "28,28,32", 0.32);
          }
        }),
        1, 1, true
      );
    };

    TX.faceHero   = TX.makeWuxiaFace("#e5cab0", {});
    TX.faceBandit = TX.makeWuxiaFace("#c99f7c", { thickBrow: true, scowl: true, scar: true, stubble: true });
    TX.faceBrute  = TX.makeWuxiaFace("#b68663", { thickBrow: true, scowl: true, scar: true, stubble: true });
  };

  // --------------------------------------------------------------------------
  // 3. Monumental Custom GLSL Shaders (Sky Dome, Animated Stream, Ink Barrier, Extraction Array)
  // --------------------------------------------------------------------------

  TX.makeSkyDome = function () {
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0.42, 0.34, -0.84).normalize() },
      },
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        varying vec3 vWorldDir;

        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.05; a *= 0.5; }
          return v;
        }

        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y, -0.2, 1.0);
          // Warm Xuan-paper sky gradient
          vec3 colHorizon = vec3(0.925, 0.890, 0.795);
          vec3 colZenith  = vec3(0.775, 0.785, 0.750);
          vec3 col = mix(colHorizon, colZenith, pow(max(0.0, h), 0.65));

          // Soft hazy ink sun disc & warm halo
          float sunDot = max(0.0, dot(d, uSunDir));
          col += vec3(1.0, 0.88, 0.66) * pow(sunDot, 16.0) * 0.25;
          col += vec3(1.0, 0.94, 0.80) * smoothstep(0.9965, 0.9992, sunDot) * 0.55;

          // Drifting sumi-e ink clouds across upper sky
          float az = atan(d.z, d.x);
          vec2 cloudUV = vec2(az * 2.4 + uTime * 0.012, h * 5.2);
          float cl = fbm(cloudUV);
          float cloudMask = smoothstep(0.46, 0.78, cl) * smoothstep(0.06, 0.28, h) * smoothstep(0.92, 0.38, h);
          col = mix(col, vec3(0.42, 0.45, 0.47), cloudMask * 0.24);

          // 3 Receding Chinese Landscape Karst Mountain Layers (远山如黛)
          float m1 = 0.17 + 0.11 * sin(az * 3.0 + 0.5) + 0.07 * sin(az * 7.0 - 1.1) + 0.04 * fbm(vec2(az * 4.5, 1.2));
          float m2 = 0.10 + 0.08 * sin(az * 4.0 - 1.3) + 0.05 * sin(az * 11.0 + 2.0) + 0.03 * fbm(vec2(az * 7.0, 3.7));
          float m3 = 0.05 + 0.05 * sin(az * 6.0 + 2.2) + 0.03 * sin(az * 15.0) + 0.02 * fbm(vec2(az * 10.0, 6.1));

          // Far pale mist mountains
          float mask1 = smoothstep(m1 + 0.008, m1 - 0.004, h);
          vec3 mCol1 = mix(colHorizon, vec3(0.68, 0.69, 0.66), smoothstep(0.0, m1, h));
          col = mix(col, mCol1, mask1 * 0.85);

          // Mid ink-wash mountains
          float mask2 = smoothstep(m2 + 0.006, m2 - 0.003, h);
          vec3 mCol2 = mix(colHorizon * 0.96, vec3(0.46, 0.50, 0.49), smoothstep(-0.02, m2, h));
          col = mix(col, mCol2, mask2 * 0.92);

          // Near misty valley ridge
          float mask3 = smoothstep(m3 + 0.005, m3 - 0.002, h);
          vec3 mCol3 = mix(colHorizon * 0.94, vec3(0.30, 0.35, 0.35), smoothstep(-0.04, m3, h));
          col = mix(col, mCol3, mask3 * 0.95);

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(280, 32, 20), mat);
    dome.renderOrder = -10;
    return { mesh: dome, mat };
  };

  TX.makeStreamWaterMat = function () {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
          vec2 flow1 = vec2(vUv.x * 5.0, vUv.y * 18.0 - uTime * 1.15);
          vec2 flow2 = vec2(vUv.x * 8.5 + 1.3, vUv.y * 28.0 - uTime * 1.75);
          float n1 = noise(flow1);
          float n2 = noise(flow2);
          float ripple = smoothstep(0.64, 0.82, n1 * 0.6 + n2 * 0.4);
          float bankFoam = smoothstep(0.24, 0.06, min(vUv.x, 1.0 - vUv.x)) * smoothstep(0.35, 0.72, n2);
          vec3 deepCol = vec3(0.20, 0.33, 0.37);
          vec3 midCol  = vec3(0.34, 0.50, 0.54);
          vec3 foamCol = vec3(0.93, 0.90, 0.83);
          vec3 col = mix(deepCol, midCol, n1);
          col = mix(col, foamCol, clamp(ripple * 0.65 + bankFoam * 0.75, 0.0, 1.0));
          float alpha = edge * (0.72 + ripple * 0.18);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  };

  TX.makeInkBarrierMat = function () {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 1.0 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uOpacity;
        varying vec2 vUv;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float fbm(vec2 p) {
          float v = 0.0, a = 0.5;
          for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.1; a *= 0.5; }
          return v;
        }
        void main() {
          float edgeX = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
          float edgeY = smoothstep(0.0, 0.14, vUv.y) * smoothstep(1.0, 0.72, vUv.y);
          float n = fbm(vec2(vUv.x * 4.5 + sin(vUv.y * 5.0 + uTime) * 0.25, vUv.y * 3.8 - uTime * 0.85));
          float wisp = smoothstep(0.24, 0.78, n);
          float crimsonEdge = smoothstep(0.28, 0.38, n) * (1.0 - smoothstep(0.38, 0.52, n));
          vec3 col = mix(vec3(0.04, 0.04, 0.06), vec3(0.55, 0.10, 0.08), crimsonEdge * 0.65);
          float a = edgeX * edgeY * (0.48 + wisp * 0.45) * uOpacity;
          gl_FragColor = vec4(col, a);
        }
      `,
    });
  };

  TX.makeExtractionMat = function () {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uProg: { value: 0 } },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uProg;
        varying vec2 vUv;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          float ang = atan(p.y, p.x);
          float rotAng = ang + uTime * 0.45;
          float outerRing = smoothstep(0.98, 0.94, r) * smoothstep(0.86, 0.90, r);
          float midRing   = smoothstep(0.66, 0.63, r) * smoothstep(0.58, 0.61, r);
          float runes     = smoothstep(0.84, 0.80, r) * smoothstep(0.68, 0.72, r) * smoothstep(0.2, 0.6, sin(rotAng * 16.0));
          // Radial progress arc (crimson charge up!)
          float pAng = fract((ang + 1.5708) / 6.28318);
          float progRing = smoothstep(0.95, 0.92, r) * smoothstep(0.83, 0.86, r) * step(pAng, uProg);
          float glow = (1.0 - r) * (0.28 + 0.12 * sin(uTime * 3.0));
          vec3 jade = vec3(0.16, 0.78, 0.54);
          vec3 ink  = vec3(0.08, 0.12, 0.11);
          vec3 red  = vec3(0.92, 0.16, 0.12);
          vec3 col = mix(jade, ink, midRing * 0.7);
          col = mix(col, jade * 1.4, outerRing + runes * 0.8);
          col = mix(col, red * 1.5, progRing);
          float alpha = clamp(glow + outerRing * 0.9 + midRing * 0.85 + runes * 0.65 + progRing * 0.95, 0.0, 0.95);
          gl_FragColor = vec4(col, alpha);
        }
      `,
    });
  };
})();
