import type { PlaybackAnchor } from "./position.ts";

/**
 * An active, reconciled media player.
 *
 * Inactive controllers are not stored in the player registry.
 */
export interface PlayerState {
    readonly tabId: TabId;
    readonly controllerId: ControllerId;

    /** Monotonically increasing number every time the track is changed.
     * 
     * Used to differentiate between "instances" of a track when e.g. looping
     * the same track over and over.
     * */ 
    readonly trackGeneration: number;
    readonly positionRevision: number;

    readonly metadata: TrackMetadata | null;
    readonly duration: number | null;

    readonly playing: boolean;
    readonly audible: boolean;

    readonly playbackState: PlaybackState;
    readonly supportedKeys: readonly MediaControlKey[];

    readonly positionAnchor: PlaybackAnchor | null;
    readonly lastReportedPosition: number | null;
}
