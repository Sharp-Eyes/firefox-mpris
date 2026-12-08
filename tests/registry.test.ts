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
    
        const old = registry.apply(snapshot({ positionState: { duration: 100, position: 10, playbackRate: 1 } }), 0);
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
})
