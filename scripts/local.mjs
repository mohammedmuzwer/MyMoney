// My Money on this computer: starts the local database (the Firebase
// emulators) and the app, saves the data every few minutes, keeps a backup
// per day, and saves once more when you stop it.
//
//   node scripts/local.mjs         start (or just open the browser if it's already running)
//   node scripts/local.mjs save    save now
//   node scripts/local.mjs stop    save and stop everything
//   node scripts/local.mjs allow-wifi   let your phone in on the Wi-Fi you're on now
//
// Your phone can open the app only on Wi-Fi listed in wealthos/local-settings.json
// (your home Wi-Fi to start with). Everywhere else it's this computer only.
//
// Your data:  wealthos/emulator-data          (what the database loads on start)
// Backups:    wealthos/backups/YYYY-MM-DD     (the last state of each day, 30 days kept)
// Logs:       wealthos/.local/*.log
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ROOT = path.resolve(APP_DIR, "..");
const DATA = path.join(APP_DIR, "emulator-data");
const BACKUPS = path.join(APP_DIR, "backups");
const WORK = path.join(APP_DIR, ".local");
const PROJECT = "demo-wealthos";
const PORT = { app: 5180, auth: 9099, data: 8080, hub: 4400, control: 5199 };
const EMULATOR_PORTS = [PORT.hub, PORT.auth, PORT.data, 4500, 9150];
const SAVE_EVERY_MINUTES = Number(process.env.WEALTHOS_SAVE_MINUTES || 5);
const KEEP_BACKUPS = 30;
const OPEN_BROWSER = process.env.WEALTHOS_NO_BROWSER !== "1";
const isWin = process.platform === "win32";
const LAPTOP_URL = `http://localhost:${PORT.app}/wealthos/`;

// ─── Small helpers ───────────────────────────────

