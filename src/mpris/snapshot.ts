import type { PlayerState } from "../media/state.ts";
import { positionAt } from "../media/position.ts";
import type {
    Metadata,
    Microseconds,
    MprisSnapshot,
    ObjectPath,
    PlaybackStatus,
    RootProperties,
    SeekedSignal
} from "./types.ts";

export function toMicroseconds(seconds: number | null): Microseconds | null {
    if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
        return null;
    }

    const value = Math.round(seconds * 1_000_000);

    return Number.isSafeInteger(value) ? value : null;
}

export function trackId(state: PlayerState): ObjectPath {
    const generation = state.trackGeneration;

    if (
        !Number.isSafeInteger(generation) ||
        generation < 1
    ) {
        throw new RangeError("Invalid track generation");
    }

    return `/firefox_mpris/track/${generation}`;
}

function artworkUrl(state: PlayerState): string | undefined {
    for (const { src } of state.metadata?.artwork ?? []) {
        try {
            const url = new URL(src);

            if (
                (url.protocol === "https:" || url.protocol === "http:")
                && !url.username
                && !url.password
            ) {
                return url.href;
            }
        } catch {
            // Not a usable absolute URL.
        }
    }

    return undefined;
}

function metadataFor(state: PlayerState): Metadata {
    const length = toMicroseconds(state.duration);
    const artwork = artworkUrl(state);
    const metadata = state.metadata;

    return {
        "mpris:trackid": trackId(state),

        ...(length !== null
            ? { "mpris:length": length }
            : {}),

        ...(artwork !== undefined
            ? { "mpris:artUrl": artwork }
            : {}),

        ...(metadata?.title
            ? { "xesam:title": metadata.title }
            : {}),

        ...(metadata?.artist
            ? { "xesam:artist": [metadata.artist] }
            : {}),

        ...(metadata?.album
            ? { "xesam:album": metadata.album }
            : {})
    };
}

type Identity = Pick<RootProperties, "Identity" | "DesktopEntry">;

export function serializePlayer(
    state: PlayerState,
    now: number,
    identity: Identity = { Identity: "Firefox" }
): MprisSnapshot {
    const keys = state.supportedKeys;

    return {
        root: {
            Identity: identity.Identity,

            ...(identity.DesktopEntry !== undefined
                ? { DesktopEntry: identity.DesktopEntry }
                : {}),

            CanRaise: keys.includes("focus"),
            CanQuit: false,
            HasTrackList: false,

            SupportedUriSchemes: [],
            SupportedMimeTypes: []
        },

        player: {
            PlaybackStatus: playbackStatus(state),

            Rate: state.positionAnchor?.playbackRate ?? 1,

            Position: toMicroseconds(
                positionAt(
                    state.positionAnchor,
                    now,
                    state.duration
                )
            ),

            Metadata: metadataFor(state),

            CanGoNext: keys.includes("nexttrack"),
            CanGoPrevious: keys.includes("previoustrack"),

            CanPlay: keys.includes("play"),
            CanPause: keys.includes("pause"),
            CanSeek: keys.includes("seekto"),

            CanControl: true
        }
    };
}

function playbackStatus(state: PlayerState): PlaybackStatus {
    if (state.playbackState === "none") {
        return "Stopped";
    }

    return (state.playing && state.playbackState === "playing")
        ? "Playing"
        : "Paused";
}

export function seekedSignal(
    previous: PlayerState | undefined,
    next: PlayerState,
    snapshot: MprisSnapshot
): SeekedSignal | undefined {
    const position = snapshot.player.Position;

    if (!previous || previous.tabId !== next.tabId || position === null) {
        return undefined;
    }

    const trackChanged = previous.trackGeneration !== next.trackGeneration;

    const changed = trackChanged
        ? position !== 0
        : previous.positionAnchor === null || previous.positionRevision !== next.positionRevision;

    return changed
        ? { name: "Seeked", position }
        : undefined;
}
