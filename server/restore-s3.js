// Restores the site's data from the backup bucket (see s3-backup.js) into a data folder: every photo that is
// missing there, and db.json when the folder has none yet (or with --force, over the existing one, after keeping
// a copy next to it). Reads the same BACKUP_S3_* settings as the server. Safe to run again: it only adds.
//   node restore-s3.js /data            inside the container: docker compose run --rm akz node /app/restore-s3.js /data
//   node restore-s3.js /data --force    also replace db.json with the copy in the bucket
//   node restore-s3.js /data --date 2027-01-05   use that day's copy of db.json instead of the newest
"use strict";
const fs = require("fs"), path = require("path");
const {s3client, configFromEnv} = require("./s3-backup.js");

(async () => {
  const args = process.argv.slice(2), DATA = args.find(a => !a.startsWith("--") && !/^\d{4}-\d{2}-\d{2}$/.test(a));
  const force = args.includes("--force"), di = args.indexOf("--date"), date = di >= 0 ? args[di + 1] : null;
  const cfg = configFromEnv();
  if (!DATA || !cfg) { console.error("usage: node restore-s3.js <data folder> [--force] [--date YYYY-MM-DD]  (BACKUP_S3_* must be set)"); process.exit(2); }
  const S3 = s3client(cfg), P = cfg.prefix, BLOBS = path.join(DATA, "blobs"), DBF = path.join(DATA, "db.json");
  fs.mkdirSync(BLOBS, {recursive: true});

  const dbKey = date ? `${P}db/${date}.json` : `${P}db.json`;
  if (!fs.existsSync(DBF) || force) {
    const buf = await S3.get(dbKey); JSON.parse(buf.toString());   // refuse anything that isn't valid JSON
    if (fs.existsSync(DBF)) fs.copyFileSync(DBF, DBF + ".before-restore-" + Date.now());
    fs.writeFileSync(DBF + ".tmp", buf); fs.renameSync(DBF + ".tmp", DBF);
    console.log(`db.json restored from ${dbKey} (${buf.length} bytes)`);
  } else console.log("db.json already there — kept (use --force to replace it)");

  const objs = (await S3.list(P + "blobs/")).filter(o => /^[a-f0-9]{32}$/.test(o.key.slice((P + "blobs/").length)));
  let got = 0, kept = 0, failed = 0;
  for (const o of objs) {
    const id = o.key.slice((P + "blobs/").length), f = path.join(BLOBS, id);
    if (fs.existsSync(f) && fs.statSync(f).size === o.size) { kept++; continue; }
    try { const buf = await S3.get(o.key); fs.writeFileSync(f + ".part", buf); fs.renameSync(f + ".part", f); got++; }
    catch (e) { failed++; console.error("failed:", id, e.message); }
    if ((got + failed) % 50 === 0) console.log(`… ${got + kept + failed} of ${objs.length}`);
  }
  console.log(`photos: ${got} downloaded, ${kept} already there, ${failed} failed, ${objs.length} in the bucket`);
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error("restore failed:", e.message); process.exit(1); });
