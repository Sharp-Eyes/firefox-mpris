const api = browser.mediaControllers;

const trackedPlayers = new Map<TabId, MediaControllerSnapshot>();

let syncing = false;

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

async function syncTabs(): Promise<void> {
    if (syncing) {
        return;
    }

    syncing = true;

    try {
        const tabs = await browser.tabs.query({});

        const tabIds = tabs
            .filter(tab => !tab.incognito)
            .map(tab => tab.id)
            .filter((id): id is TabId => typeof id === "number" && Number.isInteger(id));

        await api.syncTabs(tabIds);
    } catch (error) {
        console.error("[Firefox MPRIS] Tab discovery failed", error);
    } finally {
        syncing = false;
    }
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

    syncTabs(): Promise<void>;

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
    syncTabs,
    command: (tabId, action, position) => api.command(tabId, action, position)
};

async function main(): Promise<void> {
    console.log("[Firefox MPRIS] Starting extension");

    const info = await api.ping();

    console.log("[Firefox MPRIS]", info);

    api.onChanged.addListener(handleUpdate);

    await syncTabs();

    setInterval(() => { void syncTabs(); }, 1000);

    console.log("[Firefox MPRIS] Monitoring media controllers");
}

void main().catch(error => {
    console.error("[Firefox MPRIS] Startup failed", error);
});
