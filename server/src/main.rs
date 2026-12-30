use axum::{
    Json, Router,
    extract::{
        State, WebSocketUpgrade,
        ws::{Message, WebSocket},
    },
    response::Response,
    routing::get,
};
use ccf_server::protocol::{
    ClientMessage, HealthResponse, PROTOCOL_VERSION, PlayerState, ServerMessage, UPDATE_INTERVAL_MS,
};
use std::{collections::BTreeMap, net::IpAddr, sync::Arc, time::Duration};
use tokio::{
    sync::{Mutex, watch},
    time::{Instant, MissedTickBehavior},
};
use uuid::Uuid;

#[derive(Default)]
struct Room {
    players: BTreeMap<String, PlayerState>,
    dirty: bool,
}

#[derive(Clone)]
struct AppState {
    room: Arc<Mutex<Room>>,
    snapshots: watch::Sender<String>,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let port: u16 = std::env::var("PORT")
        .unwrap_or_else(|_| "2567".into())
        .parse()?;
    if port == 0 {
        return Err("PORT must be between 1 and 65535".into());
    }
    let host: IpAddr = std::env::var("HOST")
        .unwrap_or_else(|_| "0.0.0.0".into())
        .parse()?;
    let listener = tokio::net::TcpListener::bind((host, port)).await?;
    let (snapshots, _) = watch::channel(String::new());
    let state = AppState {
        room: Arc::default(),
        snapshots,
    };
    let publisher = tokio::spawn(publish_snapshots(state.clone()));
    let app = Router::new()
        .route("/health", get(health))
        .route("/ws", get(upgrade))
        .with_state(state);
    println!("CCF server listening on {}", listener.local_addr()?);
    let result = axum::serve(listener, app)
        .with_graceful_shutdown(shutdown())
        .await;
    publisher.abort();
    result?;
    Ok(())
}

async fn shutdown() {
    #[cfg(unix)]
    {
        let mut terminate =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
                .expect("install SIGTERM handler");
        tokio::select! {
            _ = tokio::signal::ctrl_c() => {},
            _ = terminate.recv() => {},
        }
    }
    #[cfg(not(unix))]
    let _ = tokio::signal::ctrl_c().await;
}

async fn health() -> Json<HealthResponse> {
    Json(HealthResponse {
        ok: true,
        service: "ccf-server".into(),
        version: PROTOCOL_VERSION,
    })
}

async fn upgrade(ws: WebSocketUpgrade, State(state): State<AppState>) -> Response {
    ws.max_message_size(4096)
        .max_frame_size(4096)
        .on_upgrade(move |socket| session(socket, state))
}

async fn publish_snapshots(state: AppState) {
    let mut tick = tokio::time::interval(Duration::from_millis(UPDATE_INTERVAL_MS));
    tick.set_missed_tick_behavior(MissedTickBehavior::Skip);
    loop {
        tick.tick().await;
        let mut room = state.room.lock().await;
        if room.dirty {
            let snapshot = serde_json::to_string(&ServerMessage::State {
                players: room.players.clone(),
            })
            .expect("valid player state");
            state.snapshots.send_replace(snapshot);
            room.dirty = false;
        }
    }
}

async fn send(socket: &mut WebSocket, message: Message) -> bool {
    matches!(
        tokio::time::timeout(Duration::from_secs(5), socket.send(message)).await,
        Ok(Ok(()))
    )
}

async fn session(mut socket: WebSocket, state: AppState) {
    let id = Uuid::new_v4().to_string();
    // Subscribe while holding the room lock so no older snapshot can follow welcome.
    let (mut updates, welcome) = {
        let mut room = state.room.lock().await;
        let updates = state.snapshots.subscribe();
        room.players.insert(id.clone(), PlayerState::default());
        room.dirty = true;
        let welcome = ServerMessage::Welcome {
            version: PROTOCOL_VERSION,
            session_id: id.clone(),
            players: room.players.clone(),
        };
        (
            updates,
            serde_json::to_string(&welcome).expect("valid welcome"),
        )
    };
    if send(&mut socket, Message::Text(welcome.into())).await {
        let mut heartbeat = tokio::time::interval(Duration::from_secs(10));
        heartbeat.set_missed_tick_behavior(MissedTickBehavior::Skip);
        let mut last_seen = Instant::now();
        loop {
            tokio::select! {
                changed = updates.changed() => {
                    if changed.is_err() { break; }
                    let snapshot = updates.borrow_and_update().clone();
                    if !send(&mut socket, Message::Text(snapshot.into())).await { break; }
                }
                _ = heartbeat.tick() => {
                    if last_seen.elapsed() > Duration::from_secs(30) { break; }
                    if !send(&mut socket, Message::Ping(Vec::new().into())).await { break; }
                }
                incoming = socket.recv() => {
                    match incoming {
                        Some(Ok(Message::Text(text))) => {
                            last_seen = Instant::now();
                            match serde_json::from_str::<ClientMessage>(&text) {
                                Ok(ClientMessage::UpdatePlayer { player }) if player.is_valid() => {
                                    let mut room = state.room.lock().await;
                                    if room.players.get(&id) != Some(&player) {
                                        room.players.insert(id.clone(), player);
                                        room.dirty = true;
                                    }
                                }
                                _ => {
                                    let error = ServerMessage::Error { message: "Invalid updatePlayer message".into() };
                                    let text = serde_json::to_string(&error).expect("valid error");
                                    if !send(&mut socket, Message::Text(text.into())).await { break; }
                                }
                            }
                        }
                        Some(Ok(Message::Pong(_) | Message::Ping(_))) => last_seen = Instant::now(),
                        Some(Ok(Message::Close(_))) | Some(Err(_)) | None => break,
                        _ => {},
                    }
                }
            }
        }
    }
    let mut room = state.room.lock().await;
    room.players.remove(&id);
    room.dirty = true;
}