const time = () => new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
const log = (msg) => console.log(`${time()}  ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, local

/** An HTTP request to this computer; resolves to { status, body } (status 0 = nothing answered). */
const request = (url, { method = "GET", body, timeout = 2000 } = {}) =>
  new Promise((resolve) => {
    const req = http.request(url, { method, timeout, headers: body ? { "Content-Type": "application/json" } : {} }, (res) => {
      let text = "";
      res.on("data", (c) => (text += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body: text }));
    });
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve({ status: 0, body: "" }));
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
const answers = async (url) => (await request(url)).status > 0;

/** Java 21, which the database needs: the copy in wealth-os-webapp/tools/jre21. */
function findJava() {
  const dir = path.join(ROOT, "tools", "jre21");
  if (!fs.existsSync(dir)) return null;
  for (const name of fs.readdirSync(dir)) {
    const home = path.join(dir, name);
    if (fs.existsSync(path.join(home, "bin", isWin ? "java.exe" : "java"))) return home;
  }
  return null;
}

/** The Firebase command line tool (installed for this project, or for this user). */
function firebaseCli() {
  const candidates = [
    path.join(APP_DIR, "node_modules", "firebase-tools", "lib", "bin", "firebase.js"),
    path.join(process.env.APPDATA ?? "", "npm", "node_modules", "firebase-tools", "lib", "bin", "firebase.js"),
  ];
  const js = candidates.find((p) => fs.existsSync(p));
  return js ? { cmd: process.execPath, args: [js], shell: false } : { cmd: "firebase", args: [], shell: true };
}

/** This computer's Wi-Fi address, for opening the app on a phone. */
function wifiAddress() {
  const all = Object.entries(os.networkInterfaces()).flatMap(([name, list]) =>
    (list ?? []).filter((a) => a.family === "IPv4" && !a.internal).map((a) => ({ name, address: a.address })),
  );
  return (all.find((a) => /wi-?fi|wlan|wireless/i.test(a.name)) ?? all[0])?.address ?? null;
}

function openBrowser(url) {
  if (!OPEN_BROWSER) return;
  const [cmd, args] = isWin ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).unref();
}

/** Programs listening on these ports (Windows). */
function pidsOnPorts(ports) {
  if (!isWin) return [];
  const out = spawnSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8", windowsHide: true }).stdout ?? "";
  const pids = new Set();
  for (const line of out.split(/\r?\n/)) {
    const [, local, , state, pid] = line.trim().split(/\s+/);
    if (state === "LISTENING" && ports.includes(Number(local?.split(":").pop())) && Number(pid) > 0) pids.add(Number(pid));
  }
  return [...pids];
}

function killTree(pid) {
  if (!pid) return;
  if (isWin) spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
  else {
    try {
      process.kill(-pid, "SIGTERM");
    } catch {
      /* already gone */
    }
  }
}

/** Start a background program with its output in .local/<name>.log. */
function startProgram(name, cmd, args, env, shell = false) {
  fs.mkdirSync(WORK, { recursive: true });
  const logFile = path.join(WORK, `${name}.log`);
  const out = fs.openSync(logFile, "w");
  // Detached, so closing this window doesn't stop it before the last save.
  const child = spawn(cmd, args, { cwd: APP_DIR, env, detached: true, windowsHide: true, stdio: ["ignore", out, out], shell });
  child.on("exit", (code) => {
    if (!stopping) log(`The ${name} stopped unexpectedly (code ${code}). Details: ${path.relative(ROOT, logFile)}`);
  });
  return { child, logFile };
}

// ─── Saving ──────────────────────────────────────

/** What a saved copy must contain. */
const DATA_FILES = [
  "auth_export/accounts.json",
  "auth_export/config.json",
  "firestore_export/firestore_export.overall_export_metadata",
  "firestore_export/all_namespaces/all_kinds/all_namespaces_all_kinds.export_metadata",
  "firestore_export/all_namespaces/all_kinds/output-0",
];
const METADATA = {
  version: "15.2.1",
  firestore: { version: "1.20.2", path: "firestore_export", metadata_file: "firestore_export/firestore_export.overall_export_metadata" },
  auth: { version: "15.2.1", path: "auth_export" },
};
const isComplete = (dir) =>
  DATA_FILES.every((f) => fs.existsSync(path.join(dir, f))) &&
  fs.statSync(path.join(dir, "firestore_export/all_namespaces/all_kinds/output-0")).size > 0;
const fingerprint = (dir) => {
  const h = createHash("sha256");
  for (const f of ["auth_export/accounts.json", "auth_export/config.json", "firestore_export/all_namespaces/all_kinds/output-0"]) {
    const p = path.join(dir, f);
    if (fs.existsSync(p)) h.update(fs.readFileSync(p));
  }
  return h.digest("hex");
};
/** The database writes a save into a firebase-export-* folder, then moves it into place;
 *  on Windows that move fails, so saves are picked up from those folders. */
const exportFolders = () =>
  [APP_DIR, WORK]
    .filter((d) => fs.existsSync(d))
    .flatMap((d) => fs.readdirSync(d).filter((n) => n.startsWith("firebase-export-")).map((n) => path.join(d, n)));
const removeQuietly = (p) => {
  try {
    fs.rmSync(p, { recursive: true, force: true });
  } catch {
    /* in use; cleaned up next time */
  }
};

/** Keep a copy of the data for today (overwritten through the day), and the last 30 days. */
function backup() {
  if (!fs.existsSync(DATA)) return;
  fs.mkdirSync(BACKUPS, { recursive: true });
  fs.cpSync(DATA, path.join(BACKUPS, today()), { recursive: true, force: true });
  const days = fs.readdirSync(BACKUPS).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  for (const old of days.slice(0, Math.max(0, days.length - KEEP_BACKUPS))) removeQuietly(path.join(BACKUPS, old));
}

let saving = null;
let lastSaved = null;

/** Save what's in the database into emulator-data. Only writes when something changed. */
function save(why) {
  if (saving) return saving;
  saving = (async () => {
    exportFolders().forEach(removeQuietly);
    const target = path.join(WORK, "export");
    fs.mkdirSync(WORK, { recursive: true });
    removeQuietly(target);
    const res = await request(`http://127.0.0.1:${PORT.hub}/_admin/export`, {
      method: "POST",
      body: { path: target, initiatedBy: "export" },
      timeout: 60_000,
    });
    if (res.status === 0) {
      log(`Couldn't save (${why}): the database isn't answering. The last save is kept.`);
      return false;
    }
    const saved = [target, ...exportFolders()]
      .filter((d) => fs.existsSync(d) && isComplete(d))
      .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
    try {
      if (!saved) {
        log(`Couldn't save (${why}). The last save is kept. ${res.body.slice(0, 160)}`);
        return false;
      }
      if (!fs.existsSync(DATA) || fingerprint(saved) !== fingerprint(DATA)) {
        fs.cpSync(saved, DATA, { recursive: true, force: true });
        const meta = path.join(DATA, "firebase-export-metadata.json");
        if (!fs.existsSync(meta)) fs.writeFileSync(meta, JSON.stringify(METADATA, null, 2));
        backup();
        log(`Saved${why === "auto" ? "" : ` (${why})`}.`);
      }
      lastSaved = new Date().toISOString();
      return true;
    } finally {
      removeQuietly(target);
      exportFolders().forEach(removeQuietly);
    }
  })().finally(() => {
    saving = null;
  });
  return saving;
}

