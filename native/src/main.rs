mod framing;
mod mpris;

use framing::{read_message, write_message};
use mpris::SeekedSignal;
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, io};
use tokio::sync::{mpsc, oneshot};
use zbus::Connection;

// NOTE: Firefox communicates over stdout, so we log over stderr.

const PROTOCOL_VERSION: u32 = 1;

// Inbound messages.

#[derive(Debug, Deserialize)]
#[serde(tag = "status", rename_all = "camelCase")]
enum RequestResult {
    Dispatched,
    Ignored,
    Failed { error: String },
}

#[derive(Debug, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum ExtensionMessage {
    Hello {
        version: u32,
        instance_id: String,
    },
    PlayerUpdated {
        player_id: u64,
        snapshot: mpris::Snapshot,
        signals: Vec<SeekedSignal>,
    },
    PlayerRemoved {
        player_id: u64,
    },
    RequestResult {
        request_id: String,

        #[serde(flatten)]
        result: RequestResult,
    },
}

// Outbound messages.
#[derive(Debug, Serialize)]
#[serde(tag = "method", rename_all_fields = "camelCase")]
enum MprisRequest {
    // Root interface methods.
    Raise,
    Quit,

    // Player interface methods.
    Play,
    Pause,
    PlayPause,
    Next,
    Previous,
    Stop,
    Seek { offset: i64 },
    SetPosition { track_id: String, position: i64 },
    OpenUri { uri: String },

    // Root interface property assignments.
    SetFullscreen { fullscreen: bool },

    // Player interface property assignments.
    SetRate { rate: f64 },
    SetVolume { volume: f64 },
    SetLoopStatus { loop_status: String },
    SetShuffle { shuffle: bool },
}

#[derive(Debug, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
enum HostMessage {
    Ready {
        version: u32,
    },
    MprisRequest {
        request_id: String,
        player_id: u64,
        call: MprisRequest,
    },
}

struct CommandRequest {
    player_id: u64,
    call: MprisRequest,
    reply: oneshot::Sender<RequestResult>,
}

async fn run_players(
    instance_id: String,
    mut updates: mpsc::UnboundedReceiver<ExtensionMessage>,
    commands: mpsc::Sender<CommandRequest>,
) -> io::Result<()> {
    let mut players = HashMap::<u64, Connection>::new();

    while let Some(message) = updates.recv().await {
        match message {
            ExtensionMessage::PlayerUpdated {
                player_id,
                snapshot,
                signals,
            } => {
                if let Some(connection) = players.get(&player_id) {
                    mpris::update(connection, snapshot, &signals)
                        .await
                        .map_err(io::Error::other)?;

                    eprintln!("[MPRIS] Updated player {player_id}");
                } else {
                    let connection =
                        mpris::register(&instance_id, player_id, snapshot, commands.clone())
                            .await
                            .map_err(io::Error::other)?;

                    players.insert(player_id, connection);

                    eprintln!("[MPRIS] Registered player {player_id}");
                }
            }

            ExtensionMessage::PlayerRemoved { player_id } => {
                if let Some(connection) = players.remove(&player_id) {
                    connection.close().await.map_err(io::Error::other)?;

                    eprintln!("[MPRIS] Removed player {player_id}");
                }
            }

            ExtensionMessage::Hello { .. } | ExtensionMessage::RequestResult { .. } => {
                unreachable!("Not a player update");
            }
        }
    }

    Ok(())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> io::Result<()> {
    let mut input = tokio::io::stdin();
    let mut output = tokio::io::stdout();

    // Try receiving Hello message.
    let Some(ExtensionMessage::Hello {
        version,
        instance_id,
    }) = read_message(&mut input).await?
    else {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Expected hello message",
        ));
    };

    if version != PROTOCOL_VERSION {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Unsupported protocol version",
        ));
    }

    // Proper Hello received, acknowledge with Ready.
    write_message(
        &mut output,
        &HostMessage::Ready {
            version: PROTOCOL_VERSION,
        },
    )
    .await?;

    eprintln!("[Firefox MPRIS/Native] Connected: {instance_id}");

    let (commands_tx, mut commands_rx) = mpsc::channel::<CommandRequest>(32);
    let (updates_tx, updates_rx) = mpsc::unbounded_channel();

    let mut player_task = tokio::spawn(run_players(instance_id, updates_rx, commands_tx));

    let mut pending = HashMap::<String, oneshot::Sender<RequestResult>>::new();

    let mut next_request_id = 0u64;

    loop {
        let incoming = read_message::<_, ExtensionMessage>(&mut input);
        tokio::pin!(incoming);

        let message = loop {
            tokio::select! {
                result = &mut incoming => {
                    break result?;
                }

                Some(request) = commands_rx.recv() => {
                    pending.retain(|_, reply| !reply.is_closed());

                    if request.reply.is_closed() {
                        continue;
                    }

                    if pending.len() >= 64 {
                        let _ = request.reply.send(RequestResult::Failed {
                            error: "Too many pending requests".into(),
                        });

                        continue;
                    }

                    next_request_id += 1;
                    let request_id = next_request_id.to_string();

                    pending.insert(request_id.clone(), request.reply);
                    let method_call = HostMessage::MprisRequest {
                        request_id,
                        player_id: request.player_id,
                        call: request.call,
                    };

                    write_message(&mut output, &method_call).await?;
                }

                result = &mut player_task => {
                    return result.map_err(io::Error::other)?;
                }
            }
        };

        let Some(message) = message else {
            break;
        };

        match message {
            ExtensionMessage::RequestResult { request_id, result } => {
                if let Some(reply) = pending.remove(&request_id) {
                    let _ = reply.send(result);
                }
            }

            ExtensionMessage::Hello { .. } => {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "Unexpected hello message",
                ));
            }

            message => {
                updates_tx
                    .send(message)
                    .map_err(|_| io::Error::other("Player task stopped"))?;
            }
        }
    }

    drop(pending);
    drop(commands_rx);
    drop(updates_tx);

    player_task.await.map_err(io::Error::other)??;

    Ok(())
}
