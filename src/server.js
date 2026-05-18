import http from "node:http";
import { mkdir, writeFile } from "node:fs/promises";
import { createWriteStream } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_RESPONSE = "OK\n";

export async function createRecorderServer(options = {}) {
  const normalized = normalizeOptions(options);
  const sessionDir = path.resolve(
    normalized.outDir,
    normalized.sessionName ?? createSessionName(new Date())
  );
  const framesDir = path.join(sessionDir, "frames");

  await mkdir(sessionDir, { recursive: true });
  if (normalized.saveFrames) {
    await mkdir(framesDir, { recursive: true });
  }

  const startedAt = new Date();
  const manifest = {
    recorder: "dota2-gsi-recorder",
    version: "0.1.0",
    startedAt: startedAt.toISOString(),
    listen: {
      host: normalized.host,
      port: normalized.port
    },
    options: {
      saveFrames: normalized.saveFrames,
      maxBodyBytes: normalized.maxBodyBytes,
      authRequired: normalized.token !== null
    },
    files: {
      eventsJsonl: "events.jsonl",
      manifest: "manifest.json",
      frames: normalized.saveFrames ? "frames/" : null
    },
    counters: {
      accepted: 0,
      rejected: 0,
      invalidJson: 0,
      authFailed: 0
    }
  };

  const jsonlPath = path.join(sessionDir, "events.jsonl");
  const jsonl = createWriteStream(jsonlPath, { flags: "a", encoding: "utf8" });

  let sequence = 0;
  let lastProviderTimestamp = null;
  let pendingFrameWrites = Promise.resolve();

  const server = http.createServer(async (req, res) => {
    if (req.method !== "POST") {
      respond(res, 404, "Not found\n");
      return;
    }

    let rawBody;
    try {
      rawBody = await readBody(req, normalized.maxBodyBytes);
    } catch (error) {
      manifest.counters.rejected += 1;
      respond(res, error.code === "BODY_TOO_LARGE" ? 413 : 400, `${error.message}\n`);
      return;
    }

    let payload;
    try {
      payload = JSON.parse(rawBody);
    } catch (error) {
      manifest.counters.invalidJson += 1;
      manifest.counters.rejected += 1;
      respond(res, 400, "Invalid JSON\n");
      return;
    }

    if (normalized.token !== null && payload?.auth?.token !== normalized.token) {
      manifest.counters.authFailed += 1;
      manifest.counters.rejected += 1;
      respond(res, 403, "Forbidden\n");
      return;
    }

    sequence += 1;
    manifest.counters.accepted += 1;

    const receivedAt = new Date();
    const record = {
      sequence,
      receivedAt: receivedAt.toISOString(),
      remoteAddress: req.socket.remoteAddress,
      http: {
        method: req.method,
        url: req.url,
        headers: pickHeaders(req.headers)
      },
      meta: summarizePayload(payload, lastProviderTimestamp),
      payload
    };

    lastProviderTimestamp = payload?.provider?.timestamp ?? lastProviderTimestamp;

    jsonl.write(`${JSON.stringify(record)}\n`);

    if (normalized.saveFrames) {
      const frameName = `frame-${String(sequence).padStart(6, "0")}.json`;
      pendingFrameWrites = pendingFrameWrites.then(() =>
        writeFile(path.join(framesDir, frameName), `${JSON.stringify(record, null, 2)}\n`, "utf8")
      );
    }

    if (!normalized.quiet) {
      const providerTs = payload?.provider?.timestamp ?? "-";
      const gameState = payload?.map?.game_state ?? "-";
      const sections = Object.keys(payload).filter((key) => key !== "auth").join(",");
      console.log(
        `[${record.sequence}] provider=${providerTs} state=${gameState} sections=${sections}`
      );
    }

    respond(res, 200, DEFAULT_RESPONSE);
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(normalized.port, normalized.host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  async function close() {
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error);
          return;
        }
        resolve();
      });
    });

    await pendingFrameWrites;

    manifest.finishedAt = new Date().toISOString();
    manifest.durationSeconds = Math.round((Date.now() - startedAt.getTime()) / 1000);
    await writeFile(path.join(sessionDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

    await new Promise((resolve) => {
      jsonl.end(resolve);
    });
  }

  return {
    server,
    sessionDir,
    jsonlPath,
    close
  };
}

function normalizeOptions(options) {
  return {
    host: options.host ?? "127.0.0.1",
    port: options.port ?? 3000,
    outDir: options.outDir ?? "records",
    token: options.token ?? null,
    saveFrames: options.saveFrames ?? false,
    maxBodyBytes: options.maxBodyBytes ?? 10 * 1024 * 1024,
    quiet: options.quiet ?? false,
    sessionName: options.sessionName
  };
}

function createSessionName(date) {
  const stamp = date
    .toISOString()
    .replaceAll(":", "")
    .replaceAll(".", "")
    .replace("T", "_")
    .replace("Z", "Z");
  return `session-${stamp}`;
}

function readBody(req, maxBodyBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBodyBytes) {
        const error = new Error("Request body too large");
        error.code = "BODY_TOO_LARGE";
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      resolve(Buffer.concat(chunks).toString("utf8"));
    });

    req.on("error", reject);
  });
}

function respond(res, statusCode, body) {
  res.writeHead(statusCode, {
    "content-type": "text/plain; charset=utf-8",
    "content-length": Buffer.byteLength(body)
  });
  res.end(body);
}

function summarizePayload(payload, lastProviderTimestamp) {
  const topLevelKeys = payload && typeof payload === "object" ? Object.keys(payload) : [];
  return {
    topLevelKeys,
    provider: payload?.provider
      ? {
          name: payload.provider.name ?? null,
          appid: payload.provider.appid ?? null,
          version: payload.provider.version ?? null,
          timestamp: payload.provider.timestamp ?? null
        }
      : null,
    map: payload?.map
      ? {
          gameState: payload.map.game_state ?? null,
          matchId: payload.map.matchid ?? null,
          gameTime: payload.map.game_time ?? null,
          clockTime: payload.map.clock_time ?? null
        }
      : null,
    hasPreviously: Boolean(payload?.previously),
    hasAdded: Boolean(payload?.added),
    providerTimestampDelta:
      typeof payload?.provider?.timestamp === "number" && typeof lastProviderTimestamp === "number"
        ? payload.provider.timestamp - lastProviderTimestamp
        : null
  };
}

function pickHeaders(headers) {
  return {
    "user-agent": headers["user-agent"],
    "content-type": headers["content-type"],
    "content-length": headers["content-length"],
    host: headers.host
  };
}

export function resolveProjectPath(...segments) {
  const dirname = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(dirname, "..", ...segments);
}
