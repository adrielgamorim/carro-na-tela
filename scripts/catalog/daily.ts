// Daily catalog update: crawl:fipe of cars, then motorcycles and trucks (with
// every key in .env, cars first), fetch:frota
// (Senatran fleet), fetch:wikidata and fetch:wmi (only when a month old),
// build:catalog, then fetch:anp (fuel prices). Output goes to the console and
// to logs/daily-<date>.log.
//
//   npm run daily
//
// Scheduled on Windows by scripts/schedule-daily.ps1. A lock file keeps two
// runs (e.g. a manual one and the scheduled one) from crawling at once.

import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const lockFile = join(".cache", "daily.lock");
const date = new Date().toLocaleDateString("sv-SE");
await mkdir("logs", { recursive: true });
const log = createWriteStream(join("logs", `daily-${date}.log`), { flags: "a" });

function write(text: string) {
  process.stdout.write(text);
  log.write(text);
}

function isRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

const monthMs = 30 * 24 * 60 * 60 * 1000;

/** True when the file is missing or older than a month. */
/**
 * Whether a generated file is a month old, by the date it stores (generatedAt,
 * fetchedAt): a fresh checkout, as on GitHub's runners, gives every file the
 * checkout time as its modification time.
 */
async function isStale(file: string) {
  const stored = await readFile(file, "utf8")
    .then((text) => {
      const json = JSON.parse(text) as { generatedAt?: string; fetchedAt?: string };
      return Date.parse(json.generatedAt ?? json.fetchedAt ?? "");
    })
    .catch(() => Number.NaN);
  if (!Number.isNaN(stored)) return Date.now() - stored > monthMs;
  const info = await stat(file).catch(() => null);
  return !info || Date.now() - info.mtimeMs > monthMs;
}

/** True when the fuel prices' survey week ended more than three weeks ago (or there is none). */
async function fuelPricesStale(): Promise<boolean> {
  const week = await readFile("public/catalog/fuel-prices.json", "utf8")
    .then((text) => (JSON.parse(text) as { week?: { to?: string } }).week?.to)
    .catch(() => undefined);
  return !week || Date.now() - Date.parse(week) > 21 * 24 * 60 * 60 * 1000;
}

function run(script: string, args: string[] = []) {
  write(`\n> ${script} ${args.join(" ")}\n`);
  return new Promise<number>((resolve) => {
    const child = spawn(
      process.execPath,
      ["--env-file-if-exists=.env", script, ...args],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    child.stdout.on("data", (chunk: Buffer) => write(chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => write(chunk.toString()));
    child.on("close", (code) => resolve(code ?? 1));
  });
}

const lockPid = Number(await readFile(lockFile, "utf8").catch(() => ""));
if (lockPid && isRunning(lockPid)) {
  write(`${new Date().toISOString()} Outra atualização já está rodando (pid ${lockPid}).\n`);
  process.exit(0);
}
await mkdir(".cache", { recursive: true });
await writeFile(lockFile, String(process.pid));

let exitCode: number;
try {
  write(`\n=== ${new Date().toISOString()} Atualização diária ===\n`);
  const cars = await run("scripts/catalog/crawl-fipe.ts");
  // Motorcycles and trucks with what the keys have left: cars come first.
  const motorcycles = await run("scripts/catalog/crawl-fipe.ts", ["--category=motorcycles"]);
  const trucks = await run("scripts/catalog/crawl-fipe.ts", ["--category=trucks"]);
  const crawl = cars || motorcycles || trucks;
  // Monthly Senatran fleet; downloads only when a new month is out, and a
  // failure keeps the last month's totals.
  const frota = await run("scripts/frota/fetch-frota.ts");
  // Wikidata photos/descriptions and (below) the chassis WMI list change
  // slowly: refreshed once their files are a month old.
  const wikidata = (await isStale("data/wikidata/models.json"))
    ? await run("scripts/wikidata/fetch-wikidata.ts")
    : 0;
  // A crawl stopped by the daily limit still writes a snapshot worth indexing.
  const build = await run("scripts/catalog/build-index.ts");
  // After the index: it reads the brands from it (not in git, generated above).
  const wmi = build === 0 && (await isStale("public/catalog/wmi.json")) ? await run("scripts/vin/fetch-wmi.ts") : 0;
  // Weekly fuel prices; a failure keeps last week's file. gov.br often refuses
  // GitHub's runners, so a failure only counts once the prices are old.
  const anpRun = await run("scripts/anp/fetch-anp.ts");
  const anpStale = await fuelPricesStale();
  if (anpRun && !anpStale) write("ANP fora do ar nesta rodada; os preços de combustível ainda estão em dia.\n");
  const anp = anpRun && anpStale ? anpRun : 0;
  exitCode = crawl || build || anp || frota || wikidata || wmi;
  write(
    `=== ${new Date().toISOString()} Fim (crawl ${crawl}, frota ${frota}, wikidata ${wikidata}, ` +
      `wmi ${wmi}, build ${build}, anp ${anp}) ===\n`,
  );
} finally {
  await rm(lockFile, { force: true });
  log.end();
}
process.exitCode = exitCode;
