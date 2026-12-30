# CCF Server

完整的独立 Rust 服务端项目，使用 Axum / Tokio。可以单独复制或建仓库，构建、测试和部署只需要当前目录及 Rust 工具链，不需要 Node.js、客户端或公共源码目录。

## 启动、构建、测试

```bash
cargo run --locked            # 开发启动，仅服务端
cargo test --locked           # 协议一致性与真实 WebSocket 多客户端测试
cargo build --release --locked
./target/release/ccf-server
```

本项目的 `.cargo/config.toml` 默认将编译限制为一个任务，降低本地构建的资源峰值。单独复制项目时也应保留此隐藏目录；内存紧张时请依次构建服务端和客户端。

Windows 可执行文件为 `target/release/ccf-server.exe`。发布时只需把原生二进制部署到兼容的系统，无需复制客户端或安装 Node.js。

默认监听 `0.0.0.0:2567`，供另一台机器连接。用环境变量修改：

```bash
HOST=0.0.0.0 PORT=2568 ./target/release/ccf-server
```

`HOST` 为监听 IP，`PORT` 范围 1–65535。远端客户端配置 `ws://本机IP:2568/ws`，并确保对应 TCP 端口可达。保持默认端口时使用 2567。

## 接口与行为

- `GET /health`：服务状态与协议版本。
- `GET /ws`：JSON WebSocket，所有连接进入同一房间。

以 20 Hz 上限广播变更后的玩家快照。服务端分配会话 ID，校验完整玩家更新；无效消息返回错误，不修改状态。定时心跳识别失联连接，连接断开后清理玩家。

## 协议维护

协议定义位于本项目 `src/protocol.rs`。更新协议后执行：

```bash
cargo run --locked --example export_protocol
cargo test --locked
```

生成文件为本项目内的 `protocol/client.ts`，测试验证它与 Rust 定义一致。把该文件作为协议发布产物交给客户端项目维护者，客户端将其保存为自己的本地文件。生成器只写本项目，不读取或修改任何客户端目录；部署时也不需要运行生成器。破坏性协议变更需递增 `PROTOCOL_VERSION`。

详细消息格式见本项目 `protocol/README.md`。测试位于 `tests/multiplayer.rs`，通过 Cargo 启动本项目的服务端并验证入房、同步、非法消息、会话隔离、退出和重连，无需安装浏览器或 Node.js。
