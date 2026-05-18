import { readFile, rm } from "node:fs/promises";
import path from "node:path";
import { createRecorderServer } from "../src/server.js";

const outDir = path.resolve(".tmp-smoke-records");

await rm(outDir, { recursive: true, force: true });

const recorder = await createRecorderServer({
  host: "127.0.0.1",
  port: 0,
  outDir,
  sessionName: "smoke",
  quiet: true,
  saveFrames: true
});

const address = recorder.server.address();
const payload = {
  provider: {
    name: "Dota 2",
    appid: 570,
    version: 47,
    timestamp: 123456
  },
  map: {
    game_state: "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS",
    matchid: "1",
    game_time: 10,
    clock_time: 5
  },
  previously: {
    map: {
      clock_time: 4
    }
  }
};

const response = await fetch(`http://${address.address}:${address.port}/`, {
  method: "POST",
  headers: {
    "content-type": "application/json"
  },
  body: JSON.stringify(payload)
});

if (response.status !== 200) {
  throw new Error(`Expected status 200, got ${response.status}`);
}

await recorder.close();

const jsonl = await readFile(path.join(outDir, "smoke", "events.jsonl"), "utf8");
const lines = jsonl.trim().split("\n");
if (lines.length !== 1) {
  throw new Error(`Expected 1 JSONL line, got ${lines.length}`);
}

const record = JSON.parse(lines[0]);
if (record.payload.provider.appid !== 570) {
  throw new Error("Recorded payload does not match input");
}
if (!record.meta.hasPreviously) {
  throw new Error("Expected meta.hasPreviously to be true");
}

const frame = await readFile(path.join(outDir, "smoke", "frames", "frame-000001.json"), "utf8");
if (!frame.includes("DOTA_GAMERULES_STATE_GAME_IN_PROGRESS")) {
  throw new Error("Frame file does not contain payload");
}

await rm(outDir, { recursive: true, force: true });
console.log("Smoke test passed.");
