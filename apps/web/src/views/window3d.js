// "Window" view: head-coupled perspective (off-axis projection).
// The canvas is treated as a pane of glass at z = 0, in centimetres. The camera sits where your
// eyes are and its frustum is skewed to pass exactly through the glass edges, so the room behind
// recedes and anything at z > 0 floats in front of the screen. The shape sits back in the room
// on a stand, lit from above so its shadow on the floor shows where it is.

const CM_PER_PX = 0.024;   // rough physical size of one CSS pixel on a laptop screen
const MOUSE_REACH = 0.6;   // mouse fallback: fraction of the pane the "head" can travel
const HEAD_TIMEOUT = 400;  // ms without head data before the mouse takes over
const NEUTRAL_Z = 60;      // cm, assumed viewing distance when there is no head data

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const SHAPES = ['gem', 'knot', 'cube'];
const TURN = Math.PI * 2; // a full sweep of the reach zone spins the shape once

/**
 * Hands: pinch and drag spins the shape (it keeps spinning when you let go), pinch with both
 * hands and pull apart to resize, swipe to change shape, hold a fist to reset, tap index to thumb
 * then slide to move the shape deeper (and back to bring it closer).
 */
export function createWindowView({ stage, canvas, source, loading, toReach, onShape, onDepth }) {
  // depth: -1 = at the back wall, 0 = at the glass, >0 = in front of it.
  // approach: 'zoom' = leaning in carries you into the room (things grow);
  //           'window' = strict window optics (things behind the glass shrink inside the frame).
  const opts = { strength: 1.5, depth: -0.5, shape: 'gem', approach: 'zoom' };
  let gl = null, loadingPromise = null, active = false, raf = 0;
  let head = null, headAt = -Infinity, mouse = { x: 0, y: 0 };
  const manip = { rx: 0, ry: 0, vx: 0, vy: 0, scale: 1 };
  let grab = null, twoHand = null, lastHandsAt = 0, handsAt = -Infinity;
  const slideFrom = { L: null, R: null }; // last slide value per hand, for depth scrolling
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const cursors = Object.fromEntries(['L', 'R'].map((side) => {
    const el = document.createElement('div');
    el.className = 'hand-cursor';
    el.textContent = side;
    el.hidden = true;
    stage.append(el);
    return [side, el];
  }));

  stage.addEventListener('pointermove', (e) => {
    const r = stage.getBoundingClientRect();
    mouse = { x: (e.clientX - r.left) / r.width - 0.5, y: (e.clientY - r.top) / r.height - 0.5 };
  });
  stage.addEventListener('pointerleave', () => { mouse = { x: 0, y: 0 }; });

  async function load() {
    const THREE = await import('three');
    const { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js');
    gl = buildScene(THREE, RoomEnvironment, canvas);
    gl.setShape(opts.shape);
    loading.hidden = true;
  }

  function eye(now) {
    const { W, H } = gl.size;
    if (head && now - headAt < HEAD_TIMEOUT) {
      const label = `Following your head · ${Math.round(head.z)} cm away`;
      if (source.textContent !== label) source.textContent = label;
      const z0 = head.z0 || NEUTRAL_Z;
      const x = head.x * opts.strength, y = head.y * opts.strength;
      if (opts.approach === 'zoom') {
        // Keep the viewing distance fixed and move the room toward you instead.
        const D = gl.size.D;
        return { x, y, z: z0, dolly: clamp((z0 - head.z) * opts.strength * 1.5, -D * 0.3, D * 0.7) };
      }
      return { x, y, z: clamp(z0 + (head.z - z0) * opts.strength, 20, 250), dolly: 0 };
    }
    if (source.textContent !== 'Following your mouse') source.textContent = 'Following your mouse';
    return { x: mouse.x * W * MOUSE_REACH * 1.6, y: -mouse.y * H * MOUSE_REACH * 1.6, z: NEUTRAL_Z, dolly: 0 };
  }

  let lastTick = 0;
  function tick(now) {
    if (!active) return;
    const dt = lastTick ? Math.min(0.05, (now - lastTick) / 1000) : 0; lastTick = now;
    if (now - handsAt > 400) { grab = null; twoHand = null; for (const c of Object.values(cursors)) c.hidden = true; }
    if (!grab && !twoHand) {
      // Coast on the last spin, then settle into a slow turntable.
      manip.ry += manip.vy * dt; manip.rx += manip.vx * dt;
      const decay = Math.exp(-dt * 1.4);
      manip.vx *= decay; manip.vy *= decay;
      if (!still.matches && Math.hypot(manip.vx, manip.vy) < 0.4) manip.ry += dt * 0.5;
    }
    gl.render(eye(now), now, opts, manip);
    raf = requestAnimationFrame(tick);
  }

  function setShape(shape, notify) {
    opts.shape = shape;
    gl?.setShape(shape);
    if (notify) onShape?.(shape);
  }

  return {
    async activate() {
      active = true;
      try {
        loadingPromise ??= load();
        await loadingPromise;
      } catch (err) {
        loadingPromise = null;
        loading.textContent = `3D failed to load: ${err.message}`;
        console.error('[somatic]', err);
        return;
      }
      if (active) { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); }
    },
    deactivate() { active = false; cancelAnimationFrame(raf); },
    /** Head position in cm relative to your neutral spot; z is absolute distance, z0 the neutral distance. */
    setHead(h, now) { head = h; headAt = now; },
    set(key, value) { if (key === 'shape') setShape(value, false); else opts[key] = value; },

    /** Analyzed hands (see hands.js), called once per camera frame. */
    setHands(hands, now) {
      const dt = Math.max(1e-3, (now - lastHandsAt) / 1000);
      lastHandsAt = now; handsAt = now;
      const rect = stage.getBoundingClientRect();
      for (const side of ['L', 'R']) {
        const h = hands.find((x) => x.side === side), c = cursors[side];
        c.hidden = !h;
        if (!h) continue;
        const p = toReach(h.pinchPoint);
        c.style.transform = `translate(${p.x * rect.width}px, ${p.y * rect.height}px)`;
        c.classList.toggle('pinching', h.pinching);
      }
      // Tap index to thumb, then slide: moving away from the tips pushes the shape back,
      // sliding back toward the tips brings it closer.
      for (const side of ['L', 'R']) {
        const sl = hands.find((x) => x.side === side)?.slide;
        if (sl && sl.finger === 'index') {
          if (slideFrom[side] !== null) {
            opts.depth = clamp(opts.depth - (sl.value - slideFrom[side]) * 1.4, -1, 0.3);
            onDepth?.(opts.depth);
          }
          slideFrom[side] = sl.value;
        } else slideFrom[side] = null;
      }

      const pts = hands.filter((h) => h.pinching).map((h) => toReach(h.pinchPoint));
      if (pts.length === 2) {
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) || 1e-3;
        twoHand ??= { dist, scale: manip.scale };
        manip.scale = clamp((twoHand.scale * dist) / twoHand.dist, 0.4, 2.5);
        grab = null; manip.vx = manip.vy = 0;
        return;
      }
      twoHand = null;
      if (pts.length === 1) {
        const p = pts[0];
        if (grab) {
          const dx = (p.x - grab.x) * TURN, dy = (p.y - grab.y) * TURN;
          manip.ry += dx; manip.rx += dy;
          manip.vy += 0.5 * (dx / dt - manip.vy); manip.vx += 0.5 * (dy / dt - manip.vx);
        } else { manip.vx = manip.vy = 0; }
        grab = p;
      } else grab = null;
    },

    onHandEvent(e) {
      if (e.type === 'swipe') {
        const i = SHAPES.indexOf(opts.shape);
        setShape(SHAPES[(i + e.dir + SHAPES.length) % SHAPES.length], true);
      } else if (e.type === 'hold' && e.name === 'Fist') {
        Object.assign(manip, { rx: 0, ry: 0, vx: 0, vy: 0, scale: 1 });
      }
    },
  };
}

