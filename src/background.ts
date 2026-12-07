const api = browser.mediaControllers;

const trackedPlayers = new Map<TabId, MediaControllerSnapshot>();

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

function listPlayers(): MediaControllerSnapshot[] {
    const players = [...trackedPlayers.values()].filter(controller => controller.active);

    console.table(
        players.map(controller => ({
            tabId: controller.tabId,
            controllerId: controller.controllerId,
            title: controller.metadata?.title,
            artist: controller.metadata?.artist,
            state: controller.playbackState,
            audible: controller.audible
        }))
    );

    return players;
}

interface MediaDebug {
    snapshots: ReadonlyMap<TabId, MediaControllerSnapshot>;

    listPlayers(): MediaControllerSnapshot[];

    requestSync(): Promise<void>;

    command(
        tabId: TabId,
        action: MediaCommand,
        position?: number
    ): Promise<void>;
}

declare var mediaDebug: MediaDebug;

globalThis.mediaDebug = {
    snapshots: trackedPlayers,
    listPlayers,
    requestSync,
    command: (tabId, action, position) => api.command(tabId, action, position)
};

async function main(): Promise<void> {
    console.log("[Firefox MPRIS] Starting extension");

    const info = await api.ping();

    console.log("[Firefox MPRIS]", info);

    api.onChanged.addListener(handleUpdate);

    await requestSync();

    setInterval(() => { void requestSync(); }, 1000);

    console.log("[Firefox MPRIS] Monitoring media controllers");
}

void main().catch(error => {
    console.error("[Firefox MPRIS] Startup failed", error);
});
