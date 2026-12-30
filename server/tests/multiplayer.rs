use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use std::{
    net::TcpListener,
    process::{Child, Command},
    time::Duration,
};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpStream,
    time::{sleep, timeout},
};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async, tungstenite::Message};

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

struct Server(Child);

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

async fn receive(socket: &mut Socket, predicate: impl Fn(&Value) -> bool) -> Value {
    timeout(Duration::from_secs(5), async {
        while let Some(message) = socket.next().await {
            match message.expect("read WebSocket") {
                Message::Text(text) => {
                    let value: Value = serde_json::from_str(&text).expect("JSON response");
                    if predicate(&value) {
                        return value;
                    }
                }
                Message::Ping(_) => socket.flush().await.expect("send automatic pong"),
                Message::Close(_) => panic!("unexpected disconnect"),
                _ => {}
            }
        }
        panic!("WebSocket closed before expected message")
    })
    .await
    .expect("message timeout")
}

async fn connect(url: &str) -> (Socket, Value) {
    let (mut socket, _) = connect_async(url).await.expect("connect");
    let welcome = receive(&mut socket, |value| value["type"] == "welcome").await;
    assert_eq!(welcome["version"], 1);
    (socket, welcome)
}

async fn send(socket: &mut Socket, value: Value) {
    socket
        .send(Message::Text(value.to_string().into()))
        .await
        .expect("send update");
}

async fn expect_error(socket: &mut Socket, value: Value) {
    send(socket, value).await;
    let error = receive(socket, |value| value["type"] == "error").await;
    assert_eq!(error["message"], "Invalid updatePlayer message");
}

#[tokio::test]
async fn clients_join_sync_validate_leave_and_reconnect() {
    // Test the project's own executable, with no Node.js or desktop source required.
    let probe = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = probe.local_addr().unwrap().port();
    drop(probe);
    let mut server = Server(
        Command::new(env!("CARGO_BIN_EXE_ccf-server"))
            .env("HOST", "127.0.0.1")
            .env("PORT", port.to_string())
            .spawn()
            .expect("start server"),
    );
    let address = format!("127.0.0.1:{port}");
    let mut health = timeout(Duration::from_secs(5), async {
        loop {
            assert!(
                server.0.try_wait().unwrap().is_none(),
                "server exited before readiness"
            );
            if let Ok(stream) = TcpStream::connect(&address).await {
                break stream;
            }
            sleep(Duration::from_millis(25)).await;
        }
    })
    .await
    .expect("server readiness");
    health
        .write_all(b"GET /health HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
        .await
        .unwrap();
    let mut response = String::new();
    timeout(Duration::from_secs(5), health.read_to_string(&mut response))
        .await
        .unwrap()
        .unwrap();
    assert!(response.starts_with("HTTP/1.1 200"));
    let body: Value = serde_json::from_str(response.split_once("\r\n\r\n").unwrap().1).unwrap();
    assert_eq!(
        body,
        json!({"ok": true, "service": "ccf-server", "version": 1})
    );

    let url = format!("ws://{address}/ws");
    let (mut first, welcome) = connect(&url).await;
    let first_id = welcome["sessionId"].as_str().unwrap().to_owned();
    let (mut second, welcome) = connect(&url).await;
    let second_id = welcome["sessionId"].as_str().unwrap().to_owned();
    assert_ne!(first_id, second_id);
    assert_eq!(welcome["players"].as_object().unwrap().len(), 2);
    receive(&mut first, |v| {
        v["players"].as_object().is_some_and(|p| p.len() == 2)
    })
    .await;

    let player = json!({"x":1200, "y":-570, "z":1800, "rotationX":0, "rotationY":45, "rotationZ":0, "animation":"running"});
    send(&mut first, json!({"type":"updatePlayer", "player":player})).await;
    let state = receive(&mut second, |v| {
        v["players"][&first_id]["x"].as_f64() == Some(1200.0)
    })
    .await;
    assert_eq!(
        state["players"][&first_id]["rotationY"].as_f64(),
        Some(45.0)
    );
    assert_eq!(state["players"][&first_id]["animation"], "running");
    for (field, invalid) in [
        ("x", json!("invalid")),
        ("y", json!(1_000_000)),
        ("z", json!(-1_000_000)),
        ("rotationY", Value::Null),
        ("animation", json!("invalid")),
        ("injected", json!(true)),
    ] {
        let mut invalid_player = player.clone();
        invalid_player[field] = invalid;
        expect_error(
            &mut first,
            json!({"type":"updatePlayer", "player":invalid_player}),
        )
        .await;
    }
    expect_error(&mut first, json!({"type":"updatePlayer", "player":{"x":1}})).await;
    first.send(Message::Text("not json".into())).await.unwrap();
    receive(&mut first, |v| v["type"] == "error").await;
    expect_error(
        &mut first,
        json!({"type":"updatePlayer", "sessionId":second_id, "player":player}),
    )
    .await;

    // A later welcome is a fresh authoritative snapshot, not stale client state.
    let (mut observer, welcome) = connect(&url).await;
    assert_eq!(welcome["players"][&first_id]["x"].as_f64(), Some(1200.0));
    assert_eq!(welcome["players"][&first_id]["y"].as_f64(), Some(-570.0));
    assert_eq!(welcome["players"][&first_id]["animation"], "running");
    assert_eq!(welcome["players"][&second_id]["x"].as_f64(), Some(1179.8));
    observer.close(None).await.unwrap();
    drop(observer);
    receive(&mut first, |v| {
        v["players"].as_object().is_some_and(|p| p.len() == 2)
    })
    .await;

    let mut updated = player.clone();
    updated["z"] = json!(1801);
    send(&mut first, json!({"type":"updatePlayer", "player":updated})).await;
    receive(&mut second, |v| {
        v["players"][&first_id]["z"].as_f64() == Some(1801.0)
    })
    .await;
    second.close(None).await.unwrap();
    drop(second);
    receive(&mut first, |v| {
        v["players"].as_object().is_some_and(|p| p.len() == 1)
    })
    .await;

    let (mut rejoined, welcome) = connect(&url).await;
    assert_ne!(welcome["sessionId"], second_id);
    assert_eq!(welcome["players"][&first_id]["z"].as_f64(), Some(1801.0));
    first.close(None).await.unwrap();
    drop(first);
    receive(&mut rejoined, |v| {
        v["players"].as_object().is_some_and(|p| p.len() == 1)
    })
    .await;
    rejoined.close(None).await.unwrap();
    drop(rejoined);
    // Observe server-side removal before asserting a completely fresh room.
    timeout(Duration::from_secs(5), async {
        loop {
            let (mut fresh, welcome) = connect(&url).await;
            let empty_before_join = welcome["players"].as_object().unwrap().len() == 1;
            fresh.close(None).await.unwrap();
            drop(fresh);
            if empty_before_join {
                break;
            }
            sleep(Duration::from_millis(25)).await;
        }
    })
    .await
    .expect("empty room cleanup");
}
