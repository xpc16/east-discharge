(() => {
  "use strict";
  const $ = (s) => document.querySelector(s),
    $$ = (s) => [...document.querySelectorAll(s)],
    E = window.EAST;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)),
    mix = (a, b, k) => a + (b - a) * k;
  const fmt = (x, n = 2) => (Number.isFinite(x) ? (Math.abs(x) < 0.5 * 10 ** -n ? 0 : x).toFixed(n) : "—");
  const signed = (x, n = 1) =>
    Number.isFinite(x) ? (x > 0.5 * 10 ** -n ? "+" : "") + fmt(x, n).replace("-", "−") : "—";
  const timeString = (t) => fmt(t, t >= 7.5 && t < 7.52 && state.end === "disrupt" ? 5 : 3);
  const mono = '"SF Mono",ui-monospace,Menlo,Consolas,monospace';
  const sans = '-apple-system, BlinkMacSystemFont, "PingFang SC","Microsoft Yahei",sans-serif';
  const colors = {
    mint: "#63eed7",
    aqua: "#68e9f5",
    blue: "#71b5ff",
    amber: "#ffb464",
    violet: "#b397ff",
    red: "#ff8291",
    white: "#edf5ff",
    gray: "#9bafc3",
    dim: "#788ca1",
  };
  const labels = { lsn: "下单零", usn: "上单零", dn: "双零", lim: "限制器" };
  const data = {};
  const state = {
    config: "lsn",
    end: "normal",
    tab: "waves",
    playing: false,
    t: 5.109,
    poster: true,
    speed: "1",
    loop: false,
    force: false,
    zoom: false,
    coil: 8,
    hover: -1,
    reference: false,
    capture: false,
  };
  function setup(canvas) {
    const ratio = Math.min(devicePixelRatio || 1, 2.5),
      w = canvas.clientWidth,
      h = canvas.clientHeight;
    if (!w || !h) return null;
    const a = Math.round(w * ratio),
      b = Math.round(h * ratio);
    if (canvas.width !== a || canvas.height !== b) {
      canvas.width = a;
      canvas.height = b;
    }
    const c = canvas.getContext("2d");
    c.setTransform(a / w, 0, 0, b / h, 0, 0);
    c.clearRect(0, 0, w, h);
    return { w, h, c };
  }
  function text(c, str, x, y, size, col, align = "left", font = sans, wt = 400) {
    c.fillStyle = col;
    c.font = wt + " " + size + "px " + font;
    c.textBaseline = "middle";
    c.textAlign = align;
    c.fillText(str, x, y);
  }
  function line(c, pts, color, width = 1, close = false) {
    c.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i) c.lineTo(...p);
      else c.moveTo(...p);
    }
    if (close) c.closePath();
    c.strokeStyle = color;
    c.lineWidth = width;
    c.stroke();
  }
  function dot(c, x, y, r, col) {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = col;
    c.fill();
  }
  function box(c, x, y, w, h, r, color) {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    c.fillStyle = color;
    c.fill();
  }
  function decode(f) {
    if (!f.paths) return null;
    if (typeof f.paths === "string") {
      const str = atob(f.paths),
        buf = new Float32Array(str.length / 2);
      for (let j = 0; j < buf.length; j++)
        buf[j] = (str.charCodeAt(j * 2) + 256 * str.charCodeAt(2 * j + 1)) * 0.00005 - (j % 2 ? 1.4 : 0);
      f.paths = buf;
    }
    return f.paths;
  }
  const base = [
    [-0.2, 0, 3.5, "预磁", "零场准备"],
    [0, 0.08, 5.5, "击穿", "零场击穿"],
    [0.08, 0.53, 5.5, "成形", "平衡成形"],
    [0.53, 1.3, 6.5, "调形", "位形调整"],
    [1.3, 2.25, 5, "爬升", "电流爬升"],
    [2.25, 3.05, 6, "加热", "加热与加料"],
    [3.05, 8.33, 11, "平顶", "平顶维持"],
  ];
  const normal = [
    [8.33, 11.5, 8, "降流", "受控降流"],
    [11.5, 12.3, 5, "熄灭", "等离子体熄灭"],
  ];
  const crash = [
    [7.5, 7.5007, 4, "热猝灭", "破裂 · 热猝灭"],
    [7.5007, 7.5097, 5.5, "流猝灭", "破裂 · 电流猝灭"],
    [7.5097, 7.6, 3, "余辉", "破裂后余辉"],
  ];
  // The online build stores a reversible difference of each 16-bit coordinate
  // along the time and point axes. Keep the same Float32 values as decode().
  function unpackContours(d) {
    const bytes = atob(d.pathDeltas);
    const width = E.samples * E.levels.length * 2;
    const size = bytes.length / 2;
    if (size !== d.frames.filter((f) => f.gs).length * width) throw Error("磁面数据长度异常");
    const previous = new Uint16Array(width);
    let p = 0;
    for (const f of d.frames) {
      if (!f.gs) continue;
      const change = [0, 0];
      f.paths = new Float32Array(width);
      for (let j = 0; j < width; j++, p++) {
        const z = bytes.charCodeAt(p) | (bytes.charCodeAt(p + size) << 8);
        change[j & 1] += (z >>> 1) ^ -(z & 1);
        previous[j] += change[j & 1];
        f.paths[j] = previous[j] * 0.00005 - (j & 1 ? 1.4 : 0);
      }
    }
    delete d.pathDeltas;
  }
  const sources = {};
  function register(id) {
    const d = window[id.toUpperCase()];
    if (!d) return false;
    if (d.pathDeltas) unpackContours(d);
    sources[id] = { normal: d.frames, disrupt: d.frames.filter((f) => f.t <= E.quench).concat(d.disruption) };
    data[id] = d;
    return true;
  }
  for (const id of Object.keys(labels)) register(id);
  function stream() {
    return sources[state.config][state.end];
  }
  function prepare() {
    const chapters = base.concat(state.end === "normal" ? normal : crash).map((a) => [...a]);
    if (state.end === "disrupt") {
      chapters[6][1] = 7.5;
      chapters[6][2] = 9;
    }
    let dur = 0;
    state.chapters = chapters.map(([start, end, span, short, label], i) => {
      const from = dur;
      dur += span;
      return { i, start, end, span, short, label, from, to: dur };
    });
    state.duration = dur;
    state.max = chapters.at(-1)[1];
  }
  function stage(t = state.t) {
    return state.chapters.find((a) => t < a.end - 1e-11) || state.chapters.at(-1);
  }
  function presentation(t = state.t) {
    const a = stage(t);
    return a.from + a.span * clamp((t - a.start) / (a.end - a.start));
  }
  function physical(u) {
    const a = state.chapters.find((x) => u < x.to) || state.chapters.at(-1);
    return mix(a.start, a.end, clamp((u - a.from) / a.span));
  }
  function near(arr, t) {
    let l = 0,
      r = arr.length - 1;
    while (l + 1 < r) {
      let k = (l + r) >> 1;
      if (arr[k].t <= t) l = k;
      else r = k;
    }
    return l;
  }
  function blend(a, b, u) {
    if (typeof a === "number" && typeof b === "number") return mix(a, b, u);
    if (Array.isArray(a) && Array.isArray(b) && a.length === b.length)
      return a.map((s, j) => blend(s, b[j], u));
    return u < 0.5 ? a : b;
  }
  const buf = new Float32Array(E.samples * E.levels.length * 2);
  function sample(t = state.t) {
    const frames = stream(),
      i = near(frames, t),
      a = frames[i],
      b = frames[i + 1],
      u = clamp((t - a.t) / (b.t - a.t));
    const f = { t };
    const disrupted = state.end === "disrupt" && t > E.quench + 1e-10;
    const stable = t >= E.first && t <= E.last && !disrupted;
    for (let key in a) {
      if (key === "paths" || key === "xp" || key === "legs" || key === "gs" || key === "t") continue;
      if (b[key] !== undefined) f[key] = blend(a[key], b[key], u);
      else if (stable && a.gs) f[key] = a[key];
    }
    f.gs = stable;
    f.dis = disrupted;
    if (stable) {
      const v = decode(a),
        w = decode(b) || v;
      for (let j = 0; j < buf.length; j++) buf[j] = mix(v[j], w[j], u);
      f.paths = buf;
      const divert = t >= 1.3 && t <= 10.82 && state.config !== "lim";
      for (const key of ["xp", "legs"])
        f[key] = divert ? (a[key]?.length === b[key]?.length ? blend(a[key], b[key], u) : a[key]) : [];
    } else {
      f.xp = [];
      f.legs = [];
      if (disrupted) {
        f.ghost = decode(frames[near(frames, E.quench)]);
        f.ms = (t - E.quench) * 1000;
      } else if (t > 0.015 && t < E.off) {
        f.ghost = decode(frames[near(frames, t < E.first ? E.first : E.last)]);
      }
    }
    if (t < 0) f.vl = 0;
    if (t >= E.off) {
      f.ip = f.nl = f.w = f.te = f.ti = 0;
    }
    if (disrupted) f.aux = f.lh = f.ec = f.nbi = f.fuel = f.pin = 0;
    f.heat = stable ? 0.3 + 0.7 * Math.sqrt(clamp(f.te / 3.24)) : 0;
    f.topology = f.gs
      ? f.xp.length
        ? labels[state.config]
        : "限制器"
      : disrupted
        ? f.ms < 9.7
          ? "非平衡"
          : "已终止"
        : t < 0.015
          ? "近零极向场"
          : t < E.first
            ? "电离中"
            : t < E.off
              ? "退约束"
              : "已熄灭";
    return f;
  }
  function copy(f) {
    const t = f.t,
      a = stage(t),
      id = state.config,
      lim = id === "lim";
    const num = (v, n, unit) => fmt(v, n) + (unit ? " <small>" + unit + "</small>" : "");
    const row = (l, v) => '<div class="row"><span>' + l + "</span><b>" + v + "</b></div>";
    const kv = (l, v, n, unit) => row(l, num(v, n, unit));
    const heat =
      kv("低杂波  LH", f.lh, 2, "MW") + kv("电子回旋  EC", f.ec, 2, "MW") + kv("中性束  NBI", f.nbi, 2, "MW");
    const dir = id === "lsn" ? "下方" : id === "usn" ? "上方" : "上下两端";
    const drive =
      kv("环电压  Vₗₒₒₚ", f.vl, 2, "V") +
      kv("等离子体电流  Iₚ", f.ip, 1, "kA") +
      kv("欧姆加热  PΩ", f.ohm, 3, "MW");
    let body = "",
      detail = "",
      title = a.label;
    if (a.i === 0) {
      body = "中央螺管预充磁，外部线圈抵消击穿区的极向杂散场。此时环向场已经建立，腔内尚无闭合等离子体磁面。";
      detail =
        kv("击穿区最大杂散场", E.vac.max, 3, "mT") +
        kv("环向场  Bₜ", E.bt, 3, "T") +
        kv("初始磁通  Φ", f.phi, 3, "Wb");
    } else if (a.i === 1) {
      body = "中央螺管电流下降，感应环电场加速种子电子。电子碰撞氘气，引发雪崩电离，逐渐形成环向电流。";
      detail =
        kv("击穿环电压（初始）", 5.5, 1, "V") +
        kv("初始环电场 · R = 1.60 m", 5.5 / (2 * Math.PI * 1.6), 2, "V/m") +
        kv("等离子体电流", f.ip, 1, "kA");
    } else if (a.i === 2) {
      body =
        "初生电流柱在高场侧限制器附近建立闭合磁面。外加垂直场提供向内的径向力，平衡电流环向外扩张的趋势。";
      detail =
        kv("小半径  a", f.a, 3, "m") +
        kv("等离子体体积", f.vol, 2, "m³") +
        kv("极向场线圈径向力", f.fpf?.[0], 1, "kN");
    } else if (a.i === 3) {
      body = lim
        ? "调节外部线圈，把截面拉长并保持内侧相切。限制器直接限定最外闭合磁面，无分离面 X 点。"
        : "调节偏滤器线圈与外侧线圈，拉长截面。" +
          dir +
          "的极向场逐渐抵消，准备形成" +
          (id === "dn" ? "两个 X 点。" : "一个 X 点。");
      detail =
        kv("上偏滤器  PF7 / 9", f.pf[6], 2, "kA") +
        kv("下偏滤器  PF8 / 10", f.pf[7], 2, "kA") +
        kv("拉长比  κ", f.k, 2, "");
    } else if (a.i === 4) {
      body = lim
        ? "随电流上升，极向磁场增强。限制器保持与最外闭合磁面相切，边缘安全因子随之变化。"
        : "电流继续爬升，" +
          dir +
          "形成" +
          (id === "dn" ? "两个" : "一个") +
          " X 点。分离面外的开放磁力线通向偏滤器靶板，交点标为打击点。";
      detail = drive;
    } else if (a.i === 5) {
      body = "低杂波、电子回旋和中性束先后注入能量。有效粒子源补偿损失，密度、温度和储能随之上升。";
      detail = heat;
    } else if (a.i === 6) {
      body = lim
        ? "电流进入平顶，最外层磁面与内侧限制器相切。辅助加热补偿能量损失，粒子源维持等离子体密度。"
        : "电流维持在约 450 kA。加热与能量损失接近平衡，调节加料可改变密度。" +
          dir +
          "的 X 点引导边缘粒子流向靶板。";
      detail =
        kv("吸收功率（含欧姆）", f.pin, 2, "MW") +
        kv("有效粒子源", f.fuel, 2, "10²⁰ s⁻¹") +
        kv("能量约束时间  τᴇ", f.tau, 1, "ms");
    } else if (state.end === "normal") {
      if (a.i === 7) {
        body =
          "先撤除中性束和射频功率，再降低电流和加料速率。" +
          (lim ? "等离子体沿内侧限制器逐渐收缩。" : "偏滤器位形退回限制器位形，闭合磁面收缩。");
        detail =
          kv("辅助加热功率", f.aux, 2, "MW") +
          kv("有效粒子源", f.fuel, 2, "10²⁰ s⁻¹") +
          kv("等离子体电流", f.ip, 1, "kA");
      } else {
        body =
          t < E.off
            ? "电流和储能继续降低，电流柱收缩。低于 30 kA 后仅演示衰减过程，停止给出平衡磁面。"
            : "等离子体电流已归零，闭合磁面消失。本段结束时环向磁场仍然存在，超导线圈尚未完全退磁。";
        detail = drive;
      }
    } else {
      const ms = (t - 7.5) * 1000;
      body =
        a.i === 7
          ? "约束迅速丧失，热能在不足 1 ms 内释放，电流尚未显著减小。此时闭合平衡磁面已失效。"
          : a.i === 8
            ? "等离子体迅速冷却，电阻上升，电流在 9 ms 内衰减。超导线圈近似保持原电流。"
            : "电流猝灭结束。余辉仅示意能量释放的位置，本模型未求解三维不稳定性、逃逸电子和真空室涡流。";
      detail =
        kv("距破裂触发", ms, 2, "ms") + kv("剩余热储能", f.w, 2, "kJ") + kv("等离子体电流", f.ip, 1, "kA");
    }
    if (state.force && f.gs) {
      title = "径向力平衡";
      body =
        "极向场线圈提供向内的合力。电流环自场、环向场和压力的径向作用与之平衡。箭头表示大半径方向的广义力。";
      detail =
        kv("外部线圈 · 向内", f.fpf[0], 1, "kN") +
        kv("内部合计 · 向外", f.fint[0], 1, "kN") +
        kv("垂直合力", f.fpf[1] + f.fint[1], 3, "kN");
    }
    return { body, detail, title };
  }
  prepare();
  window.Sim = {
    $,
    $$,
    E,
    clamp,
    mix,
    fmt,
    signed,
    timeString,
    mono,
    sans,
    colors,
    labels,
    data,
    register,
    state,
    setup,
    text,
    line,
    dot,
    box,
    decode,
    stream,
    prepare,
    stage,
    presentation,
    physical,
    near,
    sample,
    copy,
  };
})();
