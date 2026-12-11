import type { PlayerState } from "../media/state.ts";
import type { Microseconds, ObjectPath } from "./types.ts";

import { serializePlayer } from "./snapshot.ts";

export class NotSupportedError extends Error {
    override name = "NotSupportedError";
}

// MPRIS method supported by Firefox media controller.
export type FirefoxRequest =
    | {
        readonly method:
            | "Play"
            | "Pause"
            | "PlayPause"
            | "Stop"
            | "Next"
            | "Previous"
            | "Raise"
            | "Quit";
    }
    | {
        readonly method: "Seek";
        readonly offset: Microseconds;
    }
    | {
        readonly method: "SetPosition";
        readonly trackId: ObjectPath;
        readonly position: Microseconds;
    }
    | {
        readonly method: "OpenUri";
        readonly uri: string;
    };

// What we need to forward to Firefox's player.
export type CommandPlan =
    | {
        readonly action: Exclude<MediaCommand, "seekTo" | "seekForward" | "seekBackward">;
    }
    | {
        readonly action:
            | "seekTo"
            | "seekForward"
            | "seekBackward";

        readonly value: number;
    };

export function planFirefoxAction(
    state: PlayerState,
    call: FirefoxRequest,
    now: number
): CommandPlan | null {
    const { root, player } = serializePlayer(state, now);
    const status = player.PlaybackStatus;
    const length = player.Metadata["mpris:length"];
    const keys = state.supportedKeys;

    switch (call.method) {
        case "Play":
            return (player.CanPlay && status !== "Playing")
                ? { action: "play" }
                : null;

        case "Pause":
            return (player.CanPause && status === "Playing")
                ? { action: "pause" }
                : null;

        case "PlayPause":
            if (!player.CanPause) {
                throw new NotSupportedError("PlayPause requires CanPause");
            }

            if (status === "Playing") {
                return { action: "pause" };
            }

            return player.CanPlay 
                ? { action: "play" }
                : null;

        case "Stop":
            return (keys.includes("stop") && status !== "Stopped")
                ? { action: "stop" }
                : null;

        case "Next":
            return player.CanGoNext
                ? { action: "nextTrack" }
                : null;

        case "Previous":
            return player.CanGoPrevious
                ? { action: "previousTrack" }
                : null;

        case "Raise":
            return root.CanRaise
                ? { action: "focus" }
                : null;

        case "Quit":
        case "OpenUri":
            return null;

        case "SetPosition": {
            if (!Number.isSafeInteger(call.position)) {
                throw new RangeError("Expected integer microseconds");
            }

            if (
                !player.CanSeek
                || call.trackId !== player.Metadata["mpris:trackid"]
                || call.position < 0
                || (length !== undefined && call.position > length)
            ) {
                return null;
            }

            return { action: "seekTo", value: call.position / 1_000_000 };
        }

        case "Seek": {
            if (!Number.isSafeInteger(call.offset)) {
                throw new RangeError("Expected integer microseconds");
            }

            if (!player.CanSeek || call.offset === 0) {
                return null;
            }

            const current = player.Position;
            let target: number | null = null;

            if (current !== null) {
                target = Math.max(0, current + call.offset);

                // Seek beyond track length, go to next song if possible.
                if (length !== undefined && target > length) {
                    return player.CanGoNext
                        ? { action: "nextTrack" }
                        : null;
                }

                if (!Number.isSafeInteger(target)) {
                    return null;
                }

                // "Negative" seek beyond 0, clamp into a seek to 0. 
                if (current + call.offset < 0) {
                    return { action: "seekTo", value: 0 }
                };
            }

            // Prefer a relative native action: the browser can apply it to its
            // actual current position, rather than our last estimated position.
            const seekDirection = call.offset > 0;

            if (keys.includes(seekDirection ? "seekforward" : "seekbackward")) {
                return {
                    action: seekDirection
                        ? "seekForward"
                        : "seekBackward",

                    value: Math.abs(call.offset) / 1_000_000
                };
            }

            // No native relative action: fall back to an absolute target only
            // when our current position is known.
            return target === null
                ? null
                : { action: "seekTo", value: target / 1_000_000 };
        }
    }
}

export async function executeFirefoxRequest(
    state: PlayerState | undefined,
    call: FirefoxRequest,
    now: number,
    api: Pick<MediaControllerMethods, "command">
): Promise<"dispatched" | "ignored"> {
    if (!state) {
        return "ignored";
    }

    const plan = planFirefoxAction(state, call, now);

    if (!plan) {
        return "ignored";
    }

    const dispatched = "value" in plan
        ? await api.command(
            state.tabId,
            state.controllerId,
            plan.action,
            plan.value
        )
        : await api.command(
            state.tabId,
            state.controllerId,
            plan.action
        );

    return dispatched ? "dispatched" : "ignored";
}
