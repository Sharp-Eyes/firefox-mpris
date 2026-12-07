/*  Firefox native types we interface with.
 *
 *  Sources:
 *  - https://searchfox.org/firefox-main/source/dom/chrome-webidl/MediaController.webidl
 *  - https://searchfox.org/firefox-main/source/dom/webidl/PositionStateEvent.webidl
 */

interface FirefoxMediaController extends EventTarget {
    readonly id: ControllerId;

    readonly isActive: boolean;
    readonly isAudible: boolean;
    readonly isPlaying: boolean;
    readonly isAnyMediaBeingControlled: boolean;

    readonly playbackState: PlaybackState;
    readonly supportedKeys: readonly MediaControlKey[];

    getMetadata(): MediaMetadataInit;

    focus(): void;
    play(): void;
    pause(reason: AudioFocusLossReason): void;
    stop(): void;

    nextTrack(): void;
    prevTrack(): void;

    seekForward(offset: number): void;
    seekBackward(offset: number): void;
    seekTo(position: number, fastSeek?: boolean): void;
}

type AudioFocusLossReason =
    | "user"
    | "system-transient"
    | "system-permanent";

interface FirefoxPositionStateEvent extends Event {
    readonly duration: number;
    readonly position: number;
    readonly playbackRate: number;
}

interface FirefoxBrowsingContext {
    readonly id: number;
    readonly mediaController: FirefoxMediaController | null;
}

interface FirefoxBrowser {
    readonly browsingContext: FirefoxBrowsingContext | null;
}

interface FirefoxNativeTab {
    readonly linkedBrowser: FirefoxBrowser | null;
}

interface FirefoxExtensionTab {
    readonly nativeTab: FirefoxNativeTab;
    readonly incognito: boolean;
    readonly discarded: boolean;
}

interface FirefoxTabManager {
    get(tabId: TabId): FirefoxExtensionTab | undefined;
}

interface FirefoxExtension {
    readonly tabManager: FirefoxTabManager;
}

interface FirefoxExtensionContext {
    readonly extension: FirefoxExtension;
}

interface FirefoxEventFire<T> {
    async(data: T): Promise<unknown>;
}

interface FirefoxEventManagerOptions<T> {
    context: FirefoxExtensionContext;
    name: string;
    register(fire: FirefoxEventFire<T>): () => void;
}

declare abstract class ExtensionAPI {
    abstract getAPI(context: FirefoxExtensionContext): unknown;
}

declare namespace ExtensionCommon {
    class EventManager<T> {
        constructor(options: FirefoxEventManagerOptions<T>);
        api(): unknown;
    }
}

declare const Services: {
    readonly appinfo: {
        readonly version: string;
        readonly appBuildID: string;
    };
};

/*
 * Firefox looks for the experiment implementation
 * on its privileged script's global object.
 */
declare var mediaControllers: typeof ExtensionAPI;
