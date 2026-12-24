// Interactive axisymmetric cutaway. Metres in a right-handed WebGL scene with Y up.
// Rebuild with npm run build:3d. The TF casing contour is a schematic section.
import * as T from "three";
const PI = Math.PI,
  TAU = 2 * PI;
const vec = (r, z, p) => [r * Math.cos(p), z, r * Math.sin(p)];
const arrVec = (pts) => pts.map((v) => new T.Vector3(...v));
const flat = (color, opacity = 1, extra = {}) =>
  new T.MeshBasicMaterial({ color, side: T.DoubleSide, transparent: opacity < 1, opacity, ...extra });
const metal = (color, shine = 40, specular = 0x92afc5) =>
  new T.MeshPhongMaterial({ color, shininess: shine, specular, side: T.DoubleSide });
const bundle = (scene, geom, mat) => {
  const m = new T.Mesh(geom, mat);
  scene.add(m);
  return m;
};
const line = (scene, pts, mat) => {
  const obj = new T.Line(new T.BufferGeometry().setFromPoints(arrVec(pts)), mat);
  scene.add(obj);
  return obj;
};
const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1), i));
function sweep(scene, path, mat, p0, p1, n = 64, loop = false) {
  const m = path.length,
    positions = [],
    indices = [];
  for (let i = 0; i <= n; i++)
    for (let k = 0; k < m; k++) {
      positions.push(...vec(...path[k], p0 + ((p1 - p0) * i) / n));
      if (i < n && (k < m - 1 || loop)) {
        let a = i * m + k,
          b = i * m + ((k + 1) % m);
        indices.push(a, b, a + m, a + m, b, b + m);
      }
    }
  const g = new T.BufferGeometry();
  g.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return bundle(scene, g, mat);
}
function toroid(scene, r, z, w, h, p, q, mat) {
  const rect = [
    [r - w / 2, z - h / 2],
    [r + w / 2, z - h / 2],
    [r + w / 2, z + h / 2],
    [r - w / 2, z + h / 2],
  ];
  const shell = sweep(scene, rect, mat, p, q, 84, true);
  // Separate face normals preserve sharp edges of winding packs.
  shell.geometry = shell.geometry.toNonIndexed();
  shell.geometry.computeVertexNormals();
  if (q - p >= TAU) return shell;
  for (let a of [p, q]) {
    const cap = new T.BufferGeometry().setFromPoints(arrVec(rect.map((v) => vec(...v, a))));
    cap.setIndex(a === p ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]);
    cap.computeVertexNormals();
    bundle(scene, cap, mat);
  }
  return shell;
}
function tfSection(scene, mats, phi) {
  const [silver, dark, gold] = mats;
  const ctr = [
    [0.91, -1.08],
    [0.91, -0.32],
    [0.91, 0.32],
    [0.91, 1.08],
    [1.12, 1.5],
    [1.56, 1.654],
    [2.12, 1.55],
    [2.73, 1.14],
    [3.078, 0.54],
    [3.144, 0],
    [3.078, -0.54],
    [2.73, -1.14],
    [2.12, -1.55],
    [1.56, -1.654],
    [1.12, -1.5],
  ];
  const p = new T.CatmullRomCurve3(
    ctr.map(([r, z]) => new T.Vector3(r, z, 0)),
    true,
    "centripetal",
  ).getSpacedPoints(88);
  const profile = (width, depth, offset = 0) => {
    const geometry = new T.BufferGeometry(),
      verts = [],
      ids = [];
    for (let i = 0; i < 88; i++) {
      const a = p[(i + 87) % 88],
        b = p[(i + 1) % 88],
        dir = b.clone().sub(a).normalize();
      for (let [x, y] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const r = p[i].x + dir.y * width * x,
          z = p[i].y - dir.x * width * x;
        const pos = vec(r, z, phi),
          d = y * depth + offset;
        verts.push(pos[0] - Math.sin(phi) * d, pos[1], pos[2] + Math.cos(phi) * d);
      }
      for (let j = 0; j < 4; j++) {
        let a = i * 4 + j,
          b = i * 4 + ((j + 1) % 4),
          c = ((i + 1) % 88) * 4 + j,
          d = ((i + 1) % 88) * 4 + ((j + 1) % 4);
        ids.push(a, b, c, c, b, d);
      }
    }
    geometry.setAttribute("position", new T.Float32BufferAttribute(verts, 3));
    geometry.setIndex(ids);
    const g = geometry.toNonIndexed();
    g.computeVertexNormals();
    return g;
  };
  bundle(scene, profile(0.116, 0.126), dark);
  bundle(scene, profile(0.108, 0.13), silver);
  bundle(scene, profile(0.072, 0.132), gold);
  bundle(scene, profile(0.024, 0.133), dark);
}
function plasmaShell(scene, n, m, core = false) {
  const points = new T.BufferAttribute(new Float32Array((n + 1) * (m + 1) * 3), 3),
    idx = [],
    uv = [];
  for (let i = 0; i <= n; i++)
    for (let j = 0; j <= m; j++) {
      uv.push(i / n, j / m);
      if (i < n && j < m) {
        const a = i * (m + 1) + j;
        idx.push(a, a + 1, a + m + 1, a + 1, a + m + 2, a + m + 1);
      }
    }
  const g = new T.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute("position", points);
  g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  const mat = new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    uniforms: { power: { value: 1 }, core: { value: core ? 1 : 0 }, phase: { value: 0 } },
    vertexShader: `varying vec2 vuv;varying vec3 vnorm;varying vec3 view;
     void main(){vuv=uv; vec4 mv=modelViewMatrix*vec4(position,1.0);view=-mv.xyz;vnorm=normalMatrix*normal;gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `varying vec2 vuv;varying vec3 vnorm;varying vec3 view; uniform float power,core,phase;
     void main(){
       float f=abs(dot(normalize(vnorm),normalize(view)));
       float rim=pow(1.-min(f,1.),2.2);
       float s=vuv.y*6.283185+vuv.x*1.21;
       float ripple=.50+.22*sin(17.*s+phase)+.18*sin(31.*s-phase*.57)+.1*sin(61.*s);
       vec3 c=mix(vec3(.24,.08,.90),vec3(.60,.055,.455),f);
       c=mix(c,vec3(.16,.88,1.),rim);
       c=mix(c,vec3(1.,.25,.08)+vec3(.0,.58,.50)*f*f*f,core);
       float a=mix(.13+.105*ripple+.26*rim,.465+.05*ripple,core)*power;
       gl_FragColor=vec4(c,a);
     }`,
  });
  const mesh = bundle(scene, g, mat);
  mesh.frustumCulled = false;
  return (c, level, intensity, phase) => {
    mesh.visible = !!c && intensity > 0.001;
    if (!mesh.visible) return;
    for (let i = 0; i <= n; i++) {
      const phi = (TAU * i) / n,
        co = Math.cos(phi),
        si = Math.sin(phi);
      for (let j = 0; j <= m; j++) {
        let off = 2 * (level * 128 + (j % m) * (128 / m)),
          r = c[off],
          z = c[off + 1];
        points.setXYZ(i * (m + 1) + j, r * co, z, r * si);
      }
    }
    points.needsUpdate = true;
    g.computeVertexNormals();
    mat.uniforms.power.value = intensity;
    mat.uniforms.phase.value = phase;
  };
}
window.makeTorus = function (canvas, E, windings) {
  let renderer;
  try {
    renderer = new T.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: "low-power",
    });
  } catch {
    return null;
  }
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-4, 4, 3, -3, 0.01, 60);
  const machine = new T.Group();
  scene.add(machine);
  const steel = metal(0x5684a3, 32, 0xb6e3ff),
    iron = metal(0x263b53, 46, 0x6887a3);
  const copper = metal(0xb2633d, 55, 0xffcea3);
  const edge = new T.LineBasicMaterial({ color: 0xafc4da, transparent: true, opacity: 0.57 });
  const shadow = new T.LineBasicMaterial({ color: 0x0c1a2a, transparent: true, opacity: 0.85 });
  const p0 = PI * 0.875,
    p1 = PI * 2.125;
  // The front sector of the vessel and outer coils is removed to expose the plasma.
  const closed = (ps) => ps.concat([ps[0]]);
  sweep(machine, closed(E.outer), iron, p0, p1, 96);
  sweep(machine, closed(E.inner), steel, p0, p1, 96);
  for (const phi of [p0, p1]) {
    const pts = [],
      ind = [];
    for (let i = 0; i < E.outer.length; i++) {
      pts.push(...vec(...E.outer[i], phi), ...vec(...E.inner[i], phi));
      const a = 2 * i,
        b = (a + 2) % (2 * E.outer.length);
      ind.push(a, a + 1, b, a + 1, b, b + 1);
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    g.setIndex(ind);
    g.computeVertexNormals();
    bundle(machine, g, steel);
    line(
      machine,
      closed(E.outer).map((v) => vec(...v, phi)),
      edge,
    );
    line(
      machine,
      closed(E.inner).map((v) => vec(...v, phi)),
      edge,
    );
  }
  for (let i = 0; i < 16; i++) {
    const phi = (TAU * (i + 0.5)) / 16;
    if (phi > p0 && phi < p1) tfSection(machine, [steel, iron, copper], phi);
    if (phi > p0 && phi < p1)
      for (let j = -1; j <= 1; j++) {
        const ps = phi + 0.105 * j;
        line(
          machine,
          closed(E.inner).map(([r, z]) => vec(r - 0.004, z * 0.998, ps)),
          shadow,
        );
      }
  }
  const windingMaterials = [];
  for (const c of windings) {
    const start = c.group === "cs" ? 0 : p0,
      end = c.group === "cs" ? TAU : p1;
    const material = metal(c.color, 38, 0xa2aebc);
    // One visible face per winding surface, avoiding a second blend from its back.
    material.side = T.FrontSide;
    material.transparent = true;
    material.depthWrite = false;
    windingMaterials.push(material);
    material.emissive.set(c.color);
    material.emissiveIntensity = 0.1;
    toroid(machine, c.r, c.z, c.width, c.height, start, end, material);
    const n = Math.max(2, Math.round(c.height * 18));
    for (let j = 0; j <= n; j++)
      line(
        machine,
        seq(86, (t) => vec(c.r + c.width * 0.51, c.z + c.height * (j / n - 0.5), start + (end - start) * t)),
        j === 0 || j === n ? edge : shadow,
      );
  }
  // Shell of the TF support around the central bore.
  const tube = new T.CylinderGeometry(0.51, 0.51, 3.35, 64, 1, true);
  bundle(machine, tube, iron);
  for (let z of [-1.54, 1.54]) toroid(machine, 0.56, z, 0.28, 0.09, 0, TAU, steel);
  const plasma = [plasmaShell(machine, 80, 64), plasmaShell(machine, 80, 32, true)];
  const threads = Array.from({ length: 9 }, (_, i) => {
    const m = new T.LineBasicMaterial({
      color: i % 3 ? 0x84edff : 0xffd5ef,
      transparent: true,
      opacity: 0.45,
      blending: T.AdditiveBlending,
      depthWrite: false,
    });
    const l = line(
      machine,
      seq(217, () => [0, 0, 0]),
      m,
    );
    l.frustumCulled = false;
    return l;
  });
  const lights = [
    new T.HemisphereLight(0x94b3de, 0x3a546f, 0.86),
    new T.DirectionalLight(0xffebd5, 1.45),
    new T.DirectionalLight(0x83cdff, 1.85),
    new T.DirectionalLight(0xb6d7f4, 0.78),
  ];
  lights[1].position.set(4, 6, 5);
  lights[2].position.set(-4, 3, -5);
  lights[3].position.set(-4, -1, 4);
  scene.add(...lights);
  const glow = new T.PointLight(0x7c76ff, 14, 5);
  glow.position.set(0, 0.26, 1.65);
  scene.add(glow);
  let yaw = -0.4,
    angle = 0.475,
    drag = null,
    lastW = 0,
    lastH = 0,
    last;
  function draw(input = last) {
    if (!input) return;
    last = input;
    const { paths: c, heat, q, phase, pfOpacity } = input;
    for (let i = 0; i < windingMaterials.length; i++) windingMaterials[i].opacity = pfOpacity[i];
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return;
    if (w != lastW || h != lastH) {
      lastW = w;
      lastH = h;
      renderer.setPixelRatio(Math.min(2.25, devicePixelRatio));
      renderer.setSize(w, h, false);
    }
    let width = Math.max(7.2, (5.75 * w) / h);
    camera.left = -width / 2;
    camera.right = width / 2;
    camera.top = (width * 0.5 * h) / w;
    camera.bottom = -camera.top;
    camera.position.set(0, 14 * Math.sin(angle), 14 * Math.cos(angle));
    camera.lookAt(0, 0.325, 0);
    camera.updateProjectionMatrix();
    machine.rotation.y = yaw;
    glow.intensity = heat * 5;
    plasma[0](c, 11, heat, phase);
    plasma[1](c, 3, heat, phase);
    for (let i = 0; i < threads.length; i++) {
      const l = threads[i];
      l.visible = !!c && heat > 0.002;
      if (!l.visible) continue;
      const attr = l.geometry.attributes.position;
      for (let j = 0; j < attr.count; j++) {
        const p = (TAU * j) / (attr.count - 1),
          t = 128 * ((i + 0.15) / threads.length + p / (TAU * Math.max(2, q)) + 0.0035 * phase);
        const k = Math.floor(t),
          a = 2 * (128 * 10 + (k % 128)),
          b = 2 * (128 * 10 + ((k + 1) % 128)),
          v = t - k;
        attr.setXYZ(j, ...vec(c[a] * (1 - v) + c[b] * v, c[a + 1] * (1 - v) + c[b + 1] * v, p));
      }
      attr.needsUpdate = true;
      l.material.opacity = 0.47 * heat;
    }
    renderer.render(scene, camera);
  }
  canvas.addEventListener("pointerdown", (e) => {
    drag = [e.clientX, e.clientY, yaw, angle];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!drag) return;
    yaw = drag[2] + (e.clientX - drag[0]) * 0.012;
    angle = Math.min(1.46, Math.max(-1.35, drag[3] + (e.clientY - drag[1]) * 0.009));
    draw();
  });
  canvas.addEventListener("lostpointercapture", () => {
    drag = null;
  });
  function reset() {
    yaw = -0.4;
    angle = 0.475;
    draw();
  }
  canvas.addEventListener("dblclick", reset);
  return {
    draw,
    reset,
    move: (y, a) => {
      yaw = y;
      angle = a;
      draw();
    },
  };
};