// ─── Start and stop ──────────────────────────────

let stopping = false;
let database = null; // started here
let usingRunningDatabase = false; // left running from before
let app = null;
let control = null;

async function stop(why, code = 0) {
  if (stopping) return;
  stopping = true;
  log("Saving and stopping…");
  if (database || usingRunningDatabase) {
    try {
      await save(why);
    } catch (e) {
      log(`Couldn't save: ${e.message}`);
    }
  }
  killTree(app?.child.pid);
  killTree(database?.child.pid);
  if (database || usingRunningDatabase) pidsOnPorts(EMULATOR_PORTS).forEach(killTree);
  control?.close();
  log("Stopped. Your data is saved in wealthos/emulator-data.");
  process.exit(code);
}

async function waitForLog(file, text, seconds, child) {
  for (let i = 0; i < seconds * 2; i++) {
    if (child?.exitCode != null) return false;
    try {
      if (fs.readFileSync(file, "utf8").includes(text)) return true;
    } catch {
      /* not written yet */
    }
    await sleep(500);
  }
  return false;
}

async function waitForUrl(url, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    if (await answers(url)) return true;
    await sleep(500);
  }
  return false;
}

async function start() {
  if (await answers(`http://127.0.0.1:${PORT.control}/status`)) {
    log("My Money is already running. Opening it.");
    openBrowser(LAPTOP_URL);
    return;
  }

  const javaHome = findJava();
  if (!javaHome) {
    log("Java 21 is missing. It should be in wealth-os-webapp/tools/jre21.");
    process.exit(1);
  }
  const env = {
    ...process.env,
    JAVA_HOME: javaHome,
    PATH: `${path.join(javaHome, "bin")}${path.delimiter}${process.env.PATH}`,
  };

  // Keep the day's starting point before anything changes.
  if (!fs.existsSync(path.join(BACKUPS, today()))) backup();

  // The database: reuse one left running (say this window was closed too quickly), else start it.
  const hub = await request(`http://127.0.0.1:${PORT.hub}/emulators`);
  if (hub.status === 200 && hub.body.includes("firestore")) {
    usingRunningDatabase = true;
    log("The database was already running; using it.");
  } else {
    log("Starting the database…");
    const fb = firebaseCli();
    const args = [...fb.args, "emulators:start", "--only", "auth,firestore", "--project", PROJECT, "--non-interactive"];
    if (fs.existsSync(path.join(DATA, "firebase-export-metadata.json"))) args.push("--import", "./emulator-data");
    database = startProgram("database", fb.cmd, args, env, fb.shell);
    if (!(await waitForLog(database.logFile, "All emulators ready", 180, database.child))) {
      log(`The database didn't start. Details: ${path.relative(ROOT, database.logFile)}`);
      await stop("failed to start", 1);
    }
  }

  // The app: open to the Wi-Fi (for your phone) only on a network you've allowed.
  if (await answers(`http://127.0.0.1:${PORT.app}/wealthos/`)) {
    log("The app was already running; using it.");
  } else {
    log("Starting the app…");
    await startApp(phoneAllowed());
  }

  // Save and stop on request (node scripts/local.mjs save | stop).
  control = http.createServer(async (req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.method === "POST" && req.url === "/save") return res.end(JSON.stringify({ ok: await save("asked") }));
    if (req.method === "POST" && req.url === "/stop") {
      res.end(JSON.stringify({ ok: true }));
      return void stop("asked");
    }
    if (req.url === "/status") return res.end(JSON.stringify({ running: true, lastSaved }));
    res.statusCode = 404;
    res.end("{}");
  });
  control.listen(PORT.control, "127.0.0.1");

  setInterval(() => void save("auto"), SAVE_EVERY_MINUTES * 60_000);
  // The laptop may change Wi-Fi while this runs (say it wakes up at the office):
  // open or close phone access to match.
  setInterval(() => void followWifi(), 60_000);

  console.log("");
  log("My Money is running.");
  console.log(`       On this computer:  ${LAPTOP_URL}`);
  describePhoneAccess();
  console.log(`       Saves every ${SAVE_EVERY_MINUTES} minutes. Close this window to save and stop.`);
  console.log("");
  openBrowser(LAPTOP_URL);
}

// ─── Phone access (only on Wi-Fi you allow) ──────

