# Dota 2 GSI Recorder

Raw Game State Integration recorder for collecting real Dota 2 payloads while playing or spectating.

The recorder intentionally keeps the full JSON body from every HTTP POST. This is useful for developing strongly typed GSI libraries later: when Valve silently adds fields, the recordings still contain them even before a library model is updated.

## Features

- Uses only Node.js built-in modules.
- Responds with HTTP 200 after each accepted payload.
- Writes append-only `events.jsonl` records.
- Optionally writes one pretty JSON file per frame.
- Preserves `previously` and `added` exactly as sent by the game.
- Stores a small `manifest.json` when the recorder exits.
- Optional `auth.token` validation.

## Requirements

- Node.js 20 or newer.

## Run

```powershell
npm start -- --host 127.0.0.1 --port 3000 --token change-me
```

Useful options:

```powershell
npm start -- --out records --save-frames
npm start -- --port 39000 --token my-secret
npm start -- --max-body-mb 25
```

Option notes:

- `--out records` sets the base output directory. Every recording run creates a new `session-<timestamp>` folder under it.
- `--save-frames` writes each GSI POST as a separate pretty JSON file in addition to `events.jsonl`.
- Omit `--save-frames` for long recording sessions to save disk space.
- Use `--save-frames` when manually inspecting individual frames or debugging field changes.

The default output path is:

```text
records/session-<timestamp>/
```

Each session contains:

```text
events.jsonl
manifest.json
frames/frame-000001.json   # only with --save-frames
```

Without `--save-frames`, `events.jsonl` is the canonical recording file. With `--save-frames`, the `frames/` directory is a convenience copy for human inspection; it is not required for later automated analysis.

## Configure Dota 2

Copy `gamestate_integration_recorder.cfg` into Dota 2's GSI config directory:

```text
<Steam>\steamapps\common\dota 2 beta\game\dota\cfg\gamestate_integration\
```

Update the cfg values if needed:

```text
"uri"   "http://127.0.0.1:3000/"
"token" "change-me"
```

If you do not want auth validation, remove `--token` when starting the recorder. The game can still send `auth.token`; the recorder will just not enforce it.

## Record Format

`events.jsonl` contains one JSON object per request:

```json
{
  "sequence": 1,
  "receivedAt": "2026-05-18T06:00:00.000Z",
  "remoteAddress": "127.0.0.1",
  "http": {
    "method": "POST",
    "url": "/",
    "headers": {
      "user-agent": "Valve/Steam HTTP Client 1.0 (570)",
      "content-type": "application/json",
      "content-length": "12345",
      "host": "127.0.0.1:3000"
    }
  },
  "meta": {
    "topLevelKeys": ["provider", "map", "previously"],
    "provider": {
      "name": "Dota 2",
      "appid": 570,
      "version": 47,
      "timestamp": 1234567890
    },
    "map": {
      "gameState": "DOTA_GAMERULES_STATE_GAME_IN_PROGRESS",
      "matchId": "123",
      "gameTime": 120,
      "clockTime": 10
    },
    "hasPreviously": true,
    "hasAdded": false,
    "providerTimestampDelta": 1
  },
  "payload": {
    "...": "full raw GSI JSON"
  }
}
```

## Protocol Note

Valve's Game State Integration protocol sends deltas based on the last request that received a successful HTTP 2XX response. If a request times out, the next heartbeat should contain full state and omit delta computation. The recorder does not create this behavior; it only records whatever JSON the Dota 2 client sends.

For this reason, keep handlers simple and avoid slow synchronous work before responding.

## Smoke Test

```powershell
npm run smoke
```

The smoke test starts a temporary recorder, posts one sample payload, verifies JSONL and frame output, then removes temporary files.

## Summarize a Recording

After recording a session, generate a field inventory:

```powershell
npm run summarize -- records\session-...\events.jsonl --out records\session-...\summary.json
```

The summary lists every observed JSON path, observed types, counts, and a few scalar examples. This is intended to drive strongly typed model updates in other GSI libraries.
