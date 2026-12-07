
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
    positionAt,
    setAdvancing
} from "../src/media/position.ts";

import type {
    PlaybackAnchor
} from "../src/media/position.ts";

const anchor: PlaybackAnchor = {
    position: 10.0,
    playbackRate: 1.0,
    sampledAt: 1.0,
    advancing: true
};

describe("positionAt", () => {
    it("advances using elapsed milliseconds", () => {
        assert.equal(positionAt(anchor, 3.5), 12.5);
    });

    it("respects playback rate", () => {
        assert.equal(positionAt({ ...anchor, playbackRate: 2 }, 3.5), 15.0);
    });

    it("does not advance while paused", () => {
        assert.equal(positionAt({ ...anchor, advancing: false }, 9.0), 10.0);
    });

    it("clamps to known duration, including zero", () => {
        assert.equal(positionAt(anchor, 5.0, 12.0), 12.0);
        assert.equal(positionAt(anchor, 5.0, 0.0), 0.0);
    });

    it("clamps reverse playback to zero", () => {
        assert.equal(positionAt({ ...anchor, playbackRate: -1 }, 15.0), 0.0);
    });

    it("does not extrapolate backward in time", () => {
        assert.equal(positionAt(anchor, 0.5), 10.0);
    });

    it("preserves unknown position", () => {
        assert.equal(positionAt(null, 5.0), null);
    });
});

describe("setAdvancing", () => {
    it("freezes at the interpolated position and resumes from there", () => {
        const paused = setAdvancing(anchor, false, 3.5);
        const resumed = setAdvancing(paused, true, 8.5);

        assert.equal(positionAt(paused, 8.5), 12.5);
        assert.equal(positionAt(resumed, 10.5), 14.5);

        // Verify that the original anchor is unchanged.
        assert.equal(positionAt(anchor, 3.5), 12.5);
    });

    it("does not replace the anchor for duplicate playback events", () => {
        assert.strictEqual(setAdvancing(anchor, true, 3.5), anchor);
    });

    it("does not move the anchor timestamp backwards", () => {
        const paused = setAdvancing(anchor, false, 0.5);

        assert.equal(paused?.sampledAt, 1.0);
        assert.equal(paused?.position, 10.0);
    });

    it("preserves unknown position", () => {
        assert.equal(setAdvancing(null, true, 5.0), null);
    });
});
