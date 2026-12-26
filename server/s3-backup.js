// Off-site backup to any S3-compatible bucket (Oracle Object Storage, Cloudflare R2, Backblaze B2, AWS S3).
// Every photo is uploaded once, as soon as it is saved; db.json (all texts, layouts, settings) at most every
// 10 minutes after a change, plus one dated copy a day (the last 60 are kept). Layout in the bucket:
//   <prefix>blobs/<id>          the photos, byte for byte
//   <prefix>db.json             the newest data file
//   <prefix>db/YYYY-MM-DD.json  daily copies
// Restoring onto a new server: server/restore-s3.js. Pending uploads are kept in a queue file, so nothing is lost
// while the bucket is unreachable or the server restarts; on start (and once a day) the bucket is compared with the
// disk and anything missing or different in size is sent again. Uses only Node's standard library.
// Enabled when BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_KEY and BACKUP_S3_SECRET are set.
"use strict";
const fs = require("fs"), path = require("path"), http = require("http"), https = require("https"), crypto = require("crypto");

const sha256 = b => crypto.createHash("sha256").update(b).digest("hex");
const hmac = (k, s) => crypto.createHmac("sha256", k).update(s).digest();
// RFC 3986 encoding as AWS Signature Version 4 wants it
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());

// A minimal S3 client: path-style URLs (https://endpoint/bucket/key), Signature Version 4.
function s3client({endpoint, region, bucket, key, secret, timeout = 120000}) {
  const E = new URL(endpoint);
  const sign = ({method, keyPath, query = {}, headers = {}, body, now = new Date()}) => {
    const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, ""), day = amzDate.slice(0, 8);
    const uri = "/" + bucket + (keyPath ? "/" + keyPath.split("/").map(enc).join("/") : "");
    const qs = Object.keys(query).sort().map(k => enc(k) + "=" + enc(String(query[k]))).join("&");
    const h = {...headers, host: E.host, "x-amz-date": amzDate, "x-amz-content-sha256": sha256(body || "")};
    const names = Object.keys(h).map(k => k.toLowerCase()).sort();
    const lower = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
    const creq = [method, uri, qs, names.map(n => n + ":" + lower[n] + "\n").join(""), names.join(";"), lower["x-amz-content-sha256"]].join("\n");
    const scope = `${day}/${region}/s3/aws4_request`;
    const sts = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(creq)].join("\n");
    const sk = hmac(hmac(hmac(hmac("AWS4" + secret, day), region), "s3"), "aws4_request");
    lower.authorization = `AWS4-HMAC-SHA256 Credential=${key}/${scope}, SignedHeaders=${names.join(";")}, Signature=${crypto.createHmac("sha256", sk).update(sts).digest("hex")}`;
    delete lower.host;
    return {path: uri + (qs ? "?" + qs : ""), headers: lower};
  };
  const req = (method, keyPath, {query, body, headers} = {}) => new Promise((ok, bad) => {
    const s = sign({method, keyPath, query, headers, body});
    const r = (E.protocol === "http:" ? http : https).request({host: E.hostname, port: E.port || undefined, method, path: s.path, timeout,
      headers: {...s.headers, ...(body ? {"content-length": body.length} : {})}}, res => {
      const parts = []; res.on("data", d => parts.push(d)); res.on("end", () => ok({code: res.statusCode, body: Buffer.concat(parts)}));
    });
    r.on("timeout", () => r.destroy(new Error("timeout"))); r.on("error", bad);
    if (body) r.write(body); r.end();
  });
  const fail = (r, what) => { const m = /<Code>([^<]+)<\/Code>/.exec(r.body.toString()); return new Error(`${what}: ${r.code}${m ? " " + m[1] : ""}`); };
  return {
    sign,
    async put(k, body, type = "application/octet-stream") { const r = await req("PUT", k, {body, headers: {"content-type": type}}); if (r.code !== 200) throw fail(r, "upload " + k); },
    async get(k) { const r = await req("GET", k); if (r.code !== 200) throw fail(r, "download " + k); return r.body; },
    async del(k) { const r = await req("DELETE", k); if (r.code !== 204 && r.code !== 200) throw fail(r, "delete " + k); },
    // every object under a prefix: [{key, size}]
    async list(prefix) { const out = []; let token = null;
      do { const r = await req("GET", "", {query: {"list-type": "2", prefix, ...(token ? {"continuation-token": token} : {})}});
        if (r.code !== 200) throw fail(r, "list " + prefix); const x = r.body.toString();
        for (const m of x.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) { const k = /<Key>([^<]*)<\/Key>/.exec(m[1]), sz = /<Size>(\d+)<\/Size>/.exec(m[1]); if (k) out.push({key: k[1].replace(/&amp;/g, "&"), size: sz ? +sz[1] : 0}); }
        token = /<IsTruncated>true<\/IsTruncated>/.test(x) ? ((/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/.exec(x) || [])[1] || null) : null;
      } while (token);
      return out; },
  };
}
const configFromEnv = () => { const e = process.env;
  if (!(e.BACKUP_S3_ENDPOINT && e.BACKUP_S3_BUCKET && e.BACKUP_S3_KEY && e.BACKUP_S3_SECRET)) return null;
  return {endpoint: e.BACKUP_S3_ENDPOINT, region: e.BACKUP_S3_REGION || "auto", bucket: e.BACKUP_S3_BUCKET, key: e.BACKUP_S3_KEY, secret: e.BACKUP_S3_SECRET,
    prefix: (e.BACKUP_S3_PREFIX || "akz/").replace(/^\/+/, "")}; };

