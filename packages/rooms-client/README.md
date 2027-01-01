# rooms-client

Lets a program take part in a room of [la-gram](https://app.linked.archi/la-gram/docs/). In a room, several people
edit one architecture model at the same time
([Collaboration](https://app.linked.archi/la-gram/docs/guide/collaboration/)). la-gram's own window joins its rooms
with the same code.

Your program has its model in a store of the [Linked.Archi kernel](https://github.com/linked-archi/kernel). Once it has
joined a room, every change of that model reaches the others, and every change that they make comes into the store.
When Ben makes the component Billing in la-gram, your program's store has it a moment later:

```turtle
ex:billing a am4:ApplicationComponent ;
    skos:prefLabel "Billing"@en .
```

- [Install it](#install-it)
- [Join a room](#join-a-room)
- [Change the model](#change-the-model)
- [Create a room](#create-a-room)
- [Delete a room](#delete-a-room)
- [What the callbacks tell you](#what-the-callbacks-tell-you)
- [What your program has to do itself](#what-your-program-has-to-do-itself)
- [When the server refuses](#when-the-server-refuses)
- [Which server works with it](#which-server-works-with-it)
- [When something goes wrong](#when-something-goes-wrong)

## Install it

```sh
npm install @linked.archi/rooms-client
```

npm installs three more packages with it, unless your program has them. They are peers, because your program and the
client have to use the same copy of each:

| Package | Version | Why it has to be the same copy |
|---|---|---|
| `@linked.archi/kernel` | exactly the one that this version of the client names | your store is the kernel's |
| `n3` | exactly the one that the kernel uses | the triples are n3's |
| `yjs` | 13.6.33 or a later 13 | a second copy does not recognize the documents of the first |

A new version of the client comes with each la-gram, under la-gram's version number. When you update the client, update
the kernel with it.

The client is JavaScript with types, for browsers and for Node.js 22 or later. The kernel is published as TypeScript, so
something has to compile it:

- **In a web app**, your bundler does. [The kernel's README](https://github.com/linked-archi/kernel#use) has the
  settings for Vite and webpack.
- **In Node.js**, a loader such as [tsx](https://tsx.is) does: `node --import tsx follow.ts`. Without one, Node.js stops
  with `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`.

## Join a room

You need the room's id and the server's address. The room's id is in the address that la-gram gives you with *Copy
address*, after `room=`. *Room details…*, in the same menu, shows the server. This program joins a room, and says what
the others change:

```ts
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { joinRoom } from '@linked.archi/rooms-client';

const store = new ObservableRdfStore(await OxigraphRdfStore.create());

const connection = joinRoom(store, {
  serverUrl: 'ws://localhost:1234',
  room: 'f6r2regwm7tmvgseslxbcqkivy',
  intent: 'join',
  userName: 'Ana',
  onSynced: () => console.log(`In the room "${connection.name}". The model has ${store.size()} triples.`),
  onRemoteChange: (change, by) => {
    const who = by.join(' and ') || 'The room';
    console.log(`${who}: ${change.added.length} triples added, ${change.removed.length} removed`);
  },
  onRefused: (refusal) => console.error(refusal.message),
});
```

```console
$ node --import tsx follow.ts
The room: 2 triples added, 0 removed
In the room "Web shop". The model has 2 triples.
Import of the inventory: 3 triples added, 0 removed
```

**Joining replaces the model in the store with the room's.** If the store has a model that you want to keep, save it
first. The room has the store's default graph and nothing else, so the metamodels that your program keeps in named
graphs stay where they are.

`intent` is `join` or `create` ([below](#create-a-room)). `INTENTS` has both as constants. `connection.leave()` leaves
the room, and the store keeps the model. A store can be in one room at a time.

## Change the model

Change the store as you do without a room, with the kernel's managers for example. The program below adds the component
Ledger to the model of a room. It waits until the server has saved the change, and leaves. The last line of the output
above comes from it.

```ts
import { OxigraphElementManager } from '@linked.archi/kernel/model-manager/element-manager.js';
import { findModelIri } from '@linked.archi/kernel/model-manager/model-queries.js';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { joinRoom, type RoomConnection } from '@linked.archi/rooms-client';

const store = new ObservableRdfStore(await OxigraphRdfStore.create());

const connection = await new Promise<RoomConnection>((resolve) => {
  const joined = joinRoom(store, {
    serverUrl: 'ws://localhost:1234',
    room: 'f6r2regwm7tmvgseslxbcqkivy',
    intent: 'join',
    userName: 'Import of the inventory',
    onSynced: () => resolve(joined),
    // The server can refuse the program later too, while it waits below.
    onRefused: ({ message }) => {
      console.error(message);
      process.exit(1);
    },
  });
});

const model = findModelIri(store);
if (!model) throw new Error('The room has no model.');
new OxigraphElementManager(store).createElement(
  'https://meta.linked.archi/archimate4/onto#ApplicationComponent',
  model,
  { label: 'Ledger' },
);

while (connection.changes !== 'saved') await new Promise((resolve) => setTimeout(resolve, 100));
connection.leave();
```

- If the server cannot save, this program waits until it can.
- The others get everything that you change without an `await` in between as one change. So make each step of a person,
  such as moving a box with its lines, in one go.

## Create a room

A new room gets the model that is in the store. Your program makes the room's id. The room exists once the server has
saved it for the first time, and others can join from then on. This program puts the model of a file in a new room,
prints the address that opens the room in la-gram, and leaves. The room stays on the server:

```ts
import { readFile } from 'node:fs/promises';
import { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { OxigraphRdfStore } from '@linked.archi/kernel/rdf-engine/rdf-store.js';
import { joinRoom, newRoomId } from '@linked.archi/rooms-client';

const store = new ObservableRdfStore(await OxigraphRdfStore.create());
store.load(await readFile('shop.ttl', 'utf8'), { format: 'text/turtle' });

const serverUrl = 'wss://collab.example.org';
const room = newRoomId();
const connection = joinRoom(store, {
  serverUrl,
  room,
  intent: 'create',
  name: 'Web shop',
  userName: 'Ana',
  onSaved: () => {
    console.log(`https://app.linked.archi/la-gram/?room=${room}&ws=${serverUrl}`);
    connection.leave();
  },
  onRefused: (refusal) => console.error(refusal.message),
});
```

```console
$ node --import tsx share.ts
https://app.linked.archi/la-gram/?room=f6r2regwm7tmvgseslxbcqkivy&ws=wss://collab.example.org
```

The smallest `shop.ttl` has two triples. They say that there is a model, and which metamodel it uses:

```turtle
@prefix arch: <https://meta.linked.archi/core#> .
@prefix ex: <https://example.org/shop/> .

ex:model a arch:Model ;
    arch:modelConformsToMetamodel <https://meta.linked.archi/archimate4/metamodel#ArchiMate4> .
```

A room's name has 200 characters at most (`MAX_ROOM_NAME`). `isRoomId`, `isRoomName` and `isServerUrl` check what
somebody typed.

## Delete a room

`connection.deleteRoom()` has the server delete the room that your program is in, for everybody. The server deletes
everything that it keeps of the room, tells the others, and ends their connections. Each store keeps the model that it
has. This function deletes the room, and returns why if the room is not deleted:

```ts
import { DeleteRoomError, type RoomConnection } from '@linked.archi/rooms-client';

/** Has the server delete the room. Returns nothing once the room is deleted, and the reason if it is not. */
export async function deleteRoom(connection: RoomConnection): Promise<string | undefined> {
  try {
    await connection.deleteRoom();
    return undefined;
  } catch (err) {
    if (err instanceof DeleteRoomError && err.fromServer) return `The server gives this reason: ${err.message}`;
    return err instanceof Error ? err.message : String(err);
  }
}
```

- **Ask your person first.** A deleted room does not come back, and everybody who is in it is out of it.
- **Once the room is deleted**, your program is out of the room, as after `connection.leave()`, and its `onRefused` is
  not called.
- **Not every server does it.** `onRoom(room)` says so: `room.deletable` is true if the server deletes a room for
  those who are in it. Without it, `deleteRoom()` fails at once, and so it does while the room is being created,
  without a connection, and after `leave()`.
- **The server can fail**, for example when it cannot delete the room's files. The error's `message` is then the
  server's, and `fromServer` is true. The room goes on as it was.
- **No answer within 30 seconds** (`deleteTimeout`) fails too. The room may be deleted then, or not. Your program
  goes on waiting when it loses its connection, because its request may still reach the server, and it sends the
  request once only. If the server deletes the room after `deleteRoom()` has failed, your program learns it as the
  others do.
- **The others** learn it through `onRefused`: `code` is `room-missing`, and `deleted` is set. `deleted.by` is the
  `userName` of whoever deleted the room, if the server passed one on.

## What the callbacks tell you

All of them are optional.

| Callback | Called when | What to do |
|---|---|---|
| `onStatus(status)` | the connection is `connecting`, `connected` or `disconnected`. It is `connecting` before each try. The first call comes while `joinRoom` still runs, before your program has the connection. If your callback throws an error then, nothing shows it | show it. The client connects again by itself, and sends what your program changed meanwhile |
| `onRoom(room)` | the server has accepted your program, at each connection. `room` has the room's name, the number of its last revision, `saveFailed` if the last save failed, and `deletable` if the server [deletes a room](#delete-a-room) for those who are in it | show the name |
| `onSynced({ adopted, damaged })` | the store follows the room, at each connection. `adopted` is true if the store has another model than before. `damaged` is true if a line of the room cannot be read | with `adopted`, read the whole model again. With `damaged`, do not correct what the model seems to lack: it is still in the room |
| `onRemoteChange(change, by)` | the others have changed the model, and the store has the change. `change` has the triples `added` and `removed`, `by` the names of those who made it. Also when the store takes the room's model, before `onSynced`, with no name | show what is new |
| `onCollisions(collisions, by)` | somebody else changed the same thing at the same moment, and one of the two changes was lost | tell your person if the change was theirs (`lost` is `own`) |
| `onPresence()` | somebody came, left, or opened or selected something | read `connection.presence()` again |
| `onChanges(changes)` | your own changes have got further: `waiting`, `sent` or `saved` | [ask before changes are lost](#ask-before-changes-are-lost) |
| `onSaved(saved)` | the server has saved a revision | the room can be read again after a crash of the server |
| `onSaveFailed(failure)` | the server could not save the room. `failure` says since when, and has the error's `code`, such as `ENOSPC` for a full disk. The server keeps trying. The code `too-large` means that the model has grown larger than the server takes. The server then saves the room once the model is small enough, and `failure` has a `message` in English that says so | show it. `onSaved` says when it works again |
| `onRefused(refusal)` | your program is out of the room, without having left it | [see below](#when-the-server-refuses) |

## What your program has to do itself

### Load the metamodels

The room has the model alone. The model names its metamodels with `arch:modelConformsToMetamodel`, and your program
loads them, as it does for a model from a file. If it does, also pass their rules on which properties take one value.
The client needs them to settle two values that were given at the same moment:

```ts
import type { ObservableRdfStore } from '@linked.archi/kernel/rdf-engine/observable-store.js';
import { SingleValued } from '@linked.archi/kernel/rdf-engine/single-valued.js';
import type { RoomConnectionOptions } from '@linked.archi/rooms-client';

/** Returns the rules of the metamodels that the store has in its named graphs. */
export function rulesOf(store: ObservableRdfStore): Pick<RoomConnectionOptions, 'singleValued'> {
  const rules = SingleValued.from({
    getQuads: (s, p, o) => store.getQuads(s, p, o).filter((quad) => quad.graph.termType !== 'DefaultGraph'),
  });
  return { singleValued: () => rules };
}
```

Without the option, the client uses the rules that hold for every model, such as one name for each language.

### Leave alone what others have selected

In la-gram, what one person has selected is locked for the others: they cannot move it, resize it, delete it, re-route
it or change its type. The client says who has what selected, and holds nobody back. So ask before your program changes
a thing:

```ts
import type { RoomConnection } from '@linked.archi/rooms-client';

/** Returns the names of the others who have a thing selected. */
export function selectedBy(connection: RoomConnection, iri: string): string[] {
  return connection
    .presence()
    .filter((peer) => !peer.self && peer.selection.includes(iri))
    .map((peer) => peer.user.name);
}
```

If your program has a selection of its own, publish it, so that la-gram locks it for the others:
`connection.publish({ viewIri, selection: [iri] })`. An empty selection lets go of everything.

### Ask before changes are lost

A change of your program is `waiting` until the server has it, then `sent`, and `saved` once it is in the room's files.
If your program ends, the room does not get what is `waiting`. While the server cannot save, the room may also lose what
is `sent`:

```ts
import type { RoomConnection, SaveFailure } from '@linked.archi/rooms-client';

/** Returns whether the room may lose changes that your program made. `failure` is what `onSaveFailed` said last. */
export function changesAtRisk(connection: RoomConnection, failure: SaveFailure | undefined): boolean {
  return connection.changes === 'waiting' || (connection.changes === 'sent' && failure !== undefined);
}
```

### Undo only your own steps

The store changes for everybody. If your program has an undo, keep what others have changed since your step.

## When the server refuses

The server can refuse your program when it joins, and also later, when the client connects again or sends a change.
Your program is then out of the room, and the store keeps the model. `onRefused` gets a `code`, and a `message` in
English:

| `code` | Why | What to do |
|---|---|---|
| `room-missing` | the server has no room with this id. If `deleted` is set, somebody who was in the room [deleted it](#delete-a-room) | check the id and the server's address. After a deletion, save the model, or put it in a new room |
| `room-exists` | a room with this id exists already | create the room with another id |
| `invalid-room` | the name is longer than 200 characters | give a shorter name |
| `protocol` | the client and the server speak different protocols, or what answers at the address is not a room server | update the older of the two. `protocols` lists what the server speaks |
| `generation` | the room was replaced on the server, and your program had changes that were not saved | the store still has them. Save the model, or put it in a new room |
| `too-large` | the model of the room that you create, or a change, is larger than the server takes | make a large change in smaller steps. For a model that is too large, use another server |
| `too-many-rooms` | the server has as many rooms as it takes | show the `message`, which says whether the server deletes old rooms by itself. If it does, try again later. Otherwise use another server |
| `room-unavailable` | the server cannot read the room's files | whoever runs the server finds the reason in its log |
| `server-blocked` | the browser does not let your page connect to the server. This one does not come from the server, and the `message` has the browser's reason | give the server an address that your page may use ([below](#when-something-goes-wrong)) |
| `unknown` | the server has a reason that this version of the client does not know | show the `message`, which is the server's |

`REFUSALS` has the codes as constants. `unsaved` is true if your program had changes that the server had not saved. They
are in the store, and the room may not have them.

## Which server works with it

The client joins rooms on [`@linked.archi/rooms-server`](https://www.npmjs.com/package/@linked.archi/rooms-server). The
two work together when they speak the same protocol. `PROTOCOL` is the client's, and the server prints its own when it
starts:

| rooms-client | Protocol | rooms-server |
|---|---|---|
| 0.7.0 and later | 2 | 0.1.0 and later |

A server of 0.1.0 deletes no room for a client, so `room.deletable` is never set there ([Delete a room](#delete-a-room)).

To try your program, start a server on your own computer with `npx @linked.archi/rooms-server`.

**The server checks nobody.** Whoever reaches it can read, change and delete every room on it. The server's README says
[how to run it for a team](https://github.com/linked-archi/la-gram/tree/main/packages/rooms-server#run-it-for-a-team).

## When something goes wrong

| What you see | Why | What to do |
|---|---|---|
| npm stops with `ERESOLVE`, and names `peer @linked.archi/kernel` from `@linked.archi/rooms-client` | your program has another version of the kernel than the client was made with | take the version of the kernel that the message names, or the client of the la-gram that has your kernel |
| `Yjs was already imported. This breaks constructor checks and will lead to issues!` | your program has two copies of Yjs | `npm ls yjs` shows both. Bring them to one version, or tell your bundler to use one copy (Vite: `resolve.dedupe: ['yjs']`) |
| `"…" is not a room id.` | `joinRoom` got something else than 16 to 64 lowercase letters, digits and hyphens | check it with `isRoomId` first |
| `"…" is not the address of a room server.` | the server's address does not start with `ws://` or `wss://` | correct `serverUrl`, or check it with `isServerUrl` first |
| The status goes back and forth between `connecting` and `disconnected` | no server answers at the address | start the server, or correct the address |
| `onRefused` gets the code `server-blocked` | the browser does not let your page connect to the server. A page on `https:` reaches other computers at `wss:` addresses only, and a site's Content-Security-Policy can allow fewer addresses still | put a proxy in front of the server that gives it a `wss:` address, and allow that address in the policy's `connect-src` |

## Licence

Apache License 2.0.
