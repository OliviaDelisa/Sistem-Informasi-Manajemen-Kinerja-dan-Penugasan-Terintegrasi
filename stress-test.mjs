import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_URL = process.env.BASE_URL || "http://127.0.0.1:5000";
const REQUEST_TIMEOUT_MS = 10000;

const PHASES = [
    { name: "Warm-up", vus: 25, durationSec: 10 },
    { name: "Normal Peak", vus: 100, durationSec: 15 },
    { name: "Stress 1", vus: 200, durationSec: 15 },
    { name: "Stress 2", vus: 350, durationSec: 15 },
    { name: "Extreme", vus: 500, durationSec: 15 },
    { name: "Cool-down (Recovery)", vus: 25, durationSec: 10 },
];

const MIX = [
    { key: "GET /api/penugasan", weight: 45, method: "GET", path: "/api/penugasan" },
    { key: "GET /api/audit", weight: 30, method: "GET", path: "/api/audit?page=1&limit=50" },
    { key: "POST /api/auth/login", weight: 25, method: "POST", path: "/api/auth/login" },
];

function readEnvValue(filePath, key) {
    try {
        const content = fs.readFileSync(filePath, "utf8");
        for (const line of content.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#")) continue;
            const eqIdx = trimmed.indexOf("=");
            if (eqIdx === -1) continue;
            const k = trimmed.slice(0, eqIdx).trim();
            if (k === key) {
                return trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, "");
            }
        }
    } catch {
        // ignore
    }
    return "";
}

const DEMO_USERNAME = process.env.STRESS_TEST_USER || "superadmin@fti.unand.ac.id";
const DEMO_PASSWORD =
    process.env.STRESS_TEST_PASSWORD ||
    readEnvValue(path.join(__dirname, "frontend", ".env.local"), "VITE_LOCAL_DEMO_PASSWORD") ||
    readEnvValue(path.join(__dirname, "frontend", ".env"), "VITE_LOCAL_DEMO_PASSWORD");

const parsedBase = new URL(BASE_URL);
const httpAgent = new http.Agent({
    keepAlive: true,
    maxSockets: 600,
    maxFreeSockets: 128,
    timeout: REQUEST_TIMEOUT_MS,
});

function sendHttpRequest({ method, urlPath, headers = {}, body = null }) {
    return new Promise((resolve) => {
        const start = performance.now();
        let settled = false;
        const done = (result) => {
            if (settled) return;
            settled = true;
            resolve(result);
        };

        const reqHeaders = {
            "Accept-Encoding": "gzip",
            ...headers,
        };
        if (body !== null) {
            reqHeaders["Content-Type"] = "application/json";
            reqHeaders["Content-Length"] = Buffer.byteLength(body);
        }

        const req = http.request(
            {
                hostname: parsedBase.hostname,
                port: Number(parsedBase.port) || 80,
                path: urlPath,
                method,
                headers: reqHeaders,
                agent: httpAgent,
                timeout: REQUEST_TIMEOUT_MS,
            },
            (res) => {
                const chunks = [];
                res.on("data", (chunk) => chunks.push(chunk));
                res.on("end", () => {
                    const ms = performance.now() - start;
                    const status = res.statusCode || 0;
                    const ok = status >= 200 && status < 300;
                    done({
                        ok,
                        status,
                        errorCode: ok ? null : `HTTP_${status}`,
                        ms,
                        bodyBuffer: Buffer.concat(chunks),
                    });
                });
                res.on("error", (err) => {
                    done({
                        ok: false,
                        status: 0,
                        errorCode: err.code || "RES_ERROR",
                        ms: performance.now() - start,
                        bodyBuffer: null,
                    });
                });
            }
        );

        req.on("timeout", () => {
            req.destroy();
            done({
                ok: false,
                status: 0,
                errorCode: "ETIMEDOUT",
                ms: performance.now() - start,
                bodyBuffer: null,
            });
        });

        req.on("error", (err) => {
            done({
                ok: false,
                status: 0,
                errorCode: err.code || "NET_ERROR",
                ms: performance.now() - start,
                bodyBuffer: null,
            });
        });

        if (body !== null) req.write(body);
        req.end();
    });
}

function percentile(sorted, p) {
    if (!sorted.length) return 0;
    const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
    return sorted[idx];
}

