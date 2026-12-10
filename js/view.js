/* 深渊回廊 — three.js 画面：战场、灯光、角色与敌人模型、弹道、粒子、法术特效、范围指示器、镜头。
 * 只读逻辑状态 S，并消费 S.fx 事件；不参与任何玩法计算。模型和贴图全部由代码生成。 */
(function (G) {
  'use strict';
  const U = G.U, CFG = G.CFG, TYPES = G.TYPES;
  const THREE = window.THREE;
  const V = G.V = {};

  let renderer, scene, camera, W = 1, H = 1;
  let hurtShake = 0, boomShake = 0, skillShake = 0, kick = 0, portalPulse = 0;
  let flashLight, portal, portalRing;
  const heroViews = [];          // 这场战斗里上场的角色模型，下标和 S.heroes 一致
  const heroes = {}, camPos = new THREE.Vector3(), ind = {}, indCol = new THREE.Color();
  const views = new Map(), pools = {};
  const geo = {}, rings = [], shells = [], meteors = [], trails = [];
  const wardState = {};        // charId → { t, hex }：护盾罩还剩多久
  const arcCache = new Map();  // 近战挥击的弧光几何，按角度量化后缓存
  const tracers = [];             // 弹道：交给屏幕叠加层画（按屏幕像素定粗细，远近看起来一样粗）
  V.tracers = tracers;
  const MAT = {};                 // 共享材质
  let P = null;
  const raycaster = new THREE.Raycaster(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), ndc = new THREE.Vector2();

  // ---------------------------------------------------------------- 贴图
  function canvasTex(w, h, draw, rx, ry) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    if (rx) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.anisotropy = 4; }
    return t;
  }
  function floorTex(rx, ry) {
    const r = U.rng(11);
    return canvasTex(512, 512, (x, w, h) => {
      x.fillStyle = '#221d2c'; x.fillRect(0, 0, w, h);
      const n = 4, s = w / n;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const v = 72 + Math.floor(r() * 30);
        x.fillStyle = `rgb(${v + 8},${v + 2},${v + 18})`;
        x.fillRect(i * s + 3, j * s + 3, s - 6, s - 6);
        for (let k = 0; k < 26; k++) {
          x.fillStyle = `rgba(0,0,0,${0.06 + r() * 0.16})`;
          x.fillRect(i * s + r() * s, j * s + r() * s, 2 + r() * 7, 2 + r() * 7);
        }
      }
    }, rx, ry);
  }
  function wallTex(rx, ry) {
    const r = U.rng(23);
    return canvasTex(512, 512, (x, w, h) => {
      x.fillStyle = '#1c1826'; x.fillRect(0, 0, w, h);
      const rows = 8, bh = h / rows, bw = w / 4;
      for (let j = 0; j < rows; j++) for (let i = -1; i < 5; i++) {
        const ox = (j % 2) * bw * 0.5, v = 66 + Math.floor(r() * 28);
        x.fillStyle = `rgb(${v + 6},${v + 2},${v + 16})`;
        x.fillRect(i * bw + ox + 2, j * bh + 2, bw - 4, bh - 4);
      }
    }, rx, ry);
  }
  function glowTex(stops) {
    return canvasTex(128, 128, (x, w) => {
      const g = x.createRadialGradient(w / 2, w / 2, 2, w / 2, w / 2, w / 2);
      for (const [o, c] of stops) g.addColorStop(o, c);
      x.fillStyle = g; x.fillRect(0, 0, w, w);
    });
  }

  // ---------------------------------------------------------------- 场景
  function buildArena() {
    const AR = CFG.ARENA, HW = AR.W / 2, Wd = AR.W + 2.4, z0 = 3, z1 = -(AR.D + 3), L = z0 - z1, zc = (z0 + z1) / 2;
    // 地面：石砖 + 中间一条暗红地毯（怪物沿着它从上往下走）
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(Wd, L), new THREE.MeshLambertMaterial({ map: floorTex(Wd / 8, L / 8) }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0, zc); scene.add(floor);
    const carpet = new THREE.Mesh(new THREE.PlaneGeometry(6, L), new THREE.MeshLambertMaterial({ color: 0x5a1424 }));
    carpet.rotation.x = -Math.PI / 2; carpet.position.set(0, 0.012, zc); scene.add(carpet);
    for (const s of [-1, 1]) {
      const trim = new THREE.Mesh(new THREE.PlaneGeometry(0.14, L), new THREE.MeshBasicMaterial({ color: 0x9a7a3a }));
      trim.rotation.x = -Math.PI / 2; trim.position.set(s * 3, 0.024, zc); scene.add(trim);
    }
    // 两侧矮墙（俯视时不会挡住边上的敌人）+ 远端的墙
    const wallMat = new THREE.MeshLambertMaterial({ map: wallTex(L / 4, 0.8) });
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.6, L), wallMat);
      w.position.set(s * (HW + 0.6), 0.8, zc); scene.add(w);
    }
    const far = new THREE.Mesh(new THREE.BoxGeometry(Wd, 5, 1.2), wallMat);
    far.position.set(0, 2.5, -(AR.D + 1.8)); scene.add(far);
    // 墙外：一片暗色地面和零散的巨石，免得两侧是纯黑
    const outer = new THREE.Mesh(new THREE.PlaneGeometry(320, 320), new THREE.MeshLambertMaterial({ color: 0x17131f }));
    outer.rotation.x = -Math.PI / 2; outer.position.set(0, -0.04, zc); scene.add(outer);
    const rr = U.rng(77), m4 = new THREE.Matrix4(), q4 = new THREE.Quaternion(), sc4 = new THREE.Vector3(), ps4 = new THREE.Vector3(), eu = new THREE.Euler();
    const rocks = new THREE.InstancedMesh(geo.dodeca, new THREE.MeshLambertMaterial({ color: 0x2c2636, flatShading: true }), 30);
    for (let i = 0; i < 30; i++) {
      const s = i % 2 ? 1 : -1, k = 0.9 + rr() * 2.4;
      ps4.set(s * (HW + 3.5 + rr() * 18), k * 0.3, 4 - rr() * (L + 8)); sc4.set(k, k * (0.6 + rr() * 0.8), k); q4.setFromEuler(eu.set(rr() * 3, rr() * 3, rr() * 3));
      rocks.setMatrixAt(i, m4.compose(ps4, q4, sc4));
    }
    scene.add(rocks);
    // 火把：两侧各三盏
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xffa24a });
    const bracketMat = new THREE.MeshLambertMaterial({ color: 0x241c18 });
    for (const d of [6, 20, 34]) for (const s of [-1, 1]) {
      const x = s * (HW + 0.25);
      const br = new THREE.Mesh(geo.box, bracketMat); br.scale.set(0.3, 0.1, 0.1); br.position.set(x, 1.95, -d); scene.add(br);
      const fl = new THREE.Mesh(geo.sphere, flameMat); fl.scale.set(0.16, 0.26, 0.16); fl.position.set(x - s * 0.1, 2.2, -d); scene.add(fl);
      const li = new THREE.PointLight(0xffa060, 80, 34, 1.7); li.position.set(x - s * 0.8, 2.6, -d); scene.add(li);
    }
    // 环境光 + 天光 + 一盏斜射的主光：整体提亮，敌人的体积看得清
    scene.add(new THREE.AmbientLight(0xb4a8d8, 2.2));
    scene.add(new THREE.HemisphereLight(0xcfc4ee, 0x5a4a66, 1.3));
    const sun = new THREE.DirectionalLight(0xffe6c8, 1.2); sun.position.set(8, 24, 12); scene.add(sun);

    // 远端的传送门：敌人从那里走出来
    const pt = glowTex([[0, 'rgba(255,225,255,1)'], [0.22, 'rgba(196,96,255,0.85)'], [0.6, 'rgba(92,22,144,0.35)'], [1, 'rgba(0,0,0,0)']]);
    portal = new THREE.Mesh(new THREE.PlaneGeometry(11, 7), new THREE.MeshBasicMaterial({ map: pt, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    portal.position.set(0, 2.9, -(AR.D + 1.15));
    portalRing = new THREE.Mesh(new THREE.TorusGeometry(2.7, 0.12, 8, 48), new THREE.MeshBasicMaterial({ color: 0xd08cff, fog: false }));
    portalRing.position.copy(portal.position);
    scene.add(portal, portalRing);

    flashLight = new THREE.PointLight(0xffb070, 0, 46, 2); scene.add(flashLight);
  }

  /** 角色模型：长袍 + 尖帽 + 法杖，按元素上色。模型正面朝 +z。 */
  function buildHero(charId, isLeader) {
    const C = G.CHARS[charId], col = new THREE.Color(G.EL[C.el].color), dark = col.clone().multiplyScalar(0.42);
    const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
    const L = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    const mRobe = L(dark), mTrim = L(col), mSkin = L(0xe8d2c0);
    body.add(M(geo.cone, mRobe, 0, 0.66, 0, 0.46, 1.32, 0.4));                       // 长袍下摆
    body.add(M(geo.sphere, mRobe, 0, 1.2, 0, 0.3, 0.36, 0.24));                       // 躯干
    body.add(M(geo.box, mTrim, 0, 1.18, 0.2, 0.16, 0.5, 0.06));                       // 胸前饰带
    const head = new THREE.Group(); head.position.set(0, 1.66, 0);
    head.add(M(geo.sphere, mSkin, 0, 0, 0, 0.2, 0.21, 0.2), M(geo.cone, mTrim, 0, 0.32, 0, 0.3, 0.52, 0.3), M(geo.coneOpen, mRobe, 0, 0.08, 0, 0.38, 0.1, 0.38));
    body.add(head);
    const armL = limb(geo.box, mRobe, -0.3, 1.4, 0, 0.6, 0.11), armR = limb(geo.box, mRobe, 0.3, 1.4, 0, 0.6, 0.11);
    armL.rotation.x = 0.2; armR.rotation.x = -0.9; body.add(armL, armR);
    // 法杖：握在右手，晶体在杖头
    const st = new THREE.Group(); st.position.set(0.36, 0.95, 0.28); st.rotation.x = 0.25;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 1.7, 8), L(0x4a3528));
    const cm = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, fog: false });
    const cr = new THREE.Mesh(new THREE.OctahedronGeometry(0.13, 0), cm); cr.position.y = 1.0; cr.scale.set(1, 1.6, 1);
    const claw = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.022, 6, 14, Math.PI * 1.5), L(0xc09a52)); claw.position.y = 0.88; claw.rotation.z = Math.PI * 0.75;
    // 只有队长的法杖带一盏点光源：每多一盏灯，所有受光材质都要多算一遍
    const sl = isLeader ? new THREE.PointLight(0x8fdcff, 7, 10, 2) : null;
    if (sl) sl.position.y = 1.05;
    st.add(rod, cr, claw); if (sl) st.add(sl); body.add(st);
    const shadow = new THREE.Mesh(geo.disc, MAT.shadow); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.03; shadow.scale.setScalar(0.75);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.74, 40), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05;
    // 状态挂件：熔火护体的光环、余烬旋风的贴身弧、护盾罩（平时都藏着）
    const aura = new THREE.Mesh(geo.ring, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    aura.rotation.x = -Math.PI / 2; aura.position.y = 0.07; aura.scale.setScalar(0.95); aura.visible = false;
    const spin = new THREE.Mesh(geo.arc, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    spin.rotation.x = -Math.PI / 2; spin.position.y = 0.9; spin.scale.setScalar(0.36); spin.visible = false;
    const ward = new THREE.Mesh(geo.sphere, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    ward.position.y = 0.95; ward.scale.set(0.85, 1.15, 0.85); ward.visible = false;
    const pips = [];                                       // 叠满（2 层）的遗物：每件一颗环绕的光点，最多显示 6 颗
    for (let j = 0; j < 6; j++) { const p = new THREE.Mesh(geo.dodeca, new THREE.MeshBasicMaterial({ color: 0xffd76a, fog: false })); p.scale.setScalar(0.085); p.visible = false; g.add(p); pips.push(p); }
    g.add(shadow, ring, aura, spin, ward);
    g.userData = { charId, body, head, armL, armR, st, crystal: cr, crystalMat: cm, staffLight: sl, kick: 0, aura, spin, ward, wardT: 0, pips };
    g.visible = false; scene.add(g);
    return g;
  }
  /** 队伍里每个成员一个模型：位置、朝向、走路起伏、法杖后弹、蓄力时晶体变亮。 */
  function syncHeroes(S, time, dt) {
    for (let i = 0; i < S.heroes.length; i++) {
      const h = S.heroes[i], g = heroes[h.charId] || (heroes[h.charId] = buildHero(h.charId, h.isLeader)), ud = g.userData;
      heroViews[i] = g; g.visible = h.alive;
      g.position.set(h.x, 0, -h.d);
      g.rotation.y = Math.atan2(h.fx, -h.fd);                    // 面朝准星方向
      ud.kick *= Math.exp(-dt * 12);
      ud.body.position.y = h.moving ? Math.abs(Math.sin(time * 11 + i * 1.7)) * 0.09 : 0;
      ud.body.rotation.x = h.moving ? 0.12 : 0;
      ud.armR.rotation.x = -0.9 - h.charge * 0.5 + ud.kick * 0.5;
      ud.st.position.z = 0.28 + ud.kick * 0.12;
      ud.crystal.rotation.y = time * (2 + h.charge * 14);
      const np = Math.min(6, h.itemMax || 0);
      for (let j = 0; j < 6; j++) { const p = ud.pips[j]; p.visible = j < np; if (j < np) { const a = time * 1.5 + j * 6.283 / np; p.position.set(Math.cos(a) * 0.95, 1.05 + Math.sin(time * 3 + j) * 0.07, Math.sin(a) * 0.95); p.rotation.y = time * 3; } }
      const cs = 1 + h.charge * 0.9 + Math.sin(time * 6) * 0.04;
      ud.crystal.scale.set(cs, cs * 1.6, cs);
      ud.crystalMat.color.setRGB(0.62 + h.charge * 0.38, 0.91 - h.charge * 0.3, 1 - h.charge * 0.65);
      if (ud.staffLight) { ud.staffLight.intensity = 7 + h.charge * 34; ud.staffLight.color.copy(ud.crystalMat.color); }
      // 增益状态：熔火护体（护体光环 + 余烬）、余烬旋风（贴身旋转）、疾风步（残影）、护盾（罩子）
      const w = wardState[h.charId];
      ud.wardT = w ? w.t : 0;
      if (w) { w.t -= dt; ud.ward.material.color.setHex(w.hex); if (w.t <= 0) delete wardState[h.charId]; }
      const qT = h.qT > 0, spinT = h.spinT > 0, dashT = h.dashT > 0;
      ud.aura.visible = qT;
      if (qT) {
        ud.aura.rotation.z = time * 1.7; ud.aura.material.opacity = 0.3 + 0.18 * Math.sin(time * 6);
        if (Math.random() < 0.4) emit(g.position.x + (Math.random() - 0.5) * 0.6, 0.15, g.position.z + (Math.random() - 0.5) * 0.6, 0, 1.8, 0, 0.8, 1, 0.55, 0.18);
      }
      ud.spin.visible = spinT;
      if (spinT) { ud.spin.rotation.z = time * 11; ud.spin.material.opacity = 0.5; }
      ud.ward.visible = (ud.wardT > 0) || h.wardT > 0 || h.shield > 0;
      if (ud.ward.visible) ud.ward.material.opacity = 0.16 + 0.08 * Math.sin(time * 4);
      if (dashT && Math.random() < 0.5) emit(g.position.x, 0.6, g.position.z, (Math.random() - 0.5) * 2, 0.4, (Math.random() - 0.5) * 2, 0.35, 0.5, 0.9, 0.6);
    }
    heroViews.length = S.heroes.length;
  }
  function hideHeroes() { for (const g of heroViews) if (g) g.visible = false; heroViews.length = 0; }

  // ---------------------------------------------------------------- 房间里的东西：木桩、小可爱、NPC、商人摊位
  const roomViews = new Map();
  let roomOf = null;
  const PORTAL_COLOR = { battle: 0xff7a5a, elite: 0xffb04a, boss: 0xff4a6a, chest: 0xffd76a, rest: 0x7fe3a6, event: 0x9f7cff, safe: 0x4fd6c8 };
  const NPC_COLOR = { gamble: 0x5a2a6a, altar: 0x6a6a2a, lost: 0x4a5a6a, smith: 0x6a3a2a, traveler: 0x2a5a3a, healer: 0x2a6a6a };
  const STALL_LOOK = { regular: { awn: 0x3a7a4a, cloak: 0x4a3a2a, glow: 0xffd76a }, black: { awn: 0x2a1038, cloak: 0x140a1c, glow: 0xff3b6b }, fortune: { awn: 0xd9a52a, cloak: 0x8a6a2a, glow: 0xffffff } };
  const ROOM_BUILD = {
    dummy(g, m) {                                   // 木桩：立柱 + 稻草身体 + 靶心
      g.add(M(geo.box, m.wood, 0, 0.8, 0, 0.22, 1.6, 0.22));
      g.add(M(geo.sphere, m.straw, 0, 1.35, 0, 0.62, 0.7, 0.62), M(geo.box, m.straw, 0, 1.55, 0, 1.7, 0.16, 0.16), M(geo.sphere, m.straw, 0, 2.2, 0, 0.36));
      g.add(M(geo.disc, m.red, 0, 1.35, 0.64, 0.36), M(geo.disc, m.white, 0, 1.35, 0.65, 0.2), M(geo.disc, m.red, 0, 1.35, 0.66, 0.08));
    },
    decoy(g, m) {                                   // 小可爱：粉色圆团子
      g.add(M(geo.sphere, m.pink, 0, 0.55, 0, 0.55, 0.5, 0.55), M(geo.sphere, m.red, 0, 0.5, 0.53, 0.07, 0.04, 0.04));
      for (const s of [-1, 1]) g.add(M(geo.cone, m.pink, s * 0.3, 1.05, 0, 0.14, 0.3, 0.14), M(geo.sphere, m.white, s * 0.18, 0.68, 0.47, 0.09), M(geo.sphere, m.void, s * 0.18, 0.68, 0.55, 0.045), M(geo.sphere, m.pink, s * 0.25, 0.12, 0.1, 0.16, 0.1, 0.22));
    },
    npc(g, m) {                                     // 奇遇 NPC：披风 + 兜帽 + 一盏灯
      g.add(M(geo.cone, m.cloak, 0, 0.8, 0, 0.5, 1.6, 0.45), M(geo.sphere, m.skin, 0, 1.75, 0, 0.22), M(geo.cone, m.cloak, 0, 2.05, 0, 0.3, 0.45, 0.3), M(geo.sphere, m.glow, 0.55, 1.2, 0.2, 0.13));
    },
    stall(g, m) {                                   // 商人摊位：柜台 + 遮阳棚 + 灯笼 + 商人
      g.add(M(geo.box, m.wood, 0, 0.5, 0.55, 2.6, 1.0, 0.9));
      for (const s of [-1, 1]) g.add(M(geo.box, m.wood, s * 1.3, 1.5, 0.3, 0.12, 3.0, 0.12));
      const aw = M(geo.box, m.awn, 0, 3.0, 0.35, 3.2, 0.14, 1.8); aw.rotation.x = 0.22; g.add(aw);
      g.add(M(geo.sphere, m.glow, 0, 2.55, 1.15, 0.17));
      g.add(M(geo.cone, m.cloak, 0, 1.25, -0.25, 0.42, 1.3, 0.38), M(geo.sphere, m.skin, 0, 2.05, -0.25, 0.2));
    },
    // ---- 陷阱躲避（第十版批 2）：每个机关的模型和它随状态怎么动见下面的 ROOM_SYNC
    pend(g, m, q) {                                 // 摆锤：门架 + 摆臂 + 锤头（沿局部 X 方向摆）
      const L = q.L, top = q.top, wood = TM(0x5a4630), metal = TM(0x2a2a35);
      for (const s of [-1, 1]) g.add(M(geo.box, wood, 0, top / 2, s * 1.5, 0.28, top, 0.28));
      g.add(M(geo.box, wood, 0, top, 0, 0.3, 0.3, 3.3));
      const arm = new THREE.Group(); arm.position.set(0, top, 0);
      arm.add(M(geo.box, metal, 0, -L / 2, 0, 0.14, L, 0.14), M(geo.dodeca, TM(0xc8452a, { emissive: 0x3a0c04 }), 0, -L, 0, q.r));
      g.add(arm); g.userData.arm = arm;
    },
    belt(g, m, q) {                                 // 传送带：深色带子 + 顺着方向滚动的箭头
      g.add(M(geo.box, TM(0x26222e), 0, 0.03, 0, CFG.ARENA.W - 1.2, 0.06, q.half * 2));
      const arrows = [];
      for (let i = 0; i < 6; i++) { const a = M(geo.cone, TB(0x4fd6c8), 0, 0.1, 0, 0.45, 0.9, 0.12); a.rotation.z = q.dir > 0 ? -Math.PI / 2 : Math.PI / 2; a.userData.i = i; g.add(a); arrows.push(a); }
      g.userData.arrows = arrows;
    },
    bumper(g) { g.add(M(geo.sphere, TM(0xb04a8a, { emissive: 0x2a0a20 }), 0, 0.45, 0, 0.9, 0.6, 0.9), M(geo.sphere, TB(0xffe0f0), 0, 0.95, 0, 0.3)); },      // 弹板：圆顶 + 亮顶
    spin(g, m, q) {                                 // 旋转横杆：中心轴 + 几根横杆
      const col = q.len > 6 ? 0xb03a5a : q.len > 4.2 ? 0xe07a2a : 0xd9b23a;
      g.add(M(geo.box, TM(0x3a3440), 0, 0.8, 0, 0.9, 1.6, 0.9), M(geo.sphere, TM(col, { emissive: 0x1a0a06 }), 0, 1.7, 0, 0.55));
      const arms = new THREE.Group();
      for (let k = 0; k < q.arms; k++) { const a = new THREE.Group(); a.rotation.y = k * 6.283 / q.arms; a.add(M(geo.box, TM(col, { emissive: 0x2a0c06 }), q.len / 2, 0.75, 0, q.len, 0.36, 0.5)); arms.add(a); }
      g.add(arms); g.userData.arms = arms;
    },
    boulder(g, m, q) {                              // 滚石：石头 + 预警用的红色通道
      const ball = M(geo.dodeca, TM(0x77707c), 0, q.r, 0, q.r), strip = M(geo.box, TB(0xff3a2a, { transparent: true, opacity: 0.28, depthWrite: false }), 0, 0.04, 0, 1, 0.02, 1);
      g.add(ball, strip); g.userData.ball = ball; g.userData.strip = strip;
    },
    fog(g, m, q) { const d = M(geo.disc, TB(0x5fd35a, { transparent: true, opacity: 0.3, depthWrite: false }), 0, 0.05, 0, q.r); d.rotation.x = -Math.PI / 2; g.add(d); g.userData.disc = d; },      // 毒雾：半透明圆盘
    laser(g) { const b = M(geo.box, TB(0xff4a4a, { transparent: true, opacity: 0.5, depthWrite: false }), 0, 0.9, 0, 1, 1, 1); g.add(b); g.userData.beam = b; },      // 激光柱：一根光束
    exit(g, m, q) {                                 // 传送门：门框 + 发光的门面，颜色按通往的房间类型
      const col = PORTAL_COLOR[(q && q.nodeType) || 'safe'] || 0x4fd6c8;
      for (const s of [-1, 1]) g.add(M(geo.box, TM(0x4a4038), s * 1.3, 1.5, 0, 0.4, 3.0, 0.4));
      g.add(M(geo.box, TM(0x4a4038), 0, 3.1, 0, 3.2, 0.4, 0.5));
      const p = M(geo.box, TB(col, { transparent: true, opacity: 0.5, depthWrite: false }), 0, 1.5, 0, 2.2, 2.8, 0.08); g.add(p); g.userData.glow = p;
      for (let i = 0; i < 3; i++) { const r = new THREE.Mesh(geo.ring, TB(col, { transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false })); r.rotation.x = -Math.PI / 2; r.position.y = 0.06 + i * 0.02; r.scale.setScalar(1.1 + i * 0.35); g.add(r); }      // 门口的地环
    },
    portal(g, m, q) { ROOM_BUILD.exit(g, m, q); },
    chest(g) {                                      // 宝箱：箱子 + 盖子 + 金边
      g.add(M(geo.box, TM(0x6a4a2a), 0, 0.5, 0, 1.8, 1.0, 1.3), M(geo.box, TM(0x8a6a2a), 0, 1.08, 0, 1.9, 0.24, 1.4), M(geo.box, TB(0xffcf5a), 0, 0.62, 0.66, 0.3, 0.34, 0.06));
      g.add(M(geo.box, TB(0xffe9a0), 0, 1.24, 0, 1.7, 0.06, 1.2));
    },
    campfire(g) {                                   // 篝火：石圈 + 柴 + 火苗
      for (let i = 0; i < 7; i++) { const a = i / 7 * 6.283; g.add(M(geo.dodeca, TM(0x55505c), Math.cos(a) * 1.1, 0.16, Math.sin(a) * 1.1, 0.28)); }
      for (let i = 0; i < 4; i++) { const a = i / 4 * 6.283 + 0.4, l = M(geo.box, TM(0x4a3528), Math.cos(a) * 0.32, 0.2, Math.sin(a) * 0.32, 1.1, 0.16, 0.16); l.rotation.y = a; l.rotation.z = 0.28; g.add(l); }
      const f = M(geo.cone, TB(0xff8a3a, { transparent: true, opacity: 0.85, depthWrite: false, fog: false }), 0, 0.7, 0, 0.5, 1.1, 0.5); g.add(f); g.userData.flame = f;
      g.add(M(geo.cone, TB(0xffe9a0, { transparent: true, opacity: 0.8, depthWrite: false, fog: false }), 0, 0.5, 0, 0.26, 0.7, 0.26));
    },
    // ---- 解密（第十版批 3）：解题台上的东西
    pbase(g, m, q) {                                // 底板：比地面深的一块地 + 金色边框
      g.add(M(geo.box, TM(0x1d1a28), 0, 0.02, 0, q.w + 0.5, 0.04, q.h + 0.5));
      for (const s of [-1, 1]) g.add(M(geo.box, TB(0x8a6a2a), 0, 0.05, s * (q.h / 2 + 0.25), q.w + 0.6, 0.05, 0.08), M(geo.box, TB(0x8a6a2a), s * (q.w / 2 + 0.25), 0.05, 0, 0.08, 0.05, q.h + 0.6));
    },
    ptile(g, m, q) { const t = M(geo.box, TM(q.col, { emissive: 0x000000 }), 0, 0.09, 0, 1.15, 0.14, 1.15); g.add(t); g.userData.tile = t; },      // 符文踏板
    plamp(g) { const t = M(geo.box, TM(0x3a3a48, { emissive: 0x000000 }), 0, 0.1, 0, 1.0, 0.2, 1.0), b = M(geo.sphere, TB(0x554433), 0, 0.3, 0, 0.28); g.add(t, b); g.userData.tile = t; g.userData.bulb = b; },      // 灯
    ppad(g) { const d = M(geo.ring, TB(0xffcf5a, { transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }), 0, 0.06, 0, 0.62); d.rotation.x = -Math.PI / 2; g.add(d); },      // 目标圈
    pblock(g) { const t = M(geo.box, TM(0x6a6470, { emissive: 0x000000 }), 0, 0.6, 0, 1.15, 1.1, 1.15); g.add(t); g.userData.tile = t; },      // 石块
    pcard(g) { const t = M(geo.box, TM(0x2a3350, { emissive: 0x000000 }), 0, 0.1, 0, 1.1, 0.16, 1.1); g.add(t); g.userData.tile = t; },      // 牌
    pmirror(g) { const p = new THREE.Group(); p.add(M(geo.box, TM(0x4a4038), 0, 0.5, 0, 0.16, 1.0, 0.16), M(geo.box, TB(0xbfe8ff), 0, 1.15, 0, 1.0, 1.1, 0.07)); g.add(p); g.userData.panel = p; },      // 镜子
    pemitter(g) { g.add(M(geo.box, TM(0x3a3440), 0, 0.45, 0, 0.8, 0.9, 0.8), M(geo.sphere, TB(0xfff2a8), 0.45, 0.8, 0, 0.2)); },      // 光束发射器
    pcrystal(g) { const c = M(geo.dodeca, TM(0x8feaff, { emissive: 0x103040 }), 0, 0.9, 0, 0.45); g.add(c); g.userData.crystal = c; },      // 水晶
    pbeam(g) { const b = M(geo.box, TB(0xfff2a8, { transparent: true, opacity: 0.85, depthWrite: false }), 0, 0.8, 0, 1, 0.12, 0.12); g.add(b); g.userData.beam = b; },      // 光束的一段
  };
  const CARD_COL = [0xd9534a, 0x4a90d9, 0x5ab85a, 0xd9b23a, 0x9a5ad9, 0xd97ab8];      // 翻牌配对六种花色的颜色
  const TM = (c, o) => new THREE.MeshLambertMaterial(Object.assign({ color: c, flatShading: true }, o || {})), TB = (c, o) => new THREE.MeshBasicMaterial(Object.assign({ color: c }, o || {}));
  /** 陷阱机关随状态怎么动（位置、朝向、可见性、透明度）。 */
  const ROOM_SYNC = {
    pend(v, q) { v.position.set(q.axis === 'x' ? q.c : q.x, 0, -(q.axis === 'x' ? q.d : q.d0)); v.rotation.y = q.axis === 'x' ? 0 : Math.PI / 2; v.userData.arm.rotation.z = q.ang; },
    belt(v, q, time) {
      v.position.set(0, 0, -q.d);
      const arrows = v.userData.arrows, span = 33.6;
      for (const a of arrows) { let x = (a.userData.i * span / arrows.length + time * q.dir * q.sp) % span; if (x < 0) x += span; a.position.x = x - span / 2; }
    },
    bumper(v, q) { v.position.set(q.x, 0, -q.d); },
    spin(v, q) { v.position.set(q.x, 0, -q.d); v.userData.arms.rotation.y = q.ang; },
    boulder(v, q, time) {
      const roll = q.st === 'roll', s = v.userData.strip, L = q.horiz ? CFG.ARENA.W : CFG.ARENA.D;
      v.position.set(q.x, 0, -q.d);
      v.userData.ball.visible = roll; s.visible = q.st === 'warn';
      if (roll) { if (q.horiz) v.userData.ball.rotation.z = -q.x / q.r; else v.userData.ball.rotation.x = q.d / q.r; }
      else {                                          // 预警：红色通道从石头要滚过的地方一直铺到头
        s.scale.set(q.horiz ? L : q.r * 2, 0.02, q.horiz ? q.r * 2 : L);
        if (q.horiz) s.position.set(-q.x, 0.04, 0); else s.position.set(0, 0.04, q.d - L / 2);
        s.material.opacity = 0.2 + 0.15 * Math.sin(time * 18);
      }
    },
    fog(v, q, time) {
      v.position.set(q.x, 0, -q.d);
      const soon = q.st === 'off' && q.t < 1.2;       // 快冒出来时先闪两下
      v.userData.disc.material.opacity = q.st === 'on' ? 0.42 + 0.08 * Math.sin(time * 5) : soon ? 0.12 + 0.1 * Math.sin(time * 14) : 0.05;
    },
    laser(v, q, time) {
      const fire = q.st === 'fire', L = q.horiz ? CFG.ARENA.W : CFG.ARENA.D, b = v.userData.beam;
      v.position.set(q.x, 0, -q.d); v.rotation.y = q.horiz ? 0 : Math.PI / 2;
      b.scale.set(L, fire ? 1.1 : 0.12, fire ? 0.9 : 0.1); b.material.opacity = fire ? 0.85 : 0.25 + 0.25 * Math.sin(time * 22); b.material.color.setHex(fire ? 0xfff0e0 : 0xff4a4a);
    },
    exit(v, q, time) { v.position.set(q.x, 0, -q.d); v.userData.glow.material.opacity = 0.4 + 0.15 * Math.sin(time * 3); },
    portal(v, q, time) { ROOM_SYNC.exit(v, q, time); },
    campfire(v, q, time) { v.position.set(q.x, 0, -q.d); v.userData.flame.scale.set(0.5 + 0.08 * Math.sin(time * 9), 1.1 + 0.2 * Math.sin(time * 7 + 1), 0.5 + 0.08 * Math.cos(time * 8)); },
    // ---- 解密（第十版批 3）
    pbase(v, q) { v.position.set(q.x, 0, -q.d); },
    ptile(v, q) { v.position.set(q.x, 0, -q.d); const t = v.userData.tile; if (q.bad) t.material.emissive.setRGB(0.9, 0.1, 0.1); else t.material.emissive.setRGB(0.55 * q.lit, 0.4 * q.lit, 1.0 * q.lit); },
    plamp(v, q) { v.position.set(q.x, 0, -q.d); v.userData.tile.material.emissive.setRGB(0.9 * q.lit, 0.75 * q.lit, 0.3 * q.lit); v.userData.bulb.material.color.setHex(q.lit ? 0xffe9a0 : 0x554433); },
    ppad(v, q) { v.position.set(q.x, 0, -q.d); },
    pblock(v, q) { v.position.set(q.x, 0, -q.d); v.userData.tile.material.emissive.setRGB(0.1 * q.lit, 0.5 * q.lit, 0.2 * q.lit); },
    pcard(v, q) {                                     // 翻开的牌显示花色颜色，配上的牌变绿并抬高
      v.position.set(q.x, q.face || q.ok ? 0.2 : 0, -q.d);
      const t = v.userData.tile;
      if (q.ok) { t.material.color.setHex(0x3a6a48); t.material.emissive.setRGB(0.1, 0.25, 0.1); }
      else if (q.face) { t.material.color.setHex(CARD_COL[q.sym]); t.material.emissive.setRGB(0.1, 0.1, 0.1); }
      else { t.material.color.setHex(0x2a3350); t.material.emissive.setRGB(0, 0, 0); }
    },
    pmirror(v, q) { v.position.set(q.x, 0, -q.d); v.userData.panel.rotation.y = q.rot ? -Math.PI / 4 : Math.PI / 4; v.userData.panel.children[1].material.color.setHex(q.lit ? 0xfff2a8 : 0xbfe8ff); },
    pemitter(v, q) { v.position.set(q.x, 0, -q.d); },
    pcrystal(v, q, time) { v.position.set(q.x, 0, -q.d); const c = v.userData.crystal; c.material.emissive.setRGB(0.06 + 0.3 * q.lit, 0.2 + 0.7 * q.lit, 0.25 + 0.75 * q.lit); c.rotation.y = time * (q.lit ? 2 : 0.4); },
    pbeam(v, q) { v.position.set(q.x, 0, -q.d); v.rotation.y = q.ang; v.userData.beam.scale.set(q.len, 1, 1); },
  };
  function roomMats(q) {
    const L = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true }), B = (c) => new THREE.MeshBasicMaterial({ color: c });
    const look = q.type === 'stall' ? STALL_LOOK[q.kind] : { awn: 0, cloak: NPC_COLOR[q.ev] || 0x3a4a5a, glow: 0xffd76a };
    return { wood: L(0x6a4a2a), straw: L(0xd9b86a), pink: L(0xff9ec4), skin: L(0xe8d2c0), cloak: L(look.cloak), awn: L(look.awn), red: B(0xd03a3a), white: B(0xf4f0e6), void: B(0x1a1020), glow: B(look.glow) };
  }
  function syncRoom(S, time) {
    const R = S.room, seen = new Set();
    for (const q of R.props) {
      seen.add(q.id);
      let v = roomViews.get(q.id);
      if (!v) { v = new THREE.Group(); ROOM_BUILD[q.type](v, roomMats(q), q); scene.add(v); roomViews.set(q.id, v); }
      if (ROOM_SYNC[q.type]) { ROOM_SYNC[q.type](v, q, time); continue; }
      const bob = q.type === 'decoy' ? Math.abs(Math.sin(q.ph * 3)) * 0.18 : q.type === 'dummy' ? Math.abs(Math.sin(q.ph || 0)) * 0.1 : 0;
      const shake = q.hitT > 0 ? Math.sin(time * 70) * 0.2 * (q.hitT / 0.18) : 0;                // 木桩被打中时抖一下
      v.position.set(q.x + shake, bob, -q.d);
      v.rotation.y = q.type === 'stall' || q.type === 'npc' ? 0 : time * (q.type === 'dummy' ? 1.5 : 0.6);
    }
    for (const [id, v] of roomViews) if (!seen.has(id)) { scene.remove(v); roomViews.delete(id); }
  }
  function hideRoom() { for (const [, v] of roomViews) scene.remove(v); roomViews.clear(); roomOf = null; }

  // ---------------------------------------------------------------- 缩圈、逃生门、钱袋（第十一版战斗房）
  const rv = { ring: null, edge: null, portal: null, disc: null, column: null, halo: null, bags: new Map(), r: -1, on: false };
  let bagMat = null;
  function buildRing() {
    rv.ring = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x16041f, transparent: true, opacity: 0.68, depthWrite: false }));
    rv.edge = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xc58bff, transparent: true, opacity: 0.95, depthWrite: false }));
    rv.ring.rotation.x = rv.edge.rotation.x = -Math.PI / 2;
    rv.portal = new THREE.Group();
    rv.disc = new THREE.Mesh(new THREE.CircleGeometry(CFG.PORTAL_R, 40), new THREE.MeshBasicMaterial({ color: 0x8feaff, transparent: true, opacity: 0.5, depthWrite: false }));
    rv.disc.rotation.x = -Math.PI / 2; rv.disc.position.y = 0.09;
    rv.column = new THREE.Mesh(new THREE.CylinderGeometry(CFG.PORTAL_R * 0.92, CFG.PORTAL_R * 0.92, 9, 28, 1, true), new THREE.MeshBasicMaterial({ color: 0x8feaff, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    rv.column.position.y = 4.5;
    rv.halo = new THREE.Mesh(new THREE.RingGeometry(CFG.PORTAL_R * 0.9, CFG.PORTAL_R * 1.06, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false }));
    rv.halo.rotation.x = -Math.PI / 2; rv.halo.position.y = 0.1;
    rv.portal.add(rv.disc, rv.column, rv.halo);
    rv.ring.renderOrder = 2; rv.edge.renderOrder = 3; rv.disc.renderOrder = 4; rv.halo.renderOrder = 5;
    scene.add(rv.ring, rv.edge, rv.portal);
    bagMat = new THREE.MeshLambertMaterial({ color: 0xe8b84a, emissive: 0x4a3208, flatShading: true });
    rv.on = true;
  }
  function syncRing(S, time) {
    const R = S.ring, bags = S.bags || [];
    if (!rv.on) { if (!R && !bags.length) return; buildRing(); }
    const on = !!R && R.phase !== 'countdown';
    rv.ring.visible = rv.edge.visible = rv.portal.visible = on;
    if (on) {
      if (Math.abs(R.r - rv.r) > 0.05) {                 // 圈每帧都在缩：半径变了就重建一次环（72 段，开销很小）
        rv.r = R.r;
        rv.ring.geometry.dispose(); rv.ring.geometry = new THREE.RingGeometry(R.r, 90, 72);
        rv.edge.geometry.dispose(); rv.edge.geometry = new THREE.RingGeometry(Math.max(0.05, R.r - 0.16), R.r, 72);
      }
      rv.ring.position.set(R.cx, 0.05, -R.cd); rv.edge.position.set(R.cx, 0.07, -R.cd); rv.portal.position.set(R.cx, 0, -R.cd);
      const open = R.portal, col = open ? 0x8feaff : 0x8a8a9a;      // 首领房：首领没死之前门是灰的
      rv.disc.material.color.setHex(col); rv.column.material.color.setHex(col); rv.halo.material.color.setHex(open ? 0xffffff : 0x8a8a9a);
      rv.column.material.opacity = open ? 0.16 + 0.05 * Math.sin(time * 4) : 0.06;
      rv.halo.scale.setScalar(1 + 0.06 * Math.sin(time * 5)); rv.halo.rotation.z = time * 0.8;
    }
    const seen = new Set();
    for (const b of bags) {
      seen.add(b.id);
      let v = rv.bags.get(b.id);
      if (!v) {
        v = new THREE.Group();
        const k = b.big ? 1.7 : 1;                       // 精英 / 首领掉的钱袋大一圈
        v.add(M(geo.sphere, bagMat, 0, 0.2 * k, 0, 0.26 * k, 0.22 * k, 0.26 * k), M(geo.cone, bagMat, 0, 0.44 * k, 0, 0.09 * k, 0.16 * k, 0.09 * k));
        v.userData.ph = b.id * 1.7;
        scene.add(v); rv.bags.set(b.id, v);
      }
      v.position.set(b.x, Math.abs(Math.sin(time * 3 + v.userData.ph)) * 0.12, -b.d); v.rotation.y = time * 2 + v.userData.ph;
    }
    for (const [id, v] of rv.bags) if (!seen.has(id)) { scene.remove(v); rv.bags.delete(id); }
  }
  function hideRing() { if (!rv.on) return; rv.ring.visible = rv.edge.visible = rv.portal.visible = false; for (const [, v] of rv.bags) scene.remove(v); rv.bags.clear(); }

  // ---------------------------------------------------------------- 技能范围指示器（MOBA 式：画在地面上的圆、扇形、直线）
  function buildIndicators() {
    const flat = (g, opacity) => {
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2; m.position.y = 0.07; m.visible = false; m.renderOrder = 2; scene.add(m); return m;
    };
    ind.range = flat(new THREE.RingGeometry(0.985, 1, 96), 0.5);          // 施法距离
    ind.disc = flat(new THREE.CircleGeometry(1, 64), 0.3);                  // 落点圆（填充）
    ind.edge = flat(new THREE.RingGeometry(0.965, 1, 64), 0.9);             // 落点圆（描边）
    ind.cone = flat(new THREE.CircleGeometry(1, 48, Math.PI / 2 - 0.95, 1.9), 0.2);   // 扇形
    ind.coneHalf = 0.95;
    const rg = new THREE.PlaneGeometry(1, 1); rg.translate(0, 0.5, 0);       // 从原点朝 +y 伸出 1 米的矩形
    ind.rect = flat(rg, 0.2);
    ind.rectEdge = new THREE.LineSegments(new THREE.EdgesGeometry(rg), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, fog: false }));
    ind.rectEdge.rotation.x = -Math.PI / 2; ind.rectEdge.position.y = 0.08; ind.rectEdge.visible = false; scene.add(ind.rectEdge);
    ind.cursor = flat(new THREE.RingGeometry(0.34, 0.42, 32), 0.75);         // 准星在地面上的落点
  }
  const IND_KEYS = ['range', 'disc', 'edge', 'cone', 'rect', 'rectEdge'];
  function hideAim() { for (const k of IND_KEYS) ind[k].visible = false; ind.cursor.visible = false; }
  function syncAim(S, time) {
    if (!S.aimPt) return;                                    // 战斗刚开始、逻辑还没走第一帧
    const sh = S.aimShape, th = sh ? Math.atan2(-sh.dx, sh.dd) : 0, pulse = 0.85 + 0.15 * Math.sin(time * 10);
    for (const k of IND_KEYS) ind[k].visible = false;
    ind.cursor.visible = true; ind.cursor.position.x = S.aimPt.x; ind.cursor.position.z = -S.aimPt.d;
    if (!sh) return;
    indCol.set(G.EL[S.el].glow);
    for (const k of IND_KEYS) ind[k].material.color.copy(indCol);
    const at = (m, x, d, sc) => { m.visible = true; m.position.x = x; m.position.z = -d; m.scale.setScalar(sc); };
    if (sh.type === 'point') { at(ind.range, sh.px, sh.pd, sh.range); at(ind.disc, sh.x, sh.d, sh.r); at(ind.edge, sh.x, sh.d, sh.r); }
    else if (sh.type === 'self') { at(ind.disc, sh.px, sh.pd, sh.r); at(ind.edge, sh.px, sh.pd, sh.r); }
    else if (sh.type === 'cone') {
      if (Math.abs(sh.half - ind.coneHalf) > 1e-3) { ind.cone.geometry.dispose(); ind.cone.geometry = new THREE.CircleGeometry(1, 48, Math.PI / 2 - sh.half, sh.half * 2); ind.coneHalf = sh.half; }
      at(ind.cone, sh.px, sh.pd, sh.range); ind.cone.rotation.z = th;
    } else if (sh.type === 'line') {
      for (const m of [ind.rect, ind.rectEdge]) { m.visible = true; m.position.x = sh.px; m.position.z = -sh.pd; m.scale.set(sh.w * 2, sh.len, 1); m.rotation.z = th; }
    } else if (sh.type === 'chain') at(ind.range, sh.px, sh.pd, sh.range);
    ind.disc.material.opacity = 0.3 * pulse; ind.cone.material.opacity = 0.3 * pulse; ind.rect.material.opacity = 0.3 * pulse;
  }

  // ---------------------------------------------------------------- 敌人模型
  function M(g, mat, x, y, z, sx, sy, sz) {
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    if (sx !== undefined) m.scale.set(sx, sy === undefined ? sx : sy, sz === undefined ? sx : sz);
    return m;
  }
  /** 一根肢体：关节在顶端，向下伸 len。 */
  function limb(g, mat, x, y, z, len, thick) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    pivot.add(M(g, mat, 0, -len / 2, 0, thick, len, thick));
    return pivot;
  }
  const BUILD = {
    bat(g, m) {
      const p = { wings: [] };
      p.body = M(geo.sphere, m.body, 0, 0, 0, 0.24, 0.26, 0.3); g.add(p.body);
      g.add(M(geo.sphere, m.body, 0, 0.12, 0.24, 0.17));
      for (const s of [-1, 1]) {
        g.add(M(geo.cone, m.dark, s * 0.09, 0.3, 0.24, 0.05, 0.16, 0.05));
        g.add(M(geo.sphere, m.eye, s * 0.07, 0.14, 0.39, 0.036));
        const wing = new THREE.Group();
        wing.position.set(s * 0.16, 0.04, 0);
        wing.add(M(geo.wing, m.dark, 0, 0, 0, s, 1, 1));
        g.add(wing); p.wings.push(wing);
      }
      return p;
    },
    skeleton(g, m) {
      const p = { legs: [], arms: [] };
      for (const s of [-1, 1]) { const l = limb(geo.box, m.body, s * 0.15, 0.86, 0, 0.86, 0.09); g.add(l); p.legs.push(l); }
      g.add(M(geo.box, m.body, 0, 0.92, 0, 0.4, 0.13, 0.2));
      g.add(M(geo.box, m.body, 0, 1.22, -0.02, 0.09, 0.6, 0.09));
      for (let i = 0; i < 3; i++) g.add(M(geo.box, m.body, 0, 1.16 + i * 0.15, 0.02, 0.46 - i * 0.03, 0.06, 0.26));
      p.head = new THREE.Group(); p.head.position.set(0, 1.78, 0.02);
      p.head.add(M(geo.sphere, m.body, 0, 0, 0, 0.2, 0.21, 0.21), M(geo.box, m.body, 0, -0.2, 0.05, 0.2, 0.1, 0.18));
      for (const s of [-1, 1]) p.head.add(M(geo.sphere, m.void, s * 0.08, 0.02, 0.16, 0.055, 0.06, 0.05), M(geo.sphere, m.eye, s * 0.08, 0.02, 0.2, 0.027));
      g.add(p.head);
      for (const s of [-1, 1]) { const a = limb(geo.box, m.body, s * 0.3, 1.5, 0, 0.72, 0.075); g.add(a); p.arms.push(a); }
      p.arms[1].add(M(geo.box, m.dark, 0, -0.72, 0.42, 0.07, 0.03, 0.95));
      return p;
    },
    ghoul(g, m) {
      const p = { legs: [], arms: [] };
      p.torso = M(geo.sphere, m.body, 0, 1.15, 0.05, 0.62, 0.7, 0.5); p.torso.rotation.x = 0.35; g.add(p.torso);
      p.head = new THREE.Group(); p.head.position.set(0, 1.82, 0.38);
      p.head.add(M(geo.sphere, m.body, 0, 0, 0, 0.3, 0.28, 0.3), M(geo.box, m.dark, 0, -0.17, 0.14, 0.26, 0.08, 0.2));
      for (const s of [-1, 1]) p.head.add(M(geo.sphere, m.eye, s * 0.12, 0.04, 0.26, 0.046));
      g.add(p.head);
      for (const s of [-1, 1]) {
        const a = limb(geo.box, m.body, s * 0.62, 1.55, 0.2, 1.15, 0.2); a.rotation.x = -0.6; g.add(a); p.arms.push(a);
        const l = limb(geo.box, m.dark, s * 0.25, 0.72, 0, 0.72, 0.24); g.add(l); p.legs.push(l);
      }
      for (let i = 0; i < 3; i++) { const sp = M(geo.cone, m.dark, 0, 1.5 - i * 0.28, -0.34 + i * 0.04, 0.09, 0.3, 0.09); sp.rotation.x = -1.1; g.add(sp); }
      return p;
    },
    wraith(g, m) {
      const p = {};
      p.cloak = M(geo.coneOpen, m.body, 0, 0.95, 0, 0.62, 1.9, 0.62); g.add(p.cloak);
      p.head = new THREE.Group(); p.head.position.set(0, 1.76, 0);
      p.head.add(M(geo.sphere, m.dark, 0, 0.02, -0.02, 0.33, 0.34, 0.33), M(geo.sphere, m.void, 0, -0.02, 0.13, 0.2, 0.22, 0.18));
      for (const s of [-1, 1]) p.head.add(M(geo.sphere, m.eye, s * 0.09, 0.02, 0.3, 0.045));
      g.add(p.head);
      for (const s of [-1, 1]) g.add(M(geo.box, m.dark, s * 0.4, 1.25, 0.32, 0.1, 0.1, 0.7));
      return p;
    },
    brute(g, m) {
      const p = { legs: [], arms: [] };
      for (const s of [-1, 1]) { const l = limb(geo.box, m.dark, s * 0.5, 1.0, 0, 1.0, 0.5); g.add(l); p.legs.push(l); }
      p.torso = new THREE.Group(); p.torso.position.set(0, 1.95, 0);
      p.torso.add(M(geo.dodeca, m.body, 0, 0, 0, 1.25, 1.1, 0.9));
      for (const s of [-1, 1]) p.torso.add(M(geo.dodeca, m.body, s * 1.15, 0.6, 0, 0.55, 0.5, 0.55));
      const c1 = M(geo.box, m.eye, 0.22, 0.05, 0.8, 0.55, 0.06, 0.06); c1.rotation.z = 0.5;
      const c2 = M(geo.box, m.eye, -0.3, -0.3, 0.8, 0.5, 0.06, 0.06); c2.rotation.z = -0.7;
      p.torso.add(c1, c2);
      g.add(p.torso);
      for (const s of [-1, 1]) {
        const a = limb(geo.box, m.body, s * 1.25, 2.45, 0, 1.5, 0.45);
        a.add(M(geo.dodeca, m.dark, 0, -1.55, 0, 0.42, 0.36, 0.42));
        g.add(a); p.arms.push(a);
      }
      p.head = M(geo.box, m.dark, 0, 3.0, 0.1, 0.52, 0.46, 0.5); g.add(p.head);
      for (const s of [-1, 1]) g.add(M(geo.sphere, m.eye, s * 0.13, 3.03, 0.37, 0.06));
      return p;
    },
    boss(g, m) {
      const p = { arms: [] };
      g.add(M(geo.cone, m.body, 0, 1.8, 0, 1.25, 3.6, 1.0));
      g.add(M(geo.coneOpen, m.dark, 0, 1.95, -0.45, 1.7, 3.9, 0.7));          // 披风：上窄下宽，罩在身后
      g.add(M(geo.box, m.body, 0, 3.45, 0, 1.7, 0.45, 0.8));
      g.add(M(geo.cone, m.dark, 0, 3.9, -0.14, 0.62, 0.75, 0.5));
      p.head = new THREE.Group(); p.head.position.set(0, 4.0, 0.05);
      p.head.add(M(geo.sphere, m.skin, 0, 0, 0, 0.4, 0.44, 0.4), M(geo.sphere, m.void, 0, 0.12, -0.14, 0.43, 0.4, 0.42));
      for (const s of [-1, 1]) p.head.add(M(geo.sphere, m.eye, s * 0.15, 0.04, 0.36, 0.055), M(geo.cone, m.dark, s * 0.26, 0.58, 0, 0.08, 0.42, 0.08));
      g.add(p.head);
      for (const s of [-1, 1]) {
        const a = limb(geo.box, m.body, s * 1.0, 3.35, 0, 1.9, 0.3);
        const cl = M(geo.cone, m.skin, 0, -2.05, 0, 0.16, 0.42, 0.16); cl.rotation.x = Math.PI; a.add(cl);
        g.add(a); p.arms.push(a);
      }
      return p;
    },
  };
  /** 每种敌人的小动作：走路摆腿、出手前举手、飞行扇翅。 */
  const ANIM = {
    bat(p, e, t) {
      const f = 0.2 + Math.sin(t * 24 + e.ph) * 0.8;
      p.wings[0].rotation.z = -f; p.wings[1].rotation.z = f;
    },
    skeleton(p, e, t) {
      const w = e.walking ? Math.sin(t * 9 + e.ph) * 0.6 : 0;
      p.legs[0].rotation.x = w; p.legs[1].rotation.x = -w;
      p.arms[0].rotation.x = -w * 0.7 - 0.2;
      p.arms[1].rotation.x = e.wind > 0 ? -2.4 : w * 0.5 - 0.6;
      p.head.position.y = 1.78 + (e.walking ? Math.abs(Math.sin(t * 9 + e.ph)) * 0.03 : 0);
    },
    ghoul(p, e, t) {
      const w = e.walking ? Math.sin(t * 6 + e.ph) * 0.5 : 0;
      p.legs[0].rotation.x = w; p.legs[1].rotation.x = -w;
      p.arms[0].rotation.x = -0.6 + w * 0.5; p.arms[1].rotation.x = -0.6 - w * 0.5;
      if (e.wind > 0) { p.arms[0].rotation.x = -2.3; p.arms[1].rotation.x = -2.3; }
    },
    wraith(p, e, t) {
      p.cloak.rotation.y = t * 0.8;
      p.cloak.scale.x = 0.62 + Math.sin(t * 3 + e.ph) * 0.05;
    },
    brute(p, e, t) {
      const w = e.walking ? Math.sin(t * 3.2 + e.ph) * 0.35 : 0;
      p.legs[0].rotation.x = w; p.legs[1].rotation.x = -w;
      p.arms[0].rotation.x = -w - 0.1; p.arms[1].rotation.x = w - 0.1;
      if (e.wind > 0) { p.arms[0].rotation.x = -2.5; p.arms[1].rotation.x = -2.5; }
      p.torso.rotation.z = w * 0.12;
    },
    boss(p, e, t) {
      const w = e.walking ? Math.sin(t * 2.4 + e.ph) * 0.25 : 0;
      p.arms[0].rotation.x = -0.5 + w; p.arms[1].rotation.x = -0.5 - w;
      p.arms[0].rotation.z = -0.25; p.arms[1].rotation.z = 0.25;
      if (e.wind > 0) { p.arms[0].rotation.x = -2.6; p.arms[1].rotation.x = -2.6; }
      p.head.position.y = 4.0 + Math.sin(t * 1.7) * 0.04;
    },
  };

  // 按住技能键时的范围预览：被覆盖的敌人整只换成不受灯光影响的青色材质（深色部件用深一档的青），脚下多一圈转动的光环。
  // 不能只在原材质上叠自发光：场景灯光很强，浅色怪（骷髅）会被照到过曝成白色，看不出高亮。
  const markGeo = new THREE.RingGeometry(0.8, 1, 40);
  const HL_BODY = new THREE.MeshBasicMaterial({ color: 0x8feaff }), HL_DARK = new THREE.MeshBasicMaterial({ color: 0x2f9fd8 });

  /** 变体怪的配件：按体型比例摆在身上。 */
  function addGear(body, gear, m, T) {
    const r = T.r, h = T.h, hx = Math.max(0.32, r * 0.72), hy = h * 0.7;
    for (const g of gear) {
      if (g === 'shield') { body.add(M(geo.box, m.dark, -hx * 0.8, hy * 0.82, r * 0.75, r * 1.2, h * 0.48, 0.09)); body.add(M(geo.box, m.eye, -hx * 0.8, hy * 0.82, r * 0.75 + 0.05, r * 0.3, h * 0.1, 0.03)); }
      else if (g === 'spear') { body.add(M(geo.box, m.dark, hx, hy * 0.85, r * 0.9, 0.05, 0.05, h * 1.25)); const tip = M(geo.cone, m.eye, hx, hy * 0.85, r * 0.9 + h * 0.68, 0.1, 0.34, 0.1); tip.rotation.x = Math.PI / 2; body.add(tip); }
      else if (g === 'bow') { const b = M(geo.box, m.dark, hx, hy * 0.9, r * 0.5, 0.05, h * 0.55, 0.08); b.rotation.z = 0.25; body.add(b); }
      else if (g === 'staff') { body.add(M(geo.box, m.dark, hx, hy * 0.8, r * 0.45, 0.05, h * 0.85, 0.05)); body.add(M(geo.sphere, m.eye, hx, hy * 0.8 + h * 0.46, r * 0.45, 0.13)); }
      else if (g === 'hood') body.add(M(geo.cone, m.dark, 0, h * 1.06, 0, r * 0.6, h * 0.24, r * 0.6));
      else if (g === 'bomb') { body.add(M(geo.sphere, m.dark, hx, hy * 0.75, r * 0.5, 0.22)); body.add(M(geo.sphere, m.eye, hx, hy * 0.75 + 0.26, r * 0.5, 0.07)); }
      else if (g === 'cape') body.add(M(geo.coneOpen, m.dark, 0, hy * 0.85, -r * 0.55, r * 1.25, h * 0.85, r * 0.6));
      else if (g === 'crown') { for (let i = 0; i < 5; i++) { const a = i / 5 * 6.283; body.add(M(geo.cone, m.eye, Math.cos(a) * r * 0.3, h * 1.1, Math.sin(a) * r * 0.3, 0.06, 0.24, 0.06)); } }
      else if (g === 'blades') { for (const s of [-1, 1]) body.add(M(geo.box, m.eye, s * hx, hy * 0.6, r * 0.7, 0.05, 0.05, h * 0.4)); }
      else if (g === 'spikes') { for (let i = 0; i < 4; i++) { const sp = M(geo.cone, m.dark, 0, h * (0.55 + i * 0.12), -r * 0.7, 0.1, 0.42, 0.1); sp.rotation.x = -1.2; body.add(sp); } }
      else if (g === 'cleaver') body.add(M(geo.box, m.eye, hx, hy * 0.55, r * 0.9, 0.07, h * 0.3, h * 0.5));
      else if (g === 'scythe') { body.add(M(geo.box, m.dark, hx, hy * 0.85, r * 0.5, 0.05, h, 0.05)); const bl = M(geo.box, m.eye, hx - 0.3, hy * 0.85 + h * 0.5, r * 0.5, 0.7, 0.06, 0.05); bl.rotation.z = 0.3; body.add(bl); }
      else if (g === 'rock') body.add(M(geo.dodeca, m.dark, hx, hy * 0.95, r * 0.5, 0.24));
    }
  }

  /**
   * 把一个组里「同一材质、没有子节点、没被动画引用」的网格并成一个，减少绘制次数（同屏 100 只怪时这是瓶颈）。
   * 合并后的几何按「怪物种类 + 遍历顺序」缓存，同种怪共用一份。镜像过的网格（缩放为负）不并，三角形朝向会反。
   */
  const mergeCache = {};
  let mergeGid = 0;
  function mergeStatic(group, keep, type) {
    const by = new Map();
    for (const o of group.children) {
      if (!o.isMesh || o.children.length || keep.has(o) || !o.visible) continue;
      const g = o.geometry;
      if (!g || !g.attributes.position || !g.attributes.normal) continue;
      o.updateMatrix();
      if (o.matrix.determinant() < 0) continue;
      if (!by.has(o.material)) by.set(o.material, []);
      by.get(o.material).push(o);
    }
    const cache = mergeCache[type] || (mergeCache[type] = {}), id = type + ':' + (++mergeGid);
    let i = 0;
    for (const [mat, list] of by) {
      const key = id + ':' + (i++);
      if (list.length < 2) continue;
      let geo = cache[key];
      if (!geo) {
        const parts = list.map(o => { const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g.applyMatrix4(o.matrix); return g; });
        const n = parts.reduce((sum, g) => sum + g.attributes.position.count, 0), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
        let off = 0;
        for (const g of parts) { pos.set(g.attributes.position.array, off * 3); nor.set(g.attributes.normal.array, off * 3); off += g.attributes.position.count; g.dispose(); }
        geo = cache[key] = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        geo.computeBoundingSphere();
      }
      const m = new THREE.Mesh(geo, mat);
      for (const o of list) group.remove(o);
      group.add(m);
    }
    for (const c of group.children) if (c.isGroup) mergeStatic(c, keep, type);
  }

  function makeView(type, noMerge) {
    const T = TYPES[type], race = T.race || type, outer = new THREE.Group(), body = new THREE.Group();
    const L = (color, extra) => new THREE.MeshLambertMaterial(Object.assign({ color, flatShading: true }, extra || {}));
    const mats = {
      body: L(T.color), dark: L(T.color2, { side: THREE.DoubleSide }), skin: L(0xd9d2e0),
      eye: new THREE.MeshBasicMaterial({ color: T.eye, fog: false }), void: new THREE.MeshBasicMaterial({ color: 0x050308 }),
    };
    if (race === 'wraith') { mats.body.transparent = true; mats.body.opacity = 0.84; }
    // 变体怪用所属种族的模型，再加配件、按 sc 缩放；血族领主和织命者共用一套模型；熔核巨像是放大版的石像巨像
    const parts = (BUILD[type === 'golem' ? 'brute' : race] || BUILD.boss)(body, mats);
    if (T.gear) addGear(body, T.gear, mats, T);
    if (!noMerge) mergeStatic(body, new Set(Object.values(parts).filter(o => o && o.isMesh)), type);      // 动画直接引用的网格（躯干、头、披风）保持独立，其余按材质合并
    const shadow = new THREE.Mesh(geo.disc, MAT.shadow);
    shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.03; shadow.scale.setScalar(T.r * 1.6);
    const mark = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    mark.rotation.x = -Math.PI / 2; mark.position.y = 0.06; mark.visible = false;
    // 风痕标记：脚下转动的环 + 头顶的小标记（跟着 e.markT 走）
    const mmark = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ color: 0x7fe6a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    mmark.rotation.x = -Math.PI / 2; mmark.position.y = 0.05; mmark.visible = false;
    const mtag = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), new THREE.MeshBasicMaterial({ color: 0x9ff0b8, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    mtag.visible = false;
    outer.add(body, shadow, mark, mmark, mtag);
    const hl = [];                       // 高亮时要换材质的网格（本体、深色部件、皮肤）
    body.traverse(o => { if (o.isMesh && (o.material === mats.body || o.material === mats.dark || o.material === mats.skin)) { o.userData.m0 = o.material; hl.push(o); } });
    outer.userData = { type, mats, parts, body, shadow, mark, mmark, mtag, hl, hlOn: false, markPulse: 0, bs: (T.sc || 1) * (type === 'golem' ? 1.45 : type === 'weaver' ? 1.05 : 1) };
    const tc = new THREE.Color(T.color); outer.userData.glow = [tc.r * 0.2, tc.g * 0.2, tc.b * 0.2];
    return outer;
  }

  function syncEnemies(S, time, dt) {
    const seen = new Set();
    for (const e of S.enemies) {
      seen.add(e.id);
      let v = views.get(e.id);
      if (!v) {
        v = (pools[e.type] && pools[e.type].pop()) || makeView(e.type);
        v.visible = true; scene.add(v); views.set(e.id, v);
      }
      const ud = v.userData;
      v.position.set(e.x, 0, -e.d);
      // 朝向：逻辑层给的 e.fx / e.fd 是它当前目标的单位向量；没有就退回「面朝最近的人」
      if (typeof e.fx === 'number' && typeof e.fd === 'number' && (e.fx !== 0 || e.fd !== 0)) v.rotation.y = Math.atan2(e.fx, -e.fd);
      else {
        let tx = S.p.x, td = S.p.d, bd = 1e9;
        for (const h of S.heroes) { if (!h.alive) continue; const d2 = (h.x - e.x) ** 2 + (h.d - e.d) ** 2; if (d2 < bd) { bd = d2; tx = h.x; td = h.d; } }
        v.rotation.y = Math.atan2(tx - e.x, -(td - e.d));
      }
      ud.body.position.set(0, e.y, e.wind > 0 ? -0.22 : 0);
      ud.body.scale.setScalar(ud.bs * (e.scMul || 1) * U.smooth(e.age / 0.4));
      ud.shadow.scale.setScalar((e.r || TYPES[e.type].r) * 1.6 * (1 - Math.min(0.6, e.y / 6)));
      // 受击闪白；冻结偏冰蓝，眩晕偏暗黄
      const f = e.flash * 0.85, fz = e.frozen, st = e.stun > 0;
      const r = f + (st && !fz ? 0.28 : 0), g = f + (fz ? 0.12 : st ? 0.22 : 0), b = f + (fz ? 0.45 : 0);
      // 叠加一层自发光底色：再暗的地方也能看清轮廓
      const q = ud.glow;
      // 按住技能键时被该技能覆盖的敌人：整只发亮并轻微放大
      const hl = S.preview && S.preview.indexOf(e) >= 0 ? 0.55 + 0.3 * Math.sin(time * 16) : 0;
      ud.mats.body.emissive.setRGB(r + q[0], g + q[1], b + q[2]); ud.mats.dark.emissive.setRGB(r + q[0], g + q[1], b + q[2]); ud.mats.skin.emissive.setRGB(r + q[0], g + q[1], b + q[2]);
      if (hl > 0) { HL_BODY.color.setRGB(0.03 + 0.1 * hl, 0.42 + 0.3 * hl, 0.85 + 0.15 * hl); HL_DARK.color.setRGB(0.04 * hl, 0.16 + 0.14 * hl, 0.5 + 0.2 * hl); }   // 线性空间：换算到屏幕上是清楚的青色
      const on = hl > 0;
      if (on !== ud.hlOn) { ud.hlOn = on; for (const o of ud.hl) o.material = on ? (o.userData.m0 === ud.mats.dark ? HL_DARK : HL_BODY) : o.userData.m0; }
      ud.mark.visible = hl > 0;
      if (hl) { ud.mark.material.opacity = 0.4 + 0.5 * hl; ud.mark.scale.setScalar(TYPES[e.type].r * (1.7 + 0.35 * hl)); ud.mark.rotation.z = time * 2.2; }
      // 风痕标记：逻辑层给的 e.markT 是剩余秒数，markfx 事件会补一段脉冲
      if (ud.markPulse > 0) ud.markPulse -= dt;
      const mk = e.markT > 0 || ud.markPulse > 0;
      ud.mmark.visible = mk; ud.mtag.visible = mk;
      if (mk) {
        ud.mmark.material.opacity = 0.45 + 0.25 * Math.sin(time * 7);
        ud.mmark.rotation.z = -time * 1.6; ud.mmark.scale.setScalar(TYPES[e.type].r * 2.1);
        ud.mtag.position.y = e.y + e.h + 0.45;
        ud.mtag.rotation.y = time * 2.4; ud.mtag.rotation.x = 0.4;
      }
      ud.body.scale.setScalar(ud.bs * (e.scMul || 1) * U.smooth(e.age / 0.4) * (hl ? 1.07 : 1));
      (ANIM[e.type === 'golem' ? 'brute' : (TYPES[e.type].race || e.type)] || ANIM.boss)(ud.parts, e, time);
    }
    for (const [id, v] of views) {
      if (seen.has(id)) continue;
      v.visible = false; scene.remove(v);
      (pools[v.userData.type] || (pools[v.userData.type] = [])).push(v);
      views.delete(id);
    }
  }

  /** 自检：合并前后的模型是否完全一样——比较每个三角形的重心（模型空间）。返回 { tris, maxDiff, meshesBefore, meshesAfter }。 */
  V.checkMerge = function (type) {
    const tris = v => {
      v.userData.body.updateMatrixWorld(true);
      const out = [], a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
      v.userData.body.traverse(o => {
        if (!o.isMesh) return;
        const pos = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : pos.count;
        for (let i = 0; i < n; i += 3) {
          const ia = idx ? idx.getX(i) : i, ib = idx ? idx.getX(i + 1) : i + 1, ic = idx ? idx.getX(i + 2) : i + 2;
          a.fromBufferAttribute(pos, ia).applyMatrix4(o.matrixWorld); b.fromBufferAttribute(pos, ib).applyMatrix4(o.matrixWorld); c.fromBufferAttribute(pos, ic).applyMatrix4(o.matrixWorld);
          out.push((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3);
        }
      });
      return out;
    };
    const A = makeView(type, true), B = makeView(type, false), ta = tris(A), tb = tris(B), key = t => t.map((v, i) => v * (i % 3 === 0 ? 1 : i % 3 === 1 ? 1.37 : 1.91)).sort((x, y) => x - y);
    const ka = key(ta), kb = key(tb);
    let maxDiff = 0;
    if (ka.length !== kb.length) maxDiff = Infinity; else for (let i = 0; i < ka.length; i++) maxDiff = Math.max(maxDiff, Math.abs(ka[i] - kb[i]));
    let ma = 0, mb = 0;
    A.userData.body.traverse(o => { if (o.isMesh) ma++; }); B.userData.body.traverse(o => { if (o.isMesh) mb++; });
    return { type, tris: ta.length / 3, maxDiff, meshesBefore: ma, meshesAfter: mb };
  };
  /** 清掉场上所有敌人模型（回标题时用）。 */
  V.clear = function () {
    for (const [, v] of views) {
      v.visible = false; scene.remove(v);
      (pools[v.userData.type] || (pools[v.userData.type] = [])).push(v);
    }
    views.clear();
    hideAim(); hideHeroes();
  };

  /** 一间只用来拍照的小摄影棚：一盏环境光 + 一盏主光。 */
  function studio() {
    const sc = new THREE.Scene();
    sc.add(new THREE.AmbientLight(0xffffff, 2.4));
    const dl = new THREE.DirectionalLight(0xfff0dd, 3); dl.position.set(2, 4, 5); sc.add(dl);
    return sc;
  }
  /** 把一个临时场景渲染到离屏画布，返回透明底的 data URL。图鉴头像和角色形象共用。 */
  function snap(sc, cam, size) {
    const rt = new THREE.WebGLRenderTarget(size, size);
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const prev = renderer.getRenderTarget(), prevCol = new THREE.Color(); renderer.getClearColor(prevCol); const prevA = renderer.getClearAlpha();
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(sc, cam);
    const buf = new Uint8Array(size * size * 4);
    renderer.readRenderTargetPixels(rt, 0, 0, size, size, buf);
    renderer.setRenderTarget(prev); renderer.setClearColor(prevCol, prevA); rt.dispose();
    const cv = document.createElement('canvas'); cv.width = cv.height = size;
    const cx = cv.getContext('2d'), img = cx.createImageData(size, size);
    for (let y = 0; y < size; y++) img.data.set(buf.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);      // 渲染目标是上下颠倒的，翻回来
    cx.putImageData(img, 0, 0);
    return cv.toDataURL();
  }

  /** 图鉴用的怪物头像：单独把这只怪渲染到一张小的离屏画布，返回 data URL（带缓存）。 */
  const portraits = {};
  V.portrait = function (type) {
    if (portraits[type] !== undefined) return portraits[type];
    try {
      const T = TYPES[type], sc = studio(), v = makeView(type), ud = v.userData;
      ud.body.scale.setScalar(ud.bs); ud.body.position.y = T.y; v.rotation.y = 0.5; sc.add(v);
      const h = T.h * ud.bs, cy = T.y + h * 0.5, cam = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
      cam.position.set(0, cy + h * 0.08, Math.max(h, T.vw * 2.3) * 2.25 + 1.5); cam.lookAt(0, cy, 0);
      return (portraits[type] = snap(sc, cam, 192));
    } catch (err) { return (portraits[type] = ''); }
  };

  /** 角色形象：三选一弹窗右上角用。单独把角色模型渲染到离屏画布，返回 data URL（带缓存）。 */
  const heroPortraits = {};
  V.heroPortrait = function (charId) {
    if (heroPortraits[charId] !== undefined) return heroPortraits[charId];
    try {
      const sc = studio(), g = buildHero(charId, false);          // 不带点光源：临时场景里多一盏灯只会让形象过曝
      scene.remove(g); g.visible = true; g.rotation.y = 0.45; sc.add(g);
      const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
      cam.position.set(0, 1.2, 4.7); cam.lookAt(0, 1.05, 0);
      const url = snap(sc, cam, 192);
      sc.remove(g);
      return (heroPortraits[charId] = url);
    } catch (err) { return (heroPortraits[charId] = ''); }
  };

  // ---------------------------------------------------------------- 弹道与粒子
  /** 某名成员法杖晶体的世界坐标（弹道的起点）。 */
  V.muzzle = function (heroId) {
    const g = heroViews[heroId];
    if (!g) return [0, 1.1, 0];
    g.userData.crystal.getWorldPosition(v1);
    return [v1.x, v1.y, v1.z];
  };

  function buildParticles() {
    const MAX = 1600;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
    const m = new THREE.PointsMaterial({
      size: 0.26, map: glowTex([[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]),
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, fog: false,
    });
    const pts = new THREE.Points(g, m);
    pts.frustumCulled = false; scene.add(pts);
    P = { MAX, n: 0, pos: g.attributes.position.array, col: g.attributes.color.array, base: new Float32Array(MAX * 3), vel: new Float32Array(MAX * 3), life: new Float32Array(MAX), max: new Float32Array(MAX), g };
  }
  function emit(x, y, z, vx, vy, vz, life, r, g, b) {
    if (P.n >= P.MAX) return;
    const i = P.n++, j = i * 3;
    P.pos[j] = x; P.pos[j + 1] = y; P.pos[j + 2] = z;
    P.vel[j] = vx; P.vel[j + 1] = vy; P.vel[j + 2] = vz;
    P.base[j] = r; P.base[j + 1] = g; P.base[j + 2] = b;
    P.life[i] = P.max[i] = life;
  }
  function burst(x, y, z, n, speed, life, r, g, b, up) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * 6.283, u = Math.random() * 2 - 1, s = speed * (0.35 + Math.random() * 0.65), q = Math.sqrt(1 - u * u);
      emit(x, y, z, Math.cos(a) * q * s, u * s + (up || 0), Math.sin(a) * q * s, life * (0.5 + Math.random() * 0.5), r, g, b);
    }
  }
  function updateParticles(dt) {
    for (let i = 0; i < P.n;) {
      P.life[i] -= dt;
      if (P.life[i] <= 0) {
        const j = --P.n;
        if (j !== i) {
          for (let k = 0; k < 3; k++) { P.pos[i * 3 + k] = P.pos[j * 3 + k]; P.vel[i * 3 + k] = P.vel[j * 3 + k]; P.base[i * 3 + k] = P.base[j * 3 + k]; }
          P.life[i] = P.life[j]; P.max[i] = P.max[j];
        }
        continue;
      }
      const j = i * 3, f = P.life[i] / P.max[i];
      P.vel[j + 1] -= 9 * dt;
      P.pos[j] += P.vel[j] * dt; P.pos[j + 1] += P.vel[j + 1] * dt; P.pos[j + 2] += P.vel[j + 2] * dt;
      if (P.pos[j + 1] < 0.03) { P.pos[j + 1] = 0.03; P.vel[j + 1] *= -0.35; }
      P.col[j] = P.base[j] * f; P.col[j + 1] = P.base[j + 1] * f; P.col[j + 2] = P.base[j + 2] * f;
      i++;
    }
    P.g.setDrawRange(0, P.n);
    P.g.attributes.position.needsUpdate = true; P.g.attributes.color.needsUpdate = true;
  }

  function addFx(list, mesh, life) {
    mesh.visible = true; scene.add(mesh);
    const o = { mesh, life, max: life }; list.push(o); return o;
  }
  const _c = new THREE.Color();
  function elRGB(el) { _c.set(G.EL[el] ? G.EL[el].glow : '#ffffff'); return [_c.r, _c.g, _c.b]; }
  function elHex(el) { return G.EL[el] ? G.EL[el].glow : 0xffffff; }

  function fxMesh(g, color) {
    return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  }

  /** 近战挥击的弧光：外半径 1、内半径 0.45，角度按 half 量化后缓存（同一个角度只建一次几何）。 */
  function swingArc(half) {
    const key = Math.max(0.2, Math.min(1.6, Math.round((half || 0.8) * 10) / 10));
    let g = arcCache.get(key);
    if (!g) { g = new THREE.RingGeometry(0.45, 1, 36, 1, -key, key * 2); arcCache.set(key, g); }
    return g;
  }
  /** 两点之间拉一条地面光带（瞬移 / 冲刺的拖尾），沿途撒一点粒子。 */
  function ribbon(x0, d0, x1, d1, hex, c, life) {
    const z0 = -d0, z1 = -d1, dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    if (len < 0.2) return;
    const m = fxMesh(geo.plane, hex);
    m.rotation.set(-Math.PI / 2, 0, Math.atan2(-dz, dx));
    m.position.set((x0 + x1) / 2, 0.06, (z0 + z1) / 2);
    m.scale.set(len, 0.45, 1);
    const o = addFx(trails, m, life); o.len = len; o.w = 0.45;
    const n = Math.min(18, Math.round(len * 3));
    for (let i = 0; i < n; i++) { const t = i / n; emit(x0 + dx * t, 0.4 + Math.random() * 0.6, z0 + dz * t, 0, 0.5, 0, 0.4, c[0], c[1], c[2]); }
  }

  // ---------------------------------------------------------------- 首领模组的预警
  // 圈 / 环用现成的圆环和圆盘，冲锋线和连线用一条地面光带。数量很少（同时最多 6 个），按序号复用。
  const hazPool = [];
  const HAZ = { danger: 0xff4a3a, share: 0xffc94a, cast: 0xb46bff };
  function hazMesh(i, key, g) {
    const grp = hazPool[i] || (hazPool[i] = {});
    if (!grp[key]) { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, fog: false, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); grp[key] = m; }
    return grp[key];
  }
  function syncHazards(S, time) {
    const H = (S && S.hazards) || [], pulse = 0.7 + 0.3 * Math.sin(time * 9);
    for (let i = 0; i < Math.max(H.length, hazPool.length); i++) {
      const grp = hazPool[i];
      if (grp) for (const k in grp) grp[k].visible = false;
      if (i >= H.length) continue;
      const z = H[i], col = z.kind === 'soak' ? HAZ.share : z.kind === 'cast' ? HAZ.cast : HAZ.danger;
      const grow = 1 - Math.min(1, Math.max(0, z.t - S.t) / 3);                 // 越接近结算越亮
      const flat = (m, x, d, r, y, op) => { m.visible = true; m.material.color.setHex(col); m.material.opacity = op; m.position.set(x, y, -d); m.scale.set(r, r, 1); };
      const band = (m, x0, d0, x1, d1, w, y, op) => { m.visible = true; m.material.color.setHex(col); m.material.opacity = op; m.rotation.set(-Math.PI / 2, 0, Math.atan2(d1 - d0, x1 - x0)); m.position.set((x0 + x1) / 2, y, -(d0 + d1) / 2); m.scale.set(Math.hypot(x1 - x0, d1 - d0), w, 1); };
      if (z.kind === 'mark' || z.kind === 'spread' || z.kind === 'soak') {
        flat(hazMesh(i, 'ring', geo.ring), z.x, z.d, z.r, 0.1, pulse);
        flat(hazMesh(i, 'disc', geo.disc), z.x, z.d, z.r, 0.09, 0.12 + 0.2 * grow);
      } else if (z.kind === 'inout') {
        flat(hazMesh(i, 'ring', geo.ring), z.x, z.d, z.rIn, 0.1, pulse);
        if (z.inner) flat(hazMesh(i, 'disc', geo.disc), z.x, z.d, z.rIn, 0.09, 0.12 + 0.2 * grow);      // 内圈危险：整片红
        else { flat(hazMesh(i, 'ring2', geo.ring), z.x, z.d, z.rOut, 0.1, pulse); flat(hazMesh(i, 'disc', geo.disc), z.x, z.d, z.rOut, 0.09, 0.1 + 0.16 * grow); }      // 外环危险：两条环之间红
      } else if (z.kind === 'charge') {
        band(hazMesh(i, 'line', geo.plane), z.x, z.d, z.x + z.dx * z.len, z.d + z.dd * z.len, z.w * 2, 0.1, 0.18 + 0.25 * grow);
      } else if (z.kind === 'tether') {
        const h = S.heroes[z.hero], e = z.e;
        if (h && e) band(hazMesh(i, 'line', geo.plane), e.x, e.d, h.x, h.d, 0.3, 0.5, 0.35 + 0.3 * pulse);
      } else if (z.kind === 'cast') {
        const e = z.e;
        if (e) { flat(hazMesh(i, 'ring', geo.ring), e.x, e.d, 2 + 2.5 * grow, 0.12, pulse); flat(hazMesh(i, 'ring2', geo.ring), e.x, e.d, 5.5, 0.11, 0.5); }      // 读条：脚下一圈越收越紧
      }
    }
  }

  /** 消费一个逻辑事件。 */
  V.handle = function (f, S) {
    switch (f.type) {
      case 'shot': {
        const hv = heroViews[f.hero], ud = hv && hv.userData;
        if (f.heavy) {                                   // 重击：瞬发光束
          if (tracers.length < 48) tracers.push({ a: V.muzzle(f.hero), b: f.to, life: 0.3, max: 0.3, heavy: true, charge: f.charge || 0 });
          if (ud) ud.kick = Math.min(1, ud.kick + 0.6 + 0.4 * f.charge);
          boomShake = Math.max(boomShake, 0.2 + 0.4 * f.charge);
          if (hv) { ud.crystal.getWorldPosition(v1); flashLight.position.copy(v1); flashLight.color.setHex(0xffb060); flashLight.intensity = 60 + 140 * f.charge; }
          burst(f.to[0], f.to[1], f.to[2], 26, 9, 0.5, 1, 0.6, 0.25, 2);
        } else if (ud) ud.kick = Math.min(1, ud.kick + 0.16);      // 轻击：只有法杖后弹，不动镜头；子弹本身由 numbers.js 按 S.pshots 画
        break;
      }
      case 'hit': {
        const c = elRGB(f.el);
        burst(f.x, f.y, -f.d, f.crit ? 10 : 4, f.crit ? 6 : 3.5, 0.35, c[0], c[1], c[2], 1.5);
        break;
      }
      case 'dot': {
        const c = elRGB(f.el);
        burst(f.x, f.y, -f.d, 3, 2.5, 0.3, c[0], c[1], c[2], 1);
        break;
      }
      case 'break': {
        const c = elRGB(f.el);
        burst(f.x, f.y, -f.d, 70, 13, 0.7, c[0], c[1], c[2], 4);
        burst(f.x, f.y, -f.d, 30, 5, 0.9, 1, 1, 1, 3);
        boomShake = Math.max(boomShake, 0.5);
        flashLight.position.set(f.x, f.y, -f.d); flashLight.color.setHex(elHex(f.el)); flashLight.intensity = 500;
        break;
      }
      case 'kill': {
        const T = TYPES[f.etype], c = new THREE.Color(T.color), e = new THREE.Color(T.eye);
        burst(f.x, f.y, -f.d, Math.round(26 + f.r * 22), 7 + f.r * 3, 0.7, c.r + 0.25, c.g + 0.25, c.b + 0.25, 3);
        burst(f.x, f.y, -f.d, 14, 4, 0.9, e.r, e.g, e.b, 4);
        if (f.etype === 'boss') { boomShake = 1; flashLight.position.set(f.x, 3, -f.d); flashLight.color.setHex(0xff4060); flashLight.intensity = 500; }
        break;
      }
      case 'skill': {
        const hex = elHex(f.el), c = elRGB(f.el), th = Math.atan2(-f.dx, f.dd);
        const face = Math.atan2(f.dd || 0, f.dx || 0);                        // 朝向：d 越大越靠屏幕上方
        const tx = f.tx != null ? f.tx : f.x, td = f.td != null ? f.td : f.d;   // 落点
        if (f.fx === 'sweep') {
          // 横扫：以角色为圆心、朝准星方向的弧光
          const m = fxMesh(geo.arc, hex); m.rotation.x = -Math.PI / 2; m.rotation.z = th - 0.8; m.position.set(f.x, 0.9, -f.d); m.scale.setScalar(f.range / 10.5);
          addFx(rings, m, 0.36).spin = 1.6;
        } else if (f.fx === 'nova') {
          // 新星：以角色为圆心向外扩的环
          const m = fxMesh(geo.ring, hex); m.rotation.x = -Math.PI / 2; m.position.set(f.x, 0.2, -f.d);
          const o = addFx(rings, m, 0.6); o.from = 1; o.grow = f.r - 1;
          for (let k = 0; k < 160; k++) { const a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * f.r; emit(f.x + Math.cos(a) * rr, Math.random() * 4, -f.d + Math.sin(a) * rr, 0, -0.5 - Math.random(), 0, 1.0 + Math.random(), c[0], c[1], c[2]); }
          flashLight.position.set(f.x, 3, -f.d); flashLight.color.setHex(hex); flashLight.intensity = 300;
        } else if (f.fx === 'buff') {
          // 熔火护体：身上炸开一圈光环
          const m = fxMesh(geo.ring, hex); m.rotation.x = -Math.PI / 2; m.position.set(f.x, 0.24, -f.d);
          const o = addFx(rings, m, 0.7); o.from = 0.4; o.grow = 2.8; o.alpha = 0.9;
          burst(f.x, 0.9, -f.d, 30, 4, 0.9, c[0], c[1], c[2], 3.5);
        } else if (f.fx === 'spin') {
          // 余烬旋风：贴身的旋转弧光 + 一圈冲击波
          const m = fxMesh(geo.arc, hex); m.rotation.x = -Math.PI / 2; m.rotation.z = face; m.position.set(f.x, 0.95, -f.d); m.scale.setScalar(0.36);
          const o = addFx(rings, m, 0.5); o.base = face; o.spin = 7; o.alpha = 0.85;
          const ring = fxMesh(geo.ring, hex); ring.rotation.x = -Math.PI / 2; ring.position.set(f.x, 0.2, -f.d);
          const o2 = addFx(rings, ring, 0.4); o2.from = 0.5; o2.grow = 3.4; o2.alpha = 0.8;
          burst(f.x, 0.7, -f.d, 18, 5, 0.5, c[0], c[1], c[2], 2);
        } else if (f.fx === 'pull') {
          // 熔核牵引：敌人被拉过来（环由外向内收）
          const r = f.r || 9;
          const m = fxMesh(geo.ring, hex); m.rotation.x = -Math.PI / 2; m.position.set(f.x, 0.26, -f.d);
          const o = addFx(rings, m, 0.6); o.from = r; o.grow = -(r - 0.6); o.alpha = 0.9;
          for (let i = 0; i < 16; i++) {
            const a = Math.random() * 6.283, rr = r * (0.4 + Math.random() * 0.6);
            const px = f.x + Math.cos(a) * rr, pd = f.d + Math.sin(a) * rr;
            emit(px, 0.4, -pd, (f.x - px) * 1.4, 0.6, -(f.d - pd) * 1.4, 0.5, c[0], c[1], c[2]);
          }
        } else if (f.fx === 'mark') {
          // 风痕标记：落点上圈出一个标记
          const r = f.r || 5;
          const m = fxMesh(geo.ring, 0x7fe6a8); m.rotation.x = -Math.PI / 2; m.position.set(tx, 0.16, -td);
          const o = addFx(rings, m, 0.8); o.from = r * 1.5; o.grow = -r * 0.5; o.alpha = 0.9;
          for (let i = 0; i < 18; i++) {
            const a = Math.random() * 6.283, rr = r * (0.5 + Math.random() * 0.5);
            const px = tx + Math.cos(a) * rr, pd = td + Math.sin(a) * rr;
            emit(px, 0.3, -pd, (tx - px) * 1.2, 0.5, -(td - pd) * 1.2, 0.6, 0.5, 0.9, 0.6);
          }
        } else if (f.fx === 'dash') {
          // 疾风步：冲过去，留一条残影
          ribbon(f.x, f.d, tx, td, hex, c, 0.35);
          burst(tx, 0.7, -td, 16, 4.5, 0.4, c[0], c[1], c[2], 2);
        } else if (f.fx === 'flurry') {
          // 千刃乱舞：身边连着几道斩击
          for (let i = 0; i < 3; i++) {
            const a = face + (i - 1) * 1.3;
            const m = fxMesh(geo.arc, hex); m.rotation.x = -Math.PI / 2; m.rotation.z = a; m.position.set(f.x, 0.95, -f.d); m.scale.setScalar(0.4);
            const o = addFx(rings, m, 0.24); o.base = a; o.spin = 3.4; o.alpha = 0.9;
          }
          burst(f.x, 1, -f.d, 16, 5, 0.4, c[0], c[1], c[2], 2);
        } else if (f.fx === 'reap') {
          // 风暴收割：在目标身上劈一刀
          const beam = fxMesh(geo.box, hex); beam.position.set(tx, 1.3, -td); beam.scale.set(0.16, 2.6, 0.16);
          addFx(rings, beam, 0.3).alpha = 1;
          const m = fxMesh(geo.ring, hex); m.rotation.x = -Math.PI / 2; m.position.set(tx, 0.18, -td);
          const o = addFx(rings, m, 0.4); o.from = 0.3; o.grow = 2.4; o.alpha = 0.9;
          burst(tx, 1, -td, 22, 6, 0.5, c[0], c[1], c[2], 3);
        } else if (f.fx === 'healring') {
          // 冰愈之环：柔和的治愈光环
          const r = f.r || 6;
          const hc = new THREE.Color(hex).lerp(new THREE.Color(0x86ffbe), 0.6);
          const m = fxMesh(geo.ring, hc.getHex()); m.rotation.x = -Math.PI / 2; m.position.set(tx, 0.15, -td);
          const o = addFx(rings, m, 1.0); o.from = 0.3; o.grow = r - 0.3; o.alpha = 0.8;
          const fill = fxMesh(geo.disc, hc.getHex()); fill.rotation.x = -Math.PI / 2; fill.position.set(tx, 0.1, -td);
          const o2 = addFx(rings, fill, 1.0); o2.from = 0.2; o2.grow = r * 0.7; o2.alpha = 0.16;
          for (let i = 0; i < 22; i++) {
            const a = Math.random() * 6.283, rr = Math.random() * r;
            emit(tx + Math.cos(a) * rr, 0.2, -(td + Math.sin(a) * rr), 0, 1.7, 0, 1.3, hc.r, hc.g, hc.b);
          }
        } else if (f.fx === 'shield') {
          // 霜华护盾：罩子落在队友身上
          const dome = fxMesh(geo.sphere, hex); dome.position.set(tx, 0.95, -td); dome.scale.set(0.9, 1.2, 0.9);
          addFx(rings, dome, 0.7).alpha = 0.35;
          const m = fxMesh(geo.ring, hex); m.rotation.x = -Math.PI / 2; m.position.set(tx, 0.16, -td);
          const o = addFx(rings, m, 0.6); o.from = 0.3; o.grow = 2; o.alpha = 0.85;
        } else if (f.fx === 'sanctum') {
          // 极寒圣域：以自己为中心的冻结圈（半径取事件里的 r）
          const r = f.r || 30;
          const m = fxMesh(geo.ring, hex); m.rotation.x = -Math.PI / 2; m.position.set(tx, 0.12, -td);
          const o = addFx(rings, m, 1.4); o.from = 1; o.grow = r * 0.6; o.alpha = 0.7;
          const dome = fxMesh(geo.sphere, hex); dome.position.set(tx, 0.1, -td); dome.scale.set(r * 0.8, r * 0.3, r * 0.8);
          addFx(rings, dome, 1.2).alpha = 0.14;
          for (let i = 0; i < 60; i++) {
            const a = Math.random() * 6.283, rr = Math.sqrt(Math.random()) * r;
            emit(tx + Math.cos(a) * rr, 0.4, -(td + Math.sin(a) * rr), 0, -1.2, 0, 1.6, c[0], c[1], c[2]);
          }
          flashLight.position.set(tx, 3, -td); flashLight.color.setHex(hex); flashLight.intensity = 400;
        } else if (f.fx === 'slam') {
          // 陨星锻锤 / 裂地锤：砸地
          const r = f.r || 4;
          const m = fxMesh(geo.ring, hex); m.rotation.x = -Math.PI / 2; m.position.set(tx, 0.2, -td);
          const o = addFx(rings, m, 0.6); o.from = 0.4; o.grow = r; o.alpha = 0.95;
          const fill = fxMesh(geo.disc, hex); fill.rotation.x = -Math.PI / 2; fill.position.set(tx, 0.1, -td);
          const o2 = addFx(rings, fill, 0.3); o2.from = 0.2; o2.grow = r * 0.9; o2.alpha = 0.45;
          burst(tx, 0.4, -td, 46, 10, 0.8, c[0], c[1], c[2], 6);
          burst(tx, 0.4, -td, 20, 6, 1.1, 1, 0.85, 0.5, 7);
          skillShake = Math.max(skillShake, 0.55);
        } else if (f.fx === 'melee') {
          // 近战轻击：身前一小段弧
          const m = fxMesh(swingArc(f.half || 0.8), hex); m.rotation.x = -Math.PI / 2; m.rotation.z = face; m.position.set(f.x, 0.85, -f.d); m.scale.setScalar(f.range || 2.5);
          const o = addFx(rings, m, 0.2); o.base = face - 0.5; o.spin = 1; o.alpha = 0.7;
        } else if (f.fx === 'blink') {
          // 影袭：原地炸开一团残影
          burst(f.x, 0.9, -f.d, 18, 4.5, 0.5, c[0], c[1], c[2], 2);
          const m = fxMesh(geo.ring, hex); m.rotation.x = -Math.PI / 2; m.position.set(f.x, 0.2, -f.d);
          const o = addFx(rings, m, 0.45); o.from = 0.3; o.grow = 2.6; o.alpha = 0.85;
        } else if (f.fx === 'link' || f.fx === 'beam') {
          // 寒霜锁链 / 光束：从施法者到落点拉一条
          if (tracers.length < 48) tracers.push({ a: [f.x, 1.1, -f.d], b: [tx, 0.9, -td], life: 0.3, max: 0.3, heavy: f.fx === 'beam', charge: 1 });
          burst(tx, 0.9, -td, 12, 4, 0.35, c[0], c[1], c[2], 2);
        }
        break;
      }
      case 'meteor': {
        let m = meteors.find(x => x.life <= 0);
        if (!m) {
          if (meteors.length >= 4) break;
          m = { mesh: fxMesh(geo.sphere, 0xffa040), life: 0, t0: S.t, delay: f.delay, x: 0, d: 0 }; scene.add(m.mesh); meteors.push(m);
        }
        m.life = 1; m.t0 = S.t; m.delay = f.delay; m.x = f.x; m.d = f.d; m.mesh.visible = true; m.mesh.scale.setScalar(1.1);
        m.mesh.material.color.setHex(elHex(f.el));
        if (f.vortex) {
          // 吸附类法术：地面一圈向中心收拢的环
          const ring = fxMesh(geo.ring, elHex(f.el)); ring.rotation.x = -Math.PI / 2; ring.position.set(f.x, 0.25, -f.d);
          const o = addFx(rings, ring, f.delay);
          o.from = f.r + 2; o.grow = -(f.r + 1.5);
        }
        break;
      }
      case 'boom': {
        const m = fxMesh(geo.sphere, elHex(f.el)); m.position.set(f.x, 0.5, -f.d);
        addFx(shells, m, 0.45).grow = f.r;
        const c = elRGB(f.el);
        burst(f.x, 0.6, -f.d, 170, 16, 0.9, c[0], c[1], c[2], 7);
        burst(f.x, 0.6, -f.d, 60, 8, 1.3, 1, 0.9, 0.5, 9);
        boomShake = 1; flashLight.position.set(f.x, 3, -f.d); flashLight.color.setHex(elHex(f.el)); flashLight.intensity = 900;
        break;
      }
      case 'volley': {
        if (tracers.length < 48) tracers.push({ a: [f.to[0] + 2.5, f.to[1] + 12, f.to[2] - 5], b: f.to, life: 0.16, max: 0.16, heavy: false, charge: 0 });
        const c = elRGB(f.el);
        burst(f.to[0], f.to[1], f.to[2], 8, 5, 0.35, c[0], c[1], c[2], 2);
        break;
      }
      case 'enrage': boomShake = Math.max(boomShake, 0.6); break;
      case 'field': {
        // 持续区域（雷暴领域 / 极寒光环 / 龙卷 / 治疗领域）
        if (f.heal) {                                               // 治疗领域：柔和的环，色调偏绿，不用刺眼的红橙
          const hc = new THREE.Color(elHex(f.el)).lerp(new THREE.Color(0x86ffbe), 0.6), rr = f.range || 5;
          const m = fxMesh(geo.ring, hc.getHex()); m.rotation.x = -Math.PI / 2; m.position.set(f.x, 0.14, -f.d);
          const o = addFx(rings, m, 0.8); o.from = rr * 0.6; o.grow = rr * 0.4; o.alpha = 0.55;
          const fill = fxMesh(geo.disc, hc.getHex()); fill.rotation.x = -Math.PI / 2; fill.position.set(f.x, 0.1, -f.d);
          const o2 = addFx(rings, fill, 0.8); o2.from = 0.2; o2.grow = rr * 0.5; o2.alpha = 0.12;
          for (let k = 0; k < 6; k++) { const a = Math.random() * 6.283, q = Math.random() * rr; emit(f.x + Math.cos(a) * q, 0.2, -(f.d + Math.sin(a) * q), 0, 1.5, 0, 1.1, hc.r, hc.g, hc.b); }
        } else if (f.circle) {                                     // 冰封领域：一圈从中心向外扩的环
          const m = fxMesh(geo.ring, elHex(f.el)); m.rotation.x = -Math.PI / 2; m.position.set(f.x, 0.25, -f.d);
          const o = addFx(rings, m, 0.5); o.from = 1; o.grow = f.range - 1;
        } else {
          const m = fxMesh(geo.arc, elHex(f.el)); m.rotation.x = -Math.PI / 2; m.rotation.z = Math.atan2(-f.dx, f.dd) - 0.8; m.position.set(f.x, 0.5, -f.d); m.scale.setScalar(f.range / 10.5);
          addFx(rings, m, 0.42).spin = 1.6;
        }
        break;
      }
      case 'bosscharge': {                               // 首领冲锋：沿路径拉一条光带，终点炸一下
        const x1 = f.x + f.dx * f.len * 0.8, d1 = f.d + f.dd * f.len * 0.8;
        ribbon(f.x, f.d, x1, d1, 0xff5533, [1, 0.35, 0.2], 0.4);
        burst(x1, 0.4, -d1, 26, 8, 0.7, 1, 0.5, 0.3, 6);
        break;
      }
      case 'interrupt': {                                // 读条被打断：首领脚下一圈白光
        const e = S.enemies.find(o => o.id === f.id);
        if (e) { const m = fxMesh(geo.ring, 0xffffff); m.rotation.x = -Math.PI / 2; m.position.set(e.x, 0.3, -e.d); const o = addFx(rings, m, 0.5); o.from = 1; o.grow = 6; o.alpha = 0.9; }
        break;
      }
      case 'tetherbreak': {                              // 连线拉断：断点闪一下
        burst(f.x, 0.8, -f.d, 18, 6, 0.5, 0.6, 1, 0.7, 6);
        break;
      }
      case 'zone': {
        // 延迟落点（法师的圈、爆骨者的自爆）：外圈固定，内圈在倒计时里涨满——涨满就炸
        const hex = 0xff5533, ring = fxMesh(geo.ring, hex); ring.rotation.x = -Math.PI / 2; ring.position.set(f.x, 0.09, -f.d); ring.scale.setScalar(f.r);      // 敌人的落点统一用红橙色，和玩家的技能指示器区分开
        addFx(rings, ring, f.delay);
        const fill = fxMesh(geo.disc, hex); fill.rotation.x = -Math.PI / 2; fill.position.set(f.x, 0.08, -f.d);
        const o = addFx(rings, fill, f.delay); o.from = 0.15; o.grow = f.r - 0.15;
        break;
      }
      case 'blink': burst(f.x, f.y, -f.d, 24, 4, 0.5, 0.6, 0.8, 1, 1); break;
      case 'swing': {
        // 近战挥击：朝 (dx,dd) 甩出一道弧光（half 是半角，heavy 更宽更亮）
        const hex = elHex(f.el), c = elRGB(f.el), half = f.half || 0.8, range = f.range || 2.5;
        const face = Math.atan2(f.dd || 0, f.dx || 0), sweep = half * 0.9;
        const m = fxMesh(swingArc(half), hex);
        m.rotation.x = -Math.PI / 2; m.rotation.z = face; m.position.set(f.x, 0.85, -f.d); m.scale.setScalar(range);
        const o = addFx(rings, m, f.heavy ? 0.34 : 0.26);
        o.base = face - sweep; o.spin = sweep * 2; o.alpha = f.heavy ? 1 : 0.75;
        for (let i = 0; i < (f.heavy ? 16 : 9); i++) {
          const a = face + (Math.random() - 0.5) * half * 1.6, rr = range * (0.55 + Math.random() * 0.5);
          emit(f.x + Math.cos(a) * rr, 0.6 + Math.random() * 0.5, -(f.d + Math.sin(a) * rr), 0, 1.2, 0, 0.35, c[0], c[1], c[2]);
        }
        break;
      }
      case 'shock': {
        // 地面冲击波：从 (x,d) 向外扩到半径 r 的环
        const hex = elHex(f.el), c = elRGB(f.el), r = f.r || 2;
        const m = fxMesh(geo.ring, hex); m.rotation.x = -Math.PI / 2; m.position.set(f.x, 0.22, -f.d);
        const o = addFx(rings, m, 0.5); o.from = 0.3; o.grow = r - 0.3; o.alpha = 0.9;
        const m2 = fxMesh(geo.ring, hex); m2.rotation.x = -Math.PI / 2; m2.position.set(f.x, 0.18, -f.d);
        const o2 = addFx(rings, m2, 0.36); o2.from = 0.2; o2.grow = r * 0.7 - 0.2; o2.alpha = 0.6;
        for (let i = 0; i < 14; i++) {
          const a = Math.random() * 6.283, rr = r * (0.55 + Math.random() * 0.5);
          emit(f.x + Math.cos(a) * rr, 0.12, -(f.d + Math.sin(a) * rr), 0, 1.4 + Math.random(), 0, 0.5, c[0], c[1], c[2]);
        }
        break;
      }
      case 'teleport': {
        // 瞬移：起点终点各炸一下，中间拉一条拖尾
        const hex = elHex(f.el), c = elRGB(f.el);
        const x0 = f.fx || 0, d0 = f.fd || 0, x1 = f.x || 0, d1 = f.d || 0;
        burst(x0, 0.7, -d0, 16, 4, 0.45, c[0], c[1], c[2], 2);
        burst(x1, (f.y || 0) + 0.5, -d1, 22, 5.5, 0.5, c[0], c[1], c[2], 2.5);
        ribbon(x0, d0, x1, d1, hex, c, 0.4);
        break;
      }
      case 'ward': {
        // 护盾罩：套在某个角色身上，跟着他走
        const h = S && S.heroes && S.heroes[f.hero];
        if (h) {                                               // 短的护盾事件不要把长的顶掉
          const old = wardState[h.charId];
          wardState[h.charId] = { t: Math.max(old ? old.t : 0, f.dur || 3), hex: elHex(f.el) };
        }
        break;
      }
      case 'markfx': {
        // 风痕标记：标记环由 syncEnemies 按 e.markT 画，这里只补一段脉冲
        const e = S && S.enemies && S.enemies.find(x => x.id === f.id);
        const v = e && views.get(e.id);
        if (v) v.userData.markPulse = Math.max(v.userData.markPulse || 0, f.dur || 2);
        break;
      }
      case 'dash': { const e = S && S.enemies.find(x => x.id === f.id); if (e) burst(e.x, e.y + e.h * 0.4, -e.d, 10, 3, 0.3, 1, 1, 1, 0.5); break; }
      case 'eheal': burst(f.x, f.y, -f.d, 10, 2.5, 0.6, 0.4, 1, 0.5, 2.5); break;
      case 'hurt': hurtShake = 1; break;
      case 'skillhit': skillShake = Math.max(skillShake, f.big ? 0.5 : 0.28); break;
      case 'spawn': portalPulse = 1; break;
    }
  };

  function updateFx(dt, time, S) {
    for (let i = tracers.length - 1; i >= 0; i--) {
      tracers[i].life -= dt;
      if (tracers[i].life <= 0) tracers.splice(i, 1);
    }
    for (const list of [rings, shells]) {
      for (let i = list.length - 1; i >= 0; i--) {
        const o = list[i];
        o.life -= dt;
        if (o.life <= 0) { o.mesh.visible = false; scene.remove(o.mesh); o.mesh.material.dispose(); list.splice(i, 1); continue; }      // 特效是一次性的，材质用完就释放
        const k = 1 - o.life / o.max;
        o.mesh.material.opacity = Math.min(1, Math.pow(1 - k, 1.5) * (o.alpha != null ? o.alpha : 0.85));
        if (o.grow) o.mesh.scale.setScalar(Math.max(0.5, (o.from || 1) + k * o.grow));
        if (o.spin) o.mesh.rotation.z = (o.base || 0) + k * o.spin;
      }
    }
    // 瞬移 / 冲刺的地面光带
    for (let i = trails.length - 1; i >= 0; i--) {
      const o = trails[i];
      o.life -= dt;
      if (o.life <= 0) { o.mesh.visible = false; scene.remove(o.mesh); o.mesh.material.dispose(); trails.splice(i, 1); continue; }
      const k = 1 - o.life / o.max;
      o.mesh.material.opacity = Math.pow(1 - k, 1.6) * 0.9;
      o.mesh.scale.set(o.len, (o.w || 0.45) * (1 - k * 0.7), 1);
    }
    for (const m of meteors) {
      if (m.life <= 0) continue;
      const k = U.clamp((S.t - m.t0) / m.delay);
      if (k >= 1 || S.t < m.t0) { if (k >= 1) { m.life = 0; m.mesh.visible = false; } continue; }
      const x = m.x + (1 - k) * 7, y = (1 - k) * (1 - k) * 36 + 0.6, z = -m.d - (1 - k) * 12;
      m.mesh.position.set(x, y, z);
      for (let i = 0; i < 3; i++) emit(x + (Math.random() - 0.5) * 0.6, y + (Math.random() - 0.5) * 0.6, z + (Math.random() - 0.5) * 0.6, 0, 2, 0, 0.45, 1, 0.55, 0.2);
    }
    flashLight.intensity *= Math.exp(-dt * 9);
    if (flashLight.intensity < 0.5) flashLight.intensity = 0;
    portalPulse *= Math.exp(-dt * 4);
    const ps = 1 + Math.sin(time * 2.2) * 0.05 + portalPulse * 0.25;
    portal.scale.setScalar(ps); portalRing.scale.setScalar(ps);
    portalRing.rotation.z = time * 0.6;
  }

  // ---------------------------------------------------------------- 镜头与渲染
  /** 镜头固定：斜俯视看全场，只有震屏会让它抖一下。 */
  V.camera = function (dt) {
    hurtShake *= Math.exp(-dt * 6); boomShake *= Math.exp(-dt * 5); skillShake *= Math.exp(-dt * 11); kick *= Math.exp(-dt * 12);
    const amp = hurtShake * 0.22 + boomShake * 0.4 + skillShake * 0.16;
    camera.position.set(camPos.x + (Math.random() - 0.5) * amp, camPos.y + (Math.random() - 0.5) * amp, camPos.z);
    camera.updateMatrixWorld();
  };

  /** 准星（屏幕坐标 nx, ny ∈ [-1,1]）指着的地面点 → 战场坐标 { x, d }（夹在战场范围内）。 */
  V.ground = function (nx, ny) {
    ndc.set(nx, ny);
    raycaster.setFromCamera(ndc, camera);
    const o = raycaster.ray.origin, d = raycaster.ray.direction;
    if (d.y > -1e-4) return { x: 0, d: CFG.ARENA.D / 2 };
    const t = -o.y / d.y;
    return { x: U.clamp(o.x + d.x * t, -CFG.ARENA.W / 2, CFG.ARENA.W / 2), d: U.clamp(-(o.z + d.z * t), 0, CFG.ARENA.D) };
  };

  /** 鼠标（屏幕像素）指在哪只怪的模型范围内：把怪从脚到头投到屏幕上，算鼠标到这条竖线的距离，身体宽度内都算。返回敌人 id，没有返回 0。 */
  V.pickAt = function (px, py, S) {
    let best = 0, bs = 1e9;
    for (const e of S.enemies) {
      if (e.dead) continue;
      const a = V.project(e.x, e.y, e.d), b = V.project(e.x, e.y + e.h, e.d), c = V.project(e.x, e.y + e.h * 0.5, e.d), w = V.project(e.x + Math.max(e.r, 0.35), e.y + e.h * 0.5, e.d);
      const half = Math.max(12, Math.abs(w.x - c.x)), vx = b.x - a.x, vy = b.y - a.y, L2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / L2));
      const score = Math.hypot(px - a.x - vx * t, py - a.y - vy * t) / half + e.d * 0.001;      // 重叠时优先选离镜头近的
      if (score <= 1.2 && score < bs) { bs = score; best = e.id; }
    }
    return best;
  };

  /** 世界坐标（x, 高度 y, 深度 d）→ 屏幕像素。 */
  V.project = function (x, y, d) {
    v1.set(x, y, -d).project(camera);
    return { x: (v1.x * 0.5 + 0.5) * W, y: (-v1.y * 0.5 + 0.5) * H, ok: v1.z > -1 && v1.z < 1 };
  };

  /** 画面层当前状态（调试用）。 */
  V.stats = function () {
    return { calls: renderer.info.render.calls, tris: renderer.info.render.triangles, views: views.size, tracers: tracers.length, rings: rings.length, shells: shells.length, trails: trails.length, meteors: meteors.filter(m => m.life > 0).length, particles: P.n, flash: Math.round(flashLight.intensity), cam: camera.position.toArray().map(v => +v.toFixed(2)), rot: [camera.rotation.x, camera.rotation.y].map(v => +v.toFixed(3)), children: scene.children.length };
  };

  /** 只推进特效计时（弹道、粒子、冲击波、闪光），不渲染。 */
  V.tick = function (S, dt, time) {
    updateFx(dt, time, S || { t: 0 });
    updateParticles(dt);
  };

  V.render = function (S, dt, time, charge) {
    if (S) {
      if (S.room) { if (roomOf !== S) { hideRoom(); roomOf = S; } syncRoom(S, time); } else hideRoom();
      syncEnemies(S, time, dt); syncHeroes(S, time, dt); syncAim(S, time); syncHazards(S, time); syncRing(S, time);
    } else { hideAim(); hideHeroes(); hideRoom(); syncHazards(null, time); hideRing(); }
    renderer.render(scene, camera);
  };

  /** 镜头取景：俯角 50°，让整个战场落在「顶部状态栏以下、底部技能栏以上」的范围内。
   *  窗口越窄视角越广；为了不让近处的地面边被透视撑出屏幕，视角会收得很窄（接近正交），这是固定镜头看全场的常见做法。 */
  function fitCamera() {
    const AR = CFG.ARENA, th = 50 * Math.PI / 180, sn = Math.sin(th), cs = Math.cos(th), yN = 0.66, yF = 0.84, aspect = W / H;
    let fov = 8, D = 200, zt = 13;
    for (; fov <= 75; fov += 1) {
      const t = Math.tan(fov * Math.PI / 360);
      const A = (sn + yN * t * cs) / (yN * t), B = (sn - yF * t * cs) / (yF * t);
      zt = AR.D * B / (A + B); D = zt * A;
      if ((AR.W / 2 + 1.2) / ((D - zt * cs) * t * aspect) <= 0.96) break;
    }
    camPos.set(0, D * sn, -zt + D * cs);
    camera.fov = fov; camera.position.copy(camPos); camera.lookAt(0, 0, -zt);
    scene.fog.near = D + 30; scene.fog.far = D + 230;          // 雾从战场远端之外才开始，不会把整个画面罩灰
  }
  V.resize = function () {
    W = window.innerWidth; H = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    fitCamera();
    camera.updateProjectionMatrix();
  };

  V.init = function (canvas) {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x120e1a);
    scene.fog = new THREE.Fog(0x120e1a, 110, 240);
    camera = new THREE.PerspectiveCamera(30, 1, 1, 400);

    geo.box = new THREE.BoxGeometry(1, 1, 1);
    geo.sphere = new THREE.SphereGeometry(1, 10, 8);
    geo.cone = new THREE.ConeGeometry(1, 1, 6);
    geo.coneOpen = new THREE.ConeGeometry(1, 1, 8, 1, true);
    geo.dodeca = new THREE.DodecahedronGeometry(1, 0);
    geo.plane = new THREE.PlaneGeometry(1, 1);
    geo.disc = new THREE.CircleGeometry(1, 20);
    geo.ring = new THREE.RingGeometry(0.88, 1, 64);
    geo.arc = new THREE.RingGeometry(2.2, 10.5, 48, 1, 0, Math.PI);
    const sh = new THREE.Shape();
    [[0, 0], [0.35, 0.32], [0.95, 0.3], [0.8, 0.05], [0.62, 0.14], [0.45, -0.06], [0.26, 0.08], [0, 0]].forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1]));
    geo.wing = new THREE.ShapeGeometry(sh);
    MAT.shadow = new THREE.MeshBasicMaterial({ map: glowTex([[0, 'rgba(0,0,0,0.75)'], [0.6, 'rgba(0,0,0,0.4)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false });

    buildArena(); buildIndicators(); buildParticles();
    V.resize();
  };
})(globalThis.G = globalThis.G || {});
