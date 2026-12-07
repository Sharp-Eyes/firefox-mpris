export interface PlaybackAnchor {
    readonly position: number;
    readonly playbackRate: number;
    readonly sampledAt: number;
    readonly advancing: boolean;
}

export function positionAt(
    anchor: PlaybackAnchor | null,
    now: number,
    duration: number | null = null
): number | null {
    if (anchor === null) {
        return null;
    }

    const elapsed = Math.max(0, now - anchor.sampledAt);

    const position = anchor.position + (
        anchor.advancing
            ? elapsed * anchor.playbackRate
            : 0
    );

    return Math.max(0, Math.min(position, duration ?? Infinity));
}

export function setAdvancing(
    anchor: PlaybackAnchor | null,
    advancing: boolean,
    now: number,
    duration: number | null = null
): PlaybackAnchor | null {
    if (anchor === null || anchor.advancing === advancing) {
        return anchor;
    }

    const sampledAt = Math.max(now, anchor.sampledAt);
    const position = positionAt(anchor, sampledAt, duration);

    if (position === null) {
        return null;
    }

    return {
        ...anchor,
        position,
        sampledAt,
        advancing
    };
}
