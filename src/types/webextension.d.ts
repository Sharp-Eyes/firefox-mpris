// Extends browser namespace in editor.

declare namespace browser.mediaControllers {
    function ping(): Promise<PingResponse>;

    function syncTabs(tabIds: TabId[]): Promise<void>;

    function command(
        tabId: TabId,
        controllerId: ControllerId,
        action: MediaCommand,
        value?: number
    ): Promise<boolean>;

    const onChanged: WebExtEvent<(update: ControllerUpdate) => void>;
}
