import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { PlayerState } from "../src/media/state.ts";
import { serializePlayer, seekedSignal, toMicroseconds, trackId } from "../src/mpris/snapshot.ts";

const state: PlayerState = {
    tabId: 2,
    controllerId: 136,
    trackGeneration: 7,
    positionRevision: 0,
    metadata: {title: "Track A", artist: "Artist", album: "Album", artwork: []},
    duration: 20.99612244897959,
    playing: true,
    audible: false,
    playbackState: "playing",
    supportedKeys: ["play", "pause", "seekto", "focus", "nexttrack"],
    positionAnchor: {position: 3.052471, playbackRate: 1.5, sampledAt: 1, advancing: true},
    lastReportedPosition: 3.052471
};

describe("toMicroseconds", () => {
    it("converts seconds to safe integer microseconds", () => {
        assert.equal(toMicroseconds(20.99612244897959), 20996122);
        assert.equal(toMicroseconds(0), 0);

        for (const invalid of [null, Infinity, NaN, -1, Number.MAX_SAFE_INTEGER]) {
            assert.equal(toMicroseconds(invalid), null);
        }
    });
});

describe("serializePlayer", () => {
    it("serializes MPRIS metadata, position, rate and capabilities", () => {
        const {root, player} = serializePlayer(state, 3);
        const expectedMetadata = {
            "mpris:trackid": "/firefox_mpris/track/7",
            "mpris:length": 20996122,
            "xesam:title": "Track A",
            "xesam:artist": ["Artist"],
            "xesam:album": "Album"
        }
    
        assert.equal(player.Position, 6052471);
        assert.equal(player.Rate, 1.5);
        assert.equal(player.PlaybackStatus, "Playing");
        assert.deepEqual(player.Metadata, expectedMetadata);
        assert.equal(root.CanRaise, true);
        assert.equal(root.CanQuit, false);
        assert.equal(player.CanPlay, true);
        assert.equal(player.CanPause, true);
        assert.equal(player.CanSeek, true);
        assert.equal(player.CanGoNext, true);
        assert.equal(player.CanGoPrevious, false);
    });
  
    it("exposes unknown position and duration distinctly from zero", () => {
        const unknown = serializePlayer(
            {...state, metadata: null, duration: null, positionAnchor: null},
            1
        ).player;

        assert.equal(unknown.Position, null);
        assert.deepEqual(unknown.Metadata, {"mpris:trackid":"/firefox_mpris/track/7"});

        const zero = serializePlayer({...state, duration: 0}, 1).player;
        assert.equal(zero.Position, 0);
        assert.equal(zero.Metadata["mpris:length"], 0);
    });

    it("status follows the reducer clock, not audibility", () => {
        assert.equal(serializePlayer(state, 1).player.PlaybackStatus, "Playing");
        assert.equal(
            serializePlayer({...state, playing: false, positionAnchor: null}, 1).player.PlaybackStatus,
            "Paused"
        );
        assert.equal(
            serializePlayer({...state, playbackState: "none", positionAnchor: null}, 1).player.PlaybackStatus,
            "Stopped"
        );
    });
    it("artwork excludes browser-only URLs and uses first usable HTTP URL", () => {
        const artwork: Artwork[] = [
            "blob:https://example.com/a",
            "data:image/png;base64,abc",
            "https://example.com/image.jpg"
        ].map(src => ({src, sizes: "", type: ""}));
        const metadata = {...state.metadata!, artwork};

        assert.equal(
            serializePlayer({...state, metadata}, 1).player.Metadata["mpris:artUrl"],
            artwork[2]?.src
        );
    });
});

describe("trackId", () => {
    it("track paths are stable and valid", () => {
        assert.equal(trackId({...state, positionRevision: 4}), trackId(state));
        assert.notEqual(trackId({...state, trackGeneration: 8}), trackId(state));
        assert.throws(() => trackId({...state, trackGeneration: 0}), RangeError);
    });
});

describe("seekedSignal", () => {
    it("emits Seeked for a revised position, including tiny corrections", () => {
        const next: PlayerState = {...state, positionRevision: 1};
        const snapshot = serializePlayer(next, 1);

        assert.deepEqual(
            seekedSignal(state, next, snapshot),
            {name:"Seeked", position:3052471}
        );
        assert.equal(seekedSignal(next, next, snapshot), undefined);
        assert.equal(seekedSignal(undefined, next, snapshot), undefined);
    });

    it("signals when a previously unknown position becomes known", () => {
        const previous: PlayerState = {...state, positionAnchor: null};

        assert.deepEqual(
            seekedSignal(previous, state, serializePlayer(state, 1)),
            {name:"Seeked", position:3052471}
        );
        assert.equal(seekedSignal(state, previous, serializePlayer(previous, 1)), undefined);
    });

    it("new tracks only signal a nonzero starting position", () => {
        const next: PlayerState = {
            ...state,
            trackGeneration: 8,
            positionAnchor: {...state.positionAnchor!, position: 0}
        };
    
        assert.equal(seekedSignal(state, next, serializePlayer(next, 1)), undefined);
        assert.deepEqual(
            seekedSignal(state, next, serializePlayer(next, 2)),
            {name:"Seeked", position:1500000}
        );
    });
});
