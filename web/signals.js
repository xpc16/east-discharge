(() => {
  "use strict";
  const {
    $,
    $$,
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
    stream,
    near,
  } = Sim;
  const measures = [
    ["ip", "等离子体电流", "Iₚ", "kA", 500, 1, C.mint],
    ["nl", "线平均电子密度", "n̄ₑ", "10¹⁹ m⁻³", 5, 2, C.blue],
    ["te", "中心电子温度", "Tₑ₀", "keV", 4, 2, "#ff829d"],
    ["w", "热储能", "Wₜₕ", "kJ", 220, 1, "#c199ff"],
    ["aux", "辅助加热", "Pₐᵤₓ", "MW", 5, 2, C.amber],
  ];
  function canvasChart(canvas, f, isCoil = false) {
    const view = setup(canvas);
    if (!view) return;
    const { w, h, c } = view;
    let arr = stream(),
      dur = S.max;
    const cols = isCoil
      ? [["pf", items[S.coil].name + " 电流", "", "kA", 12, 2, items[S.coil].color]]
      : measures;
    const startZoom = f.dis && f.t < 7.522;
    const from = startZoom ? 7.499 : 0,
      to = startZoom ? 7.512 : dur;
    const X = (t) => 2 + ((w - 5) * (t - from)) / (to - from);
    const fs = clamp(Math.min(w / 25, h / (isCoil ? 5 : 31)), 11, 16);
    const step = (h - (isCoil ? 3 : 20)) / cols.length;
    // Let labels use less vertical space on short screens, preserving the
    // signal excursion even when the chart has only 38 px per channel.
    const space = clamp((step - 40) / 36);
    const header = isCoil && h < 75 ? 24 : mix(20, fs * 2.4 + 3, space);
    const labelY = isCoil && h < 75 ? 10 : mix(10, fs * 1.32, space);
    const marker = mix(0.77, 1, space);
    const tX = clamp(X(f.t), 2, w - 3);
    canvas.bounds = { from, to, w };
    c.lineJoin = "round";
    c.lineCap = "round";
    for (let i = 0; i < cols.length; i++) {
      const [key, lab, sym, unit, limit, precision, col] = cols[i];
      const current = isCoil ? f.pf[S.coil] : f[key],
        val = fmt(current, precision);
      const top = i * step;
      const y0 = top + header;
      const y1 = top + step - (isCoil ? 2 : mix(4, 8, space)),
        min = isCoil ? -limit : 0;
      const Y = (v) => y1 - (y1 - y0) * clamp((v - min) / (limit - min));
      const my = top + labelY;
      if (y1 <= y0 + 1 && isCoil) continue;
      text(c, lab, 1, my, fs, isCoil ? col : "#c9d7e5", "left", sans, 500);
      const area = c.measureText(lab).width;
      text(c, sym, area + 7, my, fs - 0.15, C.gray, "left", sans, 460);
      const fsUnit = fs - 0.85;
      text(c, unit, w - 1, my + 0.5, fsUnit, C.gray, "right");
      const digitX = w - c.measureText(unit).width - 7;
      text(c, val, digitX, my, fs * 1.29, col, "right", mono, 560);
      if (!isCoil && i > 0)
        line(
          c,
          [
            [0, top],
            [w, top],
          ],
          "#203041a6",
          0.85,
        );
      const grid = startZoom
        ? [7.5, 7.502, 7.504, 7.506, 7.508, 7.51]
        : S.end === "normal"
          ? [0, 2, 4, 6, 8, 10, 12]
          : [0, 1, 2, 3, 4, 5, 6, 7];
      for (const t of grid) {
        line(
          c,
          [
            [X(t), y0],
            [X(t), y1],
          ],
          "#2e405450",
          0.9,
        );
        if (i === cols.length - 1 && !isCoil)
          text(
            c,
            (startZoom ? Math.round((t - 7.5) * 1000) : t) + "",
            X(t),
            h - 10,
            fs - 1.3,
            "#8498ad",
            t === 0 ? "left" : t === grid.at(-1) ? "right" : "center",
            mono,
          );
      }
      if (i === cols.length - 1 && !isCoil)
        text(c, startZoom ? "ms" : "s", w - 1, h - 10, fs - 1.3, C.gray, "right", mono);
      if (isCoil)
        line(
          c,
          [
            [1, Y(0)],
            [w - 1, Y(0)],
          ],
          "#536980",
          0.8,
        );
      else
        line(
          c,
          [
            [1, y1],
            [w - 1, y1],
          ],
          "#28394e",
          0.8,
        );
      c.save();
      c.beginPath();
      c.rect(0, y0 - 2, w, y1 - y0 + 5);
      c.clip();
      c.beginPath();
      let first = true;
      for (let j = Math.max(0, near(arr, from) - 1); j < arr.length; j++) {
        const d = arr[j],
          v = isCoil ? d.pf[S.coil] : d[key];
        if (first) c.moveTo(X(d.t), Y(v));
        else c.lineTo(X(d.t), Y(v));
        first = false;
        if (d.t > to) break;
      }
      c.strokeStyle = col;
      c.lineWidth = isCoil ? 1.55 : 1.8;
      c.stroke();
      const fill = c.createLinearGradient(0, y0, 0, y1);
      fill.addColorStop(0, col + "3d");
      fill.addColorStop(1, col + "04");
      c.lineTo(w, Y(0));
      c.lineTo(0, Y(0));
      c.closePath();
      c.fillStyle = fill;
      c.fill();
      c.setLineDash([2.4, 2.8]);
      line(
        c,
        [
          [tX, y0],
          [tX, y1],
        ],
        "#d1e6ffb3",
        1,
      );
      c.setLineDash([]);
      dot(c, tX, Y(current), 4.6 * marker, "#0c1625");
      dot(c, tX, Y(current), 3.25 * marker, col);
      dot(c, tX, Y(current), 1.35 * marker, "#fff");
      c.restore();
    }
  }
  for (const id of ["#traces", "#coilHistory"]) {
    const canvas = $(id);
    let dragging = false,
      bounds;
    const move = (e) => {
      const u = clamp((e.clientX - canvas.getBoundingClientRect().left - 2) / (bounds.w - 5));
      Sim.seek(mix(bounds.from, bounds.to, u));
    };
    canvas.addEventListener("pointerdown", (e) => {
      if (!canvas.bounds) return;
      bounds = canvas.bounds;
      dragging = true;
      canvas.setPointerCapture(e.pointerId);
      move(e);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (dragging) move(e);
    });
    canvas.addEventListener("lostpointercapture", () => (dragging = false));
  }
  const metrics = [
    ["q95", "安全因子 q₉₅", 2],
    ["k", "拉长比 κ", 2],
    ["delta", "三角度 δ", 2],
    ["bp", "极向 βₚ", 2],
    ["betaN", "归一化 βₙ", 2],
    ["ti", "离子温度 Tᵢ₀", 2, "keV"],
  ];
  $("#metrics").innerHTML = metrics
    .map(([k, lab]) => "<div><span>" + lab + '</span><strong data-k="' + k + '"></strong></div>')
    .join("");
  const statEls = $$("#metrics strong");
  function waves(f) {
    canvasChart($("#traces"), f);
    metrics.forEach(([k, lab, d, units], i) => {
      const v = f.gs || k === "ti" ? fmt(f[k], d) : "—";
      const txt = v + (units && v !== "—" ? "<small>" + units + "</small>" : "");
      if (statEls[i].dataset.v !== txt) {
        statEls[i].innerHTML = txt;
        statEls[i].dataset.v = txt;
      }
    });
  }
  const items = Sim.coils;
  $("#coilRows").innerHTML =
    '<div class="row"><span>线圈</span><span>I / kA</span><span>F<sub>R</sub> / kN</span><span>F<sub>Z</sub> / kN</span></div>' +
    items
      .map(
        (it, i) =>
          '<button data-coil="' +
          i +
          '" class="' + it.group + '" style="--coil:' + it.color + '" title="' + it.name + " · " + it.role + '"><span>' +
          it.name + '<small>' + it.tag + "</small>" +
          "</span><span></span><span></span><span></span></button>",
      )
      .join("");
  const buttons = $$("#coilRows button");
  buttons.forEach((b, i) => {
    b.addEventListener("click", () => {
      S.coil = i;
      Sim.repaint();
    });
    b.addEventListener("pointerenter", (e) => {
      if (e.pointerType === "touch") return;
      S.rowHover = i;
      Sim.drawSection(S.frame);
    });
    b.addEventListener("pointerleave", () => {
      S.rowHover = -1;
      Sim.drawSection(S.frame);
    });
  });
  function coils(f) {
    for (let i = 0; i < 14; i++) {
      const b = buttons[i],
        v = f.pf[i],
        cells = b.children;
      b.classList.toggle("selected", S.coil === i);
      b.classList.toggle("pointed", S.hover === i);
      b.setAttribute("aria-pressed", S.coil === i);
      cells[1].textContent = signed(v, 2);
      for (let j = 0; j < 2; j++) cells[2 + j].textContent = f.gs ? signed(f.bycoil[i][j], 1) : "—";
    }
    canvasChart($("#coilHistory"), f, true);
    const k = S.coil, a = items[k];
    $("#coilCopy").innerHTML =
      '<b style="color:' + a.color + '">' +
      a.name + " " + a.tag + "</b><b>" +
      "　" +
      a.turns +
      " 匝</b>　" +
      a.role +
      (f.gs
        ? "<br>对等离子体　<b>|F| " + fmt(Math.hypot(...f.bycoil[k]), 2) + " kN</b>　+R →　+Z ↑"
        : "<br>当前阶段不计算准静态平衡力。");
  }
  function profiles(f) {
    const plot = setup($("#radial"));
    if (!plot) return;
    const { w, h, c } = plot;
    if (!f.gs) {
      text(c, "此刻没有平衡剖面", w / 2, h / 2, 15, C.gray, "center");
      $("#profileCopy").textContent = "仅在闭合磁面存在的准静态阶段计算温度、密度和电流密度分布。";
      return;
    }
    const colH = (h - 24) / 4;
    const fs = clamp(Math.min(w / 25, colH / 5.4), 11, 17);
    const space = clamp((colH - 52) / 36);
    const pressure = (r) => Math.max(0, 1 - r * r) ** (1 + f.alpha);
    const density = (r) => 0.2 + 0.8 * Math.max(0, 1 - r * r) ** 0.43;
    const major = (r) => {
      const k = E.levels.findIndex((x) => x >= r * r),
        j = k > 0 ? k - 1 : -1;
      const [a, b] = [j < 0 ? 0 : E.levels[j], E.levels[k]];
      return mix(
        j < 0 ? f.axis[0] : f.paths[j * E.samples * 2],
        f.paths[k * E.samples * 2],
        (r * r - a) / (b - a),
      );
    };
    const jt = (r) => {
      const R = major(r);
      return (f.jcoef[0] * R + f.jcoef[1] / R) * Math.max(0, 1 - r * r) ** f.alpha;
    };
    const profiles = [
      [
        "电子 / 离子温度",
        "keV",
        (r) => (f.te * pressure(r)) / density(r),
        (r) => (f.ti * pressure(r)) / density(r),
        "#ff829d",
      ],
      ["电子密度", "10¹⁹ m⁻³", (r) => f.n0 * density(r), null, C.blue],
      ["热压强", "kPa", (r) => f.p0 * pressure(r), null, "#c199ff"],
      ["环向电流密度", "MA/m²", jt, null, C.mint],
    ];
    profiles.forEach(([lab, unit, func, other, col], i) => {
      const top = i * colH,
        labelY = top + fs * mix(1, 1.35, space),
        gt = top + fs * mix(2, 2.6, space),
        gb = top + colH - mix(5, 12, space);
      const vals = Array.from({ length: 129 }, (_, j) => func(j / 128)),
        peak = Math.max(...vals) * 1.04;
      text(c, lab, 0, labelY, fs, "#cad9e8", "left", sans, 540);
      text(c, unit, w, labelY, fs - 1, C.gray, "right");
      text(
        c,
        fmt(func(0)) + (other ? " / " + fmt(other(0)) : ""),
        w - 6 - c.measureText(unit).width,
        labelY,
        fs * 1.21,
        col,
        "right",
        mono,
        550,
      );
      const x = (u) => 2 + (w - 6) * u,
        y = (v) => gb - ((gb - gt) * v) / peak;
      for (let j = 0; j <= 4; j++) {
        const xx = x(j / 4);
        line(
          c,
          [
            [xx, gt],
            [xx, gb],
          ],
          "#26394d",
          0.85,
        );
        if (i === 3)
          text(
            c,
            ["0", ".25", ".5", ".75", "1"][j],
            xx,
            gb + 15,
            fs - 1.5,
            C.gray,
            j === 0 ? "left" : j === 4 ? "right" : "center",
            mono,
          );
      }
      line(
        c,
        [
          [2, gb],
          [w - 3, gb],
        ],
        "#33455b",
        0.8,
      );
      const ps = vals.map((v, j) => [x(j / 128), y(v)]);
      line(c, ps, col, 2);
      c.lineTo(x(1), gb);
      c.lineTo(x(0), gb);
      c.fillStyle = col + "15";
      c.fill();
      if (other) {
        c.setLineDash([4, 3]);
        line(
          c,
          vals.map((_, j) => [x(j / 128), y(other(j / 128))]),
          C.amber,
          1.55,
        );
        c.setLineDash([]);
      }
    });
    $("#profileCopy").innerHTML =
      "<b>磁轴 0 → 边界 1　ρ = √ψₙ</b><br>数值为轴上值，虚线为离子温度。电流密度沿磁轴外侧的水平射线取样。";
  }
  Sim.drawSignals = (f) => ({ waves, coils, profiles })[S.tab](f);
})();
