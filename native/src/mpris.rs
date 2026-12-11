use serde::Deserialize;
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};
use tokio::sync::{mpsc, oneshot};
use zbus::{
    Connection,
    connection::Builder,
    fdo, interface,
    object_server::SignalEmitter,
    zvariant::{OwnedObjectPath, Value},
};

use crate::{MprisRequest, CommandRequest, RequestResult};

const OBJECT_PATH: &str = "/org/mpris/MediaPlayer2";

// WE LOVE HAVING INTEGERS WE LOVE HAVING INTEGERS WE LOVE HAVING INTEGERS WE LOVE HAVING INTEGERS.
const MAX_SAFE_JS_INTEGER: i64 = 9_007_199_254_740_991;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RootState {
    identity: String,
    can_raise: bool,
}

struct Root {
    state: RootState,
    target: CommandTarget,
}

#[interface(name = "org.mpris.MediaPlayer2")]
impl Root {
    #[zbus(property(emits_changed_signal = "const"))]
    fn can_quit(&self) -> bool {
        false
    }

    #[zbus(property(emits_changed_signal = "const"))]
    fn has_track_list(&self) -> bool {
        false
    }

    #[zbus(property(emits_changed_signal = "const"))]
    fn supported_uri_schemes(&self) -> Vec<String> {
        Vec::new()
    }

    #[zbus(property(emits_changed_signal = "const"))]
    fn supported_mime_types(&self) -> Vec<String> {
        Vec::new()
    }

    #[zbus(property(emits_changed_signal = "const"))]
    fn can_set_fullscreen(&self) -> bool {
        false
    }

    // Realistically this shouldn't be changeable but since we update the root
    // in-place, this *could* silently happen without emitting a notification.
    // Let's just cope with the fact that this can happen and at least emit a
    // notification if it does.
    #[zbus(property)]
    fn identity(&self) -> &str {
        &self.state.identity
    }

    #[zbus(property)]
    fn can_raise(&self) -> bool {
        self.state.can_raise
    }

    #[zbus(property)]
    fn fullscreen(&self) -> fdo::Result<bool> {
        Err(fdo::Error::UnknownProperty(
            "Fullscreen state is unavailable".into(),
        ))
    }

    #[zbus(property)]
    async fn set_fullscreen(&self, fullscreen: bool) -> fdo::Result<()> {
        self.target
            .request(MprisRequest::SetFullscreen { fullscreen })
            .await
    }

    async fn raise(&self) -> fdo::Result<()> {
        self.target.request(MprisRequest::Raise).await
    }

    async fn quit(&self) -> fdo::Result<()> {
        self.target.request(MprisRequest::Quit).await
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
struct PlayerState {
    playback_status: PlaybackStatus,
    metadata: Metadata,
    rate: f64,
    position: Option<i64>,
    can_play: bool,
    can_pause: bool,
    can_go_next: bool,
    can_go_previous: bool,
    can_seek: bool,

    #[serde(skip, default = "Instant::now")]
    received_at: Instant,
}

#[derive(Debug, Deserialize, Clone, Copy, PartialEq, Eq)]
enum PlaybackStatus {
    Playing,
    Paused,
    Stopped,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "name")]
pub enum SeekedSignal {
    Seeked { position: i64 },
}

struct Player {
    state: PlayerState,
    target: CommandTarget,
}

#[interface(name = "org.mpris.MediaPlayer2.Player")]
impl Player {
    #[zbus(property)]
    fn playback_status(&self) -> &str {
        match self.state.playback_status {
            PlaybackStatus::Playing => "Playing",
            PlaybackStatus::Paused => "Paused",
            PlaybackStatus::Stopped => "Stopped",
        }
    }

    #[zbus(property(emits_changed_signal = "const"))]
    fn can_control(&self) -> bool {
        true
    }

    #[zbus(property)]
    fn can_play(&self) -> bool {
        self.state.can_play
    }

    #[zbus(property)]
    fn can_pause(&self) -> bool {
        self.state.can_pause
    }

    #[zbus(property)]
    fn can_go_next(&self) -> bool {
        self.state.can_go_next
    }

    #[zbus(property)]
    fn can_go_previous(&self) -> bool {
        self.state.can_go_previous
    }

    #[zbus(property)]
    fn can_seek(&self) -> bool {
        self.state.can_seek
    }

    #[zbus(property)]
    fn metadata(&self) -> HashMap<String, Value<'static>> {
        let mut values = HashMap::new();

