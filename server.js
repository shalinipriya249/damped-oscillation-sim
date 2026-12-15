const express = require("express");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;
const DB = path.join(__dirname, "data", "experiments.json");

app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));

/* ---------- tiny JSON "database" ---------- */
const readDb = async () => { try { return JSON.parse(await fs.readFile(DB, "utf8")); } catch { return []; } };
const writeDb = async (d) => { await fs.mkdir(path.dirname(DB), { recursive: true }); await fs.writeFile(DB, JSON.stringify(d, null, 2)); };
const num = (v, lo, hi) => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const bad = (res, msg) => res.status(400).json({ error: msg });

/* ---------- physics ---------- */
function analyse({ m, k, b }) {
  const w0 = Math.sqrt(k / m), gamma = b / (2 * m), disc = w0 * w0 - gamma * gamma;
  const critical = Math.abs(b * b - 4 * m * k) < 1e-3 * 4 * m * k;
  const regime = critical ? "critically damped" : b * b < 4 * m * k ? "underdamped" : "overdamped";
  const out = { regime, w0, gamma, wd: null, T: null, delta: null, tau: b > 0 ? 2 * m / b : null, Q: b > 0 ? m * w0 / b : null };
  if (regime === "underdamped") { out.wd = Math.sqrt(disc); out.T = 2 * Math.PI / out.wd; out.delta = gamma * out.T; }
  return out;
}

/* ---------- API ---------- */
app.get("/api/health", (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// Theory: derived quantities for given parameters
app.post("/api/analyze", (req, res) => {
  const { m, k, b } = req.body || {};
  if (!num(m, 0.1, 100) || !num(k, 0.1, 1000) || !num(b, 0, 100)) return bad(res, "m, k, b out of range");
  res.json(analyse({ m, k, b }));
});

// Experiment: estimate b from measured peaks [[t, A], ...]  (same steps as the slide pseudocode)
app.post("/api/analyze/peaks", (req, res) => {
  const { m, peaks } = req.body || {};
  if (!num(m, 0.1, 100) || !Array.isArray(peaks) || peaks.length < 2 || peaks.length > 500) return bad(res, "Need m and 2 to 500 peaks");
  if (!peaks.every((p) => Array.isArray(p) && num(p[0], 0, 1e6) && num(p[1], 1e-9, 1e6))) return bad(res, "Peaks must be [t, A] pairs with A > 0");
  let dSum = 0, tSum = 0;
  for (let i = 0; i < peaks.length - 1; i++) {
    dSum += Math.log(peaks[i][1] / peaks[i + 1][1]);
    tSum += peaks[i + 1][0] - peaks[i][0];
  }
  const n = peaks.length - 1, delta = dSum / n, T = tSum / n;
  if (T <= 0) return bad(res, "Peak times must increase");
  const b = (2 * m * delta) / T;
  res.json({ peaks: peaks.length, delta, T, b, tau: b > 0 ? (2 * m) / b : null });
});

// Saved experiments
app.get("/api/experiments", async (req, res) => {
  const all = await readDb();
  res.json(all.map(({ samples, ...rest }) => ({ ...rest, points: samples.length })).reverse());
});

app.post("/api/experiments", async (req, res) => {
  const { name, params, samples } = req.body || {};
  if (!params || !num(params.m, 0.1, 100) || !num(params.k, 0.1, 1000) || !num(params.b, 0, 100) || !num(params.x0, 0, 5)) return bad(res, "Invalid params");
  if (!Array.isArray(samples) || samples.length < 2 || samples.length > 2000 || !samples.every((s) => Array.isArray(s) && num(s[0], 0, 1e6) && num(s[1], -100, 100))) return bad(res, "Invalid samples");
  const record = { id: crypto.randomUUID(), name: String(name || "Untitled run").slice(0, 60), createdAt: new Date().toISOString(), params, samples };
  const all = await readDb();
  all.push(record);
  await writeDb(all);
  res.status(201).json({ id: record.id });
});

app.get("/api/experiments/:id/csv", async (req, res) => {
  const rec = (await readDb()).find((r) => r.id === req.params.id);
  if (!rec) return res.status(404).json({ error: "Not found" });
  const csv = "t_s,x_m\n" + rec.samples.map((s) => s.join(",")).join("\n");
  res.set({ "Content-Type": "text/csv", "Content-Disposition": `attachment; filename="run-${rec.id.slice(0, 8)}.csv"` }).send(csv);
});

app.delete("/api/experiments/:id", async (req, res) => {
  const all = await readDb();
  const next = all.filter((r) => r.id !== req.params.id);
  if (next.length === all.length) return res.status(404).json({ error: "Not found" });
  await writeDb(next);
  res.json({ ok: true });
});

app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: "Server error" }); });
app.listen(PORT, () => console.log(`Damped Oscillation Lab running at http://localhost:${PORT}`));
