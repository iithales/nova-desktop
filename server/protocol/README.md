# WebSocket protocol v1

协议定义在本项目 `src/protocol.rs`，通过 `cargo run --locked --example export_protocol` 导出至 `protocol/client.ts`。该产物可单独交付给客户端项目，双方构建时使用各自保存的本地文件。

## JSON 消息

服务端在连接成功时发送：

```json
{"type":"welcome","version":1,"sessionId":"server-assigned-id","players":{}}
```

`players` 实际包含所有玩家（包括自己），键为服务器分配的会话 ID。玩家字段为 `x`、`y`、`z`、`rotationX`、`rotationY`、`rotationZ`、`animation`。

客户端发送完整更新：

```json
{"type":"updatePlayer","player":{"x":1200,"y":-570,"z":1800,"rotationX":0,"rotationY":45,"rotationZ":0,"animation":"running"}}
```

六个数值字段必须有限且绝对值小于 1,000,000；动画只允许 `idle`、`running`、`runningBackwards`、`jumping`。缺少字段、未知字段、错误类型或超出范围会拒绝整条更新。

服务端在玩家进入、更新或退出后发送完整快照：

```json
{"type":"state","players":{}}
```

无效更新返回 `{"type":"error","message":"Invalid updatePlayer message"}`。无效更新不会修改玩家状态，后续合法消息仍可处理。每条客户端 WebSocket 消息上限 4096 字节，超限会断开连接。

所有连接共享一个房间；退出删除状态，重连获得新会话 ID。更新间隔常量为 50 ms。服务端健康接口返回 `{"ok":true,"service":"ccf-server","version":1}`。