        values.insert(
            "mpris:trackid".into(),
            Value::from(self.state.metadata.track_id.clone()),
        );

        if let Some(length) = self.state.metadata.length {
            values.insert("mpris:length".into(), Value::from(length));
        }

        if let Some(art_url) = &self.state.metadata.art_url {
            values.insert("mpris:artUrl".into(), Value::from(art_url.clone()));
        }

        if let Some(title) = &self.state.metadata.title {
            values.insert("xesam:title".into(), Value::from(title.clone()));
        }

        if let Some(artist) = &self.state.metadata.artist {
            values.insert("xesam:artist".into(), Value::from(artist.clone()));
        }

        if let Some(album) = &self.state.metadata.album {
            values.insert("xesam:album".into(), Value::from(album.clone()));
        }

        values
    }

    #[zbus(property(emits_changed_signal = "false"))]
    fn position(&self) -> i64 {
        let Some(mut position) = self.state.position else {
            return 0;
        };

        if self.state.playback_status == PlaybackStatus::Playing {
            let elapsed = self.state.received_at.elapsed().as_secs_f64();
            let offset = elapsed * self.state.rate * 1_000_000.0;

            position += offset.round() as i64;
        }

        // Clamp position between 0 and media length, if available.
        position = position.max(0);

        if let Some(length) = self.state.metadata.length {
            position = position.min(length.max(0))
        }

        position
    }

    #[zbus(property)]
    fn rate(&self) -> f64 {
        self.state.rate
    }

    #[zbus(property)]
    fn volume(&self) -> fdo::Result<f64> {
        Err(fdo::Error::NotSupported(
            "Volume state is unavailable".into(),
        ))
    }

    #[zbus(property)]
    fn loop_status(&self) -> fdo::Result<String> {
        Err(fdo::Error::UnknownProperty(
            "LoopStatus is unavailable".into(),
        ))
    }

    #[zbus(property)]
    fn shuffle(&self) -> fdo::Result<bool> {
        Err(fdo::Error::UnknownProperty(
            "Shuffle is unavailable".into(),
        ))
    }

