import { createReadStream } from "node:fs";
import { writeFile } from "node:fs/promises";
import readline from "node:readline";
import path from "node:path";

const args = process.argv.slice(2);
if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
  printHelp();
  process.exit(args.length === 0 ? 1 : 0);
}

const inputPath = path.resolve(args[0]);
const outIndex = args.indexOf("--out");
const outPath = outIndex === -1 ? null : path.resolve(args[outIndex + 1]);
if (outIndex !== -1 && !args[outIndex + 1]) {
  throw new Error("Missing value for --out");
}

const summary = await summarizeRecording(inputPath);
const text = `${JSON.stringify(summary, null, 2)}\n`;

if (outPath) {
  await writeFile(outPath, text, "utf8");
  console.log(`Wrote summary to ${outPath}`);
} else {
  process.stdout.write(text);
}

async function summarizeRecording(filePath) {
  const paths = new Map();
  const topLevelKeys = new Map();
  let records = 0;
  let invalidLines = 0;
  let firstReceivedAt = null;
  let lastReceivedAt = null;

  const rl = readline.createInterface({
    input: createReadStream(filePath, { encoding: "utf8" }),
    crlfDelay: Infinity
  });

  for await (const line of rl) {
    if (!line.trim()) {
      continue;
    }

    let record;
    try {
      record = JSON.parse(line);
    } catch {
      invalidLines += 1;
      continue;
    }

    records += 1;
    firstReceivedAt ??= record.receivedAt ?? null;
    lastReceivedAt = record.receivedAt ?? lastReceivedAt;

    const payload = record.payload;
    if (payload && typeof payload === "object") {
      for (const key of Object.keys(payload)) {
        increment(topLevelKeys, key);
      }
      walkPayload(payload, "", paths);
    }
  }

  return {
    input: filePath,
    records,
    invalidLines,
    firstReceivedAt,
    lastReceivedAt,
    topLevelKeys: mapToSortedObject(topLevelKeys),
    paths: Array.from(paths.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([fieldPath, info]) => ({
        path: fieldPath,
        count: info.count,
        types: mapToSortedObject(info.types),
        examples: info.examples
      }))
  };
}

function walkPayload(value, prefix, paths) {
  const type = getType(value);
  if (prefix) {
    let info = paths.get(prefix);
    if (!info) {
      info = {
        count: 0,
        types: new Map(),
        examples: []
      };
      paths.set(prefix, info);
    }
    info.count += 1;
    increment(info.types, type);
    if (info.examples.length < 3 && isScalar(value)) {
      info.examples.push(value);
    }
  }

  if (Array.isArray(value)) {
    value.forEach((item, index) => walkPayload(item, `${prefix}[${index}]`, paths));
    return;
  }

  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      const childPath = prefix ? `${prefix}.${key}` : key;
      walkPayload(child, childPath, paths);
    }
  }
}

function getType(value) {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  return typeof value;
}

function isScalar(value) {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

function increment(map, key) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function mapToSortedObject(map) {
  return Object.fromEntries(Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b)));
}

function printHelp() {
  console.log(`Summarize a Dota 2 GSI Recorder JSONL file.

Usage:
  npm run summarize -- records/session-.../events.jsonl
  npm run summarize -- records/session-.../events.jsonl --out summary.json
`);
}
