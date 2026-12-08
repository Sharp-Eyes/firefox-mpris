import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PlayerRegistry } from "../src/media/registry.ts";
import { snapshot } from "./helpers.ts";

describe("PlayerRegistry", () => {
    it("tracks multiple players independently", () => {
        const registry = new PlayerRegistry();
    
        const first = registry.apply(snapshot(), 0);
        const second = registry.apply(snapshot({ tabId: 2, controllerId: 137 }), 0);
    
        assert.ok(first && second);
        assert.notEqual(first.trackGeneration, second.trackGeneration);
    
        registry.apply(snapshot({ playing: false, playbackState: "paused" }), 1);
    
        assert.equal(registry.get(1)?.playbackState, "paused");
        assert.equal(registry.get(2)?.playbackState, "playing");
    });
    
    it("controller replacement resets state and ignores late old removal", () => {
        const registry = new PlayerRegistry();
    
        const old = registry.apply(snapshot({
            positionState: {
                duration: 100,
                position: 10,
                playbackRate: 1
            }
        }), 0);
        const next = registry.apply(snapshot({ controllerId: 137 }), 1);
    
        assert.ok(old && next);
        assert.notEqual(old.trackGeneration, next.trackGeneration);
    
        assert.equal(next.duration, null);
    
        registry.apply({ type: "removed", tabId: 1, controllerId: 136 }, 2);
    
        assert.equal(registry.get(1), next);
    });
    
    it("deactivation and removal withdraw players; reactivation creates fresh identity", () => {
        const registry = new PlayerRegistry();
        const old = registry.apply(snapshot(), 0);
    
        registry.apply(snapshot({ active: false, event: "deactivated" }), 1);
    
        assert.equal(registry.values().length, 0);
    
        const next = registry.apply(snapshot(), 2);
    
        assert.ok(old && next);
        assert.notEqual(old.trackGeneration, next.trackGeneration);
    
        registry.apply({ type: "removed", tabId: 1, controllerId: 136 }, 3);
    
        assert.equal(registry.get(1), undefined);
    });

    it("continuous position updates preserve the revision", () => {
        const registry = new PlayerRegistry();

        registry.apply(snapshot({
            positionState: {
                duration: 100,
                position: 10,
                playbackRate: 1
            }
        }), 0);

        const player = registry.apply(snapshot({
            positionState: {
                duration: 100,
                position: 15,
                playbackRate: 1
            }
        }), 5);

        assert.ok(player);
        assert.equal(player.positionRevision, 0);
    });

    it("small position corrections increment the revision", () => {
        const registry = new PlayerRegistry();

        registry.apply(snapshot({
            positionState: {
                duration: 100,
                position: 10,
                playbackRate: 1
            }
        }), 0);

        const player = registry.apply(snapshot({
            positionState: {
                duration: 100,
                position: 15.1,
                playbackRate: 1
            }
        }), 5);

        assert.ok(player);
        assert.equal(player.positionRevision, 1);
    });

    it("a position discontinuity increments the revision", () => {
        const registry = new PlayerRegistry();

        const initial = registry.apply(snapshot({
            positionState: {
                duration: 100,
                position: 10,
                playbackRate: 1
            }
        }), 0);

        assert.ok(initial);

        const observation = snapshot({
            positionState: {
                duration: 100,
                position: 60,
                playbackRate: 1
            }
        });

        const sought = registry.apply(observation, 5);

        assert.ok(sought);
        assert.equal(sought.positionRevision, 1);
        assert.equal(sought.trackGeneration, initial.trackGeneration);

        const duplicate = registry.apply(observation, 5.1);

        assert.ok(duplicate);
        assert.equal(duplicate.positionRevision, 1);
    });

    it("a new track resets the position revision", () => {
        const registry = new PlayerRegistry();

        registry.apply(snapshot({
            positionState: {
                duration: 100,
                position: 10,
                playbackRate: 1
            }
        }), 0);

        const sought = registry.apply(snapshot({
            positionState: {
                duration: 100,
                position: 60,
                playbackRate: 1
            }
        }), 1);

        assert.ok(sought);
        assert.equal(sought.positionRevision, 1);

        const next = registry.apply(snapshot({
            metadata: {
                title: "Track B",
                artist: "Artist",
                album: "",
                artwork: []
            },
            positionState: {
                duration: 200,
                position: 0,
                playbackRate: 1
            }
        }), 2);

        assert.ok(next);
        assert.equal(next.positionRevision, 0);
        assert.notEqual(next.trackGeneration, sought.trackGeneration);
    });
})