    #[zbus(signal)]
    async fn seeked(emitter: &SignalEmitter<'_>, position: i64) -> zbus::Result<()>;

    async fn play(&self) -> fdo::Result<()> {
        self.target.request(MprisRequest::Play).await
    }

    async fn pause(&self) -> fdo::Result<()> {
        self.target.request(MprisRequest::Pause).await
    }

    async fn play_pause(&self) -> fdo::Result<()> {
        self.target.request(MprisRequest::PlayPause).await
    }

    async fn next(&self) -> fdo::Result<()> {
        self.target.request(MprisRequest::Next).await
    }

    async fn previous(&self) -> fdo::Result<()> {
        self.target.request(MprisRequest::Previous).await
    }

    async fn stop(&self) -> fdo::Result<()> {
        self.target.request(MprisRequest::Stop).await
    }

    async fn seek(&self, offset: i64) -> fdo::Result<()> {
        if !(-MAX_SAFE_JS_INTEGER..=MAX_SAFE_JS_INTEGER).contains(&offset) {
            return Err(fdo::Error::InvalidArgs(
                "Offset exceeds supported integer range".into(),
            ));
        }

        self.target.request(MprisRequest::Seek { offset }).await
    }

    async fn set_position(&self, track_id: OwnedObjectPath, position: i64) -> fdo::Result<()> {
        if !(-MAX_SAFE_JS_INTEGER..=MAX_SAFE_JS_INTEGER).contains(&position) {
            return Err(fdo::Error::InvalidArgs(
                "Position exceeds supported integer range".into(),
            ));
        }

        self.target.request(MprisRequest::SetPosition {
            track_id: track_id.as_str().to_owned(),
            position,
        })
        .await
    }

    async fn open_uri(&self, uri: String) -> fdo::Result<()> {
        self.target
            .request(MprisRequest::OpenUri { uri })
            .await
    }

    #[zbus(property)]
    async fn set_rate(&self, rate: f64) -> fdo::Result<()> {
        if !rate.is_finite() {
            return Err(fdo::Error::InvalidArgs(
                "Rate must be finite".into(),
            ));
        }

        self.target
            .request(MprisRequest::SetRate { rate })
            .await
    }

    #[zbus(property)]
    async fn set_volume(&self, volume: f64) -> fdo::Result<()> {
        if !volume.is_finite() {
            return Err(fdo::Error::InvalidArgs(
                "Volume must be finite".into(),
            ));
        }

        self.target
            .request(MprisRequest::SetVolume { volume })
            .await
    }

    #[zbus(property)]
    async fn set_loop_status(
        &self,
        loop_status: String,
    ) -> fdo::Result<()> {
        self.target
            .request(MprisRequest::SetLoopStatus { loop_status })
            .await
    }

    #[zbus(property)]
    async fn set_shuffle(&self, shuffle: bool) -> fdo::Result<()> {
        self.target
            .request(MprisRequest::SetShuffle { shuffle })
            .await
    }
}

#[derive(Clone)]
struct CommandTarget {
    player_id: u64,
    commands: mpsc::Sender<CommandRequest>,
}

impl CommandTarget {
    async fn request(&self, call: MprisRequest) -> fdo::Result<()> {
        let (reply, response) = oneshot::channel();

        self.commands
            .try_send(CommandRequest {
                player_id: self.player_id,
                call,
                reply,
            })
            .map_err(|error| fdo::Error::Failed(error.to_string()))?;

        let result = tokio::time::timeout(Duration::from_secs(3), response)
            .await
            .map_err(|_| fdo::Error::NoReply("Firefox response timed out".into()))?
            .map_err(|_| fdo::Error::Failed("Response channel closed".into()))?;

        match result {
            RequestResult::Dispatched | RequestResult::Ignored => Ok(()),
            RequestResult::Failed { error } => Err(fdo::Error::Failed(error)),
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct Snapshot {
    root: RootState,
    player: PlayerState,
}

pub async fn register(
    instance_id: &str,
    player_id: u64,
    snapshot: Snapshot,
    commands: mpsc::Sender<CommandRequest>,
) -> zbus::Result<Connection> {
    let instance_id = instance_id.replace('-', "_");

    let name =
        format!("org.mpris.MediaPlayer2.firefox_mpris.instance_{instance_id}_tab_{player_id}");

    let target = CommandTarget {
        player_id,
        commands,
    };

    let root = Root {
        state: snapshot.root,
        target: target.clone(),
    };

    let player = Player {
        state: snapshot.player,
        target: target,
    };

    Builder::session()?
        .name(name.as_str())?
        .serve_at(OBJECT_PATH, root)?
        .serve_at(OBJECT_PATH, player)?
        .build()
        .await
}

macro_rules! update_interface {
    (
        ($interface:ident, $state:expr, $emitter:ident) {
            $($field:ident => $signal:ident),+ $(,)?
        }
    ) => {{
        let next = $state;

        $(
            let $field = $interface.state.$field != next.$field;
        )+

        $interface.state = next;

        $(
            if $field {
                $interface.$signal($emitter).await?;
            }
        )+
    }};
}

async fn update_root(
    connection: &Connection,
    state: RootState,
) -> zbus::Result<()> {
    let interface = connection
        .object_server()
        .interface::<_, Root>(OBJECT_PATH)
        .await?;

    // "Lock" the root to ensure atomicity of event updates.
    let mut root = interface.get_mut().await;
    let emitter = interface.signal_emitter();

    update_interface! {
        (root, state, emitter) {
            identity => identity_changed,
            can_raise => can_raise_changed,
        }
    };

    Ok(())
}

async fn update_player(
    connection: &Connection,
    state: PlayerState,
    signals: &[SeekedSignal],
) -> zbus::Result<()> {
    let interface = connection
        .object_server()
        .interface::<_, Player>(OBJECT_PATH)
        .await?;

    // "Lock" the player to ensure atomicity of event updates.
    let mut player = interface.get_mut().await;
    let emitter = interface.signal_emitter();

    update_interface! {
        (player, state, emitter) {
            playback_status => playback_status_changed,
            metadata        => metadata_changed,
            rate            => rate_changed,
            can_play        => can_play_changed,
            can_pause       => can_pause_changed,
            can_go_next     => can_go_next_changed,
            can_go_previous => can_go_previous_changed,
            can_seek        => can_seek_changed,
        }
    };

    for signal in signals {
        match signal {
            SeekedSignal::Seeked { position } => {
                Player::seeked(emitter, *position).await?;
            }
        }
    }

    Ok(())
}

pub async fn update(
    connection: &Connection,
    snapshot: Snapshot,
    signals: &[SeekedSignal],
) -> zbus::Result<()> {
    update_root(connection, snapshot.root).await?;
    update_player(connection, snapshot.player, signals).await?;

    Ok(())
}