const SETTINGS_FILE = path.join(APP_DIR, "local-settings.json");
/** Wi-Fi networks where the app opens to your phone. Everywhere else it's this computer only. */
const readSettings = () => {
  try {
    return { phoneWifi: [], ...JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")) };
  } catch {
    return { phoneWifi: [] };
  }
};

/** The Wi-Fi this computer is connected to: its name and Windows' label for it. */
function currentWifi() {
  if (!isWin) return null;
  const out = spawnSync("netsh", ["wlan", "show", "interfaces"], { encoding: "utf8", windowsHide: true }).stdout ?? "";
  if (!/^\s*State\s*:\s*connected\s*$/m.test(out)) return null;
  const field = (name) => out.match(new RegExp(`^\\s*${name}\\s*:\\s*(.+?)\\s*$`, "m"))?.[1] ?? null;
  return { ssid: field("SSID"), profile: field("Profile") };
}

function phoneAllowed() {
  const wifi = currentWifi();
  if (!wifi) return false;
  const allowed = readSettings().phoneWifi.map((n) => String(n).trim());
  return [wifi.ssid, wifi.profile].some((n) => n && allowed.includes(n.trim()));
}

let appOpenToWifi = false;

async function startApp(openToWifi) {
  const vite = path.join(APP_DIR, "node_modules", "vite", "bin", "vite.js");
  // Open to the Wi-Fi, or this computer only. (Plain "localhost" can mean IPv6
  // only on Windows, which the 127.0.0.1 checks here wouldn't see.)
  const args = [vite, "--mode", "emulator", "--port", String(PORT.app), "--strictPort", "--host", openToWifi ? "0.0.0.0" : "127.0.0.1"];
  app = startProgram("app", process.execPath, args, process.env);
  appOpenToWifi = openToWifi;
  if (!(await waitForUrl(`http://127.0.0.1:${PORT.app}/wealthos/`, 60))) {
    log(`The app didn't start. Details: ${path.relative(ROOT, app.logFile)}`);
    await stop("failed to start", 1);
  }
}

function describePhoneAccess() {
  const wifi = currentWifi();
  const phone = wifiAddress();
  if (appOpenToWifi && phone) {
    console.log(`       On your phone:     http://${phone}:${PORT.app}/wealthos/  (same Wi-Fi: ${wifi?.ssid ?? "this network"})`);
  } else if (wifi) {
    console.log(`       Phone access is off on "${wifi.ssid}", so others on this Wi-Fi can't open your money data.`);
    console.log(`       To allow it on this Wi-Fi: npm run local:allow-wifi (in the wealthos folder); it opens within a minute.`);
  } else {
    console.log("       Not on Wi-Fi: this computer only.");
  }
}

let switchingApp = false;
async function followWifi() {
  if (!app || stopping || switchingApp) return; // only an app started here can be switched
  const allowed = phoneAllowed();
  if (allowed === appOpenToWifi) return;
  switchingApp = true;
  try {
    log(allowed ? "Back on an allowed Wi-Fi: opening My Money to your phone." : "This Wi-Fi isn't allowed: closing phone access.");
    const old = app;
    app = null;
    old.child.removeAllListeners("exit");
    killTree(old.child.pid);
    for (let i = 0; i < 20 && (await answers(`http://127.0.0.1:${PORT.app}/wealthos/`)); i++) await sleep(250);
    await startApp(allowed);
    describePhoneAccess();
  } finally {
    switchingApp = false;
  }
}

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGBREAK"]) process.on(signal, () => void stop("closing"));

const command = process.argv[2] ?? "start";
if (command === "allow-wifi") {
  const wifi = currentWifi();
  if (!wifi?.ssid) {
    console.log("Not connected to Wi-Fi.");
    process.exit(1);
  }
  const settings = readSettings();
  if (!settings.phoneWifi.includes(wifi.ssid)) settings.phoneWifi.push(wifi.ssid);
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2) + "\n");
  console.log(`Phone access allowed on "${wifi.ssid}". Anyone on this Wi-Fi who knows the address can open your money data.`);
  console.log(`Allowed Wi-Fi: ${settings.phoneWifi.join(", ")} (edit wealthos/local-settings.json to remove one). A running My Money picks this up within a minute.`);
  process.exit(0);
} else if (command === "save" || command === "stop") {
  const res = await request(`http://127.0.0.1:${PORT.control}/${command}`, { method: "POST", timeout: 90_000 });
  console.log(res.status ? (command === "save" ? "Saved." : "Stopping My Money (it saves first).") : "My Money isn't running.");
  process.exit(res.status ? 0 : 1);
} else {
  await start();
}
