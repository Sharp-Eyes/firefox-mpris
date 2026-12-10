import type { MprisMethodCall } from "../mpris/commands.ts";
import type { ObjectPath } from "../mpris/types.ts";
import type { HelloMessage, MethodCallMessage, MethodResultMessage, RuntimeMessage } from "./protocol.ts";

import { PROTOCOL_VERSION } from "./protocol.ts";

export class NativeConnection {
    private port: browser.runtime.Port | undefined;

    private readonly instanceId = crypto.randomUUID();
    private ready = false;

    private readonly onReady: () => void;
    private readonly onMethodCall: (
        playerId: number,
        call: MprisMethodCall
    ) => Promise<"dispatched" | "ignored">;

    constructor(
        onReady: () => void,
        onMethodCall: (
            playerId: number,
            call: MprisMethodCall
        ) => Promise<"dispatched" | "ignored">
    ) {
        this.onReady = onReady;
        this.onMethodCall = onMethodCall;
    }

    get status(): "disconnected" | "connecting" | "ready" {
        if (!this.port) {
            return "disconnected";
        }

        return this.ready ? "ready" : "connecting";
    }

    start(): void {
        if (this.port) {
            return;
        }

        const port = browser.runtime.connectNative("firefox_mpris");
        this.port = port;

        port.onMessage.addListener((message: unknown) => {
            if (this.port !== port) {
                return;
            }

            this.handleMessage(message);
        });

        port.onDisconnect.addListener(() => {
            if (this.port !== port) {
                return;
            }

            this.port = undefined;
            this.ready = false;

            console.debug("[MPRIS Bridge] Disconnected");
        });

        const hello: HelloMessage = {
            type: "hello",
            version: PROTOCOL_VERSION,
            instanceId: this.instanceId
        };

        try {
            port.postMessage(hello);

        } catch (error) {
            this.stop();
            throw error;
        }
    }

    stop(): void {
        const port = this.port;

        this.port = undefined;
        this.ready = false;

        port?.disconnect();
    }

    private handleMessage(message: unknown): void {
        if (typeof message !== "object" || message === null) {
            if (!this.ready) {
                this.stop();
            }

            console.error("[MPRIS Bridge] Invalid message", message);
            return;
        }
    
        if (!this.ready) {
            if (
                !("type" in message)
                || message.type !== "ready"
                || !("version" in message)
                || message.version !== PROTOCOL_VERSION
            ) {
                console.error("[MPRIS Bridge] Invalid handshake", message);
                this.stop();
                return;
            }
    
            this.ready = true;
            console.debug("[MPRIS Bridge] Connected");
    
            this.onReady();
            return;
        }

        if (
            !("type" in message)
            || message.type !== "methodCall"
            || !("requestId" in message)
            || typeof message.requestId !== "string"
            || !("playerId" in message)
            || typeof message.playerId !== "number"
            || !Number.isSafeInteger(message.playerId)
            || message.playerId < 0
            || !("call" in message)
            || typeof message.call !== "object"
            || message.call === null
            || !("method" in message.call)
        ) {
            console.error("[MPRIS Bridge] Invalid message", message);
            return;
        }

        let call: MprisMethodCall;

        switch (message.call.method) {
            case "Play":
            case "Pause":
            case "PlayPause":
            case "Next":
            case "Previous":
            case "Stop":
                call = { method: message.call.method }
                break;

            case "Seek":
                if (
                    !("offset" in message.call)
                    || typeof message.call.offset !== "number"
                    || !Number.isSafeInteger(message.call.offset)
                ) {
                    console.error("[MPRIS Bridge] Invalid Seek signature", message);
                    return;
                }

                call = { method: message.call.method, offset: message.call.offset }
                break;

            case "SetPosition":
                if (
                    !("trackId" in message.call)
                    || !isObjectPath(message.call.trackId)
                    || !("position" in message.call)
                    || typeof message.call.position !== "number"
                    || !Number.isSafeInteger(message.call.position)
                ) {
                    console.error("[MPRIS Bridge] Invalid SetPosition signature", message);
                    return;
                }

                call = {
                    method: message.call.method,
                    trackId: message.call.trackId,
                    position: message.call.position
                };
                break;

            default:
                console.error("[MPRIS Bridge] Invalid message", message);
                return;
        }

        void this.handleMethodCall({
            type: "methodCall",
            requestId: message.requestId,
            playerId: message.playerId,
            call: call,
        });
    }

    send(message: RuntimeMessage): void {
        if (!this.port || !this.ready) {
            return;
        }

        try {
            this.port.postMessage(message);

        } catch (error) {
            console.error("[MPRIS Bridge] Failed to send", error);
            this.stop();
        }
    }

    private async handleMethodCall(message: MethodCallMessage): Promise<void> {
        const port = this.port;

        if (!port) {
            return;
        }

        let result: MethodResultMessage;

        try {
            const status = await this.onMethodCall(
                message.playerId,
                message.call
            );

            result = {
                type: "methodResult",
                requestId: message.requestId,
                status
            };

        } catch (error) {
            result = {
                type: "methodResult",
                requestId: message.requestId,
                status: "failed",
                error: error instanceof Error
                    ? error.message
                    : String(error)
            };
        }

        if (this.port === port) {
            this.send(result);
        }
    }
}

function isObjectPath(value: unknown): value is ObjectPath {
    if (typeof value !== "string") {
        return false;
    }

    if (value === "/") {
        return true;
    }

    return value.startsWith("/")
        && value.slice(1).split("/").every(
            part => part.length > 0
                && !/[^a-zA-Z0-9_]/.test(part)
        );
}