function buildScene(THREE, RoomEnvironment, canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#041821');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;

  const camera = new THREE.PerspectiveCamera();
  scene.add(new THREE.HemisphereLight('#dff1f7', '#06222e', 0.7));
  const sun = new THREE.DirectionalLight('#ffffff', 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0005;
  scene.add(sun, sun.target);

  const room = new THREE.Group();
  const floaters = new THREE.Group();
  const hero = new THREE.Group();
  const stand = new THREE.Group();
  const world = new THREE.Group(); // everything behind the glass; slides toward you in zoom mode
  world.add(room, floaters, hero, stand);
  scene.add(world);

  const pink = '#ff2e7e', ice = '#dff1f7', cyan = '#7fd3ea';
  const size = { W: 0, H: 0, D: 0 };

  // Gridded box receding behind the glass: the depth cue that sells the effect.
  function buildRoom() {
    room.clear(); floaters.clear();
    const { W, H, D } = size;
    const wallMat = new THREE.MeshStandardMaterial({ color: '#0b3342', roughness: 0.9 });
    const lineMat = new THREE.LineBasicMaterial({ color: cyan, transparent: true, opacity: 0.35 });
    const step = Math.max(W, H) / 12;
    const wall = (w, h, pos, rot) => {
      const g = new THREE.Group();
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
      plane.receiveShadow = true;
      const pts = [];
      for (let x = -w / 2; x <= w / 2 + 1e-6; x += w / Math.round(w / step)) pts.push(x, -h / 2, 0.02, x, h / 2, 0.02);
      for (let y = -h / 2; y <= h / 2 + 1e-6; y += h / Math.round(h / step)) pts.push(-w / 2, y, 0.02, w / 2, y, 0.02);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.add(plane, new THREE.LineSegments(geo, lineMat));
      g.position.set(...pos); g.rotation.set(...rot);
      room.add(g);
    };
    wall(W, H, [0, 0, -D], [0, 0, 0]);                          // back
    wall(W, D, [0, -H / 2, -D / 2], [-Math.PI / 2, 0, 0]);       // floor
    wall(W, D, [0, H / 2, -D / 2], [Math.PI / 2, 0, 0]);         // ceiling
    wall(D, H, [-W / 2, 0, -D / 2], [0, Math.PI / 2, 0]);        // left
    wall(D, H, [W / 2, 0, -D / 2], [0, -Math.PI / 2, 0]);        // right

    // Targets on strings at many depths, a few of them in front of the glass.
    const ballMat = new THREE.MeshStandardMaterial({ color: ice, roughness: 0.35, metalness: 0.1 });
    const ballHot = new THREE.MeshStandardMaterial({ color: pink, roughness: 0.3, metalness: 0.2 });
    const stringMat = new THREE.LineBasicMaterial({ color: ice, transparent: true, opacity: 0.5 });
    const spots = [[-0.36, 0.28, -0.85], [0.33, 0.3, -0.6], [-0.3, -0.26, -0.35], [0.38, -0.2, -0.15],
      [-0.4, 0.05, 0.06], [0.24, 0.36, 0.1], [0.36, -0.36, 0.14], [-0.18, -0.4, -0.7]];
    spots.forEach(([fx, fy, fz], i) => {
      const r = Math.min(W, H) * 0.028;
      const z = fz < 0 ? fz * D : fz * W;
      const ball = new THREE.Mesh(new THREE.SphereGeometry(r, 32, 16), fz > 0 ? ballHot : ballMat);
      ball.position.set(fx * W, fy * H, z);
      ball.castShadow = true;
      const geo = new THREE.BufferGeometry().setFromPoints([ball.position.clone(), new THREE.Vector3(fx * W, fy * H, -D)]);
      floaters.add(ball, new THREE.Line(geo, stringMat));
      ball.userData.phase = i;
    });

    // Mostly overhead, slightly from the front-left: shadows land on the floor under each object.
    sun.position.set(-W * 0.25, H * 2.2, D * 0.1);
    sun.target.position.set(0, -H / 2, -D * 0.45);
    const sc = sun.shadow.camera, ext = Math.max(W, D) * 0.9;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = (H + D) * 3;
    sc.updateProjectionMatrix();
    buildStand();
  }

  // A slim column with a base: ties the floating shape to a spot on the floor.
  function buildStand() {
    stand.clear();
    const { W, H } = size;
    const mat = new THREE.MeshStandardMaterial({ color: '#dff1f7', roughness: 0.5 });
    const r = Math.min(W, H) * 0.012;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 20), mat);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 6, r * 7, r * 1.5, 40), mat);
    pole.castShadow = base.castShadow = true;
    base.receiveShadow = true;
    stand.add(pole, base);
    stand.userData = { pole, base, r };
  }

  function setShape(shape) {
    hero.clear();
    const r = Math.min(size.W || 30, size.H || 20) * 0.17;
    let mesh;
    if (shape === 'knot') {
      mesh = new THREE.Mesh(new THREE.TorusKnotGeometry(r * 0.62, r * 0.2, 220, 28),
        new THREE.MeshPhysicalMaterial({ color: pink, metalness: 0.55, roughness: 0.18, clearcoat: 1 }));
    } else if (shape === 'cube') {
      const geo = new THREE.BoxGeometry(r * 1.3, r * 1.3, r * 1.3);
      mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: ice, roughness: 0.4 }));
      mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: pink })));
    } else {
      mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0),
        new THREE.MeshPhysicalMaterial({ color: pink, metalness: 0.2, roughness: 0.12, clearcoat: 1, flatShading: true }));
    }
    mesh.castShadow = true;
    hero.add(mesh);
    hero.userData.r = r;
  }

  const fitObserver = new ResizeObserver(() => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const W = w * CM_PER_PX, H = h * CM_PER_PX;
    if (Math.abs(W - size.W) / (size.W || 1) > 0.02 || Math.abs(H - size.H) / (size.H || 1) > 0.02) {
      Object.assign(size, { W, H, D: Math.max(W, H) * 0.9 });
      buildRoom();
      setShape(hero.userData.shape ?? 'gem');
    }
  });
  fitObserver.observe(canvas);

  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let last = 0;

  return {
    size,
    setShape(shape) { hero.userData.shape = shape; setShape(shape); },
    render(e, now, opts, manip) {
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
      const { W, H, D } = size;
      if (!W) return;

      // Place the shape: negative depth goes back into the room, positive comes out of the glass.
      const z = opts.depth < 0 ? opts.depth * D * 0.85 : opts.depth * Math.min(W, H) * 0.33;
      const y = -H * 0.05;
      hero.position.set(0, y, z);
      hero.rotation.set(manip.rx, manip.ry, 0);
      hero.scale.setScalar(manip.scale);
      // The stand runs from the floor to just under the shape (hidden when the shape leaves the room).
      const { pole, base, r } = stand.userData;
      const top = y - hero.userData.r * manip.scale * 0.95, floor = -H / 2;
      stand.visible = z < -hero.userData.r * manip.scale && top > floor;
      pole.scale.y = Math.max(0.01, top - floor);
      pole.position.set(0, (top + floor) / 2, z);
      base.position.set(0, floor + r * 0.75, z);
      if (!still.matches) floaters.children.forEach((o) => { if (o.isMesh) o.rotation.y += dt; });

      world.position.z = e.dolly;

      // Off-axis frustum through the glass edges, seen from the eye.
      const n = 0.5, f = e.z + D + 50;
      camera.position.set(e.x, e.y, e.z);
      camera.quaternion.identity();
      camera.updateMatrixWorld();
      camera.projectionMatrix.makePerspective(
        ((-W / 2 - e.x) * n) / e.z, ((W / 2 - e.x) * n) / e.z,
        ((H / 2 - e.y) * n) / e.z, ((-H / 2 - e.y) * n) / e.z, n, f);
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      renderer.render(scene, camera);
    },
  };
}
