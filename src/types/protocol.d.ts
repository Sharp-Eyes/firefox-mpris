// New types introduced by this extension.

type TabId = number;
type ControllerId = number;

type PlaybackState =
    | "none"
    | "paused"
    | "playing";

type MediaControlKey =
    | "focus"
    | "play"
    | "pause"
    | "playpause"
    | "previoustrack"
    | "nexttrack"
    | "seekbackward"
    | "seekforward"
    | "skipad"
    | "seekto"
    | "stop"
    | "mute"
    | "unmute"
    | "setvolume";

type MediaCommand =
    | "play"
    | "pause"
    | "playPause"
    | "stop"
    | "nextTrack"
    | "previousTrack"
    | "focus"
    | "seekTo"
    | "seekForward"
    | "seekBackward";

type ControllerEventName =
    | "activated"
    | "deactivated"
    | "audiblechange"
    | "metadatachange"
    | "playbackstatechange"
    | "positionstatechange"
    | "supportedkeyschange";

interface Artwork {
    src: string;
    sizes: string;
    type: string;
}

interface TrackMetadata {
    title: string;
    artist: string;
    album: string;
    artwork: Artwork[];
}

interface PositionState {
    duration: number | null;  // seconds
    position: number | null;  // seconds
    playbackRate: number;
}

interface MediaControllerSnapshot {
    type: "snapshot";
    event: ControllerEventName | "discovered";
    timestamp: number;

    tabId: TabId;
    controllerId: ControllerId;

    active: boolean;
    playing: boolean;
    audible: boolean;

    playbackState: PlaybackState;
    supportedKeys: MediaControlKey[];

    metadata: TrackMetadata | null;
    positionState?: PositionState;
}

interface ControllerRemoved {
    type: "removed";
    tabId: TabId;
    controllerId: ControllerId;
}

type ControllerUpdate =
    | MediaControllerSnapshot
    | ControllerRemoved;

interface PingResponse {
    message: string;
    firefox: string;
    buildID: string;
}

interface MediaControllerMethods {
    ping(): Promise<PingResponse>;

    syncTabs(tabIds: TabId[]): Promise<void>;

    command(
        tabId: TabId,
        controllerId: ControllerId,
        action: MediaCommand,
        value?: number
    ): Promise<boolean>;
}