function summarizeBucket(latencies, total, errors, errorCodes, durationSec) {
    latencies.sort((a, b) => a - b);
    const sum = latencies.reduce((acc, v) => acc + v, 0);
    const avg = latencies.length ? sum / latencies.length : 0;
    return {
        totalReq: total,
        rps: Number((total / durationSec).toFixed(2)),
        avgMs: Number(avg.toFixed(2)),
        p95Ms: Number(percentile(latencies, 95).toFixed(2)),
        p99Ms: Number(percentile(latencies, 99).toFixed(2)),
        maxMs: Number((latencies[latencies.length - 1] || 0).toFixed(2)),
        errorCount: errors,
        errorRatePct: total ? Number(((errors / total) * 100).toFixed(2)) : 0,
        errorCodes,
    };
}

function pickEndpoint() {
    const r = Math.random() * 100;
    let acc = 0;
    for (const item of MIX) {
        acc += item.weight;
        if (r < acc) return item;
    }
    return MIX[0];
}

async function runPhase(phase, authCtx) {
    const endTime = performance.now() + phase.durationSec * 1000;
    const allLatencies = [];
    let totalReq = 0;
    let errorCount = 0;
    const errorCodes = {};

    const perEndpoint = {};
    for (const ep of MIX) {
        perEndpoint[ep.key] = { latencies: [], total: 0, errors: 0, errorCodes: {} };
    }

    const loginBody = JSON.stringify({
        username: authCtx.username,
        password: authCtx.password,
    });
    const authHeaders = { "x-user-id": String(authCtx.userId) };

    async function worker() {
        while (performance.now() < endTime) {
            const ep = pickEndpoint();
            const res = await sendHttpRequest({
                method: ep.method,
                urlPath: ep.path,
                headers: ep.method === "GET" ? authHeaders : {},
                body: ep.method === "POST" ? loginBody : null,
            });

            totalReq += 1;
            allLatencies.push(res.ms);
            const epStats = perEndpoint[ep.key];
            epStats.total += 1;
            epStats.latencies.push(res.ms);

            if (!res.ok) {
                errorCount += 1;
                errorCodes[res.errorCode] = (errorCodes[res.errorCode] || 0) + 1;
                epStats.errors += 1;
                epStats.errorCodes[res.errorCode] = (epStats.errorCodes[res.errorCode] || 0) + 1;
            }
        }
    }

    const startWall = performance.now();
    await Promise.all(Array.from({ length: phase.vus }, () => worker()));
    const actualSec = Math.max(0.1, (performance.now() - startWall) / 1000);

    const overall = summarizeBucket(allLatencies, totalReq, errorCount, errorCodes, actualSec);
    const breakdown = {};
    for (const ep of MIX) {
        const s = perEndpoint[ep.key];
        breakdown[ep.key] = summarizeBucket(s.latencies, s.total, s.errors, s.errorCodes, actualSec);
    }

    return {
        phase: phase.name,
        vus: phase.vus,
        durationSec: phase.durationSec,
        actualDurationSec: Number(actualSec.toFixed(2)),
        ...overall,
        breakdown,
    };
}

