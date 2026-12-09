use serde::Deserialize;
use zbus::{Connection, connection::Builder, interface, zvariant::{OwnedObjectPath, Value}};
use std::collections::HashMap;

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

#[derive(Debug, Deserialize, PartialEq, Eq)]
struct Metadata {
    #[serde(rename = "mpris:trackid")]
    track_id: OwnedObjectPath,

    #[serde(rename = "mpris:length")]
    length: Option<i64>,

    #[serde(rename = "mpris:artUrl")]
    art_url: Option<String>,

    #[serde(rename = "xesam:title")]
    title: Option<String>,

    #[serde(rename = "xesam:artist")]
    artist: Option<Vec<String>>,

    #[serde(rename = "xesam:album")]
    album: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Player {
    playback_status: PlaybackStatus,
    metadata: Metadata,
}

#[derive(Debug, Deserialize, Clone, Copy, PartialEq, Eq)]
enum PlaybackStatus {
    Playing,
    Paused,
    Stopped,
}

#[interface(name = "org.mpris.MediaPlayer2.Player")]
impl Player {
    #[zbus(property)]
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

    #[zbus(property)]
    fn metadata(&self) -> HashMap<String, Value<'static>> {
        let mut values = HashMap::new();

        values.insert(
            "mpris:trackid".into(),
            Value::from(self.metadata.track_id.clone()),
        );

        if let Some(length) = self.metadata.length {
            values.insert(
                "mpris:length".into(),
                Value::from(length),
            );
        }

        if let Some(art_url) = &self.metadata.art_url {
            values.insert(
                "mpris:artUrl".into(),
                Value::from(art_url.clone()),
            );
        }

        if let Some(title) = &self.metadata.title {
            values.insert(
                "xesam:title".into(),
                Value::from(title.clone()),
            );
        }

        if let Some(artist) = &self.metadata.artist {
            values.insert(
                "xesam:artist".into(),
                Value::from(artist.clone()),
            );
        }

        if let Some(album) = &self.metadata.album {
            values.insert(
                "xesam:album".into(),
                Value::from(album.clone()),
            );
        }

        values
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

    // "Lock" the player to ensure atomicity of event updates.
    let mut player = interface.get_mut().await;

    let playback_status_changed = player.playback_status != snapshot.player.playback_status;
    let metadata_changed = player.metadata != snapshot.player.metadata;

    *player = snapshot.player;

    // Actually emit update signals.
    // TODO: These could be batched.
    if playback_status_changed {
        player.playback_status_changed(interface.signal_emitter()).await?;
    }

    if metadata_changed {
        player.metadata_changed(interface.signal_emitter()).await?;
    }

    Ok(())
}