function s3Backup({DATA, BLOBS, DBF, log = console.log}) {
  const cfg = configFromEnv();
  const status = {enabled: !!cfg, target: cfg ? `${cfg.bucket} (${new URL(cfg.endpoint).hostname})` : null, queued: 0, photos: 0, lastOk: null, lastError: null, dbPending: false, lastDaily: null};
  if (!cfg) return {status, photo() {}, data() {}};
  const S3 = s3client(cfg), P = cfg.prefix, RETRY = +process.env.BACKUP_S3_RETRY_MS || 5 * 60000, DB_EVERY = +process.env.BACKUP_S3_DB_MS || 10 * 60000;
  const QF = path.join(DATA, "s3-backup-queue.json"), SF = path.join(DATA, "s3-backup-state.json");
  let queue = []; try { queue = JSON.parse(fs.readFileSync(QF, "utf8")); } catch (e) {}
  let state = {}; try { state = JSON.parse(fs.readFileSync(SF, "utf8")); } catch (e) {}
  const saveQ = () => { try { fs.writeFileSync(QF + ".tmp", JSON.stringify(queue)); fs.renameSync(QF + ".tmp", QF); } catch (e) {} status.queued = queue.length; };
  const saveS = () => { try { fs.writeFileSync(SF + ".tmp", JSON.stringify(state)); fs.renameSync(SF + ".tmp", SF); } catch (e) {} };
  status.queued = queue.length; status.lastDaily = state.daily || null;

  let busy = false, dbDirty = false, dbTimer = null, retryT = null;
  const later = () => { clearTimeout(retryT); retryT = setTimeout(pump, RETRY); };
  const pump = async () => {
    if (busy) return; busy = true;
    try {
      while (queue.length) {
        const id = queue[0], f = path.join(BLOBS, id);
        if (fs.existsSync(f)) { await S3.put(P + "blobs/" + id, fs.readFileSync(f)); status.photos++; }
        queue.shift(); saveQ(); status.lastOk = new Date().toISOString(); status.lastError = null;
      }
      const today = new Date().toISOString().slice(0, 10);
      if ((dbDirty || state.daily !== today) && fs.existsSync(DBF)) {
        const buf = fs.readFileSync(DBF); dbDirty = false;
        try { await S3.put(P + "db.json", buf, "application/json");
          if (state.daily !== today) { await S3.put(P + "db/" + today + ".json", buf, "application/json"); state.daily = today; saveS(); status.lastDaily = today; await prune(); } }
        catch (e) { dbDirty = true; throw e; }
        status.dbPending = false; status.lastOk = new Date().toISOString(); status.lastError = null; }
    } catch (e) { status.lastError = e.message; log(`backup to bucket ${status.target} failed, will retry:`, e.message); later(); }
    finally { busy = false; }
  };
  // keep the newest 60 daily copies of db.json
  const prune = async () => { try { const old = (await S3.list(P + "db/")).map(o => o.key).filter(k => /\d{4}-\d{2}-\d{2}\.json$/.test(k)).sort().slice(0, -60);
    for (const k of old) await S3.del(k); } catch (e) { log("backup: pruning old data copies failed:", e.message); } };
  // compare the bucket with the disk: anything missing or of a different size goes into the queue
  const reconcile = async () => {
    try {
      const have = new Map((await S3.list(P + "blobs/")).map(o => [o.key.slice((P + "blobs/").length), o.size]));
      const missing = fs.readdirSync(BLOBS).filter(f => /^[a-f0-9]{32}$/.test(f) && !queue.includes(f) && have.get(f) !== fs.statSync(path.join(BLOBS, f)).size);
      queue.push(...missing); saveQ(); status.photos = have.size; status.lastCheck = new Date().toISOString();
      log(`backup to bucket ${status.target}: ${have.size} photos there, ${queue.length} to send`);
    } catch (e) { status.lastError = e.message; log(`backup to bucket ${status.target}: can't reach it yet:`, e.message);
      // try the full comparison again later — otherwise photos already on the disk would wait for the daily check
      clearTimeout(reconT); reconT = setTimeout(reconcile, RETRY); }
    pump();
  };
  let reconT = null;
  reconcile(); setInterval(reconcile, 24 * 3600e3).unref();
  return {
    status,
    photo(id) { queue.push(id); saveQ(); pump(); },
    // data changes come in bursts (editing a slide): send at most every 10 minutes (the free tiers count requests)
    data() { status.dbPending = true; if (dbTimer) return; dbTimer = setTimeout(() => { dbTimer = null; dbDirty = true; pump(); }, DB_EVERY); },
  };
}
module.exports = s3Backup;
module.exports.s3client = s3client;
module.exports.configFromEnv = configFromEnv;
