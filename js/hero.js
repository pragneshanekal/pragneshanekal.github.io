/* Spark job readout: a small physical plan + task timeline that "runs" on a loop.
   Hover a plan node to inspect a stage, hover a task bar to inspect a task,
   move across the timeline to scrub, toggle AQE to split the skewed partition. */
(() => {
  const svg = document.getElementById("job-svg");
  if (!svg) return;
  const NS = "http://www.w3.org/2000/svg";
  const readout = document.getElementById("readout");
  const statusEl = document.getElementById("job-status");
  const aqeBtn = document.getElementById("aqe");
  const aqeVal = document.getElementById("aqe-val");
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const el = (tag, attrs = {}, parent = svg) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    parent.appendChild(n);
    return n;
  };

  /* ---------- plan ---------- */
  const NODES = [
    { op: "Scan", sub: "delta.ads_events", stage: 0 },
    { op: "Filter", sub: "event_date=today", stage: 0 },
    { op: "Exchange", sub: "hash(customer_id)", stage: 1 },
    { op: "HashAggregate", sub: "sum(attrib_rev)", stage: 1 },
    { op: "Write", sub: "gold.attribution", stage: 2 },
  ];
  const STAGES = [
    { name: "Scan",  inKey: "input", inVal: "1.04B rows · 212 GB", spill: () => "0 B" },
    { name: "Aggregate",  inKey: "shuffle read", inVal: "38.6 GB", spill: (aqe) => (aqe ? "0 B" : "9.4 GB") },
    { name: "Write",  inKey: "output", inVal: "4.2M rows · 1.1 GB", spill: () => "0 B" },
  ];

  /* ---------- deterministic task generation + scheduling ---------- */
  const CORES = 6;
  function rng(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function buildJob(aqe) {
    const r = rng(42);
    const raw = [[], [], []];
    for (let i = 0; i < 18; i++) raw[0].push({ part: i, dur: 3.4 + r() * 2.2 });
    const SKEW_PART = 7;
    for (let i = 0; i < 18; i++) {
      const dur = 2.5 + r() * 1.6;
      if (i !== SKEW_PART) raw[1].push({ part: i, dur });
    }
    if (aqe) {
      for (let k = 0; k < 6; k++) raw[1].unshift({ part: SKEW_PART, sub: k + 1, dur: 3.5 + r() * 0.6, split: true });
    } else {
      raw[1].unshift({ part: SKEW_PART, dur: 22, skew: true });
    }
    for (let i = 0; i < 6; i++) raw[2].push({ part: i, dur: 1.4 + r() * 1.0 });

    const tasks = [];
    const stageSpan = [];
    let barrier = 0;
    raw.forEach((list, s) => {
      const free = new Array(CORES).fill(barrier);
      let end = barrier;
      list.forEach((t) => {
        let core = 0;
        for (let c = 1; c < CORES; c++) if (free[c] < free[core]) core = c;
        const task = { ...t, stage: s, core, start: free[core] };
        task.end = task.start + task.dur;
        free[core] = task.end;
        end = Math.max(end, task.end);
        tasks.push(task);
      });
      stageSpan.push({ start: barrier, end });
      barrier = end;
    });
    // per-stage duration stats
    const stats = stageSpan.map((span, s) => {
      const d = tasks.filter((t) => t.stage === s).map((t) => t.dur).sort((a, b) => a - b);
      const p50 = d[Math.floor(d.length / 2)];
      return { ...span, n: d.length, p50, max: d[d.length - 1], skew: d[d.length - 1] / p50 };
    });
    return { tasks, stats, total: barrier };
  }

  /* ---------- static layout ---------- */
  const X0 = 60, X1 = 628, LANE_Y = 132, LANE_H = 22, LANE_GAP = 6;
  const SCALE_T = buildJob(false).total * 1.03; // fixed scale so AQE visibly finishes earlier
  const tx = (t) => X0 + (t / SCALE_T) * (X1 - X0);

  // arrow marker
  const defs = el("defs");
  const m = el("marker", { id: "arr", viewBox: "0 0 8 8", refX: 7, refY: 4, markerWidth: 6, markerHeight: 6, orient: "auto" }, defs);
  el("path", { d: "M0,0 L8,4 L0,8 z", fill: "rgba(255,255,255,.35)" }, m);

  const NW = 108, NH = 42, NY = 36, GAP = 18, NX0 = 14;
  const nx = (i) => NX0 + i * (NW + GAP);
  // stage frames
  [[0, 1], [2, 3], [4, 4]].forEach(([a, b], s) => {
    el("rect", { class: "stage-frame", x: nx(a) - 6, y: NY - 8, width: nx(b) + NW - nx(a) + 12, height: NH + 16, rx: 10 });
    el("text", { class: "stage-lbl", x: nx(a) - 2, y: NY - 13 }).textContent = `STAGE ${s}`;
  });
  const edges = [];
  for (let i = 0; i < NODES.length - 1; i++) {
    edges.push({
      stage: NODES[i + 1].stage,
      node: el("line", { class: "edge", x1: nx(i) + NW, y1: NY + NH / 2, x2: nx(i + 1) - 2, y2: NY + NH / 2, "marker-end": "url(#arr)" }),
    });
  }
  const nodeGroups = NODES.map((n, i) => {
    const g = el("g", { class: "n-g", tabindex: 0, role: "button", "aria-label": `${n.op}, stage ${n.stage}` });
    el("rect", { class: "n-box", x: nx(i), y: NY, width: NW, height: NH, rx: 7 }, g);
    el("text", { class: "n-op", x: nx(i) + 7, y: NY + 17 }, g).textContent = n.op;
    el("text", { class: "n-sub", x: nx(i) + 7, y: NY + 32 }, g).textContent = n.sub;
    g.addEventListener("mouseenter", () => focusStage(n.stage));
    g.addEventListener("focus", () => focusStage(n.stage));
    g.addEventListener("mouseleave", () => focusStage(null));
    g.addEventListener("blur", () => focusStage(null));
    return g;
  });

  // lanes + axis
  for (let c = 0; c < CORES; c++) {
    const y = LANE_Y + c * (LANE_H + LANE_GAP);
    el("rect", { class: "lane", x: X0, y, width: X1 - X0, height: LANE_H, rx: 3 });
    el("text", { class: "lane-lbl", x: 14, y: y + 15 }).textContent = `core ${c + 1}`;
  }
  const axisY = LANE_Y + CORES * (LANE_H + LANE_GAP) + 4;
  for (let s = 0; s <= SCALE_T; s += 5) {
    el("line", { class: "tick", x1: tx(s), x2: tx(s), y1: LANE_Y - 6, y2: axisY });
    el("text", { class: "axis", x: tx(s) - 4, y: axisY + 12 }).textContent = `${s}s`;
  }
  el("text", { class: "axis", x: 14, y: LANE_Y - 10 }).textContent = "TASKS";
  const taskLayer = el("g");
  const playhead = el("line", { class: "playhead", x1: X0, x2: X0, y1: LANE_Y - 8, y2: axisY });
  const phLbl = el("text", { class: "ph-lbl", x: X0 + 4, y: LANE_Y - 10 });
  // invisible scrub surface sits under the task hit-areas
  const scrub = el("rect", { x: X0, y: LANE_Y - 12, width: X1 - X0, height: axisY - LANE_Y + 12, fill: "transparent" });
  svg.insertBefore(scrub, taskLayer);

  /* ---------- dynamic state ---------- */
  let raf = null, aqe = false, job, bars, t = 0, hoverStage = null, hoverTask = null, scrubbing = false, last = 0, hold = 0;

  function drawTasks() {
    taskLayer.textContent = "";
    bars = job.tasks.map((task) => {
      const y = LANE_Y + task.core * (LANE_H + LANE_GAP) + 3;
      const h = LANE_H - 6;
      const x = tx(task.start), w = Math.max(2, tx(task.end) - x - 1.5);
      const bg = el("rect", { class: "t-bg", x, y, width: w, height: h, rx: 2.5 }, taskLayer);
      const fill = el("rect", { class: `t-fill ${task.skew ? "t-skew" : "t-s" + task.stage}`, x, y, width: 0, height: h, rx: 2.5 }, taskLayer);
      if (task.skew) {
        el("text", { class: "skew-note", x: x + 8, y: y + 11.5, fill: "#fff", "pointer-events": "none" }, taskLayer)
          .textContent = "straggler · partition 7 · customer_id = NULL";
      }
      const hit = el("rect", { class: "t-hit", x, y: y - 3, width: w, height: h + 6 }, taskLayer);
      hit.addEventListener("mouseenter", () => { hoverTask = task; bg.classList.add("t-hl"); render(); });
      hit.addEventListener("mouseleave", () => { hoverTask = null; bg.classList.remove("t-hl"); render(); });
      return { task, bg, fill, x, w };
    });
  }

  function setJob() {
    job = buildJob(aqe);
    drawTasks();
    t = reduce ? job.total : 0;
    hold = 0;
    render();
  }

  const fmt = (s) => `${s.toFixed(1)}s`;
  function stageAt(time) {
    for (let s = 0; s < job.stats.length; s++) if (time < job.stats[s].end) return s;
    return job.stats.length - 1;
  }

  function cells() {
    if (hoverTask) {
      const k = hoverTask, st = job.stats[k.stage];
      const ratio = k.dur / st.p50;
      const part = k.split ? `${k.part}.${k.sub} (split)` : k.skew ? `${k.part} (NULL key)` : `${k.part}`;
      const rows = Math.round((k.skew ? 41.2 : k.split ? 6.9 : 2.3 * (k.dur / st.p50)) * 10) / 10;
      return [
        ["stage", `${k.stage} · ${STAGES[k.stage].name}`],
        ["partition", part, k.skew ? "hot" : k.split ? "good" : ""],
        ["core", `core ${k.core + 1}`],
        ["duration", fmt(k.dur), k.skew ? "hot" : ""],
        ["records", `${rows}M`],
        ["spill", k.skew ? "9.4 GB" : "0 B", k.skew ? "hot" : ""],
        ["vs p50", `${ratio.toFixed(1)}×`, ratio > 3 ? "hot" : "good"],
        ["window", `${k.start.toFixed(1)}–${fmt(k.end)}`],
      ];
    }
    const s = hoverStage ?? stageAt(t);
    const st = job.stats[s], meta = STAGES[s];
    const done = job.tasks.filter((x) => x.stage === s && x.end <= t).length;
    const status = t >= st.end ? "succeeded" : t >= st.start ? "running" : "pending";
    return [
      ["stage", `${s} · ${meta.name}`],
      ["status", status, status === "succeeded" ? "good" : status === "running" ? "hot" : ""],
      ["tasks", `${done} / ${st.n}`],
      ["job wall", `${Math.min(t, job.total).toFixed(1)} / ${fmt(job.total)}`],
      [meta.inKey, meta.inVal],
      ["spill", meta.spill(aqe), meta.spill(aqe) !== "0 B" ? "hot" : ""],
      ["p50 / max", `${st.p50.toFixed(1)} / ${fmt(st.max)}`],
      ["skew", `${st.skew.toFixed(1)}×`, st.skew > 3 ? "hot" : "good"],
    ];
  }

  function render() {
    for (const b of bars) {
      const p = Math.min(Math.max(t - b.task.start, 0), b.task.dur) / b.task.dur;
      b.fill.setAttribute("width", (b.w * p).toFixed(1));
      const dim = hoverStage !== null && b.task.stage !== hoverStage;
      b.bg.style.opacity = b.fill.style.opacity = dim ? 0.25 : 1;
    }
    const px = tx(Math.min(t, job.total));
    playhead.setAttribute("x1", px); playhead.setAttribute("x2", px);
    phLbl.setAttribute("x", Math.min(px + 4, X1 - 34));
    phLbl.textContent = fmt(Math.min(t, job.total));
    const running = t < job.total ? stageAt(t) : -1;
    edges.forEach((e) => e.node.classList.toggle("flow", e.stage === running));
    nodeGroups.forEach((g, i) => g.classList.toggle("hl", hoverStage === NODES[i].stage));

    if (t >= job.total) {
      statusEl.textContent = `succeeded · ${fmt(job.total)}`;
      statusEl.classList.add("ok");
    } else {
      statusEl.textContent = `running · stage ${running}`;
      statusEl.classList.remove("ok");
    }
    readout.innerHTML = cells()
      .map(([k, v, c]) => `<div><dt>${k}</dt><dd class="${c || ""}">${v}</dd></div>`)
      .join("");
  }

  function focusStage(s) { hoverStage = s; render(); }

  /* ---------- interaction ---------- */
  const toTime = (evt) => {
    const pt = svg.createSVGPoint();
    pt.x = evt.clientX; pt.y = evt.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: p.x, y: p.y };
  };
  svg.addEventListener("pointermove", (e) => {
    const p = toTime(e);
    const inTimeline = p.x >= X0 && p.x <= X1 && p.y >= LANE_Y - 12 && p.y <= axisY;
    if (inTimeline) {
      scrubbing = true;
      t = Math.min(((p.x - X0) / (X1 - X0)) * SCALE_T, job.total);
      render();
    } else if (scrubbing) {
      scrubbing = false;
    }
  });
  svg.addEventListener("pointerleave", () => { scrubbing = false; });

  aqeBtn.addEventListener("click", () => {
    aqe = !aqe;
    aqeBtn.setAttribute("aria-pressed", String(aqe));
    aqeVal.textContent = String(aqe);
    setJob();
  });

  /* ---------- loop ---------- */
  const SPEED = 4.2; // simulated seconds per real second
  function frame(now) {
    const dt = last ? (now - last) / 1000 : 0;
    last = now;
    if (!scrubbing && !document.hidden) {
      if (t < job.total) {
        t = Math.min(t + dt * SPEED, job.total);
        render();
      } else if ((hold += dt) > 2.5) {
        hold = 0; t = 0; render();
      }
    }
    raf = requestAnimationFrame(frame);
  }

  setJob();
  if (!reduce) {
    // only animate while the widget is on screen
    new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && raf === null) { last = 0; raf = requestAnimationFrame(frame); }
      else if (!entry.isIntersecting && raf !== null) { cancelAnimationFrame(raf); raf = null; }
    }).observe(svg);
  }
})();
