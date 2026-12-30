# Nova Games：两个独立项目

和 `games/game`、`games/server` 一样，下面两个目录各自是完整项目，可以分别放入不同仓库、复制到不同机器。两端只通过网络通讯。

```text
nova-desktop/
├── desktop/  # Vue + Tauri 客户端，独立 package.json / lockfile / README
└── server/   # Rust 服务端，独立 Cargo.toml / lockfile / README / 测试
```

根目录仅用于存放两个项目，没有统一安装、构建或启动脚本。每个项目包含自己的协议代码，不需要同级目录或公共 `shared/`。

## 机器 A：部署服务端

只复制 `server/`，安装 Rust，然后在该目录执行：

```bash
cargo build --release --locked
./target/release/ccf-server
```

默认监听 `0.0.0.0:2567`，允许其他机器访问。确保客户端能访问该机器的 TCP 2567 端口。健康检查为 `http://机器A的IP:2567/health`。

服务端构建、启动和 `cargo test --locked` 均不需要 Node.js、桌面项目或其他源码目录。编译后的原生可执行文件也可单独部署到兼容的系统；Windows 文件名为 `ccf-server.exe`。

## 机器 B：运行客户端

只复制 `desktop/`，安装 Node.js 22.12+、Rust 和 Tauri 系统依赖，在该目录执行：

```bash
npm ci
```

创建 `.env.local`，填入机器 A 的实际地址，例如：

```dotenv
VITE_SERVER_URL=ws://192.168.1.100:2567/ws
```

然后启动或打包：

```bash
npm run dev           # 仅启动客户端
npm run build:desktop # 生成桌面安装包
```

安装包的使用者无需安装 Node.js 或 Rust。连接地址在开发启动或打包时读取，修改地址后需重启开发进程或重新打包。只调试网页时使用 `npm run dev:web`，网页构建使用 `npm run build`。

客户端不启动或关闭服务端；服务端无需客户端代码。分别停止任意一端不会终止另一端的进程。

## 协议维护

客户端协议快照在 `desktop/src/network/protocol.ts`，服务端协议实现及导出工具在自身项目内。平时安装、测试、构建和部署均不跨项目读取文件。修改协议时显式发布和同步协议快照；破坏性修改递增版本号，两端在连接时检查版本。

具体命令见各项目自己的 `README.md`，它们单独复制后仍可使用。

## 独立项目验证记录（2026-11-11）

两端源码分别复制到互不相邻的目录后，已完成以下验证：

- 客户端独立安装依赖、Vue 类型检查及网页生产构建通过。
- 客户端 Tauri `cargo check --offline --locked -j 1` 通过。
- 服务端 3 项协议测试和 1 项真实 WebSocket 多客户端测试通过，覆盖玩家同步、非法消息、退出和重连。
- 服务端独立 release 构建通过。
- 两端没有跨项目路径依赖或源码符号链接，客户端协议快照与服务端发布的协议一致。

两个项目各自的 `.cargo/config.toml` 默认限制 Rust 为单任务编译，客户端 `.npmrc` 限制每个 Node.js 进程的堆内存为 1024 MiB。复制时请保留这些隐藏文件，并依次执行构建，降低内存峰值。本次验证未启动游戏窗口，也未重新生成桌面安装包；网页构建仍有旧 3D 引擎带来的大包体积警告。
