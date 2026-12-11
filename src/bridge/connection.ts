import type { MprisMethodCall } from "../mpris/commands.ts";
import type {
    HelloMessage,
    MethodCallEnvelope,
    MethodCallMessage,
    MethodResultMessage,
    RuntimeMessage
} from "./protocol.ts";

import { PROTOCOL_VERSION } from "./protocol.ts";
import { isNativeMethodCall, isRecord, isSafeInteger, type NativeMethodCall } from "./validation.ts";

export function isMethodCallEnvelope(value: unknown): value is MethodCallEnvelope {
    return (
        isRecord(value)
        && value.type === "methodCall"
        && typeof value.requestId === "string"
    );
}

export function isMethodCallMessage(value: MethodCallEnvelope): value is MethodCallMessage {
    return (
        isSafeInteger(value.playerId)
        && value.playerId >= 0
        && isNativeMethodCall(value.call)
    );
}

export function isReadyMessage(value: unknown): boolean {
    return (
        isRecord(value)
        && value.type === "ready"
        && value.version === PROTOCOL_VERSION
    );
}

export class NativeConnection {
    private port: browser.runtime.Port | undefined;

    private readonly instanceId = crypto.randomUUID();
    private ready = false;

    private readonly onReady: () => void;
    private readonly onMethodCall: (
        playerId: number,
        call: NativeMethodCall
    ) => Promise<"dispatched" | "ignored">;

    constructor(
        onReady: () => void,
        onMethodCall: (
            playerId: number,
            call: NativeMethodCall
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
        if (!this.ready) {
            if (!isReadyMessage(message)) {
                console.error("[MPRIS Bridge] Invalid handshake", message);
                this.stop();
                return;
            }

            this.ready = true;
            console.debug("[MPRIS Bridge] Connected");

            this.onReady();
            return;
        }

        if (!isMethodCallEnvelope(message)) {
            console.error("[MPRIS Bridge] Invalid message", message);
            return;
        }

        if (!isMethodCallMessage(message)) {
            console.error("[MPRIS Bridge] Invalid method call", message);

            this.send({
                type: "methodResult",
                requestId: message.requestId,
                status: "failed",
                error: "Invalid method call"
            });

            return;
        }

        void this.handleMethodCall(message);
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
