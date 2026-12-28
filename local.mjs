import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { mkdirSync, mkdtempSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { MongoBinary, MongoMemoryServer } from "mongodb-memory-server-core";

const root = fileURLToPath(new URL(".", import.meta.url));
const api = join(root, "SwasthaParivar-Backend-main/SwasthaParivar-Backend-main");
const web = join(root, "SwasthaParivar-Frontend-main/SwasthaParivar-Frontend-main");
const ml = join(root, "swastha-ml-engine");
const local = join(root, ".local");
const host = "127.0.0.1";
const python = process.env.PYTHON || (process.platform === "win32" ? "python" : "python3");
const demo = process.argv.includes("--demo");
const control = join(local, "server.pid");
const stopFile = join(local, "stop.request");
const requireApi = createRequire(join(api, "package.json"));
const children = new Set();
let mongo;
let stopping = false;

function start(cwd, executable, args, env = process.env) {
  const child = spawn(executable, args, { cwd, stdio: "inherit", windowsHide: true, env });
  children.add(child);
  child.once("exit", () => children.delete(child));
  return child;
}
async function run(cwd, executable, args, env) {
  const [code] = await once(start(cwd, executable, args, env), "exit");
  if (code !== 0) throw new Error(args.join(" ") + " failed in " + cwd);
}
const npm = (cwd, ...args) => run(cwd, process.execPath, [process.env.npm_execpath, ...args]);
async function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
  if (mongo) await stopMongo(mongo, { doCleanup: demo, force: false });
}
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

async function serve(cwd, cmd, args, url, env) {
  const child = start(cwd, cmd, args, env);
  child.once("error", (error) => { console.error(error.message); stop(1); });
  child.once("exit", () => stop(1));
  for (let i = 0; i < 150 && !stopping; i++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(1500) }).catch(() => null);
    if (response?.ok && !stopping) return;
    await delay(250);
  }
  throw new Error("Could not start " + url + ". Check the service logs and port availability.");
}

async function localPort(port = 0) {
  const probe = createServer();
  probe.listen(port, host);
  await once(probe, "listening");
  const selected = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  return selected;
}

async function startMongo(binary, dbPath) {
  return MongoMemoryServer.create({
    binary: { systemBinary: binary, version: "7.0.14" },
    instance: { ip: host, ...(dbPath && { dbPath }), storageEngine: "wiredTiger" }
  });
}

async function stopMongo(server, options) {
  // Windows terminates a standalone mongod immediately on SIGINT.
  const { MongoClient } = requireApi("mongoose").mongo;
  const client = new MongoClient(server.getUri(), { serverSelectionTimeoutMS: 3000 });
  try {
    await client.connect();
    await client.db("admin").command({ fsync: 1 });
  } finally {
    await client.close();
    await server.stop(options);
  }
}

async function verifyRestart(binary) {
  const { MongoClient } = requireApi("mongoose").mongo;
  const testPath = mkdtempSync(join(tmpdir(), "swastha-restart-"));
  const marker = randomBytes(16).toString("hex");
  for (const write of [true, false]) {
    const testDb = await startMongo(binary, testPath);
    const client = new MongoClient(testDb.getUri("persistence_check"));
    try {
      await client.connect();
      const collection = client.db().collection("markers");
      if (write) await collection.insertOne({ marker });
      else if (!await collection.findOne({ marker })) throw new Error("Restart lost stored data");
    } finally {
      await client.close();
      await stopMongo(testDb, { doCleanup: !write, force: !write });
    }
  }
  console.log("Storage survived a full MongoDB restart in a disposable directory.");
}

