import type { MprisSnapshot, SeekedSignal } from "../mpris/types.ts";
import { isMprisRequest, isRecord, isSafeInteger, type MprisRequest } from "../validation.ts";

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

export type RequestResultMessage = {
    readonly type: "requestResult";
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
    | RequestResultMessage;

/** All outbound message types. */ 
export type ExtensionMessage =
    | HelloMessage
    | RuntimeMessage;

// Inbound messages.

export interface RequestEnvelope {
    readonly type: "methodCall";
    readonly requestId: string;
    readonly playerId?: unknown;
    readonly call?: unknown;
}

export interface RequestMessage extends RequestEnvelope {
    readonly playerId: number;
    readonly call: MprisRequest;
}

export interface ReadyMessage {
    readonly type: "ready";
    readonly version: number;
}

/** All inbound message types. */
export type HostMessage =
    | ReadyMessage
    | RequestMessage;

// Validators

export function isRequestEnvelope(value: unknown): value is RequestEnvelope {
    return (
        isRecord(value)
        && value.type === "mprisRequest"
        && typeof value.requestId === "string"
    );
}

export function isRequestMessage(value: RequestEnvelope): value is RequestMessage {
    return (
        isSafeInteger(value.playerId)
        && value.playerId >= 0
        && isMprisRequest(value.call)
    );
}

export function isReadyMessage(value: unknown): boolean {
    return (
        isRecord(value)
        && value.type === "ready"
        && value.version === PROTOCOL_VERSION
    );
}
