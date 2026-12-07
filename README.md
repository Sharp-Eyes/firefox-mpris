# Firefox-MPRIS

Work-in-progress Firefox extension that uses experimental API to access internal `MediaController` objects and expose each one as an MPRIS player.
Firefox guarantees there is exactly one `MediaController` per tab.
It controls media playback for that tab, and it contains all the metadata necessary for an MPRIS player.

Why do it this way? I don't know. I thought it'd be cool to try.

Why need an MPRIS player for every tab? I don't know. For a cool sidebar I guess.

What do you know? I don't know.


## How does this work?

In principle there are three layers:

1. A Firefox browser extension that directly speaks to the browser to get metadata from its media controllers, written in TypeScript because JavaScript makes me nauseous.
2. A messaging service that communicates updates from metadata collector to the next layer:
3. A native server that receives the metadata to create and serve the actual MPRIS players on the system, written in Rust (probably).

Note that 2 and 3 do not exist yet.


# Building

To develop this extension, I took the following steps:

1. Ensure `node.js` and `npm` are installed.
2. Create a new Firefox profile in `about:profiles`. I named it `mpris-dev` but anything should work.
3. Go to `about:config` and set
    | Setting                         | Value |
    | ------------------------------- | ----- |
    | extensions.experiments.enabled  | true  |
    | devtools.chrome.enabled         | false |
    | media.hardwaremediakeys.enabled | false |
    
Disabling hardware media keys disables the default firefox MPRIS player, so we can insert our own.
Setting up a fresh profile isn't strictly necessary, but does make sure you don't mess up anything in your "daily-drive" profile's settings.

To run the project, run
```sh
npm ci
npm run compile

# Run firefox with extension, auto-reload extension when source files change:
npm run dev -- \                                               
    --firefox=path/to/your/firefox-developer-edition \  # binary
    --firefox-profile=/path/to/your/profile \  # see about:profiles
    --keep-profile-changes  # make changes persist between firefox restarts

# Optionally, in a separate terminal:

# Automatic typescript recompilation when ts source files change:
npm run watch
```

You can then navigate to `about:debugging#/runtime/this-firefox` and `Inspect` the extension to open up a development console, through which you can directly interact with the extension state.

In the future I expect to ship binaries for the individual components, and you would install the extension via `about:addons`.
Since this extension uses experimental API it can not go on addons.mozilla.org, so it will need `xpinstall.signatures.required = false`.
