import type { MprisRequest } from "../validation.ts";
import type {
    HelloMessage,
    RequestMessage,
    RequestResultMessage,
    RuntimeMessage
} from "./protocol.ts";

import {
    PROTOCOL_VERSION,
    isReadyMessage,
    isRequestEnvelope,
    isRequestMessage
} from "./protocol.ts";

export class NativeConnection {
    private port: browser.runtime.Port | undefined;

    private readonly instanceId = crypto.randomUUID();
    private ready = false;

    private readonly onReady: () => void;
    private readonly onRequest: (
        playerId: number,
        call: MprisRequest
    ) => Promise<"dispatched" | "ignored">;

    constructor(
        onReady: () => void,
        onRequest: (
            playerId: number,
            call: MprisRequest
        ) => Promise<"dispatched" | "ignored">
    ) {
        this.onReady = onReady;
        this.onRequest = onRequest;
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

        if (!isRequestEnvelope(message)) {
            console.error("[MPRIS Bridge] Invalid message", message);
            return;
        }

        if (!isRequestMessage(message)) {
            console.error("[MPRIS Bridge] Invalid method call", message);

            this.send({
                type: "requestResult",
                requestId: message.requestId,
                status: "failed",
                error: "Invalid method call"
            });

            return;
        }

        void this.handleRequest(message);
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

    private async handleRequest(message: RequestMessage): Promise<void> {
        const port = this.port;

        if (!port) {
            return;
        }

        let result: RequestResultMessage;

        try {
            const status = await this.onRequest(
                message.playerId,
                message.call
            );

            result = {
                type: "requestResult",
                requestId: message.requestId,
                status
            };

        } catch (error) {
            result = {
                type: "requestResult",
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
