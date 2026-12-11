(() => {
  const NS = "http://www.w3.org/2000/svg";
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.documentElement.classList.add("js");

  /* ---- mini pipeline diagrams on project cards: data-flow="A,B,C" ---- */
  document.querySelectorAll(".flow[data-flow]").forEach((host) => {
    const steps = host.dataset.flow.split(",").map((s) => s.trim());
    const CH = 5.9, PAD = 14, GAP = 20, H = 64, BH = 24, BY = (H - BH) / 2;
    const widths = steps.map((s) => s.length * CH + PAD);
    const W = widths.reduce((a, b) => a + b, 0) + GAP * (steps.length - 1) + 4;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "xMinYMid meet");
    svg.setAttribute("aria-hidden", "true");
    const mk = (tag, attrs) => {
      const n = document.createElementNS(NS, tag);
      for (const k in attrs) n.setAttribute(k, attrs[k]);
      svg.appendChild(n);
      return n;
    };
    let x = 2;
    const mids = [];
    steps.forEach((s, i) => {
      mk("rect", { class: "f-box", x, y: BY, width: widths[i], height: BH, rx: 5 });
      mk("text", { class: "f-txt", x: x + PAD / 2, y: BY + 15.5 }).textContent = s;
      mids.push([x, x + widths[i]]);
      if (i < steps.length - 1) {
        mk("line", { x1: x + widths[i] + 2, x2: x + widths[i] + GAP - 2, y1: H / 2, y2: H / 2, stroke: "rgba(255,255,255,.25)" });
      }
      x += widths[i] + GAP;
    });
    if (!reduce) {
      // a record travelling along the pipeline
      const dot = mk("circle", { class: "f-dot", r: 3, cx: 0, cy: 0 });
      const anim = document.createElementNS(NS, "animateMotion");
      anim.setAttribute("dur", `${1.1 * steps.length}s`);
      anim.setAttribute("repeatCount", "indefinite");
      anim.setAttribute("path", `M${mids[0][0] + 4},${BY - 6} L${mids[mids.length - 1][1] - 4},${BY - 6}`);
      dot.appendChild(anim);
    }
    host.appendChild(svg);
  });

  /* ---- reveal on scroll ---- */
  const cards = document.querySelectorAll(".section .card, .stats > div");
  if (!reduce && "IntersectionObserver" in window) {
    cards.forEach((c) => c.classList.add("reveal"));
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    cards.forEach((c) => io.observe(c));
  }

  /* ---- active nav link ---- */
  const links = new Map([...document.querySelectorAll(".nav ul a")].map((a) => [a.getAttribute("href").slice(1), a]));
  const spy = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      links.forEach((a) => a.classList.remove("active"));
      links.get(e.target.id)?.classList.add("active");
    });
  }, { rootMargin: "-45% 0px -50% 0px" });
  links.forEach((_, id) => { const s = document.getElementById(id); if (s) spy.observe(s); });
})();
