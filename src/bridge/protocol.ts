import type { MprisSnapshot, SeekedSignal } from "../mpris/types.ts";
import type { NativeMethodCall } from "./validation.ts";

export const PROTOCOL_VERSION = 1;

// Outbound messages.

/** Only supported during initial handshake. */
export interface HelloMessage {
    readonly type: "hello";
    readonly version: number;
    readonly instanceId: string;
}

export interface PlayerUpdatedMessage {
    readonly type: "playerUpdated";
    readonly playerId: number;
    readonly snapshot: MprisSnapshot;
    readonly signals: readonly SeekedSignal[];
}

export interface PlayerRemovedMessage {
    readonly type: "playerRemoved";
    readonly playerId: number;
}

export type MethodResultMessage = {
    readonly type: "methodResult";
    readonly requestId: string;
} & (
    | {
        readonly status: "dispatched" | "ignored";
    }
    | {
        readonly status: "failed";
        readonly error: string;
    }
);

/** Message types that are supported at any point during runtime. */
export type RuntimeMessage =
    | PlayerUpdatedMessage
    | PlayerRemovedMessage
    | MethodResultMessage;

/** All outbound message types. */ 
export type ExtensionMessage =
    | HelloMessage
    | RuntimeMessage;

// Inbound messages.

export interface MethodCallEnvelope {
    readonly type: "methodCall";
    readonly requestId: string;
    readonly playerId?: unknown;
    readonly call?: unknown;
}

export interface MethodCallMessage extends MethodCallEnvelope {
    readonly playerId: number;
    readonly call: NativeMethodCall;
}

export interface ReadyMessage {
    readonly type: "ready";
    readonly version: number;
}

/** All inbound message types. */
export type HostMessage =
    | ReadyMessage
    | MethodCallMessage;