function analyzeResults(phaseResults) {
    const loadPhases = phaseResults.slice(0, 5); // Warm-up -> Extreme
    const warmup = phaseResults[0];
    const cooldown = phaseResults[phaseResults.length - 1];

    // Kapasitas stabil maksimal: fase beban tertinggi dengan errorRate < 1% dan p95 < 2000ms
    let maxStable = null;
    let breakingPoint = null;
    for (const p of loadPhases) {
        const isStable = p.errorRatePct < 1 && p.p95Ms < 2000;
        if (isStable && !breakingPoint) {
            maxStable = p;
        } else if (!isStable && !breakingPoint) {
            breakingPoint = p;
        }
    }

    // Status pemulihan (Cool-down 25 VUs vs Warm-up 25 VUs)
    const recoveredCleanly =
        cooldown.errorRatePct === 0 &&
        cooldown.p95Ms <= Math.max(500, warmup.p95Ms * 2);
    const recoveryStatus = recoveredCleanly
        ? "PULIH SEMPURNA (Healthy Recovery)"
        : cooldown.errorRatePct < 1
          ? "PULIH PARSIAL (Latensi Sisa Meningkat)"
          : "GAGAL PULIH (Degraded)";

    // Endpoint pertama yang menjadi bottleneck (p95 tertinggi atau error pertama)
    const targetPhaseForBottleneck = breakingPoint || loadPhases[loadPhases.length - 1];
    let firstBottleneck = { endpoint: "-", p95Ms: 0, errorRatePct: 0, phase: targetPhaseForBottleneck.phase };
    for (const [epKey, stats] of Object.entries(targetPhaseForBottleneck.breakdown)) {
        if (
            stats.errorRatePct > firstBottleneck.errorRatePct ||
            (stats.errorRatePct === firstBottleneck.errorRatePct && stats.p95Ms > firstBottleneck.p95Ms)
        ) {
            firstBottleneck = {
                endpoint: epKey,
                p95Ms: stats.p95Ms,
                errorRatePct: stats.errorRatePct,
                phase: targetPhaseForBottleneck.phase,
            };
        }
    }

    return {
        maxStableCapacity: maxStable
            ? `${maxStable.vus} VUs (${maxStable.phase} — ${maxStable.rps} RPS, p95 ${maxStable.p95Ms} ms, Error ${maxStable.errorRatePct}%)`
            : "Di bawah 25 VUs",
        breakingPoint: breakingPoint
            ? `${breakingPoint.vus} VUs (${breakingPoint.phase} — p95 ${breakingPoint.p95Ms} ms, Error ${breakingPoint.errorRatePct}%)`
            : "Tidak Terjadi Breaking Point hingga 500 VUs (Stabil Penuh)",
        recoveryStatus,
        cooldownSummary: `p95 ${cooldown.p95Ms} ms (Warm-up: ${warmup.p95Ms} ms), Error ${cooldown.errorRatePct}%`,
        firstBottleneck,
    };
}

function formatErrorCodes(codes) {
    const entries = Object.entries(codes || {});
    if (!entries.length) return "-";
    return entries.map(([k, v]) => `${k}: ${v}`).join(", ");
}

function buildMarkdownReport(report) {
    const lines = [];
    lines.push("# Laporan Stress & Recovery Test — Backend SIM-KP FTI UNAND");
    lines.push("");
    lines.push(`- **Waktu Uji:** ${report.meta.timestamp}`);
    lines.push(`- **Target Server:** \`${report.meta.baseUrl}\``);
    lines.push(`- **Campuran Beban:** GET /api/penugasan (45%), GET /api/audit (30%), POST /api/auth/login (25%)`);
    lines.push("");
    lines.push("## 1. Ringkasan Eksekutif");
    lines.push("");
    lines.push("| Metrik | Hasil |");
    lines.push("| --- | --- |");
    lines.push(`| Kapasitas Stabil Maksimal | ${report.summary.maxStableCapacity} |`);
    lines.push(`| Titik Patah (Breaking Point) | ${report.summary.breakingPoint} |`);
    lines.push(`| Status Pemulihan (Recovery) | ${report.summary.recoveryStatus} (${report.summary.cooldownSummary}) |`);
    lines.push(
        `| Endpoint Bottleneck Pertama | \`${report.summary.firstBottleneck.endpoint}\` pada fase ${report.summary.firstBottleneck.phase} (p95: ${report.summary.firstBottleneck.p95Ms} ms, Error: ${report.summary.firstBottleneck.errorRatePct}%) |`
    );
    lines.push("");
    lines.push("## 2. Hasil Pengujian per Fase");
    lines.push("");
    lines.push("| Fase | VUs | Durasi | Total Req | RPS | Avg (ms) | p95 (ms) | p99 (ms) | Error Rate | Rincian Error |");
    lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |");
    for (const p of report.phases) {
        lines.push(
            `| ${p.phase} | ${p.vus} | ${p.durationSec}s | ${p.totalReq} | ${p.rps} | ${p.avgMs} | ${p.p95Ms} | ${p.p99Ms} | ${p.errorRatePct}% | ${formatErrorCodes(p.errorCodes)} |`
        );
    }
    lines.push("");
    lines.push("## 3. Breakdown per Endpoint di Setiap Fase");
    lines.push("");
    lines.push("| Fase | VUs | Endpoint | Total Req | RPS | Avg (ms) | p95 (ms) | p99 (ms) | Error Rate |");
    lines.push("| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |");
    for (const p of report.phases) {
        for (const [epKey, st] of Object.entries(p.breakdown)) {
            lines.push(
                `| ${p.phase} | ${p.vus} | \`${epKey}\` | ${st.totalReq} | ${st.rps} | ${st.avgMs} | ${st.p95Ms} | ${st.p99Ms} | ${st.errorRatePct}% |`
            );
        }
    }
    lines.push("");
    return lines.join("\n");
}

