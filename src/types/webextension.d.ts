// Extends browser namespace in editor.

declare namespace browser.mediaControllers {
    function ping(): Promise<PingResponse>;

    function syncTabs(tabIds: TabId[]): Promise<void>;

    function command(
        tabId: TabId,
        action: MediaCommand,
        position?: number
    ): Promise<void>;

    const onChanged: WebExtEvent<(update: ControllerUpdate) => void>;
}
