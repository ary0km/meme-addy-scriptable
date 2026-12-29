// Meme 买盘活跃钱包（极轻版）· Solana / Base / BNB
// iOS Scriptable · 3 次请求 / 约 1.2 秒 / 极低内存占用
//
// 数据口径（免 API Key）：
//   每条链仅请求 1 次 GeckoTerminal 公开接口（~30 KB）：
//   - Solana: PumpSwap 24h 交易最活跃前 20 池（纯 Meme 发射台毕业池）
//   - Base / BNB: 热门池第 1 页（过滤主流币/稳定币，保留 Meme 及山寨热池）
//   取各池 transactions.h24.buyers（24h 独立买家地址数），同一代币只取最大池后相加。
//   历史记录仍保存于 meme-active-wallets-history.json，按北京时间（UTC+8）每日累计。

const CONFIG = {
  chartMode: "normalized", // "normalized"（各链归一化） | "raw"（原始值）
  timeZone: "Asia/Shanghai",
  historyFile: "meme-active-wallets-history.json",
  requestGapMs: 350,
  chains: [
    {
      key: "solana",
      label: "Solana",
      short: "SOL",
      color: "#14F195",
      url: "https://api.geckoterminal.com/api/v2/networks/solana/dexes/pumpswap/pools?page=1&sort=h24_tx_count_desc",
      filterNonMeme: false,
    },
    {
      key: "base",
      label: "Base",
      short: "BASE",
      color: "#3B82F6",
      url: "https://api.geckoterminal.com/api/v2/networks/base/trending_pools?page=1",
      filterNonMeme: true,
    },
    {
      key: "bnb",
      label: "BNB",
      short: "BNB",
      color: "#F3BA2F",
      url: "https://api.geckoterminal.com/api/v2/networks/bsc/trending_pools?page=1",
      filterNonMeme: true,
    },
  ],
};

const NON_MEME = new Set([
  "WETH", "ETH", "WBTC", "BTC", "CBBTC", "CBETH", "WSTETH", "STETH",
  "USDC", "USDT", "DAI", "USDE", "USD1", "BUSD", "FDUSD", "TUSD",
  "SOL", "WSOL", "JLP", "JUP", "RAY", "BNB", "WBNB", "CAKE", "AERO",
  "LINK", "UNI", "AAVE", "PENDLE", "VIRTUAL",
]);

function isNum(v) {
  return typeof v === "number" && isFinite(v);
}

function sleep(ms) {
  if (typeof Timer !== "undefined" && typeof Timer.schedule === "function") {
    return new Promise((res) => Timer.schedule(ms, false, res));
  }
  if (typeof setTimeout === "function") {
    return new Promise((res) => setTimeout(res, ms));
  }
  return Promise.resolve();
}

function shanghaiDate(d) {
  const dt = d || new Date();
  const ms = dt.getTime() + 8 * 3600 * 1000;
  const x = new Date(ms);
  const y = x.getUTCFullYear();
  const m = String(x.getUTCMonth() + 1).padStart(2, "0");
  const day = String(x.getUTCDate()).padStart(2, "0");
  return y + "-" + m + "-" + day;
}

function shanghaiTime(d) {
  const dt = d || new Date();
  const x = new Date(dt.getTime() + 8 * 3600 * 1000);
  return String(x.getUTCHours()).padStart(2, "0") + ":" + String(x.getUTCMinutes()).padStart(2, "0");
}

function addDays(dateStr, delta) {
  const p = dateStr.split("-").map(Number);
  const ms = Date.UTC(p[0], p[1] - 1, p[2]) + delta * 86400 * 1000;
  const x = new Date(ms);
  return x.getUTCFullYear() + "-" + String(x.getUTCMonth() + 1).padStart(2, "0") + "-" + String(x.getUTCDate()).padStart(2, "0");
}

function nextShanghaiMidnight() {
  const tomorrow = addDays(shanghaiDate(), 1).split("-").map(Number);
  return new Date(Date.UTC(tomorrow[0], tomorrow[1] - 1, tomorrow[2], 0, 5, 0) - 8 * 3600 * 1000);
}

