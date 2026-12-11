# pragneshanekal.github.io

My personal site. It's plain HTML, CSS and a little JS, with no build step, hosted on GitHub Pages.

The hero is a small interactive **Spark job readout**: a five-operator physical plan above a task timeline across six cores. Hover a plan node to inspect a stage or a task bar to inspect a task. Move across the timeline to scrub. Flip `spark.sql.adaptive.skewJoin.enabled` to see AQE split the skewed `customer_id = NULL` partition and finish the job earlier. The job data is generated deterministically in `js/hero.js`, so nothing is live.

```
index.html        all sections
css/style.css     design tokens (accent colour lives in --accent), layout
js/hero.js        Spark plan + task timeline + readout
js/main.js        project mini-diagrams, reveal-on-scroll, nav highlight
assets/resume.pdf
```

Run it locally:

```bash
python3 -m http.server 8000
```
