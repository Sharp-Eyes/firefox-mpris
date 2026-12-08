export function snapshot(overrides: Partial<MediaControllerSnapshot> = {}): MediaControllerSnapshot {
    return {
        type: "snapshot",
        event: "metadatachange",
        timestamp: 0,
        tabId: 1,
        controllerId: 136,
        active: true,
        playing: true,
        audible: true,
        playbackState: "playing",
        supportedKeys: ["play", "pause", "seekto"],
        metadata: { title: "Track A", artist: "Artist", album: "", artwork: [] },
        ...overrides
    };
}
