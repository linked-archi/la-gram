---
title: Desktop app internals
description: How la-gram's desktop app is isolated, with its window, menus, file access and Content-Security-Policy.
---
# Desktop app internals

The desktop app is the web app in an Electron window, with the browser's limits kept: its page runs
without Node, isolated from the desktop, and reaches the system only through a narrow bridge. What it
looks like to use is in [Desktop app](../getting-started/desktop.md); this page says how it is built.
The browser suite's `tests/browser/electron.spec.ts` checks the window's page, its isolation, its
Content-Security-Policy, its file access, its menus' commands for the tabs and what it says when its renderer
goes ([Testing](https://github.com/linked-archi/la-gram/blob/main/DEVELOPING.md#npm-run-testbrowser)).

## The window {#window}

One window, **1280 × 800** at first, with la-gram's icon (the app bundle's on macOS). Its page has:

| Setting | Value | Means |
|---|---|---|
| `sandbox` | `true` | the page runs in Chromium's sandbox |
| `contextIsolation` | `true` | the page cannot reach the bridge's own code, only what it exposes |
| `nodeIntegration` | `false` | no Node: no `require`, no `process`, no file system |
| `preload` | `preload.cjs` | the bridge ([below](#bridge)) |

Closing a window with unsaved changes asks first: *Close without saving* or *Cancel*, which is the
default. On macOS the app keeps running when its last window closes, and its Dock icon opens a new one.

## When the window stops {#window-stops}

The window's page runs in a process of its own, its renderer. When the renderer goes, or stops
answering, the app says so in a dialog instead of leaving the window blank.

| Dialog | When | Buttons |
|---|---|---|
| *la-gram stopped* | the renderer went: stopped by the system, crashed, out of memory — not when the window closes | ***Reload***: la-gram starts again, as at launch, with no model open; *Close*: the window closes |
| *la-gram is not responding* | the page has not answered for 20 s after Electron reported it unresponsive | ***Wait***: the dialog comes back after another 20 s if the page still does not answer; *Reload*: the renderer is stopped and la-gram starts again with no model open |

- **What it says.** *la-gram stopped* says why, by what Electron reports. On Linux, a renderer the
  system stopped is said to be what Linux usually does when memory runs out
  ([A large model closes the window](../troubleshooting.md#large-model-memory)).
- **What is lost.** Both say that changes not saved are lost, and that History checkpoints are kept:
  open the model again, and its checkpoints are in the History tab.
- **Closing by itself.** *la-gram is not responding* closes once the page answers again.
- **The log.** Why the renderer went, and its exit code, go to the app's own log: the terminal it was
  started from, as with `npm run electron`.

```text
[la-gram] The window's renderer is gone: killed, exit code 9
```

1. Start the desktop app from a terminal, with `npm run electron`.
2. In another terminal, stop la-gram's renderer as the system would: on Linux,
   `pkill -KILL -f -- '--type=renderer.*--app-path=.*la-gram'`. The pattern names la-gram's own
   renderer, by its app path: a browser's or an editor's are left alone.
3. *la-gram stopped* says *The system stopped it. Linux usually does that when memory runs out, to the
   program using the most.* Choose *Reload*: la-gram starts again with an empty model.

## The `app://la-gram/` scheme {#app-scheme}

The page and everything it loads come from `app://la-gram/`, a scheme the app registers as standard and
secure, with `fetch` and CORS. It answers from the build's `renderer/` folder only: any other host, or a
path that leads out of that folder, is answered 404. So the page has an origin of its own, as on a web
server: its `localStorage` and IndexedDB are kept, and the bundled metamodels are fetched as the web
build fetches them.

```text
app://la-gram/index.html                          the page
app://la-gram/assets/archimate4/archimate4-onto.ttl   a bundled metamodel file, as text/turtle
app://la-gram/la-gram.config.json                 the deployment configuration, if the build has one (else 404)
app://example.org/index.html                      404: not the app's host
```

## Content-Security-Policy {#content-security-policy}

Every answer from `app://la-gram/` carries this policy, as `src/electron-main.ts` sets it:

```text
default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: ws: wss: http://localhost:* http://127.0.0.1:*; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'none'
```

| Directive | Allows | Why |
|---|---|---|
| `script-src 'self' 'wasm-unsafe-eval'` | the app's own scripts, and WebAssembly | the RDF store, Oxigraph, is WebAssembly; no inline script, no `eval` |
| `style-src 'self' 'unsafe-inline'` | the app's styles, and inline ones | the components' own styles |
| `img-src 'self' data: blob: https:` | pictures from the app, `data:`, `blob:` and any `https:` site | pictures on elements, metamodels' icons |
| `connect-src 'self' https: ws: wss: http://localhost:* http://127.0.0.1:*` | metamodels and Git hosts over `https:`, a collaboration server over `ws:` or `wss:`, and servers on this computer | unlike the web app's site policy, `ws:` and `localhost` are allowed: a desktop user may run a collaboration server beside it |
| `worker-src 'self' blob:` | the validation worker | validation runs off the page's thread |
| `object-src 'none'`, `form-action 'none'`, `frame-ancestors 'none'`, `base-uri 'self'` | nothing | no plug-ins, no form posts, no framing |

The web app's policy on app.linked.archi is the same but for `connect-src 'self' https: wss:`,
`frame-ancestors 'self'` and no `form-action` ([Hosting the web app](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#content-security-policy)).

## Links {#links}

A web link (`http:` or `https:`) the page opens, in a new window or in place, opens in the **system
browser**. Nothing but la-gram's own page is ever loaded into its window: any other navigation is
blocked, and no second window is opened. The *Help* menu's entries open in the browser too.

1. In the desktop app, choose *Help › Quick start*.
2. The guide opens in the system browser; la-gram's window stays as it was.

## The bridge {#bridge}

The page reaches the desktop only through `window.laGramDesktop`, which the preload script exposes. Each
call is a message to the app's main process, which answers only the app's own page:

```text
showOpenDialog(filters?)                   the system's Open dialog; the chosen path, or null
showSaveDialog(filters?, defaultPath?)     the system's Save dialog; the chosen path, or null
readFile(path)                             a file chosen in one of those dialogs in this session
writeFile(path, content)                   the same, written
secretsAvailable()                         whether tokens can be kept encrypted here
secretGet(key), secretSet(key, value),     Git tokens in secrets.json, keys git:<host>
secretDelete(key), secretKeys()
onMenuCommand(listener)                    the menus' commands for the page, until the function it returns is called
```

- **Menus:** the other way, from the main process to the page. *Close tab*, *Next tab* and *Previous tab*
  ([Menu bar](../getting-started/desktop.md#menu-bar)) send `close-tab`, `next-tab` and `previous-tab` to the
  window's page, which runs them on the place in use; anything else sent is left. The menus give them the keys
  ++ctrl+w++ (++cmd+w++), ++ctrl+tab++ and ++ctrl+shift+tab++, and the window's close ++ctrl+shift+w++
  (++shift+cmd+w++), where Electron's own menus close the window with ++ctrl+w++ (++cmd+w++).

- **Files:** `readFile` and `writeFile` refuse any path not chosen in a dialog in this session, with
  *Only a file chosen in a dialog can be read*.
- **Secrets:** stored encrypted ([stored data](stored-data.md#desktop-secrets)); refused when the system
  has no keychain to encrypt with, as on Linux without one.
- **In practice, the menus open and save files the browser's way.** *File › Open…*, *Import* and
  *Upload* use the page's file chooser, and *Save* and *Export* a download, as in the web app; the
  dialogs above are used by none of today's menus. See
  [Files in the desktop app](../troubleshooting.md#files-in-the-desktop-app).

## No command line, no file associations {#no-command-line}

The desktop app takes **no command-line switches** and no [URL parameters](url-parameters.md): it always
opens its own page with an empty model. It registers no file types, so a `.ttl` file is not opened by
double-clicking it or with *Open with*. Open a model with *File › Open…* once la-gram is running.
