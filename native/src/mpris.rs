use serde::Deserialize;
use zbus::{Connection, connection::Builder, interface};

const OBJECT_PATH: &str = "/org/mpris/MediaPlayer2";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Root {
    identity: String,
}

#[interface(name = "org.mpris.MediaPlayer2")]
impl Root {
    #[zbus(property(emits_changed_signal = "const"))]
    fn identity(&self) -> &str {
        &self.identity
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Player {
    playback_status: PlaybackStatus,
}

#[derive(Debug, Deserialize, Clone, Copy, PartialEq, Eq)]
enum PlaybackStatus {
    Playing,
    Paused,
    Stopped,
}

#[interface(name = "org.mpris.MediaPlayer2.Player")]
impl Player {
    #[zbus(property(emits_changed_signal = "false"))]
    fn playback_status(&self) -> &str {
        match self.playback_status {
            PlaybackStatus::Playing => "Playing",
            PlaybackStatus::Paused => "Paused",
            PlaybackStatus::Stopped => "Stopped",
        }
    }

    #[zbus(property(emits_changed_signal = "const"))]
    fn can_control(&self) -> bool {
        false
    }
}

#[derive(Debug, Deserialize)]
pub struct Snapshot {
    root: Root,
    player: Player,
}

pub async fn register(
    instance_id: &str,
    player_id: u64,
    snapshot: Snapshot,
) -> zbus::Result<Connection> {
    let instance_id = instance_id.replace('-', "_");

    let name = format!(
        "org.mpris.MediaPlayer2.firefox_mpris.instance_{instance_id}_tab_{player_id}"
    );

    Builder::session()?
        .name(name.as_str())?
        .serve_at(OBJECT_PATH, snapshot.root)?
        .serve_at(OBJECT_PATH, snapshot.player)?
        .build()
        .await
}

pub async fn update(
    connection: &Connection,
    snapshot: Snapshot,
) -> zbus::Result<()> {
    let interface = connection
        .object_server()
        .interface::<_, Player>(OBJECT_PATH)
        .await?;

    *interface.get_mut().await = snapshot.player;

    Ok(())
}
