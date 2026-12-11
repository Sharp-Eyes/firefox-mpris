import type { PlayerState } from "./media/state.ts";
import type { MprisSnapshot } from "./mpris/types.ts";
import type { FirefoxRequest } from "./mpris/commands.ts";
import type { RuntimeMessage } from "./bridge/protocol.ts";
import type { MprisRequest } from "./bridge/validation.ts";

import { PlayerRegistry } from "./media/registry.ts";
import { positionAt } from "./media/position.ts";
import { serializePlayer, seekedSignal } from "./mpris/snapshot.ts";
import { executeFirefoxRequest } from "./mpris/commands.ts";
import { NativeConnection } from "./bridge/connection.ts";

const api = browser.mediaControllers;

const trackedPlayers = new Map<TabId, MediaControllerSnapshot>();
const registry = new PlayerRegistry();

function initialiseNativeConnection() {
    const now = performance.now() / 1000;

    for (const player of registry.values()) {
        nativeConnection.send({
            type: "playerUpdated",
            playerId: player.tabId,
            snapshot: serializePlayer(player, now),
            signals: []
        });
    }
}

function dispatchMprisRequest(tabId: TabId, call: MprisRequest): Promise<"dispatched" | "ignored"> {

    switch (call.method) {
        case "Quit":
        case "OpenUri":
        case "SetFullscreen":
        case "SetRate":
        case "SetVolume":
        case "SetLoopStatus":
        case "SetShuffle":
            throw new Error(
                `Unsupported MPRIS operation: ${call.method}`
            );
    }

    return executeFirefoxRequest(
        registry.get(tabId),
        call,
        performance.now() / 1000,
        api
    );
}

const nativeConnection = new NativeConnection(initialiseNativeConnection, dispatchMprisRequest);

let syncRequested = false;
let syncTask: Promise<void> | undefined = undefined;

async function reconcileTabs(): Promise<void> {
    const tabs = await browser.tabs.query({});

    const tabIds = tabs
        .filter(tab => !tab.incognito && !tab.discarded)
        .map(tab => tab.id)
        .filter((id): id is TabId => typeof id === "number" && Number.isInteger(id));

    console.debug(`[Firefox MPRIS] Reconciling ${tabIds.length} tabs`);

    await api.syncTabs(tabIds);
}

function handleUpdate(update: ControllerUpdate): void {
    const now = performance.now() / 1000;

    const playerState = registry.get(update.tabId);
    const updatedState = registry.apply(update, now);

    if (updatedState !== playerState) {
        let message: RuntimeMessage;

        if (updatedState === undefined) {
            message = {
                type: "playerRemoved",
                playerId: update.tabId
            }

        } else {
            const snapshot = serializePlayer(updatedState, now);
            const signal = seekedSignal(playerState, updatedState, snapshot);

            message = {
                type: "playerUpdated",
                playerId: updatedState.tabId,
                snapshot,
                signals: signal === undefined
                    ? []
                    : [signal]
            }
        }

        nativeConnection.send(message);
    }

    if (update.type === "removed") {
        const previous = trackedPlayers.get(update.tabId);

        if (previous?.controllerId === update.controllerId) {
            trackedPlayers.delete(update.tabId);
        }

        console.log("[Firefox MPRIS] Controller removed", update);
        return;
    }

    const previous = trackedPlayers.get(update.tabId);

    trackedPlayers.set(update.tabId, update);

    if (update.active || previous?.active) {
        console.log(`[Firefox MPRIS] Tab ${update.tabId}: ${update.event}`, update);
    }
}

async function requestSync(): Promise<void> {
    syncRequested = true;

    // Only start a sync task if one isn't already running. Requests received
    // during a sync are coalesced into a single worker, rather than starting
    // multiple parallel tasks.
    if (syncTask) {
        return syncTask;
    }

    syncTask = Promise.resolve().then(async () => {
        try {
            while (syncRequested) {
                syncRequested = false;

                try {
                    await reconcileTabs();
                } catch (error) {
                    console.error("[Firefox MPRIS] Tab discovery failed", error);
                }
            }

        } finally {
            syncTask = undefined;
        }
    });

    return syncTask;
}

function registerTabListeners(): void {
    browser.tabs.onCreated.addListener(requestSync);
    browser.tabs.onRemoved.addListener(requestSync);
    browser.tabs.onAttached.addListener(requestSync);
    browser.tabs.onActivated.addListener(requestSync);

    browser.tabs.onUpdated.addListener(
        (_tabId, changeInfo) => {
            if (
                changeInfo.status !== undefined
                || changeInfo.discarded !== undefined
                || changeInfo.audible !== undefined
                || changeInfo.url !== undefined
            ) {
                requestSync();
            }
        }
    );
}


function listPlayers(): PlayerState[] {
    const players = registry.values();
    const now = performance.now() / 1000;

    console.table(
        players.map(player => ({
            tabId: player.tabId,
            controllerId: player.controllerId,
            trackGeneration: player.trackGeneration,

            title: player.metadata?.title,
            artist: player.metadata?.artist,

            state: player.playbackState,
            audible: player.audible,

            duration: player.duration,

            position: positionAt(player.positionAnchor, now, player.duration)
        }))
    );

    return players;
}

function listMprisPlayers(): Array<{playerId: TabId, snapshot: MprisSnapshot}> {
    const now = performance.now() / 1000;

    return registry.values().map(player => ({
        playerId: player.tabId,
        snapshot: serializePlayer(player, now)
    }));
}

interface MediaDebug {
    snapshots: ReadonlyMap<TabId, MediaControllerSnapshot>;
    bridge: NativeConnection;
    
    listPlayers(): PlayerState[];
    getPlayer(tabId: number): PlayerState | undefined;

    listMprisPlayers(): Array<{playerId: TabId, snapshot: MprisSnapshot}>;
    dispatchMprisRequest(tabId: TabId, call: FirefoxRequest): Promise<"dispatched" | "ignored">;

    requestSync(): Promise<void>;

    command(
        tabId: TabId,
        action: MediaCommand,
        position?: number
    ): Promise<boolean>;
}

declare global {
    var mediaDebug: MediaDebug;
}

globalThis.mediaDebug = {
    snapshots: trackedPlayers,
    bridge: nativeConnection,

    listPlayers,
    getPlayer: tabId => registry.get(tabId),
    listMprisPlayers,
    dispatchMprisRequest,
    requestSync,
    command: async (tabId, action, position?) => {
        const player = registry.get(tabId);

        if (!player) {
            return false;
        }
        
        return api.command(tabId, player.controllerId, action, position);
    }
};

async function main(): Promise<void> {
    console.log("[Firefox MPRIS] Starting extension");

    const info = await api.ping();

    console.log("[Firefox MPRIS]", info);

    // Subscribe to controller events before discovery.
    api.onChanged.addListener(handleUpdate);

    // Subscribe to tab changes before enumerating tabs.
    registerTabListeners();

    // Discover already existing controllers.
    await requestSync();

    console.log("[Firefox MPRIS] Monitoring media controllers");

    // Start native bridge.
    try {
        nativeConnection.start();
    } catch (error) {
        console.error("[MPRIS Bridge] Startup failed", error);
    }
}

void main().catch(error => {
    console.error("[Firefox MPRIS] Startup failed", error);
});
