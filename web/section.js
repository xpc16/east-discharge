(() => {
  "use strict";
  const {
    $,
    E,
    state: S,
    colors: C,
    fmt,
    signed,
    mono,
    sans,
    mix,
    clamp,
    setup,
    text,
    line,
    dot,
    box,
    coils: windings,
    forceScale,
    forceVectors,
  } = Sim;
  const canvas = $("#rz"),
    tip = $("#mapTip"),
    N = E.samples,
    L = E.levels.length;
  let hit = [],
    view = null,
    cache = null,
    token = "";
  const rgb = [
    [13, 46, 81],
    [24, 88, 145],
    [55, 80, 180],
    [82, 72, 193],
    [142, 72, 195],
    [198, 78, 172],
    [240, 94, 144],
    [255, 132, 130],
    [255, 168, 126],
    [255, 206, 152],
    [255, 231, 184],
    [255, 248, 223],
  ];
  function coords(r, z) {
    return [view.cx + (r - view.r) * view.s, view.cy - z * view.s];
  }
  function polygon(ps) {
    const p = new Path2D();
    ps.forEach((q, i) => (i ? p.lineTo(...coords(...q)) : p.moveTo(...coords(...q))));
    p.closePath();
    return p;
  }
  function drawFixed(c, w, h) {
    const { s, zoom, font } = view,
      rz = coords;
    const gradient = c.createRadialGradient(w * 0.5, h * 0.46, 12, w * 0.5, h * 0.45, 0.71 * Math.max(w, h));
    gradient.addColorStop(0, "#101f31");
    gradient.addColorStop(0.72, "#0a131f");
    gradient.addColorStop(1, "#09111b");
    c.fillStyle = gradient;
    c.fillRect(0, 0, w, h);
    c.lineWidth = 1;
    const left = clamp(font * 3.1 + 7, 34, 52),
      right = w - 14,
      bottom = h - 23,
      top = 16;
    c.save();
    c.beginPath();
    c.rect(left, top, right - left, bottom - top);
    c.clip();
    for (let i = 0; i <= 44; i++) {
      let x = rz(i * 0.1, 0)[0];
      if (x < left || x > right) continue;
      line(
        c,
        [
          [x, top],
          [x, bottom],
        ],
        i % 5 === 0 ? "#28384a99" : "#22324543",
        0.8,
      );
    }
    for (let i = -22; i <= 22; i++) {
      let y = rz(0, 0.1 * i)[1];
      if (y < top || y > bottom) continue;
      line(
        c,
        [
          [left, y],
          [right, y],
        ],
        i === 0 ? "#4561789c" : i % 5 === 0 ? "#26384caa" : "#22324543",
        0.8,
      );
    }
    c.restore();
    c.save();
    c.beginPath();
    c.rect(left, 0, right - left, bottom);
    c.clip();
    // Approximate TF coil envelope, outside the measured annular vessel.
    const shell = new Path2D();
    shell.moveTo(...rz(0.9, -1.11));
    shell.lineTo(...rz(0.9, 1.11));
    shell.bezierCurveTo(...rz(0.9, 1.83), ...rz(1.86, 1.85), ...rz(2.59, 1.28));
    shell.bezierCurveTo(...rz(3.31, 0.72), ...rz(3.31, -0.72), ...rz(2.59, -1.28));
    shell.bezierCurveTo(...rz(1.86, -1.85), ...rz(0.9, -1.83), ...rz(0.9, -1.11));
    c.strokeStyle = "#182b3f";
    c.lineWidth = 0.17 * s;
    c.stroke(shell);
    c.strokeStyle = "#3c506269";
    c.lineWidth = 0.132 * s;
    c.stroke(shell);
    c.strokeStyle = "#132235";
    c.lineWidth = 0.105 * s;
    c.stroke(shell);
    c.setLineDash([4, 5]);
    c.lineWidth = 1;
    c.strokeStyle = "#68809860";
    c.stroke(shell);
    c.setLineDash([]);
    const annulus = polygon(E.outer),
      inner = polygon(E.inner);
    annulus.addPath(inner);
    const metal = c.createLinearGradient(0, h * 0.05, 0, h);
    [
      [0, "#2a4156"],
      [0.33, "#415468"],
      [0.59, "#25384b"],
      [0.83, "#506076"],
      [1, "#213448"],
    ].forEach(([t, k]) => metal.addColorStop(t, k));
    c.fillStyle = metal;
    c.fill(annulus, "evenodd");
    c.lineWidth = 1;
    c.strokeStyle = "#6c849c";
    c.stroke(annulus);
    c.strokeStyle = "#7e96ac77";
    c.lineWidth = 0.65;
    for (let i = 0; i < E.outer.length; i++)
      line(c, [rz(...E.outer[i]), rz(...E.inner[i])], "#09131eaa", 0.8);
    c.fillStyle = "#0f1c2bc2";
    c.fill(inner);
    const wall = polygon(E.wall);
    c.lineJoin = "round";
    c.lineWidth = zoom ? 7 : 4;
    c.strokeStyle = "#25394b";
    c.stroke(wall);
    c.lineWidth = zoom ? 2 : 1.45;
    c.strokeStyle = "#8296a8";
    c.stroke(wall);
    // Highlight the target plates and high-field-side limiter.
    for (const [i, j] of [
      [6, 12],
      [17, 25],
      [33, 38],
      [41, 47],
    ]) {
      const path = E.wall.slice(i, j + 1).map((v) => rz(...v));
      line(c, path, "#bbb0a5", zoom ? 3.7 : 2.3);
    }
    line(c, [rz(1.361, -0.454), rz(1.361, 0.454)], "#92adc3", zoom ? 4 : 2.5);
    for (let z = -0.4; z <= 0.4; z += 0.1) line(c, [rz(1.335, z), rz(1.36, z)], "#657687", 1.4);
    for (const coil of E.coils.slice(14)) {
      let [x, y] = rz(coil.r, coil.z);
      box(c, x - s * 0.026, y - s * 0.051, s * 0.052, s * 0.102, 1, "#758ca1");
      if (w > 250) text(c, coil.name, x + s * 0.055, y, font - 2, "#8399ab", "left", mono);
    }
    c.restore();
    for (let i = -4; i <= 4; i++) {
      const y = rz(0, 0.5 * i)[1];
      if (y < 31 || y > bottom - 7) continue;
      text(c, fmt(i * 0.5, 1), left - 6, y, font - 1, "#698198", "right", mono);
      line(
        c,
        [
          [left, y],
          [left + 4, y],
        ],
        "#546678",
      );
    }
    for (let i = 1; i < 8; i++) {
      const x = rz(i * 0.5, 0)[0];
      if (x < left || x > right - 37) continue;
      text(c, fmt(i * 0.5, 1), x, h - 11, font - 1, "#698198", "center", mono);
      line(
        c,
        [
          [x, bottom - 4],
          [x, bottom],
        ],
        "#546678",
      );
    }
    text(c, "Z (m)", 10, 14, font - 1, "#7c94ab", "left", mono);
    text(c, "R (m)", w - 11, h - 11, font - 1, "#7c94ab", "right", mono);
  }
  function highlighted() {
    return S.hover >= 0 ? S.hover : S.rowHover >= 0 ? S.rowHover : S.tab === "coils" ? S.coil : -1;
  }
  function coils(c, f) {
    const { s, w, font, zoom } = view;
    if (zoom) return;
    const active = highlighted();
    for (const [i, coil] of windings.entries()) {
      const I = f.pf[i];
      const [x, y] = coords(coil.r, coil.z),
        a = coil.width * s,
        b = coil.height * s;
      const col = coil.color,
        sel = i === active;
      const linked = active >= 0 && active === coil.partner;
      c.save();
      if (sel || linked) {
        const d = sel ? 3 : 2;
        c.shadowBlur = sel ? 13 : 6;
        c.shadowColor = col;
        box(c, x - a / 2 - d, y - b / 2 - d, a + 2 * d, b + 2 * d, 3, col);
        c.shadowBlur = 0;
      }
      box(c, x - a / 2 - 1.5, y - b / 2 - 1.5, a + 3, b + 3, 2, "#081421");
      // Only the winding fill and turns follow |I|. Keep the frame and ID legible at zero.
      c.globalAlpha = f.pfOpacity[i];
      box(c, x - a / 2, y - b / 2, a, b, 1, col);
      for (let j = 1; j < Math.min(15, Math.ceil(b / 4)); j++) {
        let sy = y - b / 2 + (j * b) / Math.min(15, Math.ceil(b / 4));
        line(
          c,
          [
            [x - a / 2, sy],
            [x + a / 2, sy],
          ],
          "#0417238c",
          0.8,
        );
      }
      if (a > 17) {
        for (let j = 1; j < Math.ceil(a / 9); j++) {
          const sx = x - a / 2 + (j * a) / Math.ceil(a / 9);
          line(
            c,
            [
              [sx, y - b / 2],
              [sx, y + b / 2],
            ],
            "#11202a59",
            0.9,
          );
        }
      }
      c.globalAlpha = 1;
      c.strokeStyle = col;
      c.lineWidth = 0.95;
      c.strokeRect(x - a / 2, y - b / 2, a, b);
      const central = i < 6,
        big = i >= 6 && i < 10;
      const valueColor = sel ? col : "#dbe7f5";
      let tx = central ? x - a / 2 - 11 : x + a / 2 + 12,
        side = central ? "right" : "left";
      if (big) {
        tx = coords(1.44, 0)[0];
        // On a short section put the DF numbers to the left of their coils.
        // Keep space both between the two serial windings and next to PF11/12.
        const compact = s < 6.5 * font;
        const labelX = compact ? coords(0.88, 0)[0] - 4.35 * font : tx;
        const valueX = compact ? tx : tx + font * 4.75;
        const dz = Math.abs(coil.z - windings[coil.partner].z);
        const shift = Math.max(0, (1.27 * font - dz * s) / 2);
        const textY = y + (i < 8 ? 1 : -1) * Math.sign(coil.z) * shift;
        line(
          c,
          [
            [x + a / 2 + 3, y],
            [tx - 4, textY],
          ],
          col + (sel ? "ff" : "99"),
          sel ? 1.5 : 0.8,
        );
        text(c, coil.tag, labelX, textY, font - 0.4, coil.color, "left", mono, 650);
        text(c, coil.name, labelX + font * 1.7, textY, font, col, "left", mono, sel ? 760 : 580);
        text(c, signed(I, 2), valueX, textY, font, valueColor, "left", mono, 520);
        hit.push({
          i,
          x1: compact ? labelX - 3 : x - a / 2 - 5,
          x2: valueX + font * 3.75,
          y1: Math.min(textY - font * 0.58, y - b / 2),
          y2: Math.max(textY + font * 0.58, y + b / 2),
        });
      } else {
        const diff = central ? Math.min(font * 0.61, 0.121 * s) : font * 0.61;
        const hitHeight = central ? 0.25 * s : Math.max(14, b / 2 + 2);
        if (central)
          text(c, coil.tag, tx - font * 2.2, y - diff, font - 0.4, coil.color, side, mono, 650);
        text(c, coil.name, tx, y - diff, font, col, side, mono, sel ? 760 : 580);
        text(c, signed(I, 2), tx, y + diff, font + 0.2, valueColor, side, mono, 550);
        line(
          c,
          [
            [central ? tx + 3 : tx - 3, y],
            [central ? x - a / 2 - 2 : x + a / 2 + 2, y],
          ],
          col + (sel ? "ff" : "99"),
          sel ? 1.5 : 0.8,
        );
        hit.push({
          i,
          x1: central ? tx - font * 4.3 : x - a / 2 - 5,
          x2: central ? x + a / 2 + 5 : tx + font * 4.3,
          y1: y - hitHeight,
          y2: y + hitHeight,
        });
      }
      c.restore();
    }
    text(c, "填色  电流绝对值 / 本线圈峰值", w / 2, 14, font - 1, "#93abc2", "center", sans);
    text(c, "I / kA", w - 14, 15, font - 1, "#8ca2b9", "right", mono);
  }
  function fluxPath(paths, lev, weight = 0) {
    const p = new Path2D(),
      q = 2 * N * lev;
    for (let i = 0; i < N; i++) {
      const j = q + 2 * i,
        k = j + 2 * N;
      let r = paths[j],
        z = paths[j + 1];
      if (weight) {
        r = mix(r, paths[k], weight);
        z = mix(z, paths[k + 1], weight);
      }
      const [x, y] = coords(r, z);
      if (i === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    }
    p.closePath();
    return p;
  }
  function glow(c, x, y, r, rgba) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba + "ef");
    g.addColorStop(0.25, rgba + "70");
    g.addColorStop(1, rgba + "00");
    dot(c, x, y, r, g);
  }
  function callout(c, pt, word, side, col, offset = 0, dy = 0) {
    if (view.w < 250 && word !== "X 点") return;
    const { s, font, w } = view,
      [x, y] = coords(...pt),
      d = side === "right" ? 1 : -1;
    const end = clamp(x + d * (s * 0.45 + offset), font * word.length + 15, w - 15 - font * word.length);
    const ey = y + dy;
    line(
      c,
      [
        [x + d * 6, y],
        [x + d * 14, ey],
        [end, ey],
      ],
      col + "aa",
      0.85,
    );
    c.save();
    c.shadowColor = "#07121b";
    c.shadowBlur = 4;
    text(c, word, end + 4 * d, ey, font + 1, col, d > 0 ? "left" : "right", sans, 510);
    c.restore();
  }
  function transient(c, f) {
    const { s, font, zoom } = view;
    if (f.t < E.first) {
      c.save();
      c.clip(polygon(E.wall));
      for (const group of E.vac.contours) {
        for (const path of group.lines)
          line(
            c,
            path.map((v) => coords(...v)),
            group.level < 0.3 ? "#64efd598" : "#579ecb85",
            1,
          );
      }
      let [x, y] = coords(1.43, 0.36);
      c.fillStyle = "#63eed71a";
      c.fillRect(x, y, 0.69 * s, 0.72 * s);
      c.setLineDash([4, 4]);
      c.strokeStyle = "#69e4c8";
      c.strokeRect(x, y, 0.69 * s, 0.72 * s);
      c.restore();
      if (f.t <= 0.015) {
        const [u, v] = coords(1.78, 0);
        text(c, "击穿区", u, v - 8, font + 1, C.mint, "center", sans, 550);
        text(c, "< 0.21 mT", u, v + 10, font, C.white, "center", mono);
        return;
      }
    }
    if (f.dis) {
      const path = fluxPath(f.ghost, L - 1),
        u = clamp(f.ms / 9.7);
      c.save();
      c.clip(path);
      const [x, y] = coords(1.87, 0);
      c.fillStyle = "rgba(241,99,79," + 0.28 * (1 - u) + ")";
      c.fill(path);
      glow(c, x, y, 0.73 * s * (1 - u), f.ms < 0.35 ? "#fff4b7" : "#dd4f66");
      c.globalAlpha = 0.95 * Math.exp(-f.ms / 0.145);
      c.save();
      c.clip(path);
      c.beginPath();
      c.fillStyle = "#a53669";
      c.fill(path);
      glow(c, x, y, s * 0.48, "#ffd892");
      c.restore();
      c.restore();
      const power = clamp(1 - f.ms / 47);
      c.save();
      c.globalAlpha = power;
      for (let i = 0; i < 75; i++) {
        const angle = i * 2.39996;
        const r = 0.48 * s * (0.26 + ((i * 83) % 127) / 127) * (1 + 0.6 * u);
        const a = x + r * Math.cos(angle),
          b = y + 1.28 * r * Math.sin(angle);
        const alpha = (0.45 + 0.45 * Math.sin(i * 3 + f.ms * 0.16)) * power;
        c.globalAlpha = alpha;
        line(
          c,
          [
            [a, b],
            [a + Math.cos(angle) * s * 0.045, b + Math.sin(angle) * s * 0.07],
          ],
          i % 3 ? "#ff815d" : "#ffdf9d",
          1.2,
        );
      }
      c.restore();
      return;
    }
    if (f.ghost) {
      const factor = clamp(f.ip / 30);
      let [x, y] = coords(1.53, 0);
      c.save();
      c.globalAlpha = Math.sqrt(factor);
      glow(c, x, y, (0.16 + 0.14 * factor) * s, "#9163ff");
      glow(c, x, y, (0.015 + 0.14 * factor) * s, "#7cecff");
      c.restore();
    } else if (f.t >= E.off) {
      const [x, y] = coords(1.85, 0);
      text(c, "放电结束", x, y, font + 1, "#8499af", "center", sans, 540);
    }
  }
  // Put the tip at the physical endpoint. Small forces keep their true
  // length, with a proportionally smaller head rather than a minimum arrow.
  function arrow(c, a, b, color, selected) {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 0.05) return;
    const width = Math.min(length * 0.27, selected ? 3.65 : 2.65);
    const head = Math.min(length * 0.62, 4.2 * width);
    const flare = head * 0.53;
    c.save();
    c.translate(...a);
    c.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
    c.beginPath();
    c.moveTo(0, -width / 2);
    c.lineTo(length - head, -width / 2);
    c.lineTo(length - head, -flare);
    c.lineTo(length, 0);
    c.lineTo(length - head, flare);
    c.lineTo(length - head, width / 2);
    c.lineTo(0, width / 2);
    c.closePath();
    c.fillStyle = color;
    c.fill();
    c.restore();
  }
  function vectorLabels(c, vectors, active) {
    // Spread crowded labels without moving the actual tails. In particular
    // the two windings of each divertor circuit have very similar bearings.
    const { w, h, font } = view;
    const fs = clamp(font, 10, 15);
    const pitch = Math.min((h - 66) / 10, fs * 1.96);
    const margin = w < 380 ? 32 : Math.max(37, fs * 3.45);
    const full = coords(1.361, 0)[0] >= margin + fs * 7.5;
    const bw = fs * (full ? (w < 380 ? 7 : 7.45) : 3.5);
    const bh = Math.min(pitch - 2, fs * 1.62);
    text(c, full ? "|F| / kN" : "点选编号", w - 15, 14, fs - 1, "#99afc4", "right", mono);
    for (const side of [-1, 1]) {
      const items = vectors.filter((v) => (v.i < 10 ? -1 : 1) === side).sort((a, b) => a.a[1] - b.a[1]);
      const left = side < 0 ? margin : w - bw - 14;
      const edge = side < 0 ? left + bw : left;
      // Mean-centre each cluster of labels that would otherwise overlap.
      const rows = [];
      items.forEach((v, j) => {
        rows.push({ y: v.a[1] - pitch * j, n: 1 });
        while (rows.length > 1 && rows.at(-1).y < rows.at(-2).y) {
          const p = rows.pop(), q = rows.at(-1);
          q.y = (q.y * q.n + p.y * p.n) / (p.n + q.n);
          q.n += p.n;
        }
      });
      let j = 0;
      for (const row of rows) {
        const base = clamp(row.y, 33, h - 34 - (items.length - 1) * pitch);
        for (let k = 0; k < row.n; k++, j++) {
          const { a, i, magnitude } = items[j];
          const y = base + j * pitch, coil = windings[i];
          const sel = active === i, col = coil.color;
          line(c, [[edge, y], [edge - side * 6, y], a], col + (sel ? "ee" : "88"), sel ? 1.65 : 0.9);
          if (sel) box(c, left - 1, y - bh / 2 - 1, bw + 2, bh + 2, 5, col);
          box(c, left, y - bh / 2, bw, bh, 4, sel ? "#152637" : "#091522ed");
          text(c, coil.name, left + fs * 0.38, y, fs, col, "left", mono, sel ? 760 : 600);
          if (full) text(c, fmt(magnitude, 1), left + bw - fs * 0.38, y, fs, "#eef6ff", "right", mono);
          hit.push({ i, x1: left, x2: left + bw, y1: y - pitch / 2, y2: y + pitch / 2 });
        }
      }
    }
  }
  function forceLayer(c, f) {
    const active = highlighted();
    const vectors = forceVectors(f, view.gain).map((v) => ({ ...v, a: coords(...v.from), b: coords(...v.to) }));
    c.save();
    c.setLineDash([3, 4]);
    for (const { i, a } of vectors) {
      const coil = windings[i];
      if (!view.zoom) {
        line(c, [coords(coil.r, coil.z), a], coil.color + (i === active ? "f5" : "70"), i === active ? 1.5 : 0.95);
      }
      if (i === active) line(c, [a, coords(...f.axis)], coil.color + "d0", 1.1);
    }
    c.setLineDash([]);
    if (view.zoom) vectorLabels(c, vectors, active);
    // Longer arrows first so that a small neighbouring winding stays visible.
    vectors.sort((a, b) => (a.i === active) - (b.i === active) || b.magnitude - a.magnitude);
    for (const { i, a, b } of vectors) {
      const col = windings[i].color, sel = i === active;
      if (sel) dot(c, ...a, 4.75, col + "66");
      arrow(c, a, b, col, sel);
      dot(c, ...a, sel ? 2.25 : 1.45, col);
      hit.push({ i, a, b });
    }
    c.restore();
  }
  function equilibrium(c, f) {
    const { s, zoom, font } = view,
      p = f.paths;
    const lc = fluxPath(p, L - 1);
    c.save();
    c.lineJoin = "round";
    c.lineCap = "round";
    c.shadowBlur = 25;
    c.shadowColor = "rgba(40,166,255,.62)";
    c.fillStyle = "#092a4b";
    c.fill(lc);
    c.shadowBlur = 0;
    const steps = zoom ? 5 : 3;
    for (let l = L - 1; l >= 0; l--) {
      for (let k = l < L - 1 ? steps - 1 : 0; k >= 0; k--) {
        const u = k / steps,
          idx = L - 1 - l - u,
          ii = Math.floor(idx),
          w = idx - ii;
        const color = rgb[ii].map((v, d) =>
          Math.round(mix(v, rgb[Math.min(ii + 1, L - 1)][d], w) * (0.59 + 0.41 * f.heat)),
        );
        c.fillStyle = "rgb(" + color.join(",") + ")";
        c.fill(fluxPath(p, l, u));
      }
    }
    const [ox, oy] = coords(...f.axis);
    c.save();
    c.clip(lc);
    c.globalCompositeOperation = "screen";
    c.globalAlpha = f.heat * 0.55;
    glow(c, ox, oy, s * 0.67, "#f45456");
    c.restore();
    for (let j = 0; j < L; j++) {
      const path = j === L - 1 ? lc : fluxPath(p, j);
      if (S.force && j === L - 1) {
        // Subdue the bright pressure field behind the vectors, leaving the LCFS intact.
        c.fillStyle = "#12193959";
        c.fill(lc);
      }
      c.strokeStyle = j === L - 1 ? "#72fff0" : j > 7 ? "#9beaffba" : "#fff7ee98";
      c.lineWidth = j === L - 1 ? (zoom ? 2.5 : 1.85) : zoom ? 1.25 : 0.82;
      c.stroke(path);
      if (j === L - 1) {
        c.shadowBlur = 7;
        c.shadowColor = "#49ecfe";
        c.stroke(path);
        c.shadowBlur = 0;
      }
    }
    // Small tracers mark successive flux surfaces. Their speed is illustrative.
    if (!S.force) {
      for (let l = 2; l < L - 1; l += 2) {
        const idx = (((S.phase || 0) * 0.058 + l * 0.286) % 1) * N;
        const point = (j) => {
          const k = Math.floor(j) % N,
            v = j - Math.floor(j),
            a = 2 * (l * N + k),
            b = 2 * (l * N + ((k + 1) % N));
          return coords(mix(p[a], p[b], v), mix(p[a + 1], p[b + 1], v));
        };
        c.save();
        c.shadowBlur = 4;
        c.shadowColor = "#fff";
        line(c, [point(idx), point(idx + 0.72), point(idx + 1.5)], "#fffefaed", zoom ? 2.4 : 1.7);
        c.restore();
      }
    }
    for (const leg of f.legs) {
      const pts = leg.map((v) => coords(...v));
      c.shadowBlur = 6;
      c.shadowColor = "#6fffe4";
      line(c, pts, "#6efdea", 2);
      c.shadowBlur = 0;
      const [x, y] = pts.at(-1);
      glow(c, x, y, 11, "#ffa85b");
      dot(c, x, y, 2.45, "#ffd595");
    }
    if (!f.xp.length) {
      const [x, y] = coords(1.361, 0);
      glow(c, x, y, 11, "#ffaf58");
      dot(c, x, y, 2.6, C.amber);
      if (!S.force) callout(c, [1.361, 0], "限制器", "left", C.amber, -0.265 * s, 23);
    }
    for (const pt of f.xp) {
      const [x, y] = coords(...pt),
        a = zoom ? 6 : 4.7;
      for (const sig of [-1, 1]) {
        const pts = [
          [x - a, y - sig * a],
          [x + a, y + sig * a],
        ];
        line(c, pts, "#282042", 4.2);
        line(c, pts, "#ffdd87", 2.25);
      }
      if (!S.force) callout(c, pt, "X 点", "right", "#ffdd8d", 0.15 * s, pt[1] > 0 ? -5 : 5);
    }
    if (f.xp.length && zoom && !S.force) {
      const pt = f.legs[1].at(-1);
      callout(c, pt, "打击点", "right", "#ffc085", 0.12 * s, pt[1] > 0 ? 8 : -8);
    }
    if (S.force) forceLayer(c, f);
    else if (zoom) callout(c, f.axis, "磁轴", "right", "#e7f6ff", 0.12 * s, -17);
    dot(c, ox, oy, 4.4, "#142742");
    dot(c, ox, oy, 3, "#fcffff");
    dot(c, ox, oy, 1.2, "#263f62");
    if (S.reference && S.config === "lsn" && f.t >= 0.529 && f.t <= 11.292) {
      const r = E.ref.reduce((a, b) => (Math.abs(a.t - f.t) < Math.abs(b.t - f.t) ? a : b));
      for (const pt of r.rz) {
        const [x, y] = coords(...pt);
        box(c, x - 4, y - 4, 8, 8, 1, "#fff");
        box(c, x - 2.6, y - 2.6, 5.2, 5.2, 1, "#e53687");
      }
      text(c, "#156715  ·  " + fmt(r.t, 3) + " s", view.w / 2, view.h - 33, font, "#ffc1de", "center", mono);
    }
    c.restore();
  }
  function draw(f, element = canvas) {
    const target = setup(element);
    if (!target) return;
    const { w, h, c } = target,
      zoom = S.zoom;
    const font = clamp(Math.min(h / 50, w / 44), 10, 16);
    const s = zoom
      ? Math.min((h - 46) / 2.53, (w - 56) / 1.99)
      : Math.min((h - 40) / 4.22, (w - 2 * (40 + font * 4.3)) / 2.9);
    const gain = S.force ? Sim.forceGain(f, zoom) : 1;
    view = { s, w, h, cx: w / 2 + 5, cy: h / 2 - 3, r: zoom ? 1.85 : 1.916, font, zoom, gain };
    const key = [element.width, element.height, zoom, devicePixelRatio].join("_");
    if (!cache || token !== key) {
      cache = document.createElement("canvas");
      cache.width = element.width;
      cache.height = element.height;
      const cc = cache.getContext("2d");
      cc.setTransform(element.width / w, 0, 0, element.height / h, 0, 0);
      drawFixed(cc, w, h);
      token = key;
    }
    c.drawImage(cache, 0, 0, w, h);
    hit = [];
    if (f.gs) equilibrium(c, f);
    else transient(c, f);
    coils(c, f);
    if (element !== canvas) return;
    const legend = $("#legend");
    const tick = [2, 5, 10, 20, 50, 100].find((kn) => kn * gain >= 67);
    const items = f.gs
      ? S.force
        ? '<span class="cs">CS 中央螺管</span><span class="df">DF 偏滤器场</span>' +
          '<span class="outer">外侧 PF</span><span><i class="ruler" style="width:' +
          (tick * s * forceScale * gain).toFixed(2) + 'px"></i>' + tick + ' kN</span>'
        : '<span><i class="line"></i>最外闭合磁面</span><span><i class="axis"></i>磁轴</span><span><i class="dot gold"></i>' +
          (f.xp.length ? "打击点" : "接触点") +
          '</span><span>低<i class="bar"></i>高压</span>'
      : f.t < E.first
        ? "初始极向杂散场等值线 · 环向场保持 2.425 T"
        : f.dis
          ? "破裂瞬态示意 · 已停止平衡求解"
          : "退约束阶段 · 无平衡磁面";
    if (legend.dataset.content !== items) {
      legend.classList.toggle("vectors", S.force && f.gs);
      legend.innerHTML = items;
      legend.dataset.content = items;
    }
  }
  function locate(e) {
    let b = canvas.getBoundingClientRect(),
      x = e.clientX - b.left,
      y = e.clientY - b.top;
    let k = hit.find((v) => !v.a && x >= v.x1 && x <= v.x2 && y >= v.y1 && y <= v.y2)?.i ?? -1;
    if (k < 0) {
      let best = e.pointerType === "touch" ? 12 : 6;
      for (const { a, b, i } of hit) {
        if (!a) continue;
        const dx = b[0] - a[0], dy = b[1] - a[1];
        const u = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1));
        const dist = Math.hypot(x - a[0] - dx * u, y - a[1] - dy * u);
        if (dist < best) { best = dist; k = i; }
      }
    }
    return { x, y, k };
  }
  function leave() {
    tip.hidden = true;
    canvas.style.cursor = "";
    if (S.hover >= 0) {
      S.hover = -1;
      Sim.repaint();
    }
  }
  canvas.addEventListener("pointerleave", leave);
  canvas.addEventListener("pointermove", (e) => {
    const { x, y, k } = locate(e),
      f = S.frame;
    if (!view || !f || S.playing) {
      leave();
      return;
    }
    if (k !== S.hover) {
      S.hover = k;
      Sim.repaint();
    }
    if (k >= 0) {
      canvas.style.cursor = "pointer";
      const a = windings[k];
      tip.innerHTML =
        '<b style="color:' + a.color + '">' +
        a.name + " · " + a.tag +
        "　" +
        signed(f.pf[k], 3) +
        " kA</b><span>峰值 " + fmt(f.pfPeaks[k], 3) + " kA · 填色 " +
        fmt(100 * f.pfOpacity[k], 1) + "%</span><span>" + a.role + "</span><span>" +
        a.turns +
        " 匝 · R " +
        fmt(a.r, 3) +
        " / Z " +
        fmt(a.z, 3) +
        " m</span>" +
        (f.gs
          ? "<span>对等离子体　|F| " + fmt(Math.hypot(...f.bycoil[k]), 2) + " kN</span><span>F<sub>R</sub> " +
            signed(f.bycoil[k][0]) +
            " / F<sub>Z</sub> " +
            signed(f.bycoil[k][1]) +
            " kN</span>"
          : "") +
        "点击查看电流曲线";
    } else if (f.gs) {
      const r = (x - view.cx) / view.s + view.r,
        z = (view.cy - y) / view.s;
      if (r < 1.31 || r > 2.39 || Math.abs(z) > 1.18) {
        leave();
        return;
      }
      let idx = -1;
      const ctx = canvas.getContext("2d");
      for (let l = 0; l < L; l++) {
        if (
          ctx.isPointInPath(fluxPath(f.paths, l), (x * canvas.width) / view.w, (y * canvas.height) / view.h)
        ) {
          idx = l;
          break;
        }
      }
      if (idx === -1) {
        leave();
        return;
      }
      canvas.style.cursor = "crosshair";
      const lower = idx === 0 ? 0 : E.levels[idx - 1],
        upper = E.levels[idx];
      tip.innerHTML =
        "<b>R " +
        fmt(r, 3) +
        "　Z " +
        signed(z, 3) +
        " m</b><span>ψₙ　" +
        fmt(lower, 3) +
        " – " +
        fmt(upper, 3) +
        "</span><span>压强　" +
        fmt(f.p0 * (1 - upper) ** (1 + f.alpha), 1) +
        " – " +
        fmt(f.p0 * (1 - lower) ** (1 + f.alpha), 1) +
        " kPa</span>";
    } else {
      leave();
      return;
    }
    tip.hidden = false;
    tip.style.left = clamp(x + 14, 4, view.w - tip.offsetWidth - 5) + "px";
    tip.style.top = clamp(y + 12, 5, view.h - tip.offsetHeight - 7) + "px";
  });
  canvas.addEventListener("click", (e) => {
    const { k } = locate(e);
    if (k >= 0) {
      S.coil = k;
      Sim.tab("coils");
      leave();
    }
  });
  canvas.addEventListener("dblclick", () => $("#zoom").click());
  Sim.drawSection = draw;
  Sim.clearMap = leave;
  Sim.drawAlternative = (f, out) => {
    const saved = [hit, view, cache, token];
    draw(f, out);
    [hit, view, cache, token] = saved;
  };
})();
