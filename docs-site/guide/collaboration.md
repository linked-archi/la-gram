---
title: Collaboration
description: How several people edit one la-gram model at the same time in a room, with presence, soft locks and edits that converge, and what sharing replaces.
---
# Collaboration

Several people can edit one model at the same time, in a room: every change to the model's triples
reaches everyone in it at once (Yjs, over a Hocuspocus server). Each sees the others, what they have
open, and what they have selected. A room has a name, which people see, and an id, which its address
carries. A room needs a collaboration server, `ws://localhost:1234` unless `?ws=` says otherwise;
[Collaboration server](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#collaboration-server) says how to run one.

!!! warning "Rooms have no authentication"

    Anyone who can reach the collaboration server can join any room on it, read the model and change it.
    A room's id is hard to guess, but the server's HTTP interface lists every room, with its id, and serves
    their models to anyone. Run it on a network you trust, behind TLS (`wss://`), and do not share models
    there that others may not read.

## Share {#share}

*Share*, at the right of the toolbar, puts the model you have open into a new room. It asks for the room's
name, in *Share this model*, with the model's name in *Room name* to start with. Any name of up to 200
characters will do, and two rooms may have the same name: each new room gets an id of its own, 26 random
letters and digits.

1. Open the model to share, and click *Share* in the toolbar.
2. Keep the name that *Room name* offers, or type another, such as "Acme shop review", and choose *OK*.
3. Once the server has saved the room, its id is in the page's address, as `room=f6r2regwm7tmvgseslxbcqkivy`.
   Click the indicator: *Collaborating* shows the address to pass on to the others.

*Collaborating* lists the room's name, the server, the status, and the address, which names the room and the
server: `https://app.linked.archi/la-gram/?room=f6r2regwm7tmvgseslxbcqkivy&ws=wss://collab.example.org`. Until
the server has saved the room, it says that the room is being created instead.

The indicator at the right of the toolbar says where the model stands:

| Indicator | Means |
|---|---|
| grey dot, *Share* | **not shared** (*Not shared — click to collaborate*) |
| yellow dot, the room's name | connecting |
| green dot, the room's name, the others' initials | connected: each circle is someone in the room, in their colour |
| red dot, the room's name | disconnected from the server |
| red dot, the room's name, *not saved* | the server cannot save the room, and keeps trying ([Saving](#saving)) |

## Joining a room {#joining-a-room}

The address someone passes on opens la-gram in the room. In it, `room` is the room's id and `ws` the server.
Add `user` for the name the others see (**Guest** and three digits, without it):

```text
https://app.linked.archi/la-gram/?room=f6r2regwm7tmvgseslxbcqkivy&ws=wss://collab.example.org&user=Jane
```

Joining gives you the room's model, in place of the model you had open. The model you had is not put into the
room, so save it first (*File › Save*) if you want to keep it. Only *Share* puts a model into a room.

1. Open the address you were given.
2. The indicator turns green, and the room's model replaces the one you had.

## When a room cannot be joined {#cannot-join}

la-gram says why in a dialog, and the indicator goes back to *Share*:

| Dialog | Says | What to do |
|---|---|---|
| *Cannot join the room* | *The server at … has no room with the id …* | check the address; its `ws` must name the server that the room is on. An address from an earlier version of la-gram no longer opens the room ([below](#earlier-versions)) |
| *Cannot join the room* | *"acme-review" is not a room's id. A room's id has 16 to 64 lowercase letters, digits and hyphens.* | check the address. An address that names a room by its name, as `?room=acme-review`, is from an earlier version of la-gram ([below](#earlier-versions)) |
| *Cannot join the room* | *The server at … cannot read the room's files.* | whoever runs the server finds the reason in its log |
| *Cannot join the room*, or *Cannot share the model* | *The collaboration server at … is older than this la-gram, or is not la-gram's.* | whoever runs the server updates it |
| *Cannot join the room*, or *Cannot share the model* | *The collaboration server at … is newer than this la-gram.* | reload the page, or update la-gram |
| *Cannot share the model* | *A room with the id … exists already.* | choose *Share* again, which creates a room with another id |
| *Left the room* | *The room was replaced on the server, and your latest changes could not go into it.* | save the model (*File › Save*), which still has your changes, then join the room again |

*Left the room* comes when the server has started the room afresh from its saved model, as it does when it
has lost the room's history, and your window had changes that the server never saved. When the server had
saved all your changes, la-gram joins the room again by itself, and says nothing.

### Rooms of an earlier version {#earlier-versions}

In earlier versions of la-gram, an address named a room by its name, as `?room=acme-review`. Now each room
has an id, and the server gave each room of an earlier version a new id when it was updated. An address
with a room's old name opens no room. Ask whoever runs the server for the room's new address: the server
lists every room it moved, with the room's old name and its new address
([Rooms of earlier versions](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#rooms-of-earlier-versions)).

## Saving {#saving}

The server saves the room shortly after its edits settle. If it cannot, on a full disk say, the indicator
turns red and says *not saved*. Its tooltip says since when and why: *Room "Acme online shop" — connected,
1 other(s). The server has not saved the room since 9:46:34 PM (EACCES), and keeps trying*. *Collaborating*
says the same in *Status*. The server keeps the room in memory and tries again until it can, and the
indicator turns green again then.

1. While the indicator says *not saved*, you can go on editing: your changes still reach the others.
2. When *not saved* goes, the server has saved the room again, with every change made until then.

## Presence and locks {#presence-and-locks}

Everyone in a room publishes their name, a colour (one of eight, picked by their client), the view they
have open and what they have selected. What another person has selected is highlighted on your canvas
in their colour, and **locked**: it cannot be moved, resized, deleted or re-routed on your side until they
let go of it. The locks are soft: they last only while it is selected.

1. With two people in the room, one selects "Web shop".
2. On the other's canvas, "Web shop" is highlighted, and dragging it does nothing.

## Simultaneous edits {#simultaneous-edits}

When two people set a property that takes one value at the same moment, every client keeps the same one,
so the copies cannot drift apart. A property takes one value when it is a node's position, a name in one
language, or anything the loaded metamodels declare functional (`owl:FunctionalProperty`) or limit to
one value (`sh:maxCount 1`, `sh:uniqueLang`). The model's `dcterms:modified` keeps the later of two
stamps.

```turtle
@prefix sh: <http://www.w3.org/ns/shacl#> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .
@prefix ex: <https://example.org/acme/shapes#> .

ex:OneOwnerShape a sh:NodeShape ;
    sh:property [
        sh:path ex:owner ;
        sh:maxCount 1
    ] ;
    sh:property [
        sh:path skos:prefLabel ;
        sh:uniqueLang true
    ] .
```

With shapes like these loaded, two people giving an element an owner at once both see the same owner
afterwards, and one English name.

## Replacing a shared model {#replacing-a-shared-model}

In a room, *File › New model*, *Open…* and *Import ArchiMate exchange…* replace the model for everyone, and
ask first, *Shared model*: *This model is shared in room "Acme shop review". Start a new model replaces it for
everyone in the room.* So do moving the model to another namespace in *Model settings*, and restoring a
checkpoint.

1. In a room, choose *File › New model*.
2. *Shared model* asks: choose *Cancel* to keep the room's model.

## Leaving {#leaving}

The room keeps the model, so while you are connected, closing or reloading the tab **asks nothing**,
unsaved changes or not. To leave, close the tab, or open la-gram without `?room=` in its address. The
model you leave behind is the room's; save a copy first (*File › Save*, or Git) to keep one of your own.

1. Choose *File › Save* to keep a copy.
2. Close the tab: nothing is asked.
