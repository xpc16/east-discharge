(() => {
  "use strict";
  if (!window.Sim?.data?.lsn || !Sim.drawSection || !Sim.drawSignals) {
    document.querySelector("#startup span").textContent = "演示载入失败，请检查网络连接。";
    return;
  }
  const {
    $,
    $$,
    E,
    state: S,
    colors: C,
    fmt,
    signed,
    clamp,
    mix,
    timeString,
    labels,
    stream,
    near,
    prepare,
    stage,
    presentation,
    physical,
    sample,
    copy,
  } = Sim;
  const icons = {
    panels:
      '<rect x="2" y="3" width="8" height="18" rx="1.8"/><rect x="14" y="3" width="8" height="18" rx="1.8"/>',
    play: '<path fill="currentColor" stroke="none" d="M5 3.8Q5 2 7 3l14 8q2 1 0 2L7 21q-2 1-2-1z"/>',
    pause: '<path stroke-width="5" d="M7 5v14M17 5v14"/>',
    book: '<path d="m12 6-4-2H2v15h6l4 2 4-2h6V4h-6l-4 2v15"/>',
    cube: '<path d="m12 2 9 5v10l-9 5-9-5V7zm-9 5 9 5 9-5m-9 5v10m-4.5-17.5 9 5"/>',
    field:
      '<ellipse cx="12" cy="12" rx="8.4" ry="10"/><ellipse cx="12" cy="12" rx="5.4" ry="6.6"/><ellipse cx="12" cy="12" rx="2.2" ry="2.8"/>',
    rotate: '<path d="M3 4v6h6M4 10a8.7 8.7 0 1 1 .9 7"/>',
    video: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M10 9v6l5-3z"/>',
    focus: '<path d="M9 3H3v6m12-6h6v6m0 6v6h-6M3 15v6h6"/>',
    expand: '<path d="m14 10 7-7m0 6V3h-6M10 14l-7 7m0-6v6h6M9 3H3v6m18 6v6h-6"/>',
    shrink: '<path d="M10 4v6H4m10-6v6h6m-6 10v-6h6M4 14h6v6"/>',
    zoom: '<circle cx="10.4" cy="10.4" r="7.3"/><path d="m16 16 5 5M7 10.4h7M10.5 7v7"/>',
    unzoom: '<circle cx="10.4" cy="10.4" r="7.3"/><path d="m16 16 5 5M7 10.4h7"/>',
    force: '<path d="M2 12h20M6 8l-4 4 4 4m12-8 4 4-4 4M12 4v16M9 7l3-3 3 3"/>',
    drag: '<path d="M2 12h20M6 8l-4 4 4 4m12-8 4 4-4 4M12 2v20M8 6l4-4 4 4m-8 12 4 4 4-4"/>',
    rewind: '<path d="M5 5v14M19 5 8 12l11 7z"/>',
    repeat: '<path d="m16 2 4 4-4 4m4-4H7a4 4 0 0 0-4 4v2m5 10-4-4 4-4m-4 4h13a4 4 0 0 0 4-4v-2"/>',
    down: '<path d="m6 9 6 6 6-6"/>',
    close: '<path d="m6 6 12 12M6 18 18 6"/>',
  };
  function svg(content) {
    return (
      '<svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">' +
      content +
      "</svg>"
    );
  }
  function icon(key) {
    return svg(icons[key]);
  }
  $$("[data-icon]").forEach((el) => el.insertAdjacentHTML("afterbegin", icon(el.dataset.icon)));
  $$("[data-config]").forEach((el) => {
    const kind = el.dataset.config;
    const up = kind === "usn" || kind === "dn",
      low = kind === "lsn" || kind === "dn";
    const shape = '<path d="M6 12 Q5 2 10 4 C21 6 21 18 10 20 Q5 22 6 12Z"/>';
    const x = '<path d="m6 21 4-4m-4 0 4 4" stroke-width="2.1"/>';
    el.insertAdjacentHTML(
      "afterbegin",
      svg(
        shape +
          (up ? '<g transform="translate(0 24)scale(1 -1)">' + x + "</g>" : "") +
          (low ? x : "") +
          (kind === "lim" ? '<path d="M4 6v12"/>' : ""),
      ),
    );
  });
  for (const [key, group] of Object.entries(Sim.coilGroups)) {
    document.documentElement.style.setProperty("--" + key, group.color);
  }
  const torus = window.makeTorus?.($("#torus"), E, Sim.coils);
  if (!torus) {
    $("#drag").textContent = window.makeTorus ? "此浏览器未启用 WebGL" : "三维资源未载入";
    $("#torus").hidden = true;
    const fallback = document.createElement("canvas");
    fallback.id = "fallback";
    $(".machine .viewport").appendChild(fallback);
  }
  function flatTorus(f) {
    const c = Sim.setup($("#fallback"));
    if (!c) return;
    const { w, h, c: ctx } = c,
      q = Math.min(w / 7.2, h / 5.5);
    const project = (r, z, a) => [w * 0.5 + r * q * Math.cos(a), h * 0.54 + (r * 0.44 * Math.sin(a) - z) * q];
    for (let i = 0; i < 16; i++) {
      let a = (2 * Math.PI * i) / 16;
      if (Math.sin(a) > 0.5) continue;
      Sim.line(
        ctx,
        E.outer.map((p) => project(...p, a)),
        "#597994",
        5,
        true,
      );
    }
    for (const [i, { r, z, width, color }] of Sim.coils.entries()) {
      const path = Array.from({ length: 100 }, (_, j) => project(r, z, 0.88 * Math.PI + (j / 99) * Math.PI * 1.24));
      const thickness = Math.max(1, width * q * 0.63);
      Sim.line(ctx, path, "#273b50", thickness);
      ctx.globalAlpha = f.pfOpacity[i];
      Sim.line(ctx, path, color, thickness);
      ctx.globalAlpha = 1;
    }
    if (f.gs) {
      for (let j = 10; j > 0; j -= 3) {
        const p = f.paths,
          r = p[j * E.samples * 2] - f.axis[0];
        ctx.beginPath();
        ctx.ellipse(w / 2, h * 0.54, f.axis[0] * q, f.axis[0] * q * 0.44, 0, 0, 2 * Math.PI);
        ctx.strokeStyle = ["#ffce98", "#ff8d9e", "#925cdc", "#50a1ee"][Math.floor(j / 3)];
        ctx.lineWidth = r * q * 1.25;
        ctx.stroke();
      }
    }
  }
  const ghost = new Float32Array(E.samples * E.levels.length * 2);
  function render3D(f) {
    if (!torus) {
      flatTorus(f);
      return;
    }
    let paths = f.paths,
      heat = f.heat;
    if (f.ghost) {
      if (f.dis) {
        paths = f.ghost;
        heat = 0.8 * Math.exp(-f.ms / 0.48) + 0.22 * clamp(1 - f.ms / 9.7);
      } else {
        const q = Math.sqrt(f.ip / 30);
        for (let i = 0; i < ghost.length; i += 2) {
          ghost[i] = mix(1.53, f.ghost[i], q);
          ghost[i + 1] = f.ghost[i + 1] * q;
        }
        paths = ghost;
        heat = 0.55 * q;
      }
    }
    torus.draw({ paths, heat, q: f.q95 || 5.6, phase: S.phase * 1.3, pfOpacity: f.pfOpacity });
  }
  let lastStage = "",
    raf = 0,
    prev = 0,
    last3d = -Infinity;
  function updateControls() {
    const play = $("#play"),
      txt = S.playing ? "暂停" : S.poster ? "播放全程" : S.t >= S.max - 1e-7 ? "重新播放" : "播放";
    play.innerHTML = icon(S.playing ? "pause" : "play") + "<span>" + txt + "</span>";
    play.setAttribute("aria-label", txt);
    for (const [key, value] of [
      ["config", S.config],
      ["ending", S.end],
    ]) {
      $$("[data-" + key + "]").forEach((el) => el.setAttribute("aria-pressed", el.dataset[key] === value));
    }
    for (const key of ["force", "zoom", "loop"]) $("#" + key).setAttribute("aria-pressed", S[key]);
    $("#zoom").innerHTML = icon(S.zoom ? "unzoom" : "zoom");
    $("#zoom").title = S.zoom ? "显示全部线圈" : "放大等离子体";
    $("#zoom").setAttribute("aria-label", $("#zoom").title);
  }
  function makeTimeline() {
    prepare();
    lastStage = "";
    $("#segments").innerHTML = S.chapters
      .slice(1)
      .map((a) => '<i style="left:' + (100 * a.from) / S.duration + '%"></i>')
      .join("");
    $("#chapters").innerHTML = S.chapters
      .map(
        (a) =>
          '<button data-stage="' +
          a.i +
          '" style="flex-grow:' +
          a.span +
          '" title="' +
          a.label +
          " · " +
          timeString(a.start) +
          ' s">' +
          a.short +
          "</button>",
      )
      .join("");
    $$("#chapters button").forEach((el) =>
      el.addEventListener("click", () => {
        const a = S.chapters[+el.dataset.stage];
        seek(mix(a.start, a.end, a.i === 6 ? 0.46 : 0.5));
      }),
    );
  }
  const put = (selector, str, html = false) => {
    const el = $(selector);
    if (el._last === str) return;
    el._last = str;
    if (html) el.innerHTML = str;
    else el.textContent = str;
  };
  function repaint(force3 = true) {
    const f = (S.frame = sample()),
      a = stage(),
      lastKey = S.end + a.i + S.config;
    if (!S.capture) S.phase = presentation();
    if (lastStage !== lastKey) {
      lastStage = lastKey;
      $$("#chapters button").forEach((el, i) => el.classList.toggle("current", i === a.i));
      put(
        "#step",
        "阶段 " + ("0" + (a.i + 1)).slice(-2) + " / " + String(S.chapters.length).padStart(2, "0"),
      );
      $(".narrative").classList.toggle("danger", S.end === "disrupt" && a.i >= 7);
    }
    const p = presentation() / S.duration;
    $("#timeline").style.setProperty("--p", p * 100 + "%");
    $("#scrub").value = String(Math.round(p * 100000));
    const info = copy(f);
    put("#stage", info.title);
    put("#story", info.body);
    put("#detail", info.detail, true);
    put("#modelTag", f.gs ? "准静态平衡" : f.dis ? "瞬态示意" : f.t < 0.015 ? "真空场" : "瞬态示意");
    put("#time", timeString(S.t));
    $("#scrub").setAttribute("aria-valuetext", a.label + " " + timeString(S.t) + " 秒");
    put("#topology", f.topology);
    Sim.drawSection(f);
    Sim.drawSignals(f);
    if (force3 || performance.now() - last3d > 32 || S.capture) {
      render3D(f);
      last3d = performance.now();
    }
  }
  function pause() {
    S.playing = false;
    cancelAnimationFrame(raf);
    prev = 0;
    updateControls();
  }
  function seek(t, keep = false) {
    if (!keep) pause();
    S.poster = false;
    S.t = clamp(t, -0.2, S.max);
    updateControls();
    Sim.clearMap();
    repaint();
  }
  function tick(now) {
    if (!S.playing) return;
    const dt = prev ? Math.min((now - prev) * 0.001, 0.12) : 0;
    prev = now;
    const t = S.speed === "real" ? S.t + dt : physical(presentation() + Number(S.speed) * dt);
    S.t = clamp(t, -0.2, S.max);
    if (S.t >= S.max - 1e-9) {
      if (S.loop) S.t = -0.2;
      else pause();
    }
    repaint(!S.playing);
    if (S.playing) raf = requestAnimationFrame(tick);
  }
  function play() {
    if (S.playing) {
      pause();
      repaint();
      return;
    }
    if (S.poster || S.t >= S.max - 1e-9) {
      S.t = -0.2;
      S.poster = false;
    }
    Sim.clearMap();
    prev = 0;
    S.playing = true;
    updateControls();
    repaint();
    raf = requestAnimationFrame(tick);
  }
  function tab(k) {
    S.tab = k;
    S.rowHover = -1;
    $$("[data-tab]").forEach((x) => {
      const active = x.dataset.tab === k;
      x.setAttribute("aria-selected", active);
      $("#" + x.dataset.tab).hidden = !active;
    });
    repaint();
  }
  function configure(id, ending) {
    const before = S.t;
    S.config = id;
    S.end = ending;
    S.reference = false;
    $("#hint").textContent = "空格播放或暂停　← → 逐帧　点击阶段跳转";
    $("#hint").style.cursor = "";
    $("#overlay").hidden = true;
    makeTimeline();
    if (before >= 7.5 && ending === "disrupt") S.t = 7.499;
    if (S.t > S.max) S.t = 5.109;
    updateControls();
    repaint();
  }
  Object.assign(Sim, { seek, play, pause, repaint, tab, configure, torus });
  // The offline package has all four cases. Online, render the first case
  // immediately and make the other switches available as their data arrives.
  function loadCase(el) {
    const id = el.dataset.config;
    const compare = $("#compareShapes");
    el.disabled = compare.disabled = true;
    el.setAttribute("aria-busy", "true");
    el.title = "正在加载" + labels[id];
    const script = document.createElement("script");
    script.src = "web/" + id + ".js";
    script.fetchPriority = "low";
    function finish(success) {
      script.remove();
      el.removeAttribute("aria-busy");
      el.disabled = false;
      el.classList.toggle("retry", !success);
      el.title = success ? "" : labels[id] + "加载失败，点击重试";
      el.setAttribute("aria-label", success ? labels[id] : el.title);
      compare.disabled = Object.keys(labels).some((k) => !Sim.data[k]);
    }
    script.onload = () => {
      try {
        finish(Sim.register(id));
      } catch {
        finish(false);
      }
    };
    script.onerror = () => finish(false);
    document.head.append(script);
  }
  for (const el of $$("[data-config]")) {
    el.onclick = () => Sim.data[el.dataset.config] ? configure(el.dataset.config, S.end) : loadCase(el);
    if (!Sim.data[el.dataset.config]) loadCase(el);
  }
  $$("[data-ending]").forEach(
    (el) =>
      (el.onclick = () => {
        if (el.dataset.ending === S.end) return;
        configure(S.config, el.dataset.ending);
        if (S.end === "disrupt" && !S.playing) {
          seek(7.499);
          play();
        }
      }),
  );
  $$("[data-tab]").forEach((el) => (el.onclick = () => tab(el.dataset.tab)));
  $("#play").onclick = play;
  $("#restart").onclick = () => seek(-0.2);
  $("#rate").onchange = (e) => (S.speed = e.target.value);
  const track = $("#track"), scrub = $("#scrub"), hint = $("#timeHint");
  let dragPointer = null;
  function positionOf(e) {
    const r = track.getBoundingClientRect();
    return clamp((e.clientX - r.left) / r.width);
  }
  function timelineHint(x) {
    const t = physical(x * S.duration);
    hint.textContent = stage(t).short + " · " + timeString(t) + " s";
    hint.hidden = false;
    hint.style.left = "clamp(55px," + x * 100 + "%,calc(100% - 55px))";
  }
  function movePlayhead(e) {
    const x = positionOf(e);
    timelineHint(x);
    const t = physical(x * S.duration);
    if (S.t !== t || S.playing || S.poster) seek(t);
  }
  // The keyboard still operates a native range. Pointer positions use the
  // full painted track so UA-specific thumb widths never shift the time.
  scrub.oninput = () => {
    if (dragPointer === null) seek(physical((+scrub.value / +scrub.max) * S.duration));
  };
  track.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0 || dragPointer !== null) return;
    e.preventDefault();
    dragPointer = e.pointerId;
    track.setPointerCapture(e.pointerId);
    track.classList.add("dragging");
    movePlayhead(e);
  };
  track.onpointermove = (e) => {
    if (dragPointer === e.pointerId) movePlayhead(e);
    else if (dragPointer === null && e.pointerType !== "touch") timelineHint(positionOf(e));
  };
  track.onpointerleave = () => {
    if (dragPointer === null) hint.hidden = true;
  };
  function finishScrub(e) {
    if (dragPointer !== e.pointerId) return;
    if (e.type === "pointerup") movePlayhead(e);
    dragPointer = null;
    if (track.hasPointerCapture(e.pointerId)) track.releasePointerCapture(e.pointerId);
    track.classList.remove("dragging");
    hint.hidden = true;
  }
  track.onpointerup = track.onpointercancel = track.onlostpointercapture = finishScrub;
  $("#reset3d").onclick = () => torus?.reset();
  for (const k of ["force", "zoom", "loop"])
    $("#" + k).onclick = () => {
      S[k] = !S[k];
      updateControls();
      Sim.clearMap();
      repaint();
    };
  function focus() {
    const active = $("#slice").classList.toggle("focused");
    $("#focus").innerHTML = icon(active ? "shrink" : "focus");
    $("#focus").title = active ? "收起截面" : "展开截面";
    repaint();
  }
  $("#focus").onclick = focus;
  $("#full").onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else document.documentElement.webkitRequestFullscreen();
    } catch {
      focus();
    }
  };
  document.addEventListener("fullscreenchange", () => {
    $("#full").innerHTML = icon(document.fullscreenElement ? "shrink" : "expand");
    repaint();
  });
  const modal = $("#modal");
  function show(title, body, video = false) {
    pause();
    $("#modalTitle").textContent = title;
    $("#modalBody").innerHTML = body;
    modal.classList.toggle("video", video);
    modal.showModal();
    modal.scrollTop = 0;
  }
  function info() {
    const report = E.report[0],
      m = report.flat,
      ref = E.ref[20];
    const mean = (k) => report.comparisons.reduce((x, v) => x + v[k], 0) / report.comparisons.length;
    const code = S.config + (S.end === "disrupt" ? "-disruption" : "");
    show(
      "模型、校验与数据",
      `
 <h3>这段演示如何计算</h3>
 <p>以 EAST 公开几何与第 156715 炮的 45 个时刻为参考。磁面来自轴对称 Grad–Shafranov 逆平衡求解，热储能和粒子数来自零维收支。电流程序、加热和加料属于输入。四种位形是对照算例，未复现某次放电的全部诊断信号。</p>
 <p>每种位形计算 348 个平衡时刻，网格间距 12.5 mm。浏览器在相邻结果间插值。演示速度按阶段变化，物理原速下 1 秒对应 1 秒。</p>
 <h3>下单零 · 5.109 s</h3>
 <table><tr><th>物理量</th><th>公开参考</th><th>模型</th></tr>
 <tr><td>等离子体电流 / kA</td><td>${fmt(ref.ip, 3)}</td><td>${fmt(m.ip, 3)}（输入）</td></tr>
 <tr><td>磁轴 R / m</td><td>${fmt(ref.axis[0], 4)}</td><td>${fmt(m.axis[0], 4)}</td></tr>
 <tr><td>磁轴 Z / m</td><td>${fmt(ref.axis[1], 4)}</td><td>${fmt(m.axis[1], 4)}</td></tr>
 <tr><td>极向 βₚ</td><td>${fmt(ref.bp, 3)}</td><td>${fmt(m.bp, 3)}</td></tr></table>
 <p>45 帧共 360 个边界点至模拟边界的平均距离为 <span class="num">${fmt(mean("boundary_mm"), 1)} mm</span>，最差一帧平均 ${fmt(Math.max(...report.comparisons.map((x) => x.boundary_mm)), 1)} mm。磁轴平均偏差 ${fmt(mean("axis_mm"), 1)} mm。参考数据也用于设定目标，以上是拟合一致性检查。</p>
 <button class="action" id="compare">叠加参考边界点 · 5.109 s</button>
 <h3>读图与适用范围</h3>
 <p>R 向右，Z 向上。亮青线是最外闭合磁面，黄色叉号为 X 点，橙色光点表示材料接触。内部颜色表示相对热压强，亮度随中心温度调整。光迹与三维绕线仅示意方向与结构，不代表粒子速度。三维剖视隐藏了前方部分线圈，TF 外壳为示意轮廓。</p>
 <h3>EAST 线圈编号与回路</h3>
 <p>14 个超导 PF 线圈接入 12 个独立回路。CS 和 DF 是其中两组的功能标识，图中保留 EAST 的 PF 编号。电流正号与等离子体电流同向。</p>
 <table><tr><th>功能</th><th>编号</th><th>主要作用</th></tr>
 <tr><td class="cs">中央螺管 CS</td><td>PF1–PF6</td><td>预磁、感应驱动与成形</td></tr>
 <tr><td class="df">上偏滤器场 DF</td><td>PF7 + PF9</td><td>串联，调节上部磁场</td></tr>
 <tr><td class="df">下偏滤器场 DF</td><td>PF8 + PF10</td><td>串联，调节下部磁场</td></tr>
 <tr><td class="outer">外侧 PF</td><td>PF11–PF14</td><td>位置、三角度与外边界</td></tr></table>
 <p>串联的两段电流相同，位置与匝数不同，各自的力单独计算。本模型将快速垂直控制线圈 IC1、IC2 电流设为零，TF 线圈电流按标称比例估算为 ${fmt(E.tf, 2)} kA。</p>
 <h3>怎样读力矢量</h3>
 <p>线圈分三类，紫色为中央螺管 CS，青色为偏滤器场线圈 DF，金色为外侧 PF。填色不透明度为当前电流绝对值除以本线圈在所选位形和结束方式下的全程峰值。电流过零时只保留轮廓，达到峰值时填满。电流方向看数值前的正负号。</p>
 <p>“受力”默认开启。编号和力箭头保持所属类别的颜色。点击“受力”可隐藏或重新显示箭头。</p>
 <p>磁轴到线圈中心的连线与最外闭合磁面相交，交点作为绘图起点。每个箭头表示对整个等离子体电流柱积分得到的径向广义力和垂直力，不能用来读取边界局部应力或线圈本体载荷。</p>
 <p>R 正向向右，Z 正向向上。箭长与合成幅值成正比。全景使用固定比例，放大视图在弱力阶段对全部箭头同步放大，图例显示当前标尺。点击箭头或线圈可查看分量。平顶阶段列出外部 PF 和内部合计的径向力。击穿和破裂等非平衡阶段不画受力箭头。</p>
 <p>零场仅指击穿区的极向场接近零。正常分支在 0.080 至 11.920 s 采用一系列准静态平衡。破裂从 7.500 s 开始，热猝灭取 0.7 ms，电流猝灭取 9 ms。未计算三维 MHD、涡流、热负荷与逃逸电子。请勿用此模型设计真实装置的放电控制。</p>
 <h3>导出与参考</h3>
 <div class="linkrow"><a download href="data/${code}.csv">当前方案 CSV</a><a href="data/validation.json" download>校验结果 JSON</a><a href="data/resolution.json" download>网格收敛</a><a href="README.md" target="_blank">模型说明</a></div>
 <div class="linkrow"><a href="https://github.com/TokFusionAI/PF_Feedforward_EAST" target="_blank" rel="noopener">装置与参考数据</a><a href="https://www-pub.iaea.org/mtcd/meetings/PDFplus/2010/cn180/cn180_papers/exs_p2-18.pdf" target="_blank" rel="noopener">EAST 启动实验</a><a href="https://doi.org/10.1088/1674-1056/24/2/025205" target="_blank" rel="noopener">破裂时间尺度</a></div>`,
    );
    $("#compare").onclick = () => {
      modal.close();
      S.zoom = true;
      configure("lsn", "normal");
      S.reference = true;
      seek(5.109);
      tab("waves");
      $("#overlay").hidden = false;
      $("#overlay").textContent = "关闭参考点 ×";
      $("#overlay").onclick = () => $("#hint").click();
      $("#hint").textContent = "粉色方块为最近参考帧的八个边界点 · 点击此处关闭对照";
      $("#hint").style.cursor = "pointer";
    };
  }
  $("#hint").onclick = () => {
    S.reference = false;
    $("#overlay").hidden = true;
    $("#hint").textContent = "空格播放或暂停　← → 逐帧　点击阶段跳转";
    $("#hint").style.cursor = "";
    repaint();
  };
  $("#info").onclick = info;
  $("#compareShapes").onclick = () => {
    const initial = S.t >= E.first && S.t <= E.last && !(S.end === "disrupt" && S.t > E.quench) ? S.t : 5.109;
    const ids = Object.keys(labels);
    modal.classList.add("comparison");
    show(
      "同一时刻的四种位形",
      `
   <div class="compareRow">
     <label for="compareTime">放电时间</label>
     <output id="compareValue"></output>
     <input id="compareTime" type="range" min="0.08" max="11.92" step="0.001" value="${initial}">
     <button type="button" class="action" id="flatCompare">平顶对照</button>
   </div>
   <div class="fourCards">${ids
     .map(
       (key) => `<button class="caseCard" data-case="${key}">
     <h3>${labels[key]} <small>${key.toUpperCase()}</small></h3>
     <div><canvas aria-label="${labels[key]}截面"></canvas></div>
     <dl></dl>
   </button>`,
     )
     .join("")}</div>
   <p>拖动时间条可同步查看四种正常放电方案。初期均为限制器位形，偏滤器方案在 1.30 s 形成 X 点。点击任一截面返回该方案。橙色光点表示材料接触，黄色叉号表示 X 点。</p>`,
    );
    const slider = $("#compareTime");
    function compare() {
      if (!modal.open || !slider.isConnected) return;
      const t = +slider.value,
        old = { ...S };
      $("#compareValue").textContent = fmt(t, 3) + " s";
      Object.assign(S, { force: false, zoom: true, end: "normal", reference: false, phase: t * 4 });
      for (const card of $$(".caseCard")) {
        const key = card.dataset.case;
        S.config = key;
        const f = sample(t);
        Sim.drawAlternative(f, card.querySelector("canvas"));
        const values = [
          ["边界", f.topology],
          ["拉长比 κ", fmt(f.k)],
          ["三角度 δ", fmt(f.delta)],
          ["安全因子 q₉₅", fmt(f.q95)],
          ["热储能 / kJ", fmt(f.w, 1)],
          ["外部径向力 / kN", signed(f.fpf[0])],
        ];
        card.querySelector("dl").innerHTML = values
          .map(([a, b]) => "<dt>" + a + "</dt><dd>" + b + "</dd>")
          .join("");
      }
      Object.assign(S, old);
      S.frame = sample();
    }
    for (const card of $$(".caseCard"))
      card.onclick = () => {
        const t = +slider.value;
        modal.close();
        configure(card.dataset.case, "normal");
        seek(t);
      };
    const obs = new ResizeObserver(compare);
    obs.observe($("#modalBody"));
    modal.addEventListener("close", () => obs.disconnect(), { once: true });
    slider.oninput = compare;
    $("#flatCompare").onclick = () => {
      slider.value = 5.109;
      compare();
    };
    compare();
  };
  $("#film").onclick = () => {
    show(
      "放电全过程 · 视频",
      `
  <video controls autoplay muted playsinline></video>
  <div class="linkrow"><a class="action" href="media/EAST.mp4" download>保存视频 MP4</a><span>含四种位形、正常降流与破裂慢放</span></div>`,
      true,
    );
    const video = $("#modalBody video");
    const stream = $("#app").dataset.hls;
    const original = "media/EAST.mp4";
    if (stream && location.protocol !== "file:" && video.canPlayType("application/vnd.apple.mpegurl")) {
      video.addEventListener("error", () => {
        if (video.isConnected) video.src = original;
      }, { once: true });
      video.src = stream;
    } else {
      video.src = original;
    }
  };
  $("#close").onclick = () => modal.close();
  modal.onclose = () => {
    const video = $("#modalBody video");
    if (video) {
      video.pause();
      video.removeAttribute("src");
      video.load();
    }
    $("#modalBody").innerHTML = "";
    modal.classList.remove("comparison");
    repaint();
  };
  modal.addEventListener("click", (e) => {
    const r = modal.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) modal.close();
  });
  document.addEventListener("keydown", (e) => {
    if (modal.open || e.target.matches("select,input")) return;
    if (e.code === "Escape" && $("#slice").classList.contains("focused")) focus();
    if (e.code === "Space") {
      e.preventDefault();
      play();
    }
    if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
      e.preventDefault();
      const arr = stream(),
        i = near(arr, S.t);
      const j = e.code === "ArrowRight" ? i + 1 : S.t - arr[i].t > 1e-8 ? i : i - 1;
      seek(arr[clamp(j, 0, arr.length - 1)].t);
    }
  });
  document.addEventListener("visibilitychange", () => {
    prev = 0;
  });
  new ResizeObserver(() => repaint()).observe($(".workspace"));
  window.addEventListener("resize", () => repaint());
  makeTimeline();
  updateControls();
  repaint();
  $("#startup").remove();
  Sim.ready = true;
  performance.mark("east-ready");
})();
