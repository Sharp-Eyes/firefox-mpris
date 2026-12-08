
const CONTROLLER_EVENTS = [
    "activated",
    "deactivated",
    "audiblechange",
    "metadatachange",
    "playbackstatechange",
    "positionstatechange",
    "supportedkeyschange"
] as const satisfies readonly ControllerEventName[];

interface WatchedController {
    controller: FirefoxMediaController;
    listener: EventListener;
}

function isPositionStateEvent(event: Event): event is FirefoxPositionStateEvent {
    return event.type === "positionstatechange"
        && "duration" in event
        && typeof event.duration === "number"
        && "position" in event
        && typeof event.position === "number"
        && "playbackRate" in event
        && typeof event.playbackRate === "number";
}

this.mediaControllers = class extends ExtensionAPI {
    getAPI(context: FirefoxExtensionContext) {
        const { extension } = context;

        const watched = new Map<TabId, WatchedController>();

        const eventSinks = new Set<FirefoxEventFire<ControllerUpdate>>();

        function getController(tabId: TabId): FirefoxMediaController | null {
            let tab: FirefoxExtensionTab | undefined;

            try {
                tab = extension.tabManager.get(tabId);
            } catch {
                return null;
            }

            if (!tab || tab.incognito || tab.discarded) {
                return null;
            }

            return tab.nativeTab
                ?.linkedBrowser
                ?.browsingContext
                ?.mediaController
                ?? null;
        }

        function getMetadata(
            controller: FirefoxMediaController
        ): TrackMetadata | null {
            if (!controller.isActive) {
                return null;
            }

            try {
                const metadata = controller.getMetadata();

                return {
                    title: metadata.title ?? "",
                    artist: metadata.artist ?? "",
                    album: metadata.album ?? "",
                    artwork: Array.from(
                        metadata.artwork ?? [],
                        image => ({
                            src: image.src,
                            sizes: image.sizes ?? "",
                            type: image.type ?? ""
                        })
                    )
                };
            } catch (error) {
                console.warn("[Firefox MPRIS] Metadata unavailable", error);

                return null;
            }
        }

        function snapshot(
            tabId: TabId,
            controller: FirefoxMediaController,
            event?: Event
        ): MediaControllerSnapshot {
            const eventName = CONTROLLER_EVENTS.find(name => name === event?.type);

            const state: MediaControllerSnapshot = {
                type: "snapshot",
                event: eventName ?? "discovered",
                timestamp: Date.now(),

                tabId,
                controllerId: controller.id,

                active: controller.isActive,
                playing: controller.isPlaying,
                audible: controller.isAudible,

                playbackState: controller.playbackState,
                supportedKeys: [...controller.supportedKeys],

                metadata: getMetadata(controller)
            };

            if (event && isPositionStateEvent(event)) {
                state.positionState = {
                    duration: Number.isFinite(event.duration)
                        ? event.duration
                        : null,

                    position: Number.isFinite(event.position)
                        ? event.position
                        : null,

                    playbackRate: event.playbackRate
                };
            }

            return state;
        }

        function emit(update: ControllerUpdate): void {
            for (const sink of eventSinks) {
                void sink.async(update).catch(error => {
                    console.error("[Firefox MPRIS] Event delivery failed", error);
                });
            }
        }

        function watch(tabId: TabId, controller: FirefoxMediaController): void {
            const listener: EventListener = event => {
                // Ignore events from stale subscriptions.
                if (watched.get(tabId)?.listener !== listener) {
                    return
                }

                emit(snapshot(tabId, controller, event));
            };

            watched.set(tabId, {controller, listener});

            for (const event of CONTROLLER_EVENTS) {
                controller.addEventListener(event, listener);
            }

            emit(snapshot(tabId, controller));
        }

        function unwatch(tabId: TabId, notify = true): void {
            const entry = watched.get(tabId);

            if (!entry) {
                return;
            }

            watched.delete(tabId);

            for (const event of CONTROLLER_EVENTS) {
                entry.controller.removeEventListener(
                    event,
                    entry.listener
                );
            }

            if (notify) {
                emit({
                    type: "removed",
                    tabId,
                    controllerId: entry.controller.id
                });
            }
        }

        function reconcileTabs(tabIds: TabId[]): void {
            if (eventSinks.size === 0) {
                return;
            }

            const currentTabs = new Set(tabIds);

            for (const tabId of watched.keys()) {
                if (!currentTabs.has(tabId)) {
                    unwatch(tabId);
                }
            }

            for (const tabId of currentTabs) {
                const controller = getController(tabId);
                const previous = watched.get(tabId);

                if (previous?.controller === controller) {
                    continue;
                }

                if (previous) {
                    unwatch(tabId);
                }

                if (controller) {
                    watch(tabId, controller);
                }
            }
        }

        async function command(
            tabId: TabId,
            controllerId: ControllerId,
            action: MediaCommand,
            value?: number | null
        ): Promise<boolean> {
            const controller = getController(tabId);

            if (!controller || !controller.isActive || controller.id !== controllerId) {
                return false;
            }

            // Resolve toggling against the live controller.
            if (action === "playPause") {
                action = (controller.isPlaying && controller.playbackState === "playing")
                    ? "pause"
                    : "play";
            }

            const keys: Record<typeof action, MediaControlKey> = {
                play: "play",
                pause: "pause",
                stop: "stop",
                nextTrack: "nexttrack",
                previousTrack: "previoustrack",
                focus: "focus",
                seekTo: "seekto",
                seekForward: "seekforward",
                seekBackward: "seekbackward"
            };

            if (!controller.supportedKeys.includes(keys[action])) {
                return false;
            }

            switch (action) {
                case "play":
                    controller.play();
                    break;

                case "pause":
                    controller.pause("user");
                    break;

                case "stop":
                    controller.stop();
                    break;

                case "nextTrack":
                    controller.nextTrack();
                    break;

                case "previousTrack":
                    controller.prevTrack();
                    break;

                case "focus":
                    controller.focus();
                    break;

                case "seekTo":
                case "seekForward":
                case "seekBackward":
                    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
                        throw new RangeError("Invalid seek argument");
                    }

                    controller[action](value);
                    break;
            }

            return true;
        }

        const methods = {
            async ping(): Promise<PingResponse> {
                return {
                    message: "[Firefox MPRIS] Pong!",
                    firefox: Services.appinfo.version,
                    buildID: Services.appinfo.appBuildID
                };
            },

            async syncTabs(tabIds: TabId[]): Promise<void> { reconcileTabs(tabIds); },

            command
        } satisfies MediaControllerMethods;

        return {
            mediaControllers: {
                ...methods,

                onChanged: new ExtensionCommon.EventManager<ControllerUpdate>({
                    context,
                    name: "mediaControllers.onChanged",

                    register: fire => {
                        eventSinks.add(fire);

                        return () => {
                            eventSinks.delete(fire);

                            if (eventSinks.size === 0) {
                                for (const tabId of watched.keys()) {
                                    unwatch(tabId, false);
                                }
                            }
                        };
                    }
                }).api()
            }
        };
    }
};
