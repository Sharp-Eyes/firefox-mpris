import type { MprisSnapshot, SeekedSignal } from "../mpris/types.ts";

export const PROTOCOL_VERSION = 1;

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

export type PlayerMessage =
    | PlayerUpdatedMessage
    | PlayerRemovedMessage;

export type ExtensionMessage =
    | HelloMessage
    | PlayerMessage;