async function main() {
  mkdirSync(local, { recursive: true });
  if (process.argv.includes("--stop")) {
    if (!existsSync(control)) return console.log("No local app is running.");
    writeFileSync(stopFile, readFileSync(control));
    return;
  }
  if (process.argv.includes("--train")) {
    await run(ml, python, ["-B", "scripts/train_pipeline.py"]);
    await run(ml, python, ["-B", "-m", "unittest", "test_engine"]);
    return;
  }
  const binary = process.env.MONGOD_PATH || await MongoBinary.getPath({
    downloadDir: join(local, "bin"), version: "7.0.14"
  });
  if (process.argv.includes("--check-storage")) return verifyRestart(binary);
  if (process.argv.includes("--setup")) {
    for (const dir of [api, web]) await npm(dir, "ci", "--no-audit", "--no-fund");
    await run(ml, python, ["-m", "pip", "install", "-r", "requirements.txt"]);
    return;
  }
  if (process.argv.includes("--test")) {
    await npm(api, "test");
    await npm(web, "test");
    await npm(web, "run", "lint");
    await npm(web, "run", "build");
    await run(ml, python, ["-B", "-m", "unittest", "test_engine"]);
    await verifyRestart(binary);
    await run(root, python, ["-B", "check_monitoring.py"], { ...process.env, MONGOD_PATH: binary });
    return;
  }

  await localPort(5173);
  await localPort(5000);
  const mlPort = await localPort();
  const mlUrl = "http://127.0.0.1:" + mlPort;
  const { parse } = requireApi("dotenv");
  const keyFile = join(local, "runtime.env");
  if (!existsSync(keyFile)) {
    const keys = requireApi("web-push").generateVAPIDKeys();
    const secret = () => randomBytes(32).toString("hex");
    writeFileSync(keyFile, [
      "JWT_SECRET=" + secret(), "ENCRYPTION_KEYS=V1:" + secret(),
      "VAPID_PUBLIC_KEY=" + keys.publicKey, "VAPID_PRIVATE_KEY=" + keys.privateKey
    ].join("\n"), { flag: "wx", mode: 0o600 });
  }
  const envFile = join(api, ".env");
  const config = { ...(existsSync(envFile) ? parse(readFileSync(envFile)) : {}), ...process.env };
  const env = parse(readFileSync(keyFile));
  for (const [key, value] of Object.entries(config)) if (value) env[key] = value;
  const webEnv = { ...process.env, VITE_API_URL: "/api" };
  const vite = join(web, "node_modules/vite/bin/vite.js");
  await run(web, process.execPath, [vite, "build", "--logLevel", "warn"], webEnv);
  if (demo || !env.MONGO_URI) {
    const dbPath = join(local, "data");
    mkdirSync(dbPath, { recursive: true });
    mongo = await startMongo(binary, demo ? undefined : dbPath);
    env.MONGO_URI = mongo.getUri("swastha_local");
    env.LOCAL_JOURNAL = "true";
  }
  if (demo) {
    env.DOTENV_CONFIG_PATH = process.platform === "win32" ? "NUL" : "/dev/null";
    for (const key of Object.keys(env)) if (/^(GEMINI|GOOGLE|SENDGRID|SENTRY|REDIS|VAPID)/.test(key)) delete env[key];
    env.JWT_SECRET = randomBytes(32).toString("hex");
    console.log("Temporary demo database. Changes are discarded on exit.");
  }
  await serve(ml, python, ["-B", "-m", "uvicorn", "app.main:app", "--host", host, "--port", String(mlPort),
    "--log-level", "warning"], mlUrl + "/health");
  const mlHealth = await (await fetch(mlUrl + "/health")).json();
  if (!mlHealth.modelsLoaded) throw new Error("Models unavailable. Run npm run train and restart.");
  await serve(api, process.execPath, ["server.js"], "http://127.0.0.1:5000/health", {
    ...env, PORT: "5000", HOST: host, NODE_ENV: "development", ML_SERVICE_URL: mlUrl,
    CORS_ORIGINS: "http://127.0.0.1:5173,http://localhost:5173", LOG_LEVEL: "warn"
  });
  await serve(web, process.execPath, [vite, "preview", "--host", host, "--port", "5173", "--strictPort"],
    "http://127.0.0.1:5173", webEnv);
  const session = process.pid + "-" + Date.now();
  writeFileSync(control, session);
  const poll = setInterval(() => {
    if (stopping || (existsSync(stopFile) && readFileSync(stopFile, "utf8") === session)) {
      clearInterval(poll);
      stop(0);
    }
  }, 500);
  console.log("SwasthaParivar is ready at http://127.0.0.1:5173  (Ctrl+C to stop)");
}
main().catch(async (error) => { console.error(error.message); await stop(1); });
