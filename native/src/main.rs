mod framing;

use framing::{read_message, write_message};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, io};
use tokio;

// NOTE: Firefox communicates over stdout, so we log over stderr.

const PROTOCOL_VERSION: u32 = 1;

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
        snapshot: Value, // TODO: fuck this
        signals: Vec<SeekedSignal>,
    },
    PlayerRemoved {
        player_id: u64,
    },
}

#[derive(Debug, Deserialize)]
#[serde(tag = "name")]
enum SeekedSignal {
    Seeked { position: i64 },
}

#[derive(Debug, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum HostMessage {
    Ready { version: u32 },
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> io::Result<()> {
    let mut input = tokio::io::stdin();
    let mut output = tokio::io::stdout();

    let mut players = HashMap::<u64, Value>::new();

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
    ).await?;

    eprintln!("[Firefox MPRIS/Native] Connected: {instance_id}");

    // Handle actual messages.
    while let Some(message) = read_message(&mut input).await? {
        match message {
            ExtensionMessage::PlayerUpdated {
                player_id,
                snapshot,
                signals,
            } => {
                let previous = players.insert(player_id, snapshot);

                if previous.is_none() {
                    eprintln!("[Firefox MPRIS/Native] Added player {player_id}");
                } else {
                    eprintln!("[Firefox MPRIS/Native] Updated player {player_id}");
                }

                for signal in signals {
                    match signal {
                        SeekedSignal::Seeked { position } => {
                            eprintln!(
                                "[Firefox MPRIS/Native] Player {player_id}: Seeked({position})"
                            );
                        }
                    }
                }
            }

            ExtensionMessage::PlayerRemoved { player_id } => {
                players.remove(&player_id);
                eprintln!("[Firefox MPRIS/Native] Removed player {player_id}");
            }

            // We're shy so we explode if another person says hello :(
            ExtensionMessage::Hello { .. } => {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "Unexpected Hello message",
                ));
            }
        }
    }

    eprintln!("[Firefox MPRIS/Native] Disconnected");

    Ok(())
}