function shortDate(dateStr) {
  return String(dateStr || "").slice(5).replace("-", "/");
}

// 存储：优先 iCloud，回退本地
function storage() {
  try {
    const fm = FileManager.iCloud();
    return { fm, dir: fm.documentsDirectory(), where: "iCloud" };
  } catch (e) {
    const fm = FileManager.local();
    return { fm, dir: fm.documentsDirectory(), where: "本地" };
  }
}

async function readJSON(store, name) {
  const path = store.fm.joinPath(store.dir, name);
  if (!store.fm.fileExists(path)) return null;
  try {
    if (store.where === "iCloud" && !store.fm.isFileDownloaded(path)) {
      await store.fm.downloadFileFromiCloud(path);
    }
    return JSON.parse(store.fm.readString(path));
  } catch (e) {
    return null;
  }
}

function writeJSON(store, name, obj) {
  const path = store.fm.joinPath(store.dir, name);
  store.fm.writeString(path, JSON.stringify(obj, null, 2));
}

function emptyHistory() {
  return { version: 1, records: {} };
}

async function loadHistory(store) {
  const h = await readJSON(store, CONFIG.historyFile);
  return h && h.records && typeof h.records === "object" ? h : emptyHistory();
}

function sortedRecords(history) {
  return Object.keys(history.records).sort().map((k) => history.records[k]);
}

function latestAndPrev(history) {
  const recs = sortedRecords(history);
  return {
    latest: recs.length ? recs[recs.length - 1] : null,
    prev: recs.length > 1 ? recs[recs.length - 2] : null,
  };
}

function rolling7(history, endDate) {
  const pts = [];
  for (let i = -6; i <= 0; i++) {
    const d = addDays(endDate, i);
    const r = history.records[d];
    pts.push({
      date: d,
      solana: r && isNum(r.solana) ? r.solana : null,
      base: r && isNum(r.base) ? r.base : null,
      bnb: r && isNum(r.bnb) ? r.bnb : null,
    });
  }
  return pts;
}

function pctChange(cur, prev) {
  if (!isNum(cur) || !isNum(prev) || prev === 0) return null;
  return ((cur - prev) / prev) * 100;
}

// 轻量单次请求（最多 1 次 429 重试）
async function getJSON(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const req = new Request(url);
    req.timeoutInterval = 12;
    req.headers = { Accept: "application/json;version=20230302" };
    const text = await req.loadString();
    const code = req.response ? Number(req.response.statusCode) : 200;
    if (code === 429 && attempt === 0) {
      await sleep(1500);
      continue;
    }
    if (code >= 400) throw new Error("HTTP " + code);
    return JSON.parse(text);
  }
}

async function fetchChain(chain) {
  const json = await getJSON(chain.url);
  const data = json && Array.isArray(json.data) ? json.data : [];
  const best = {};
  for (let i = 0; i < data.length; i++) {
    const p = data[i];
    const a = p && p.attributes ? p.attributes : {};
    const sym = String(a.name || "").split(" / ")[0].trim().toUpperCase();
    if (chain.filterNonMeme && NON_MEME.has(sym)) continue;
    const rel = p && p.relationships ? p.relationships : {};
    const baseId = rel.base_token && rel.base_token.data ? rel.base_token.data.id : p.id;
    const buyers = Number(a.transactions && a.transactions.h24 ? a.transactions.h24.buyers : 0);
    if (!isFinite(buyers)) continue;
    if (!best[baseId] || buyers > best[baseId]) best[baseId] = buyers;
  }
  const keys = Object.keys(best);
  let total = 0;
  for (let i = 0; i < keys.length; i++) total += best[keys[i]];
  return { ok: data.length > 0, total, tokens: keys.length };
}