function buildSvgLineChart({ title, labels, values, unit, color, threshold = null }) {
    const w = 540;
    const h = 230;
    const padL = 56;
    const padR = 24;
    const padT = 36;
    const padB = 42;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const maxVal = Math.max(10, ...values, threshold || 0) * 1.15;

    const coords = values.map((v, i) => {
        const x = padL + (labels.length > 1 ? (i / (labels.length - 1)) * plotW : plotW / 2);
        const y = padT + plotH - (v / maxVal) * plotH;
        return { x, y, v, label: labels[i] };
    });

    const polyPoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
    const areaPoints = `${padL},${padT + plotH} ${polyPoints} ${padL + plotW},${padT + plotH}`;

    const gridLines = [0, 0.25, 0.5, 0.75, 1]
        .map((ratio) => {
            const y = padT + plotH - ratio * plotH;
            const val = Math.round(maxVal * ratio);
            return `
                <line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1"/>
                <text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="#64748b">${val}</text>
            `;
        })
        .join("");

    const thresholdLine =
        threshold !== null
            ? (() => {
                  const ty = padT + plotH - (threshold / maxVal) * plotH;
                  return `
                    <line x1="${padL}" y1="${ty.toFixed(1)}" x2="${w - padR}" y2="${ty.toFixed(1)}" stroke="#dc2626" stroke-width="1.2" stroke-dasharray="4 4"/>
                    <text x="${w - padR - 4}" y="${(ty - 5).toFixed(1)}" text-anchor="end" font-size="10" fill="#dc2626">Batas ${threshold} ${unit}</text>
                  `;
              })()
            : "";

    const dots = coords
        .map(
            (c) => `
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.5" fill="${color}" stroke="#ffffff" stroke-width="2"/>
            <text x="${c.x.toFixed(1)}" y="${(c.y - 10).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="600" fill="#0f172a">${c.v}</text>
            <text x="${c.x.toFixed(1)}" y="${h - 14}" text-anchor="middle" font-size="10" fill="#475569">${c.label}</text>
        `
        )
        .join("");

    return `
        <svg viewBox="0 0 ${w} ${h}" width="100%" height="auto" role="img" aria-label="${title}">
            <text x="${padL}" y="20" font-size="13" font-weight="700" fill="#0f172a">${title} (${unit})</text>
            ${gridLines}
            ${thresholdLine}
            <polygon points="${areaPoints}" fill="${color}" fill-opacity="0.10"/>
            <polyline fill="none" stroke="${color}" stroke-width="2.5" points="${polyPoints}"/>
            ${dots}
        </svg>
    `;
}

