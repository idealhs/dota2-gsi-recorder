#!/usr/bin/env node

import { createRecorderServer } from "./server.js";

function parseArgs(argv) {
  const options = {
    host: "127.0.0.1",
    port: 3000,
    outDir: "records",
    token: null,
    saveFrames: false,
    maxBodyBytes: 10 * 1024 * 1024,
    quiet: false
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length) {
        throw new Error(`Missing value for ${arg}`);
      }
      return argv[index];
    };

    switch (arg) {
      case "--host":
        options.host = next();
        break;
      case "--port":
        options.port = Number.parseInt(next(), 10);
        break;
      case "--out":
      case "--out-dir":
        options.outDir = next();
        break;
      case "--token":
        options.token = next();
        break;
      case "--save-frames":
        options.saveFrames = true;
        break;
      case "--max-body-mb":
        options.maxBodyBytes = Number.parseInt(next(), 10) * 1024 * 1024;
        break;
      case "--quiet":
        options.quiet = true;
        break;
      case "--help":
      case "-h":
        printHelp();
        process.exit(0);
        break;
      default:
        throw new Error(`Unknown argument: ${arg}`);
    }
  }

  if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
    throw new Error("--port must be an integer between 1 and 65535");
  }
  if (!Number.isInteger(options.maxBodyBytes) || options.maxBodyBytes < 1024) {
    throw new Error("--max-body-mb must be at least 1");
  }

  return options;
}

function printHelp() {
  console.log(`Dota 2 GSI Recorder

Usage:
  node src/cli.js [options]

Options:
  --host <host>         Listen host. Default: 127.0.0.1
  --port <port>         Listen port. Default: 3000
  --out <dir>           Output directory. Default: records
  --token <token>       Require auth.token to match this value.
  --save-frames         Also save each request as frames/frame-000001.json.
  --max-body-mb <n>     Reject request bodies larger than n MiB. Default: 10
  --quiet               Reduce console logging.
  -h, --help            Show this help.
`);
}

try {
  const options = parseArgs(process.argv.slice(2));
  const recorder = await createRecorderServer(options);

  if (!options.quiet) {
    console.log(`Dota 2 GSI Recorder listening at http://${options.host}:${options.port}/`);
    console.log(`Session directory: ${recorder.sessionDir}`);
    console.log("Press Ctrl+C to stop.");
  }

  const shutdown = async () => {
    if (!options.quiet) {
      console.log("\nStopping recorder...");
    }
    await recorder.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
