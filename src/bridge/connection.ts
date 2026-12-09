import { PROTOCOL_VERSION } from "./protocol.ts";

import type { HelloMessage, PlayerMessage } from "./protocol.ts";

export class NativeConnection {
    private port: browser.runtime.Port | undefined;

    private readonly instanceId = crypto.randomUUID();
    private ready = false;

    private readonly onReady: () => void;

    constructor(onReady: () => void) {
        this.onReady = onReady;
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
        if (this.ready) {
            console.debug("[MPRIS Bridge] Received", message);
            return;
        }

        if (
            typeof message !== "object"
            || message === null
            || !("type" in message)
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
    }

    send(message: PlayerMessage): void {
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
}