function buildHtmlReport(report) {
    const labels = report.phases.map((p) => `${p.vus} VU${p.phase.includes("Recovery") ? " (Rec)" : ""}`);
    const p95Svg = buildSvgLineChart({
        title: "VUs vs p95 Latency",
        labels,
        values: report.phases.map((p) => p.p95Ms),
        unit: "ms",
        color: "#0f5132",
        threshold: 2000,
    });
    const rpsSvg = buildSvgLineChart({
        title: "VUs vs Throughput (RPS)",
        labels,
        values: report.phases.map((p) => p.rps),
        unit: "req/s",
        color: "#0284c7",
    });

    const phaseRows = report.phases
        .map(
            (p) => `
        <tr>
            <td><strong>${p.phase}</strong></td>
            <td class="num">${p.vus}</td>
            <td class="num">${p.durationSec}s</td>
            <td class="num">${p.totalReq.toLocaleString("id-ID")}</td>
            <td class="num">${p.rps}</td>
            <td class="num">${p.avgMs}</td>
            <td class="num ${p.p95Ms >= 2000 ? "warn" : ""}">${p.p95Ms}</td>
            <td class="num">${p.p99Ms}</td>
            <td class="num ${p.errorRatePct > 0 ? "err" : "ok"}">${p.errorRatePct}%</td>
            <td>${formatErrorCodes(p.errorCodes)}</td>
        </tr>`
        )
        .join("");

    const epRows = report.phases
        .flatMap((p) =>
            Object.entries(p.breakdown).map(
                ([epKey, st]) => `
            <tr>
                <td>${p.phase} (${p.vus} VU)</td>
                <td><code>${epKey}</code></td>
                <td class="num">${st.totalReq.toLocaleString("id-ID")}</td>
                <td class="num">${st.rps}</td>
                <td class="num">${st.avgMs}</td>
                <td class="num ${st.p95Ms >= 2000 ? "warn" : ""}">${st.p95Ms}</td>
                <td class="num">${st.p99Ms}</td>
                <td class="num ${st.errorRatePct > 0 ? "err" : "ok"}">${st.errorRatePct}%</td>
            </tr>`
            )
        )
        .join("");

    return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Stress & Recovery Test Report — SIM-KP FTI UNAND</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; color: #0f172a; line-height: 1.5; }
  .wrap { max-width: 1160px; margin: 0 auto; padding: 28px 20px 48px; }
  header { background: #0f5132; color: #fff; padding: 24px 28px; border-radius: 16px; margin-bottom: 22px; }
  header h1 { margin: 0 0 6px; font-size: 22px; }
  header p { margin: 0; opacity: 0.9; font-size: 13px; }
  .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; margin-bottom: 22px; }
  .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; }
  .card .label { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: #64748b; margin-bottom: 6px; }
  .card .val { font-size: 15px; font-weight: 700; color: #0f172a; }
  .card .sub { font-size: 12px; color: #475569; margin-top: 4px; }
  .charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 16px; margin-bottom: 22px; }
  .panel { background: #fff; border: 1px solid #e2e8f0; border-radius: 14px; padding: 18px 20px; margin-bottom: 20px; }
  .panel h2 { margin: 0 0 14px; font-size: 16px; color: #0f172a; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { padding: 9px 10px; border-bottom: 1px solid #e2e8f0; text-align: left; }
  th { background: #f1f5f9; font-weight: 700; color: #334155; font-size: 11.5px; text-transform: uppercase; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  .ok { color: #15803d; font-weight: 700; }
  .warn { color: #b45309; font-weight: 700; }
  .err { color: #dc2626; font-weight: 700; }
  code { background: #f1f5f9; padding: 2px 6px; border-radius: 5px; font-size: 12px; }
  .table-wrap { overflow-x: auto; }
</style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>Laporan Stress &amp; Recovery Test — Backend SIM-KP FTI UNAND</h1>
      <p>Waktu Uji: ${report.meta.timestamp} • Target: ${report.meta.baseUrl} • Campuran: Penugasan 45% · Audit 30% · Login 25%</p>
    </header>

    <section class="cards">
      <div class="card">
        <div class="label">Kapasitas Stabil Maksimal</div>
        <div class="val">${report.summary.maxStableCapacity}</div>
      </div>
      <div class="card">
        <div class="label">Titik Patah (Breaking Point)</div>
        <div class="val">${report.summary.breakingPoint}</div>
      </div>
      <div class="card">
        <div class="label">Status Pemulihan (Recovery)</div>
        <div class="val">${report.summary.recoveryStatus}</div>
        <div class="sub">${report.summary.cooldownSummary}</div>
      </div>
      <div class="card">
        <div class="label">Endpoint Bottleneck Pertama</div>
        <div class="val"><code>${report.summary.firstBottleneck.endpoint}</code></div>
        <div class="sub">Fase ${report.summary.firstBottleneck.phase} • p95 ${report.summary.firstBottleneck.p95Ms} ms • Error ${report.summary.firstBottleneck.errorRatePct}%</div>
      </div>
    </section>

    <section class="charts">
      <div class="panel">${p95Svg}</div>
      <div class="panel">${rpsSvg}</div>
    </section>

    <section class="panel">
      <h2>Hasil Lengkap per Fase (25 → 500 → 25 VUs)</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Fase</th><th class="num">VUs</th><th class="num">Durasi</th><th class="num">Total Req</th>
              <th class="num">RPS</th><th class="num">Avg (ms)</th><th class="num">p95 (ms)</th>
              <th class="num">p99 (ms)</th><th class="num">Error Rate</th><th>Rincian Error</th>
            </tr>
          </thead>
          <tbody>${phaseRows}</tbody>
        </table>
      </div>
    </section>

    <section class="panel">
      <h2>Breakdown per Endpoint di Setiap Fase</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Fase</th><th>Endpoint</th><th class="num">Total Req</th><th class="num">RPS</th>
              <th class="num">Avg (ms)</th><th class="num">p95 (ms)</th><th class="num">p99 (ms)</th><th class="num">Error Rate</th>
            </tr>
          </thead>
          <tbody>${epRows}</tbody>
        </table>
      </div>
    </section>
  </div>
</body>
</html>`;
}

async function main() {
    if (!DEMO_PASSWORD) {
        throw new Error(
            "Password uji tidak ditemukan. Set STRESS_TEST_PASSWORD atau pastikan VITE_LOCAL_DEMO_PASSWORD ada di frontend/.env.local."
        );
    }

    console.log(`Menghubungkan ke ${BASE_URL} dengan akun ${DEMO_USERNAME}...`);
    const loginProbe = await sendHttpRequest({
        method: "POST",
        urlPath: "/api/auth/login",
        body: JSON.stringify({ username: DEMO_USERNAME, password: DEMO_PASSWORD }),
    });

    if (!loginProbe.ok || !loginProbe.bodyBuffer) {
        throw new Error(`Login awal gagal (${loginProbe.errorCode || loginProbe.status}). Pastikan server backend aktif.`);
    }

    const parsedLogin = JSON.parse(loginProbe.bodyBuffer.toString("utf8"));
    const userId = parsedLogin?.user?.id;
    if (!userId) {
        throw new Error("Respons login tidak mengembalikan user.id yang valid.");
    }

    console.log(`Autentikasi OK (userId=${userId}). Memulai 6 fase Stress & Recovery Test...`);
    const authCtx = { username: DEMO_USERNAME, password: DEMO_PASSWORD, userId };
    const phaseResults = [];

    for (const phase of PHASES) {
        console.log(`-> Menjalankan fase [${phase.name}] (${phase.vus} VUs, ${phase.durationSec}s)...`);
        const res = await runPhase(phase, authCtx);
        phaseResults.push(res);
        console.log(
            `   Selesai: ${res.totalReq} req | ${res.rps} RPS | Avg ${res.avgMs} ms | p95 ${res.p95Ms} ms | p99 ${res.p99Ms} ms | Err ${res.errorRatePct}%`
        );
        await new Promise((r) => setTimeout(r, 1000));
    }

    const summary = analyzeResults(phaseResults);
    const report = {
        meta: {
            timestamp: new Intl.DateTimeFormat("id-ID", {
                timeZone: "Asia/Jakarta",
                dateStyle: "full",
                timeStyle: "medium",
            }).format(new Date()),
            baseUrl: BASE_URL,
            mix: MIX.map(({ key, weight }) => ({ endpoint: key, weightPct: weight })),
        },
        summary,
        phases: phaseResults,
    };

    const jsonPath = path.join(__dirname, "stress-test-report.json");
    const mdPath = path.join(__dirname, "stress-test-report.md");
    const htmlPath = path.join(__dirname, "stress-test-report.html");

    fs.writeFileSync(jsonPath, JSON.stringify(report, null, 2), "utf8");
    fs.writeFileSync(mdPath, buildMarkdownReport(report), "utf8");
    fs.writeFileSync(htmlPath, buildHtmlReport(report), "utf8");

    httpAgent.destroy();

    console.log("\n=== RINGKASAN STRESS & RECOVERY TEST ===");
    console.log("Kapasitas Stabil Maksimal :", summary.maxStableCapacity);
    console.log("Titik Patah (Breaking)    :", summary.breakingPoint);
    console.log("Status Pemulihan          :", summary.recoveryStatus, `(${summary.cooldownSummary})`);
    console.log("Bottleneck Pertama        :", `${summary.firstBottleneck.endpoint} (${summary.firstBottleneck.phase}, p95 ${summary.firstBottleneck.p95Ms} ms)`);
    console.log("\nLaporan tersimpan:");
    console.log(" - JSON:", jsonPath);
    console.log(" - MD  :", mdPath);
    console.log(" - HTML:", htmlPath);
}

main().catch((err) => {
    console.error("Stress test gagal:", err.message);
    httpAgent.destroy();
    process.exit(1);
});