async function updateToday(store, history, force) {
  const today = shanghaiDate();
  const existing = history.records[today];
  const complete = existing && isNum(existing.solana) && isNum(existing.base) && isNum(existing.bnb);
  if (complete && !force) return { history, skipped: true, errors: [] };

  const rec = existing ? Object.assign({}, existing) : { date: today, solana: null, base: null, bnb: null };
  const errors = [];
  let anyOk = false;

  for (let i = 0; i < CONFIG.chains.length; i++) {
    const c = CONFIG.chains[i];
    if (!force && isNum(rec[c.key])) continue;
    if (i > 0) await sleep(CONFIG.requestGapMs);
    try {
      const s = await fetchChain(c);
      if (s.ok) {
        rec[c.key] = s.total;
        anyOk = true;
      } else {
        errors.push(c.label + ": 空数据");
      }
    } catch (e) {
      errors.push(c.label + ": " + String(e && e.message || e));
    }
  }

  if (anyOk) {
    rec.date = today;
    rec.updatedAt = new Date().toISOString();
    rec.source = "geckoterminal-lite";
    history.records[today] = rec;
    writeJSON(store, CONFIG.historyFile, history);
  }
  return { history, skipped: false, errors };
}

function fmtNum(v) {
  if (!isNum(v)) return "—";
  if (v >= 1000000) return (v / 1000000).toFixed(2) + "M";
  if (v >= 10000) return (v / 1000).toFixed(1) + "K";
  return String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function fmtPct(p) {
  if (!isNum(p)) return "";
  return (p > 0 ? "+" : "") + p.toFixed(1) + "%";
}

function chartSeries(points, mode) {
  const keys = ["solana", "base", "bnb"];
  const out = {};
  if (mode === "raw") {
    let max = 0;
    points.forEach((p) => keys.forEach((k) => { if (isNum(p[k]) && p[k] > max) max = p[k]; }));
    keys.forEach((k) => { out[k] = points.map((p) => (isNum(p[k]) && max > 0 ? p[k] / max : null)); });
  } else {
    keys.forEach((k) => {
      let max = 0;
      points.forEach((p) => { if (isNum(p[k]) && p[k] > max) max = p[k]; });
      out[k] = points.map((p) => (isNum(p[k]) ? (max > 0 ? p[k] / max : 0) : null));
    });
  }
  return out;
}

function drawChart(points, mode, w, h) {
  const dc = new DrawContext();
  dc.size = new Size(w, h);
  dc.opaque = false;
  dc.respectScreenScale = true;
  const labelH = 14, top = 4, plotH = h - labelH - top, n = points.length, left = 4, right = w - 4;
  const xAt = (i) => (n <= 1 ? (left + right) / 2 : left + ((right - left) * i) / (n - 1));
  const yAt = (v) => top + plotH - v * plotH * 0.92 - plotH * 0.04;

  const base = new Path();
  base.move(new Point(left, top + plotH));
  base.addLine(new Point(right, top + plotH));
  dc.addPath(base);
  dc.setStrokeColor(new Color("#1F2937"));
  dc.setLineWidth(1);
  dc.strokePath();

  const series = chartSeries(points, mode);
  CONFIG.chains.forEach((chain) => {
    const vals = series[chain.key];
    const color = new Color(chain.color);
    let path = new Path(), open = false, drawn = 0;
    for (let i = 0; i < n; i++) {
      const v = vals[i];
      if (!isNum(v)) {
        if (open) { dc.addPath(path); dc.setStrokeColor(color); dc.setLineWidth(2); dc.strokePath(); }
        path = new Path(); open = false; continue;
      }
      const pt = new Point(xAt(i), yAt(v));
      if (!open) { path.move(pt); open = true; } else { path.addLine(pt); }
      drawn++;
    }
    if (open) { dc.addPath(path); dc.setStrokeColor(color); dc.setLineWidth(2); dc.strokePath(); }
    for (let i = 0; i < n; i++) {
      const v = vals[i];
      if (!isNum(v)) continue;
      const r = i === n - 1 || drawn === 1 ? 3.2 : 2;
      const dot = new Path();
      dot.addEllipse(new Rect(xAt(i) - r, yAt(v) - r, r * 2, r * 2));
      dc.addPath(dot);
      dc.setFillColor(color);
      dc.fillPath();
    }
  });

  dc.setFont(Font.systemFont(8));
  dc.setTextColor(new Color("#6B7280"));
  for (let i = 0; i < n; i++) {
    const t = shortDate(points[i].date);
    const tw = 26;
    const x = Math.max(0, Math.min(w - tw, xAt(i) - tw / 2));
    dc.drawTextInRect(t, new Rect(x, h - labelH + 1, tw, labelH));
  }
  return dc.getImage();
}

function buildWidget(history, family, note) {
  const w = new ListWidget();
  w.backgroundColor = new Color("#0B0F17");
  const today = shanghaiDate();
  const { latest, prev } = latestAndPrev(history);
  const days = Object.keys(history.records).length;
  const mode = CONFIG.chartMode === "raw" ? "raw" : "normalized";

  if (family === "systemSmall") {
    w.setPadding(12, 12, 10, 12);
    const t = w.addText("Meme 买盘钱包");
    t.font = Font.semiboldSystemFont(11);
    t.textColor = new Color("#E5E7EB");
    w.addSpacer(6);
    CONFIG.chains.forEach((c) => {
      const row = w.addStack();
      row.centerAlignContent();
      const name = row.addText(c.short);
      name.font = Font.boldSystemFont(10);
      name.textColor = new Color(c.color);
      row.addSpacer();
      const val = row.addText(latest ? fmtNum(latest[c.key]) : "—");
      val.font = Font.semiboldSystemFont(13);
      val.textColor = Color.white();
      w.addSpacer(3);
    });
    w.addSpacer();
    const f = w.addText(note || (latest ? shortDate(latest.date) + " · 累计" + days + "天" : "暂无数据"));
    f.font = Font.systemFont(9);
    f.textColor = new Color("#6B7280");
    return w;
  }

  const large = family === "systemLarge";
  w.setPadding(12, 14, 10, 14);
  const head = w.addStack();
  head.centerAlignContent();
  const title = head.addText("Meme 买盘活跃钱包");
  title.font = Font.semiboldSystemFont(13);
  title.textColor = new Color("#F3F4F6");
  head.addSpacer();
  const sub = head.addText((latest ? shortDate(latest.date) : "--") + (latest && latest.updatedAt ? " " + shanghaiTime(new Date(latest.updatedAt)) : ""));
  sub.font = Font.systemFont(10);
  sub.textColor = new Color("#9CA3AF");

  w.addSpacer(8);
  const stats = w.addStack();
  CONFIG.chains.forEach((c, idx) => {
    if (idx > 0) stats.addSpacer();
    const col = stats.addStack();
    col.layoutVertically();
    const name = col.addText(c.label);
    name.font = Font.boldSystemFont(10);
    name.textColor = new Color(c.color);
    const val = col.addText(latest ? fmtNum(latest[c.key]) : "—");
    val.font = Font.boldSystemFont(large ? 22 : 18);
    val.textColor = Color.white();
    const pc = latest && prev ? pctChange(latest[c.key], prev[c.key]) : null;
    const ch = col.addText(pc === null ? (prev ? "—" : "首日") : fmtPct(pc));
    ch.font = Font.systemFont(10);
    ch.textColor = pc === null ? new Color("#6B7280") : new Color(pc >= 0 ? "#34D399" : "#F87171");
  });

  w.addSpacer(8);
  const pts = rolling7(history, today);
  const img = drawChart(pts, mode, large ? 320 : 300, large ? 190 : 62);
  const iw = w.addImage(img);
  iw.imageSize = new Size(large ? 320 : 300, large ? 190 : 62);
  iw.applyFittingContentMode();

  w.addSpacer(4);
  const recorded = pts.filter((p) => isNum(p.solana) || isNum(p.base) || isNum(p.bnb)).length;
  let foot = (mode === "raw" ? "7天原始值" : "7天趋势指数") + " · 已记录 " + days + " 天";
  if (recorded < 2) foot = "首日快照，曲线每天累积 · 已记录 " + days + " 天";
  if (note) foot = note;
  const f = w.addText(foot);
  f.font = Font.systemFont(9);
  f.textColor = new Color("#6B7280");
  f.lineLimit = 1;
  return w;
}

function historyHTML(history) {
  const recs = sortedRecords(history);
  const today = shanghaiDate();
  const roll = rolling7(history, today);
  const { latest, prev } = latestAndPrev(history);
  const mode = CONFIG.chartMode === "raw" ? "raw" : "normalized";
  const payload = JSON.stringify({ recs, roll, chains: CONFIG.chains, mode }).replace(/</g, "\\u003c");
  const cards = CONFIG.chains.map((c) => {
    const pc = latest && prev ? pctChange(latest[c.key], prev[c.key]) : null;
    return '<div class="card"><div class="n" style="color:' + c.color + '">' + c.label + '</div><div class="v">' + (latest ? fmtNum(latest[c.key]) : "—") + '</div><div class="p">' + (pc === null ? "—" : fmtPct(pc)) + "</div></div>";
  }).join("");
  const rows = recs.slice().reverse().map((r) => "<tr><td>" + r.date + "</td><td>" + fmtNum(r.solana) + "</td><td>" + fmtNum(r.base) + "</td><td>" + fmtNum(r.bnb) + "</td></tr>").join("");
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{margin:0;background:#0B0F17;color:#E5E7EB;font-family:-apple-system,sans-serif;padding:16px}
h1{font-size:18px;margin:0 0 4px}.sub{color:#9CA3AF;font-size:12px;margin-bottom:12px}
.cards{display:flex;gap:8px}.card{flex:1;background:#111827;border-radius:12px;padding:10px}
.n{font-size:12px;font-weight:700}.v{font-size:20px;font-weight:700;margin-top:2px}.p{font-size:12px;color:#9CA3AF}
h2{font-size:14px;margin:18px 0 6px;color:#D1D5DB}canvas{width:100%;background:#0F1623;border-radius:12px}
table{width:100%;border-collapse:collapse;font-size:12px;margin-top:6px}td,th{padding:6px 4px;border-bottom:1px solid #1F2937;text-align:right}td:first-child,th:first-child{text-align:left}
</style></head><body>
<h1>Meme 买盘活跃钱包</h1>
<div class="sub">Solana · Base · BNB ｜ 已记录 ${recs.length} 天</div>
<div class="cards">${cards}</div>
<h2>7 天滚动</h2><canvas id="c7" height="170"></canvas>
<h2>完整历史</h2><canvas id="call" height="200"></canvas>
<h2>每日记录</h2><table><tr><th>日期</th><th>Solana</th><th>Base</th><th>BNB</th></tr>${rows}</table>
<script>
var D=${payload};
function series(pts,mode){var ks=["solana","base","bnb"],o={};ks.forEach(function(k){var m=0;pts.forEach(function(p){if(typeof p[k]==="number"&&p[k]>m)m=p[k];});o[k]=pts.map(function(p){return typeof p[k]==="number"?(m>0?p[k]/m:0):null;});});return o;}
function draw(id,pts){var cv=document.getElementById(id),dpr=window.devicePixelRatio||1,W=cv.clientWidth,H=cv.height;cv.width=W*dpr;cv.height=H*dpr;var g=cv.getContext("2d");g.scale(dpr,dpr);var L=8,R=W-8,T=10,B=H-22,n=pts.length;g.strokeStyle="#1F2937";g.beginPath();g.moveTo(L,B);g.lineTo(R,B);g.stroke();if(!n)return;var x=function(i){return n<=1?(L+R)/2:L+(R-L)*i/(n-1);},y=function(v){return B-(B-T)*(0.04+0.92*v);},s=series(pts,D.mode);D.chains.forEach(function(c){var vs=s[c.key];g.strokeStyle=c.color;g.fillStyle=c.color;g.lineWidth=2;g.beginPath();var op=false;for(var i=0;i<n;i++){var v=vs[i];if(typeof v!=="number"){op=false;continue;}if(!op){g.moveTo(x(i),y(v));op=true;}else g.lineTo(x(i),y(v));}g.stroke();for(var j=0;j<n;j++){var vv=vs[j];if(typeof vv!=="number")continue;g.beginPath();g.arc(x(j),y(vv),n>40?1.8:3,0,Math.PI*2);g.fill();}});g.fillStyle="#6B7280";g.font="10px -apple-system";g.textAlign="center";var step=Math.max(1,Math.ceil(n/6));for(var k=0;k<n;k++){if(k%step!==0&&k!==n-1)continue;g.fillText(pts[k].date.slice(5).replace("-","/"),Math.max(16,Math.min(W-16,x(k))),H-6);}}
draw("c7",D.roll);draw("call",D.recs);
</script></body></html>`;
}

function toCSV(history) {
  const lines = ["date,updatedAt,solana,base,bnb"];
  sortedRecords(history).forEach((r) => {
    lines.push([r.date, r.updatedAt || "", isNum(r.solana) ? r.solana : "", isNum(r.base) ? r.base : "", isNum(r.bnb) ? r.bnb : ""].join(","));
  });
  return lines.join("\n");
}

async function exportData(store, history, kind) {
  const name = kind === "csv" ? "meme-active-wallets-history.csv" : "meme-active-wallets-export.json";
  const path = store.fm.joinPath(store.fm.temporaryDirectory(), name);
  store.fm.writeString(path, kind === "csv" ? toCSV(history) : JSON.stringify(history, null, 2));
  try { await ShareSheet.present([path]); } catch (e) { await QuickLook.present(path); }
}

async function runInApp() {
  const store = storage();
  let history = await loadHistory(store);
  let lastErrors = [];

  // 立即弹菜单，不先阻塞卡死
  while (true) {
    const today = shanghaiDate();
    const cur = history.records[today];
    const days = Object.keys(history.records).length;
    const a = new Alert();
    a.title = "Meme 买盘活跃钱包（极轻版）";
    let msg = "今日(" + shortDate(today) + ")：SOL " + fmtNum(cur && cur.solana) + " · BASE " + fmtNum(cur && cur.base) + " · BNB " + fmtNum(cur && cur.bnb);
    msg += "\n已累计 " + days + " 天 · 存储：" + store.where;
    if (lastErrors.length) msg += "\n上次报错：" + lastErrors.join("；");
    a.message = msg;
    a.addAction("强制刷新今日数据");
    a.addAction("查看曲线（7天 + 完整历史）");
    a.addAction("预览桌面小组件");
    a.addAction("导出 CSV");
    a.addAction("导出 JSON");
    a.addCancelAction("完成");
    const idx = await a.presentSheet();
    if (idx === 0) {
      const r = await updateToday(store, history, true);
      history = r.history;
      lastErrors = r.errors;
      const cur2 = history.records[shanghaiDate()];
      const n = new Alert();
      n.title = r.errors.length ? "刷新部分失败" : "刷新成功";
      n.message = "SOL " + fmtNum(cur2 && cur2.solana) + " · BASE " + fmtNum(cur2 && cur2.base) + " · BNB " + fmtNum(cur2 && cur2.bnb) + (r.errors.length ? "\n" + r.errors.join("\n") : "");
      n.addAction("好");
      await n.present();
    } else if (idx === 1) {
      const wv = new WebView();
      await wv.loadHTML(historyHTML(history));
      await wv.present(true);
    } else if (idx === 2) {
      const w = buildWidget(history, "systemMedium", null);
      await w.presentMedium();
    } else if (idx === 3) {
      await exportData(store, history, "csv");
    } else if (idx === 4) {
      await exportData(store, history, "json");
    } else {
      break;
    }
  }
  Script.setWidget(buildWidget(history, "systemMedium", null));
  Script.complete();
}

async function runInWidget() {
  const store = storage();
  let history = await loadHistory(store);
  let note = null;
  try {
    const res = await updateToday(store, history, false);
    history = res.history;
    if (res.errors.length) note = "部分失败：" + res.errors[0].slice(0, 22);
  } catch (e) {
    note = "异常：" + String(e && e.message || e).slice(0, 22);
  }
  const family = typeof config !== "undefined" && config.widgetFamily ? config.widgetFamily : "systemMedium";
  const w = buildWidget(history, family, note);
  w.refreshAfterDate = nextShanghaiMidnight();
  Script.setWidget(w);
  Script.complete();
}

async function main() {
  if (typeof config !== "undefined" && config.runsInWidget) await runInWidget();
  else await runInApp();
}

if (typeof FileManager !== "undefined" && typeof config !== "undefined") {
  main();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { CONFIG, fetchChain, updateToday, buildWidget, historyHTML };
}
