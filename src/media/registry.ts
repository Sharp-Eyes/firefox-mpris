import type { PlayerState } from "./state.ts";

import {
    positionAt,
    setAdvancing
} from "./position.ts";

function nonNegative(value: number | null): number | null {
    return (value !== null && Number.isFinite(value) && value >= 0)
        ? value
        : null;
}

function differs(a: string, b: string): boolean {
    const left = a.trim();
    const right = b.trim();

    return left !== "" && right !== "" && left !== right;
}

function trackChanged(
    previous: TrackMetadata | null,
    next: TrackMetadata | null
): boolean {
    if (!previous || !next) {
        return false;
    }

    return differs(previous.title, next.title) || differs(previous.artist, next.artist);
}

/**
 * Reconcile a native controller observation.
 *
 * `now` is monotonic time in seconds.
 * `nextTrackGeneration` is supplied by the registry.
 */
export function reconcile(
    previous: PlayerState | undefined,
    update: ControllerUpdate,
    now: number,
    nextTrackGeneration: number
): PlayerState | undefined {
    // Remove and deactivate stale controllers.
    if (update.type === "removed" || !update.active) {
        return previous?.controllerId === update.controllerId
            ? undefined
            : previous;
    }

    // Ignore previous state if controller changes, inherit state otherwise.
    const sameController = previous?.controllerId === update.controllerId;
    const old = sameController ? previous : undefined;

    const newTrack = !old || trackChanged(old.metadata, update.metadata);
    const metadata = update.metadata ?? old?.metadata ?? null;

    const trackGeneration = newTrack ? nextTrackGeneration : old.trackGeneration;
    let duration = newTrack ? null : old.duration;
    let positionAnchor = newTrack ? null : old.positionAnchor;
    let lastReportedPosition = newTrack ? null : old.lastReportedPosition;
    let positionRevision = newTrack ? 0 : old.positionRevision;

    const advancing = update.playing && update.playbackState === "playing";

    // Freeze or resume the existing clock before processing any raw position sample.
    positionAnchor = setAdvancing(positionAnchor, advancing, now, duration);

    if (update.positionState) {
        const sample = update.positionState;

        const position = nonNegative(sample.position);
        const rate = sample.playbackRate;
        const nextDuration = nonNegative(sample.duration);

        if (position === null || !Number.isFinite(rate) || rate === 0) {
            positionAnchor = null;
            lastReportedPosition = null;

        } else if (!positionAnchor || position !== lastReportedPosition) {
            // A new raw value, or the first observation of this track.
            const estimated = positionAt(
                positionAnchor,
                now,
                duration
            );

            const reported = Math.min(
                position,
                nextDuration ?? Infinity
            );

            if (
                estimated !== null &&
                reported !== estimated
            ) {
                positionRevision++;
            }

            positionAnchor = {
                position: Math.min(position, nextDuration ?? Infinity),
                playbackRate: rate,
                sampledAt: now,
                advancing
            };

            lastReportedPosition = position;

        } else if (positionAnchor.playbackRate !== rate || duration !== nextDuration) {
            // Same raw sample: update the clock parameters without jumping
            // back to the last raw position.
            const estimated = positionAt(positionAnchor, now, duration);

            if (estimated !== null) {
                positionAnchor = {
                    position: Math.min(estimated, nextDuration ?? Infinity),
                    playbackRate: rate,
                    sampledAt: now,
                    advancing
                };
            }
        }

        duration = nextDuration;
    }

    return {
        tabId: update.tabId,
        controllerId: update.controllerId,
        trackGeneration,
        positionRevision,

        metadata,
        duration,

        playing: update.playing,
        audible: update.audible,

        playbackState: update.playbackState,
        supportedKeys: update.supportedKeys,

        positionAnchor,
        lastReportedPosition
    };
}

export class PlayerRegistry {
    private readonly players = new Map<TabId, PlayerState>();
    private nextTrackGeneration = 1;

    apply(
        update: ControllerUpdate,
        now: number
    ): PlayerState | undefined {
        const previous = this.players.get(update.tabId);

        const next = reconcile(previous, update, now, this.nextTrackGeneration);

        if (next === undefined) {
            this.players.delete(update.tabId);

        } else {
            if (next.trackGeneration === this.nextTrackGeneration) {
                this.nextTrackGeneration++;
            }

            this.players.set(update.tabId, next);
        }

        return next;
    }

    get(tabId: TabId): PlayerState | undefined {
        return this.players.get(tabId);
    }

    values(): PlayerState[] {
        return [...this.players.values()];
    }
}
