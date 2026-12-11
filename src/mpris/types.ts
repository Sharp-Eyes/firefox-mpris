/** Subset of MPRIS player data that we can safely expose from Firefox.
 * 
 *  A Firefox PlayerController does not actually expose everything we would
 *  need for a fully compliant MPRIS player, so we expose what we can. 
 */

export type ObjectPath = `/${string}`;

export type Microseconds = number;

export type PlaybackStatus =
    | "Playing"
    | "Paused"
    | "Stopped";

export interface Metadata {
    readonly "mpris:trackid": ObjectPath;
    readonly "mpris:length"?: Microseconds;
    readonly "mpris:artUrl"?: string;

    readonly "xesam:title"?: string;
    readonly "xesam:artist"?: readonly string[];
    readonly "xesam:album"?: string;
}

export interface RootProperties {
    readonly Identity: string;
    readonly DesktopEntry?: string;

    readonly CanRaise: boolean;
    readonly CanQuit: boolean;
    readonly HasTrackList: boolean;

    readonly SupportedUriSchemes: readonly string[];
    readonly SupportedMimeTypes: readonly string[];
}

export interface PlayerProperties {
    readonly PlaybackStatus: PlaybackStatus;
    readonly Rate: number;
    readonly Position: Microseconds;
    readonly Metadata: Metadata;

    readonly CanGoNext: boolean;
    readonly CanGoPrevious: boolean;
    readonly CanPlay: boolean;
    readonly CanPause: boolean;
    readonly CanSeek: boolean;
    readonly CanControl: boolean;
}

export interface MprisSnapshot {
    readonly root: RootProperties;

    readonly player: Omit<PlayerProperties, "Position"> & {
        readonly Position: Microseconds | null;
    };
}

export interface SeekedSignal {
    readonly name: "Seeked";
    readonly position: Microseconds;
}

export type LoopStatus = "None" | "Track" | "Playlist";
