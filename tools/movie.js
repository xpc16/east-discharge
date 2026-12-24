// Deterministic film layout. Read the same web data and rendering functions.
(() => {
  const {
    $,
    state: S,
    E,
    labels,
    colors: C,
    mono,
    sans,
    clamp,
    mix,
    fmt,
    signed,
    text,
    line,
    dot,
    box,
    stage,
    sample,
    prepare,
    copy,
  } = Sim;
  const W = 1920,
    H = 1080;
  const output = document.createElement("canvas");
  output.width = W;
  output.height = H;
  const c = output.getContext("2d", { alpha: false });
  const torus = $("#torus"),
    map = $("#rz"),
    plots = $("#traces"),
    logo = $(".brand img");
  const size = (el, w, h) => {
    el.style.width = w + "px";
    el.style.height = h + "px";
  };
  const words = (str, x, y, font, col = C.white, weight = 500, align = "left", face = sans) =>
    text(c, str, x, y, font, col, align, face, weight);
  function wrap(str, x, y, mw, fs, dy, col = C.gray) {
    let row = "";
    c.font = "450 " + fs + "px " + sans;
    for (let s of str) {
      if (row.length && c.measureText(row + s).width > mw && !"。；，、。）。".includes(s)) {
        words(row, x, y, fs, col, 450);
        row = s;
        y += dy;
      } else row += s;
    }
    if (row) words(row, x, y, fs, col, 450);
  }
  const panel = (x, y, w, h, r = 21, color = "#0e1926", stroke = "#22354a") => {
    box(c, x, y, w, h, r, color);
    c.strokeStyle = stroke;
    c.lineWidth = 1.3;
    c.stroke();
  };
  const bg = () => {
    c.fillStyle = "#070e17";
    c.fillRect(0, 0, W, H);
  };
  function label(str, x, y, col = C.mint) {
    c.font = "550 22px " + sans;
    const w = c.measureText(str).width + 34;
    panel(x, y - 21, w, 42, 9, col + "14", col + "55");
    words(str, x + 17, y, 22, col, 550);
    return x + w;
  }
  function watermark() {
    words("轴对称模拟   /   参考 EAST #156715   /   非实测回放", W - 58, 1034, 20, "#7d93ac", 420, "right");
  }
  function brand(section, tag) {
    c.drawImage(logo, 54, 29, 58, 58);
    c.save();
    c.translate(121, 61);
    c.transform(1, 0, -0.16, 1, 0, 0);
    words("EAST", 0, 0, 41, C.white, 950, "left", "Arial");
    c.restore();
    line(
      c,
      [
        [248, 40],
        [248, 79],
      ],
      "#30465d",
      2,
    );
    words(section, 275, 60, 30, C.white, 550);
    if (tag) words(tag, W - 56, 60, 22, C.gray, 500, "right", mono);
  }
  function setTime(t, conf = "lsn", end = "normal", force = false, zoom = false) {
    Object.assign(S, {
      t,
      config: conf,
      end,
      force,
      zoom,
      playing: false,
      poster: false,
      reference: false,
      tab: "waves",
      capture: true,
    });
    prepare();
    return (S.frame = sample(t));
  }
  function drawSection(f, x, y, w, h, z = false) {
    S.zoom = z;
    size(map, w, h);
    Sim.drawSection(f);
    c.drawImage(map, x, y, w, h);
  }
  function drawMachine(f, x, y, w, h, yaw, angle) {
    size(torus, w, h);
    Sim.torus.move(yaw, angle);
    let paths = f.paths,
      heat = f.heat;
    if (!paths && f.ghost) {
      paths = f.ghost;
      if (f.dis) heat = 0.8 * Math.exp(-f.ms / 0.48) + 0.22 * clamp(1 - f.ms / 9.7);
      else {
        const q = Math.sqrt(f.ip / 30);
        paths = paths.map((v, i) => (i % 2 ? v * q : mix(1.53, v, q)));
        heat = 0.55 * q;
      }
    }
    Sim.torus.draw({ paths, heat, q: f.q95 || 5.6, phase: S.phase * 1.25, pfOpacity: f.pfOpacity });
    c.drawImage(torus, x, y, w, h);
  }
  function title(v) {
    const f = setTime(5.109);
    const grad = c.createRadialGradient(1420, 460, 80, 1370, 520, 820);
    grad.addColorStop(0, "#163858");
    grad.addColorStop(1, "#070e17");
    c.fillStyle = grad;
    c.fillRect(0, 0, W, H);
    for (let i = 0; i < 9; i++) {
      c.beginPath();
      c.ellipse(1340, 576, 505 + 26 * i, 214 + 13 * i, -0.31, 0, Math.PI * 2);
      c.strokeStyle = "#81acde15";
      c.lineWidth = 1.4;
      c.stroke();
    }
    c.drawImage(logo, 83, 100, 78, 78);
    words("EAST", 180, 143, 51, C.white, 950, "left", "Arial");
    words("全超导托卡马克", 356, 143, 30, C.gray);
    drawMachine(f, 806, 93, 1060, 896, -0.76 + 0.39 * v, 0.43 + 0.08 * Math.sin(v * Math.PI));
    line(
      c,
      [
        [92, 334],
        [190, 334],
      ],
      C.mint,
      5,
    );
    words("托卡马克的", 81, 437, 100, "#f0f8ff", 650);
    words("一次放电", 81, 570, 112, C.mint, 650);
    words("从极向零场击穿到降流与破裂", 90, 705, 37, "#bbcee0");
    words("四种位形   /   磁面演化   /   线圈与力", 92, 782, 28, "#89a5c0", 440);
    words("R₀  1.85 m      Bₜ  2.425 T      Iₚ  ≈ 450 kA", 91, 939, 26, "#d5e8fa", 530, "left", mono);
    watermark();
  }
  function metrics(x, y, w, list) {
    list.forEach(([lab, val], i) => {
      const top = y + i * 49;
      line(
        c,
        [
          [x, top],
          [x + w, top],
        ],
        "#22364a",
        1,
      );
      let dx = x;
      for (const part of lab.split(/(PF\d+)/)) {
        const winding = Sim.coils.find((coil) => coil.name === part);
        words(part, dx, top + 25, 20, winding?.color ?? C.gray, 450);
        dx += c.measureText(part).width;
      }
      words(val, x + w, top + 25, 21, C.white, 530, "right", mono);
    });
  }
  const div = document.createElement("div");
  function dashboard(f, z, force, cut, coil = null) {
    const a = stage(f.t),
      story = copy(f),
      color = f.dis ? C.red : C.mint;
    if (coil !== null) {
      S.coil = coil;
      story.body =
        coil === 8
          ? "上偏滤器场线圈 PF9 与 PF7 串联，电流相同，匝数和位置不同。青色粗箭头表示 PF9 的作用，指向外上方。"
          : "外侧线圈 PF11 的电流与等离子体电流反向。金色粗箭头表示 PF11 的作用，指向内下方。";
    } else if (force && a.i === 6) {
      story.body =
        "箭头从磁轴与各线圈中心连线穿出磁面的位置起画。方向和长度来自各线圈对整个等离子体的力，箭头旁标出幅值。";
    } else if (cut && !f.dis) {
      story.title = "回到平顶";
      story.body =
        "对比另一种终止方式。将时间移回相同的下单零平顶，在 7.500 s 触发破裂，观察热能与电流先后衰减。";
    }
    brand(cut ? "破裂分支" : "放电演化", cut ? "DISRUPTION    /    02" : "NORMAL DISCHARGE    /    01");
    panel(48, 113, 450, 865);
    panel(520, 113, 816, 865);
    panel(1358, 113, 514, 865);
    const left = 79;
    words("环向剖视", left, 157, 23, C.white, 520);
    words("Bₜ  2.425 T", 467, 157, 21, C.gray, 450, "right", mono);
    drawMachine(
      f,
      61,
      189,
      426,
      334,
      -0.32 + Math.sin(S.phase * 0.107) * 0.31,
      0.41 + 0.063 * Math.cos(S.phase * 0.14),
    );
    line(
      c,
      [
        [left, 537],
        [466, 537],
      ],
      "#2b4056",
      1,
    );
    words(
      f.dis ? "瞬态示意" : f.gs ? "准静态平衡" : f.t < 0.015 ? "真空场" : "瞬态示意",
      left,
      578,
      20,
      color,
      580,
    );
    words(story.title, left, 644, 39, f.dis ? C.red : C.white, 620);
    wrap(story.body, left, 708, 386, 22, 35, "#b6c9dc");
    words("放电时间", left, 901, 19, C.gray);
    words(Sim.timeString(f.t) + " s", 466, 901, 38, color, 520, "right", mono);
    words("极向截面", 553, 157, 24, C.white, 550);
    label(f.topology, 683, 157, color);
    words(
      force && f.gs
        ? "14 个 PF 线圈对等离子体的力"
        : z ? "局部放大  /  R – Z" : "线圈电流  /  kA",
      1301,
      157,
      20,
      "#a8bfd3",
      450,
      "right",
    );
    if (coil !== null) S.tab = "coils";
    drawSection(f, 522, 194, 812, 719, z);
    S.tab = "waves";
    if (coil !== null) {
      words(Sim.coils[coil].name + "　|F| " + fmt(Math.hypot(...f.bycoil[coil]), 1) + " kN", 555, 944, 21, Sim.coils[coil].color);
      words("R 向右，Z 向上", 1301, 944, 20, C.gray, 460, "right");
    } else if (force && f.gs) {
      words("CS  中央螺管", 555, 944, 20, Sim.coilGroups.cs.color);
      words("DF  偏滤器场", 765, 944, 20, Sim.coilGroups.df.color);
      words("外侧 PF", 981, 944, 20, Sim.coilGroups.outer.color);
      const ruler = $("#legend .ruler");
      line(c, [[1204 - parseFloat(ruler.style.width), 944], [1204, 944]], C.white, 2.5);
      line(c, [[1197, 940], [1204, 944], [1197, 948]], C.white, 2.5);
      words(ruler.parentElement.textContent, 1301, 944, 19, C.white, 460, "right", mono);
    } else if (f.gs) {
      line(
        c,
        [
          [555, 944],
          [590, 944],
        ],
        C.mint,
        3,
      );
      words("最外闭合磁面", 602, 944, 19, C.gray);
      dot(c, 824, 944, 5.2, "#fff");
      words("磁轴", 841, 944, 19, C.gray);
      dot(c, 963, 944, 5.4, C.amber);
      words(f.xp.length ? "打击点" : "接触点", 978, 944, 19, C.gray);
      words("轴压 " + fmt(f.p0, 1) + " kPa", 1300, 944, 19, C.white, 470, "right");
    } else
      words(
        f.dis
          ? "热能与电流快速衰减，平衡磁面不再适用"
          : f.t < E.first
            ? "极向杂散场等值线  /  环向磁场已建立"
            : "闭合磁面消失，线圈仍有剩余电流",
        928,
        944,
        20,
        C.gray,
        450,
        "center",
      );
    words(f.dis ? "破裂信号" : "放电参数", 1388, 157, 24, C.white, 550);
    words(f.dis && f.t < 7.522 ? "相对时间  /  ms" : "物理时间  /  s", 1841, 157, 20, C.gray, 460, "right");
    size(plots, 452, 544);
    Sim.drawSignals(f);
    c.drawImage(plots, 1388, 195, 452, 544);
    div.innerHTML = story.detail;
    const list = [...div.querySelectorAll(".row")].map((node) =>
      [...node.children].map((el) => el.textContent.trim()),
    );
    if (coil !== null) {
      list[0] = [Sim.coils[coil].name + " 电流", signed(f.pf[coil], 2) + " kA"];
      list[1] = ["径向广义力", signed(f.bycoil[coil][0]) + " kN"];
      list[2] = ["垂直力", signed(f.bycoil[coil][1]) + " kN"];
    }
    metrics(1388, 772, 452, list);
    const names = cut ? ["平顶", "热猝灭", "电流猝灭", "余辉"] : S.chapters.map((t) => t.short);
    let leftx = 65;
    names.forEach((name, i) => {
      const active = (cut ? a.i - 6 : a.i) === i;
      if (active) dot(c, leftx - 12, 1036, 4.8, color);
      words(name, leftx, 1035, 21, active ? color : "#758ca4", active ? 620 : 460);
      leftx += cut ? 172 : 130;
    });
    watermark();
  }
  function comparison(u) {
    brand("四种磁位形", "FLAT-TOP    /    t = 5.109 s");
    const labels2 = ["下单零偏滤器", "上单零偏滤器", "双零偏滤器", "内侧限制器"];
    for (const [i, key] of Object.keys(labels).entries()) {
      const f = setTime(5.109, key);
      const x = 48 + i * 460,
        active = Math.floor(4 * u) === i;
      panel(x, 122, 444, 790, 17, active ? "#10212d" : "#0e1824", active ? "#5eefd6" : "#24384f");
      words(labels2[i], x + 26, 174, 28, active ? C.mint : C.white, 590);
      words(key.toUpperCase(), x + 415, 174, 20, C.gray, 540, "right", mono);
      drawSection(f, x + 2, 220, 440, 524, true);
      metrics(x + 28, 771, 388, [
        ["拉长比  κ", fmt(f.k)],
        ["安全因子  q₉₅", fmt(f.q95)],
      ]);
    }
    const sub = [
      "下方有一个 X 点，分离面的两个分支延伸到下偏滤器。",
      "上下对调线圈电流，X 点移到上方。上下靶板的实际几何并不对称。",
      "上下 X 点位于同一分离面，四条偏滤器腿连接四个打击点。",
      "边界与内侧限制器相切。闭合区由材料表面限制，无边界 X 点。",
    ];
    words(sub[Math.min(3, Math.floor(4 * u))], 54, 966, 28, C.white, 530);
    watermark();
  }
  function credits() {
    const f = setTime(5.109);
    S.reference = true;
    brand("数值校核", "EAST   /   #156715");
    panel(50, 122, 740, 837);
    drawSection(f, 52, 138, 736, 800, true);
    words("公开数据对照", 872, 201, 45, C.mint, 620);
    words("下单零   /   5.109 s", 874, 273, 29, C.white);
    words("粉色方块为参考边界点，青色轮廓为模拟边界。", 874, 335, 26, C.gray);
    const rows = [
      ["", "公开参考", "模拟结果"],
      ["磁轴 R  /  m", "1.9013", fmt(f.axis[0], 4)],
      ["磁轴 Z  /  m", "−0.0224", fmt(f.axis[1], 4)],
      ["极向 βₚ", "1.260", fmt(f.bp, 3)],
    ];
    rows[2][1] = fmt(E.ref[20].axis[1], 4);
    rows.forEach(([a, b, d], i) => {
      const y = 449 + i * 68;
      line(
        c,
        [
          [874, y + 32],
          [1782, y + 32],
        ],
        "#233649",
        1.6,
      );
      words(a, 874, y, 26, C.gray);
      words(b, 1412, y, 27, C.white, 510, "right");
      words(d, 1782, y, 27, C.mint, 510, "right");
    });
    const err = E.report[0].comparisons.reduce((a, b) => a + b.boundary_mm, 0) / E.ref.length;
    wrap(
      "45 个时刻的边界点到模拟边界的平均距离为 " + fmt(err, 1) + " mm。参考数据参与设定电流与边界目标。",
      874,
      753,
      895,
      26,
      43,
    );
    wrap(
      "准静态平衡与零维收支用于展示放电过程。击穿和破裂采用简化时序，无法预测真实装置的破裂。",
      874,
      867,
      901,
      26,
      43,
    );
    watermark();
  }
  // Piecewise film time; no equilibrium interpolated through a disruption.
  const normal = [
    [5, 8.5, -0.2, 0],
    [8.5, 14, 0, 0.08],
    [14, 20, 0.08, 0.53],
    [20, 26, 0.53, 1.3],
    [26, 32, 1.3, 2.25],
    [32, 38.5, 2.25, 3.05],
    [38.5, 44, 3.05, 5.109],
    [44, 51, 5.109, 5.109],
    [63, 67, 5.109, 8.33],
    [67, 76, 8.33, 11.5],
    [76, 81, 11.5, 12.3],
  ];
  const crash = [
    [81, 85, 6.6, 7.5],
    [85, 89, 7.5, 7.5007],
    [89, 95, 7.5007, 7.5097],
    [95, 99, 7.5097, 7.6],
  ];
  function frame(at) {
    c.save();
    bg();
    S.phase = at;
    const t = at >= 59 ? at - 8 : at;
    if (at >= 51 && at < 59) {
      const f = setTime(5.109, "lsn", "normal", true);
      dashboard(f, false, true, false, at < 55 ? 8 : 10);
      c.restore();
      return output;
    }
    if (t < 5) title(t / 5);
    else if (t >= 51 && t < 63) comparison((t - 51) / 12);
    else if (t >= 99) credits();
    else {
      const cut = t >= 81;
      const [a, b, r, q] = (cut ? crash : normal).find((k) => t >= k[0] && t < k[1]);
      const u = (t - a) / (b - a),
        vectors = (t >= 20 && t < 32) || (t >= 44 && t < 51) || (t >= 67 && t < 76),
        f = setTime(mix(r, q, u), "lsn", cut ? "disrupt" : "normal", vectors);
      dashboard(f, (t >= 8.5 && t < 20) || (t >= 38.5 && t < 51) || (t >= 85 && t < 95), S.force, cut);
    }
    c.restore();
    return output;
  }
  window.movie = { duration: 114, frame, output };
})();
