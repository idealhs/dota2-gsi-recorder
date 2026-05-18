# Dota 2 GSI Recorder

用于在游玩或观战 Dota 2 时记录原始 Game State Integration，简称 GSI，payload 的录制工具。

这个项目故意保留 Dota 2 客户端每次 HTTP POST 发来的完整 JSON。这样做的目标是为后续开发强类型 GSI 库提供真实样本：即使 Valve 静默新增字段，录制文件里也会保留这些字段，不会因为当前库模型尚未更新而丢失。

## 功能

- 只使用 Node.js 内置模块，无运行时第三方依赖。
- 对每个被接受的 GSI payload 返回 HTTP 200。
- 默认写入追加式 `events.jsonl`。
- 可选将每一帧额外保存为格式化 JSON 文件。
- 原样保留 `previously` 和 `added`。
- 退出时写入 `manifest.json`。
- 可选校验 `auth.token`。
- 提供字段清单生成工具，便于后续更新强类型模型。

## 环境要求

- Node.js 20 或更高版本。

## 启动录制器

在 `dota2-gsi-recorder` 目录下运行：

```powershell
npm start -- --host 127.0.0.1 --port 3000 --token change-me
```

常用参数：

```powershell
npm start -- --out records --save-frames
npm start -- --port 39000 --token my-secret
npm start -- --max-body-mb 25
```

参数说明：

- `--out records` 用来指定录制输出的基础目录。每次启动 recorder 都会在该目录下创建一个新的 `session-<timestamp>` 文件夹。
- `--save-frames` 表示除了写入 `events.jsonl`，还会把每一次 GSI POST 单独保存成一个格式化 JSON 文件。
- 长时间录制时建议不加 `--save-frames`，这样更省磁盘空间。
- 需要人工查看某一帧、调试字段变化或对比 payload 时，再加 `--save-frames`。

默认输出目录：

```text
records/session-<timestamp>/
```

每个录制 session 包含：

```text
events.jsonl
manifest.json
frames/frame-000001.json   # 仅在使用 --save-frames 时生成
```

不使用 `--save-frames` 时，`events.jsonl` 就是完整录制文件。使用 `--save-frames` 后，`frames/` 目录只是方便人工检查的逐帧副本；后续自动分析并不依赖它。

## 配置 Dota 2

将 `gamestate_integration_recorder.cfg` 复制到 Dota 2 的 GSI 配置目录：

```text
<Steam>\steamapps\common\dota 2 beta\game\dota\cfg\gamestate_integration\
```

根据需要修改 cfg 中的地址和 token：

```text
"uri"   "http://127.0.0.1:3000/"
"token" "change-me"
```

如果不希望录制器校验 token，启动时不要传 `--token`。Dota 2 仍然可以发送 `auth.token`，录制器只是不强制检查它。

## 录制格式

`events.jsonl` 每一行是一条完整 JSON 记录，对应 Dota 2 客户端的一次 HTTP POST。

示例：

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
    "...": "完整原始 GSI JSON"
  }
}
```

字段说明：

- `sequence`：录制器收到的请求序号。
- `receivedAt`：录制器收到请求的时间。
- `http`：HTTP 请求的基础信息。
- `meta`：录制器提取的轻量摘要，便于快速浏览。
- `payload`：Dota 2 发来的完整原始 GSI JSON。

## 协议说明

Valve 的 Game State Integration 协议会基于“最近一次成功收到 HTTP 2XX 响应的请求”计算 delta。

如果某次请求超时，游戏后续 heartbeat 应发送 full state，并省略 delta 计算。录制器不会创造这个行为；它只记录 Dota 2 客户端实际发送过来的 JSON。

因此，录制器的处理逻辑应尽量简单、快速，避免在返回 HTTP 200 前执行耗时工作。当前实现会将逐帧 JSON 文件写入放入异步队列，避免阻塞 GSI 响应。

## 生成字段清单

录完一局或一段观战后，可以生成字段路径和类型分布：

```powershell
npm run summarize -- records\session-...\events.jsonl --out records\session-...\summary.json
```

summary 会列出：

- 每个出现过的 JSON path。
- 每个 path 出现次数。
- 观察到的类型。
- 少量标量示例值。

这个文件可以直接用于后续开发 `.NET`、Rust、Java/Kotlin 等强类型 GSI 模型。

## Smoke Test

运行基础自测：

```powershell
npm run smoke
```

该测试会启动一个临时 recorder，POST 一个示例 payload，验证 JSONL 和 frame 输出，然后删除临时文件。

## 推荐工作流

1. 启动 recorder：

```powershell
npm start -- --host 127.0.0.1 --port 3000 --token change-me --save-frames
```

2. 将 `gamestate_integration_recorder.cfg` 放入 Dota 2 配置目录。
3. 启动 Dota 2，进行游玩、观战、demo 或 lobby 测试。
4. 停止 recorder。
5. 生成字段清单：

```powershell
npm run summarize -- records\session-...\events.jsonl --out records\session-...\summary.json
```

6. 使用 `events.jsonl`、`frames/` 和 `summary.json` 更新或验证 GSI 库模型。
