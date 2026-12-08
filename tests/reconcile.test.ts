import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { positionAt } from "../src/media/position.ts";
import { reconcile } from "../src/media/registry.ts";
import { snapshot } from "./helpers.ts";

const sample = { duration: 100, position: 10, playbackRate: 1 };

const initial = () => {
    const state = reconcile(undefined, snapshot({ positionState: sample }), 1, 1);

    assert.ok(state);
    return state;
};

describe("reconcile", () => {
    it("initial active snapshot has unknown position and duration", () => {
        const state = reconcile(undefined, snapshot(), 1, 1);
    
        assert.ok(state);
        assert.equal(state.duration, null);
        assert.equal(state.positionAnchor, null);
    });
    
    it("metadata and audibility updates preserve track and clock", () => {
        const old = initial();
        const metadata = { title: "Track A", artist: "Artist", album: "New album", artwork: [] };
        const next = reconcile(old, snapshot({ audible: false, metadata }), 4, 2);
    
        assert.ok(next);
        assert.equal(next.trackGeneration, 1);
        assert.equal(next.duration, 100);
        assert.strictEqual(next.positionAnchor, old.positionAnchor);
        assert.equal(positionAt(next.positionAnchor, 4), 13);
    });
    
    it("metadata-only track change invalidates previous position", () => {
        const old = initial();
        const metadata = { title: "Track B", artist: "Artist", album: "", artwork: [] };
        const next = reconcile(old, snapshot({ metadata }), 4, 2);
    
        assert.ok(next);
        assert.equal(next.trackGeneration, 2);
        assert.equal(next.duration, null);
        assert.equal(next.positionAnchor, null);
        assert.equal(next.lastReportedPosition, null);
    });
    
    it("new-track position event is consumed even before metadata event", () => {
        const old = initial();
        const metadata = { title: "Track B", artist: "Artist", album: "", artwork: [] };
        const next = reconcile(old, snapshot({
            event: "positionstatechange",
            metadata,
            positionState: { duration: 30, position: 0, playbackRate: 1 }
        }), 4, 2);
    
        assert.ok(next);
        assert.equal(next.trackGeneration, 2);
        assert.equal(next.duration, 30);
        assert.equal(positionAt(next.positionAnchor, 4), 0);
    
        const duplicate = reconcile(next, snapshot({ metadata }), 4.1, 3);
    
        assert.ok(duplicate);
        assert.equal(duplicate.trackGeneration, 2);
        assert.strictEqual(duplicate.positionAnchor, next.positionAnchor);
    });
    
    it("repeated position samples do not reset pause and resume", () => {
        const old = initial();
        const snap = snapshot({ playing: false, playbackState: "paused", positionState: sample });
        const paused = reconcile(old, snap, 4, 2);
    
        assert.ok(paused);
        assert.equal(positionAt(paused.positionAnchor, 9), 13);
    
        const resumed = reconcile(paused, snapshot({ positionState: sample }), 9, 2);
    
        assert.ok(resumed);
        assert.equal(positionAt(resumed.positionAnchor, 11), 15);
        assert.equal(old.positionAnchor?.position, 10);
    });
    
    it("changed position is accepted, including backward seek", () => {
        const old = initial();
        const next = reconcile(old, snapshot({ positionState: { ...sample, position: 2 } }), 4, 2);
    
        assert.ok(next);
        assert.equal(positionAt(next.positionAnchor, 4), 2);
        assert.equal(next.trackGeneration, 1);
    });
    
    it("duration and rate refinements keep estimated position for repeated sample", () => {
        const old = initial();
        const snap = snapshot({ positionState: { ...sample, duration: 120, playbackRate: 2 } });
        const next = reconcile(old, snap, 4, 2);
    
        assert.ok(next);
        assert.equal(next.duration, 120);
        assert.equal(next.trackGeneration, 1);
        assert.equal(positionAt(next.positionAnchor, 4), 13);
        assert.equal(positionAt(next.positionAnchor, 5), 15);
    });
    
    it("invalid duration and position remain unknown rather than NaN", () => {
        const snap = snapshot({ positionState: { duration: Infinity, position: NaN, playbackRate: 1 } });
        const next = reconcile(initial(), snap, 4, 2);
    
        assert.ok(next);
        assert.equal(next.duration, null);
        assert.equal(next.positionAnchor, null);
        assert.equal(next.lastReportedPosition, null);
    });
    
    it("unknown metadata does not discard an otherwise valid track", () => {
        const old = initial();
        const next = reconcile(old, snapshot({ metadata: null }), 4, 2);
    
        assert.ok(next);
        assert.equal(next.metadata, old.metadata);
        assert.equal(next.trackGeneration, 1);
    });
});
