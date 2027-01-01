---
title: Collaboration
description: How several people edit one la-gram model at the same time in a room, with presence, soft locks and edits that converge, and what sharing replaces.
---
# Collaboration

Several people can edit one model at the same time, in a room: every change to the model's triples
reaches everyone in it at once (Yjs, over a Hocuspocus server). Each sees the others, what they have
open, and what they have selected. A room has a name, which people see, and an id, which its address
carries. A room is on a collaboration server ([Which server](#server)).
Another program, such as a script that imports an inventory, can take part in a room too, with
[`@linked.archi/rooms-client`](https://github.com/linked-archi/la-gram/tree/main/packages/rooms-client).

!!! warning "Rooms have no authentication"

    Anyone who can reach the collaboration server can join any room on it, read the model, change it and
    [delete the room](#deleting).
    A room's id is hard to guess, but the server's HTTP interface lists every room, with its id, and serves
    their models to anyone. Run it on a network you trust, behind TLS (`wss://`), and do not share models
    there that others may not read.

## Which server {#server}

Everybody in a room is connected to the server that the room is on. la-gram uses the first of these:

1. the server that the page's address names with [`ws`](../reference/url-parameters.md#ws);
2. the server that the site names for all its visitors, in its
   [configuration file](../reference/configuration.md#rooms);
3. `ws://localhost:1234`, a server on your own computer.

Without `ws` in the address, you get the second or the third. This page calls it **the site's server**. In a
room, [*Room details…*](#room-menu) shows which server the room is on. The desktop app reads no address, so it
always uses `ws://localhost:1234`, unless it was built with a configuration file that names another server.

[Collaboration server](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#collaboration-server) says how
to run a server.

!!! warning "A link can name another server"

    If somebody sent you a link with `ws` in it, *Share* puts your model on the server that the link names. *Share
    this model* shows you that server first. Choose *Cancel* there if you do not know it.

## Share {#share}

*Share*, at the right of the toolbar, puts the model you have open into a new room. It asks for the room's
name, in *Share this model*, with the model's name in *Room name* to start with. Any name of up to 200
characters will do, and two rooms may have the same name: each new room gets an id of its own, 26 random
letters and digits.

A site that names a server can say something about it, such as who can read a room and how long the server keeps
it. *Share this model* shows that above *Room name*. If `ws` in the page's address names another server, it shows
which one instead: *The model goes to the server at collab.example.org, which the address of this page names.* The
model goes to the server only when you choose *OK*.

1. Open the model to share, and click *Share* in the toolbar.
2. Read what *Share this model* says about the server, if it says anything.
3. Keep the name that *Room name* offers, or type another, such as "Acme shop review", and choose *OK*.
4. Once the server has saved the room, its id is in the page's address, as `room=f6r2regwm7tmvgseslxbcqkivy`.
   Click the room's name in the toolbar, choose *Copy address*, and pass the address on to the others
   ([The room's menu](#room-menu)).

The indicator at the right of the toolbar says where the model stands. Outside a room it is *Share*. In a room
it is the room's name, which opens the room's menu. Words follow the name only while there is something to
know:

| Indicator | Means |
|---|---|
| grey dot, *Share* | **not shared** (*Not shared — click to collaborate*) |
| yellow dot, the room's name, *creating…* or *joining…* | la-gram is creating the room on the server, or joining it |
| green dot, the room's name, the others' initials | connected: each circle is someone in the room, in their colour |
| red dot, the room's name, *not saved* | the server cannot save the room, and keeps trying ([Saving](#saving)) |
| red dot, the room's name, *offline* | no connection to the server, which has every change of yours ([Without a connection](#offline)) |
| red dot, the room's name, *offline, changes not sent* | no connection to the server, and you have made changes that it does not have |

Point at the indicator to read the same as a sentence: *Room "Acme shop review" — 1 other(s). Everything is
saved on the server.* [*Room details…*](#room-menu) shows the sentence as *Status*. Where the toolbar has too
little room, it leaves the words after the name out ([Narrow windows](index.md#narrow-toolbar)). The dot and
the tooltip say the same at every width.

## The room's menu {#room-menu}

In a room, click the room's name at the right of the toolbar:

| Entry | Does |
|---|---|
| *Room details…* | shows the room's name, the server, the status, what the site says about its server, [the name the others see for you](#your-name) and the room's address, with a *Copy address* button |
| *Copy address* | puts the room's address on the clipboard, and says *The room's address is copied. Whoever opens it joins the room.* |
| *Leave the room* | takes your window out of the room, and leaves you the model as a copy of your own ([Leaving](#leaving)) |
| *Delete the room…* | has the server delete the room for everybody, after asking ([Deleting a room](#deleting)). The menu has it only if the room's server deletes rooms for the people in them |

The address names the room, and leaves your name out. It names the server too if that is not
[the site's server](#server):

| The room is on | *Copy address* gives |
|---|---|
| the site's server | `https://app.linked.archi/la-gram/?room=f6r2regwm7tmvgseslxbcqkivy` |
| another server, such as `wss://collab.example.org` | `https://app.linked.archi/la-gram/?room=f6r2regwm7tmvgseslxbcqkivy&ws=wss://collab.example.org` |

Until the server has saved a new room, the address leads nowhere. *Copy address* is greyed out until then, and
*Room details* says *The room is being created. Its address is shown here once the server has saved it.*

1. Click the room's name, and choose *Copy address*.
2. Paste the address into a message to the people who are to join.

A browser lets a page write to the clipboard only when the page is served over HTTPS, or from this computer.
Elsewhere la-gram shows the address in a message that stays until you close it: *Could not copy the room's
address. It is: http://la-gram.example.org/?room=f6r2regwm7tmvgseslxbcqkivy*.

## Joining a room {#joining-a-room}

A room is joined by its address. The address someone passes on opens la-gram in the room: in it, `room` is the
room's id and `ws` the server. If the address has no `ws`, the room is on [the site's server](#server).

```text
https://app.linked.archi/la-gram/?room=f6r2regwm7tmvgseslxbcqkivy&ws=wss://collab.example.org
```

Joining gives you the room's model, in place of the model you had open. The model you had is not put into the
room, so save it first (*File › Save*) if you want to keep it. Only *Share* puts a model into a room.

1. Open the address you were given.
2. *Joining the room…* covers the window until it has the room's model and [the metamodels](#metamodels) that
   the model uses.
3. The indicator turns green, and the room's model is open in place of yours.

la-gram takes the room's model as it is: joining changes nothing for the others. It opens the view you had open
if the room's model has it, else the first diagram by name.

If the server has not answered after 5 seconds, the window names it: *The server at ws://localhost:1234 has not
answered yet.* It goes on waiting until you choose *Cancel* or press ++esc++, which gives you back the window with
the model you had. A connection that breaks later does not cover the window. You can go on editing, and la-gram
connects again by itself ([Without a connection](#offline)).

### The name the others see {#your-name}

The others in a room see you under the first of these names that la-gram has:

| Name | Where it is from |
|---|---|
| the address's | [`user`](../reference/url-parameters.md#user) in the address that you opened, as `&user=Jane` |
| your own | *Name* in [*File › Settings… › You*](settings.md#you-tab) |
| your Git account's | the account that la-gram has read from GitLab or GitHub ([Git storage](git.md)) |
| **Guest** and three digits, such as *Guest 482* | made up when the page loads |

A name that you give or change in *Settings › You* while you are in a room reaches the others at once. *Room
details…* says which name they see: *The others see you as Guest 482. To give your name, choose File ›
Settings… › You.*

1. In a room, choose *File › Settings…*, and open *You*.
2. Type your name in *Name*, such as "Jane Doe", and choose *Apply*: the others see *Jane Doe* in place of
   *Guest 482*.

### A model without a view {#no-view}

A room's model can be without a view, for example when two people each delete one of its last two views at the
same moment. The tab is then called *No view* and says *This model has no view. Create a diagram to start
drawing.* Until there is a view, nothing can be drawn, and the canvas toolbar is hidden.

1. Choose *New diagram…*, name the diagram, and choose a viewpoint or *— none —*.
2. The diagram opens in your window, and in the window of everybody in the room who had no view.

## The room's metamodels {#metamodels}

A room's model says which metamodels it uses, as a file does. When you join, la-gram loads those and unloads the
others, so everybody in the room has the same palette and rules. When somebody [adds, switches](metamodels.md#add-or-switch)
or [unloads](metamodels.md#unload) a metamodel, the other windows follow and say so: *Somebody in the room changed
the model's metamodels. It now uses ArchiMate 4.0 Metamodel and Basic Metamodel.*

A metamodel that your la-gram cannot find, such as one that somebody [uploaded](metamodels.md#upload), is named in
a message that stays until you close it: *Could not load: https://acme.example/ea/metamodel#Acme. The room's model
uses it, so its elements are drawn as plain boxes here. If you have its files, upload them in the Metamodels
menu.* You can edit the model all the same, and nothing changes for those who have the metamodel.

1. Ask the person who uploaded the metamodel for its files.
2. Choose *Metamodels › Upload metamodel or asset files…*, and add them. The plain boxes get the metamodel's look.

## When a room cannot be joined {#cannot-join}

la-gram says why in a dialog, and the indicator goes back to *Share*:

| Dialog | Says | What to do |
|---|---|---|
| *Cannot join the room* | *The server at … has no room with the id …. The room may have been deleted.* | check the address that you were given. If the room is on another server, `ws` in the address has to name that server. Some servers delete a room that nobody has changed for some days, and somebody who was in the room can have [deleted it](#deleting). An address from an earlier version of la-gram no longer opens the room ([below](#earlier-versions)) |
| *Cannot join the room* | *"acme-review" is not a room's id. A room's id has 16 to 64 lowercase letters, digits and hyphens.* | check the address. An address that names a room by its name, as `?room=acme-review`, is from an earlier version of la-gram ([below](#earlier-versions)) |
| *Cannot join the room* | *The server at … cannot read the room's files.* | whoever runs the server finds the reason in its log |
| *Cannot join the room*, or *Cannot share the model* | *"localhost:1234" is not the address of a collaboration server. The address has to start with ws:// or wss://, as in wss://collab.example.org.* | correct [`ws`](../reference/url-parameters.md#ws) in the address of the page, here to `ws=ws://localhost:1234` |
| *Cannot join the room*, or *Cannot share the model* | *The browser does not let this page connect to the collaboration server at ws://localhost:1234.* | a page on `https://`, such as app.linked.archi, needs a server whose address starts with `wss://`. Name it with [`ws`](../reference/url-parameters.md#ws) in the address of the page, as in `ws=wss://collab.example.org`. Whoever runs the site can name one for everybody ([`rooms`](../reference/configuration.md#rooms)) |
| *Cannot join the room*, or *Cannot share the model* | *The browser does not let this page connect to wss://collab.example.org. The site's Content-Security-Policy does not allow it. …* | whoever runs the site that you opened la-gram on can allow the server ([Hosting the web app](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#collaboration-behind-tls)) |
| *Cannot join the room*, or *Cannot share the model* | *The collaboration server at … is older than this la-gram, or is not la-gram's.* | whoever runs the server updates it |
| *Cannot join the room*, or *Cannot share the model* | *The collaboration server at … is newer than this la-gram.* | reload the page, or update la-gram |
| *Cannot share the model* | *The server at … gives this reason: The model has 55,909 triples, and this server takes 20,000 at most.* | whoever runs the server can let it take larger models. Or share a smaller model |
| *Cannot share the model* | *The server at … gives this reason: The model is larger than the server takes.* | the model has too many bytes, most likely because of its pictures. Take out some pictures, or use smaller ones. Whoever runs the server can also let it take larger models |
| *Cannot share the model* | *The server at … gives this reason: This server takes 1,000 rooms at most, and it has that many now. It deletes a room that nobody has changed for 14 days, so try again later.* | try again on another day, or ask whoever runs the server to make place |
| *Cannot join the room*, or *Cannot share the model* | *The server at … gives this reason:* and then another reason | the reason is in the server's own words. If they do not say what to do, ask whoever runs the server |
| *Cannot share the model* | *A room with the id … exists already.* | choose *Share* again, which creates a room with another id |
| *Left the room* | why your window is no longer in the room that it was in | choose how to go on ([below](#left-the-room)) |
| *Left the room* | *The room "…" does not say what its model is (it has no arch:Model), so la-gram cannot edit it.* | what the room holds is open in your window as a copy, completed as a file is when you open it. If the dialog also says that some of the room's lines are damaged, whoever runs the server can correct them |

### Left the room {#left-the-room}

The server can refuse your window later too, when the window connects again after a time without a connection, or
when it sends a change. The window then leaves the room, and keeps the model with everything that you changed. *Left
the room* says why, and offers the ways on that can work:

| *Left the room* says | What happened | It offers |
|---|---|---|
| *The room was replaced on the server, and your latest changes could not go into it.* | the server started the room afresh from its saved model, as it does when it has lost the room's history. la-gram tells you only if your window had changes that the server never saved. Otherwise it joins the room again by itself | *Save a copy…*, *Create a new room*, *Join the room again* |
| *Your latest changes are too large for the server at …, so they could not go into the room.* | you changed more at once than the server takes, for example with a large import | *Save a copy…*, *Join the room again* |
| *The server at … no longer has the room.* | the room was deleted on the server | *Save a copy…*, *Create a new room* |
| *Ana deleted the room.* | somebody who was in the room chose [*Delete the room…*](#deleting). A person who showed no name there is *Somebody* | *Save a copy…*, *Create a new room* |
| *The collaboration server at … is newer than this la-gram.*, or *… is older than this la-gram, or is not la-gram's.* | the server got another version while your window was open | *Save a copy…* |
| *The server at … gives this reason:* and then the reason | the server has another reason, and gives it in its own words | *Save a copy…*, *Create a new room*, *Join the room again* |
| a sentence from [the table above](#cannot-join), such as *The server at … cannot read the room's files.* | the table above says it | *Save a copy…*, *Create a new room*, *Join the room again* |

| Button | Does |
|---|---|
| **Save a copy…** (the default) | saves the model with your changes, as *File › Save* does. *Left the room* then comes back if it offers another way on |
| *Create a new room* | asks for the room's name, as [*Share*](#share) does, and puts the model with your changes into a new room. The room that you were in stays as it is, for the others |
| *Join the room again* | gives you the room's model in place of the one in the window. If the room does not have your latest changes, *Join the room again* asks first: *Joining replaces the model in this window with the room's. Your latest changes, which the room does not have, are lost unless you have saved a copy.* *Cancel* shows *Left the room* again |
| *Close* | leaves the window outside the room, with the model as a copy of your own. The page's address still names the room, so reloading the page joins the room again. After *Ana deleted the room.*, the address no longer names it |

1. In *Left the room*, choose *Save a copy…*: la-gram saves the model, and shows *Left the room* again.
2. Choose *Join the room again*, and *Join the room again* once more to confirm: the window has the room's
   model, without your latest changes.

### Rooms of an earlier version {#earlier-versions}

In earlier versions of la-gram, an address named a room by its name, as `?room=acme-review`. Now each room
has an id, and the server gave each room of an earlier version a new id when it was updated. An address
with a room's old name opens no room. Ask whoever runs the server for the room's new address: the server
lists every room it moved, with the room's old name and its new address
([Rooms of earlier versions](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#rooms-of-earlier-versions)).

Everybody in a room needs la-gram 0.7.0 or later. An earlier version shows the room as connected, but nothing
that is changed there reaches the others. If you do not see what somebody changes, ask which version
*la-gram › About la-gram* shows in their window. They get the new version by reloading la-gram's page, or by
updating the desktop app.

## Saving {#saving}

The server saves the room shortly after its edits settle, and at the latest 10 seconds after a change. The
indicator's tooltip says how far your own changes have got: *Saving your changes.* until the server has saved
every one of them, and *Everything is saved on the server.* from then on.

If the server cannot save, on a full disk say, the indicator turns red and says *not saved*. Its tooltip says
since when and why: *Room "Acme online shop" — 1 other(s). The server has not saved the room since 9:46:34 PM
(EACCES), and keeps trying.* *Room details…* says the same in *Status*. The server keeps the room in memory and tries
again until it can, and the indicator turns green again then.

1. While the indicator says *not saved*, you can go on editing: your changes still reach the others.
2. When *not saved* goes, the server has saved the room again, with every change made until then.

### When the model is too large for the server {#too-large}

A server takes models up to a certain size. If the model grows larger than that in the room, the server does not save
the room, and the tooltip gives the reason: *Room "Landscape" — 0 other(s). The server has not saved the room since
3:18:39 PM, and gives this reason: The model has 20,002 triples, and this server takes 20,000 at most. The server saves
the room once the model is small enough.* You can all go on editing, and each window has the whole model.

!!! warning "Save the model to a file before you leave such a room"

    When everybody has left it, the room goes back to what the server saved last.

1. Choose *File › Save*, so that a file has the model with every change.
2. Undo what made the model so large, such as an import, or delete what you do not need. When *not saved* goes, the
   server has saved the room.
3. If the model has to be so large, ask whoever runs the server to let it take larger models, and keep la-gram open
   until they have. The window connects again by itself, and sends your changes.

## Without a connection {#offline}

When the window loses its connection to the server, the indicator turns red and says *offline*. You can go on
editing. la-gram keeps your changes in the window, tries to connect again by itself, and sends them once the
server answers. While the window has changes that the server does not have, the indicator says *offline,
changes not sent*. The tooltip is the same for both: *Room "Acme shop review". No connection to the server.
Your changes are kept in this window and sent once the server answers.*

1. While the indicator says *offline*, rename "Web shop" to "Web store": the indicator says *offline, changes
   not sent*.
2. Once the server answers, the indicator turns green, and the others see "Web store".

Without a connection you and the others do not see each other, and what one of you has selected is not
[locked](#presence-and-locks) for the other. As soon as the connection is back, you see each other again. If your
connection ends without the server noticing, as when you close your laptop, the others go on seeing you for about
half a minute, and what you had selected stays locked for them until then.

!!! warning "Changes not sent are in this window alone"

    Until the server has them, your changes are nowhere but in this window. la-gram asks before the window
    closes ([Closing the window](#closing)), and *File › Save* writes the model with them to a file.

## Presence and locks {#presence-and-locks}

Everyone in a room publishes their name, a colour (one of eight, picked by their client), the view they
have open and what they have selected. What another person has selected is highlighted on your canvas
in their colour, and **locked**: you cannot move it, resize it, delete it, re-route it or change its type
until they let go of it. The locks are soft: they last only while it is selected.

An action that would change something locked changes nothing, and la-gram says who has what selected:
*Ana has "Web shop" selected.* It says so wherever the action starts: on the canvas, in its pad and its
menus, with the keyboard, in the toolbar, in the model tree and in the *Properties* tab, and in every tab
and pane. An element that is locked when you select it shows no handles for resizing it.

1. With two people in the room, Ana selects "Web shop".
2. On Ben's canvas, "Web shop" is highlighted. Ben drags it: it stays where it is, and la-gram says *Ana
   has "Web shop" selected.*
3. Ben right-clicks "Web shop" in the model tree and chooses *Delete from model…*: la-gram says the same,
   and does not ask him to confirm.

An action counts what it would take along:

| Action | Changes nothing while somebody else has selected |
|---|---|
| [moving](canvas.md#move-resize-bend) an element or a group | it, or something drawn inside it |
| moving an element into another ([Nesting](canvas.md#nesting)) | also the line between the two, which the nesting replaces |
| resizing an element; bending or reconnecting a line | it |
| *Delete from view*, ++delete++ and *Cut* ([Delete](canvas.md#delete)) | it, something drawn inside it, or a line that ends on it |
| *Delete from model…* | it, one of its relationships, or anything that *Delete from view* would count for it on the open diagram |
| the [arrange buttons and dialogs](canvas.md#tidy-a-diagram), a [line shape](canvas.md#line-shape) and the [drawing order](canvas.md#order) | an element or a line that the step would change |
| [*Arrange view…*](canvas.md#arrange-view) | an element that it would place |
| [*Change type…*](properties.md#change-type) | the element or the relationship |
| ✕ in a [catalog](catalog-and-matrix.md) | the element |
| [*Delete view*](models-and-views.md#delete-a-view) | the view, in their model tree; a reference to it in another view; or a relationship with it |

A relationship without a name is named by its two ends, as the model tree lists it: *Ana has "Orders →
Billing" selected.* If the action would change several locked things, la-gram names the first and counts
the rest: *Ana has "Billing" and 2 others selected.*

A dialog takes time, so la-gram asks the lock again once you have answered it. If Ana selects "Web shop"
while *Delete from model…* asks Ben to confirm, his *Delete from model* deletes nothing, and la-gram says
*Ana has "Web shop" selected.*

**Not locked:**

- **Names, looks and other properties.** Two people can edit them for one element at the same moment
  ([Simultaneous edits](#simultaneous-edits)).
- **A line that follows its element.** You can move an element whose relationship somebody else has
  selected, and the line follows. One selected line would otherwise hold both of its elements.
- **A new relationship** to or from a locked element, and a group that grows around what you put into it.
- **Undo and Redo.** They take back your own step, and keep what others have changed since
  ([Undo after a change from elsewhere](canvas.md#undo-after-others)).
- **What replaces the model for everyone** and asks first, such as *File › New model* and *Open…*
  ([Replacing a shared model](#replacing-a-shared-model)).

*Delete view* on a view that somebody else has open is a question, not a refusal, and the question names
them: *Delete the view "Deployment"? Ana has it open.*

A selection takes a moment to reach the others, so two people can still change one thing at the same
moment. [Simultaneous edits](#simultaneous-edits) says what la-gram does then.

## Simultaneous edits {#simultaneous-edits}

Some changes make sense only whole, and la-gram settles each of them as one: a node's position and size, a
line's bend points, the two shapes a line is drawn between, the two elements a relationship connects, and a
concept's types. When two people make such a change to the same thing at the same moment, for example while
one of them has no connection, everyone ends with what one of them did, never a mix of the two.

1. With two people in the room, the server stops, and each of them moves "Web shop": one to the right, the
   other down.
2. Once the server is back, "Web shop" is where one of them put it, on both screens.

A relationship that one person reconnects at its source while another reconnects it at its target ends
between the two elements that one of them chose, and its line is drawn between those two. The same holds
when one person changes a relationship's type while another reconnects one end of its line. Everyone ends
with the type and the ends that one of them chose, and the line is drawn between the elements that the
relationship connects. A rename or a change of style made at the same moment is kept as well.

A relationship that one person draws on a second diagram while another reconnects it ends between the
elements that one of them saw: it is reconnected, or it is as it was. Either way each of its lines is
drawn between those two elements. A diagram that does not show one of them loses its line. When a
reconnection is lost, each line that it had laid out goes back to the route that it had before. A diagram
that did not show the element that the relationship was reconnected to has lost the relationship's line by
then. Draw it again with [*Draw relationships…*](canvas.md#draw-relationships-later) in the right-click
menu.

When two people set a property that takes one value at the same moment, every client keeps the same one,
so the copies cannot drift apart. A property takes one value when it is a name in one language, or anything
the loaded metamodels declare functional (`owl:FunctionalProperty`) or limit to one value (`sh:maxCount 1`,
`sh:uniqueLang`). The dates that la-gram writes with each edit, such as `dcterms:modified`, keep the later
of the two.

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

### Changes while you type {#while-you-type}

Others can change the model while you type in the *Properties* tab or in a cell of a
[catalog](catalog-and-matrix.md#catalog). The field that you type in keeps your text, and the list or table
around it stays as it is. When you leave the field, your text is saved, and the list or table shows what the
others have changed.

If somebody has changed or deleted the same value by then, the result depends on the property:

| Property | When you leave the field |
|---|---|
| takes one value, such as a name in one language or a colour | your text replaces the other person's value |
| takes several values, such as a definition or a custom property | both values are listed; delete the one that you do not want |
| was deleted | it is listed again, with your text |

If somebody deletes the element itself, your text goes with it. In a catalog, the cell closes, and a message
says that the text was not written. If somebody deletes the catalog, the text that you have typed so far is
saved.

1. With Ana in the room, select "Web shop", click into *Definition*, and type "Where customers ". Stay in the
   field.
2. Ana renames "Web shop" to "Online shop". Your field keeps its text, and *Name* above it still says "Web shop".
3. Type "place their orders." and click outside the field. *Definition* has the whole sentence, and *Name* says
   "Online shop".

### Something deleted while you change it {#deleted-meanwhile}

A deletion stands. If one person deletes something while another changes it, it stays deleted, and what
the other person did to it at that moment goes with it. la-gram removes what the deletion would have
removed, had the other change been there first: *Delete from model…* takes the element's new name, a box
that it was given on another diagram and a relationship drawn to it; *Delete from view* takes the new
place of its box and a line drawn to that box; [*Delete view*](models-and-views.md#delete-a-view) takes
what was moved, bent or drawn on the view.

1. With two people in the room, Ben has no connection, and renames "Web shop" to "Web store".
2. Meanwhile Ana chooses *Delete from model…* for "Web shop".
3. Once Ben's window has its connection again, "Web shop" is deleted on both screens, with nothing left of
   "Web store", and Ben's window says what he lost.

Only what belongs to the deleted thing goes. The model keeps an element or a relationship that the other
person made on a view that was deleted at that moment, and it keeps a new name of an element that was
only taken off a view.

An [overlay](canvas.md#several-overlays) that somebody deletes goes with everything that you made in it at that moment:
a note, a highlight, a new name. A note that was somewhere else before, and that you moved into the overlay at that
moment, is kept. It goes back to where it was, which is another overlay or the diagram.

### Your change was lost {#lost-changes}

One of the two windows puts the model right: the one whose change reaches the server last, which after a
time without a connection is the window that was offline. If that window's person is the one whose change
is lost, la-gram tells them in a message that stays until they close it. The other person sees an
ordinary change, and so does a person whose change was lost when the other window put the model right.
Changes to different things are all kept, and nobody gets a message: when each of you moves another box of
one diagram, for example, or when one of you renames an element and the other describes it.

| What happened | The message |
|---|---|
| somebody deleted what you changed | *Ana deleted "Web shop" while you renamed it.* |
| somebody took off a view what you changed there | *Ana removed "Web shop" from "Deployment" while you moved it.* |
| somebody deleted the view that you changed | *Ana deleted the diagram "Deployment" while you changed it.* |
| somebody deleted the overlay that you changed | *Ana deleted the annotations "Team workshop" while you changed them.* |
| the same, and you had moved something into it | *Ana deleted the annotations "Team workshop" while you changed them. What you moved there is back where it was.* |
| both of you moved a box, and yours is not kept | *Ana moved "Web shop" at the same moment. It is where Ana put it.* |
| both of you resized a box | *Ana resized "Web shop" at the same moment. It has the size that Ana gave it.* |
| both of you gave it a name | *Ana renamed "Web store" at the same moment. It has the name that Ana gave it.* |
| both of you renamed an overlay | *Ana renamed the annotations "Team workshop" at the same moment. They have the name that Ana gave them.* |
| both of you changed it in another way, such as a line's bends | *Ana changed the relationship from "Orders" to "Billing" at the same moment. It is as Ana left it.* |
| you drew a line for a relationship that was reconnected, on a diagram that does not show its new end | *Ana changed the relationship from "Orders" to "Billing" at the same moment. Your line for it was removed, because its diagram does not show what it connects now.* |

The messages about something deleted say what you did: *renamed it*, *moved it*, *resized it*, *added it to a diagram*,
*connected a relationship to it*, or *changed it* for anything else. A relationship without a name is named
by its two ends. A person whom your window never saw in the room is *Somebody*.

Several changes that were lost at once are listed in one message, by name: *Ana changed 2 things at the
same moment as you, and your changes to them were lost: "Billing" (moved) and "Web shop" (deleted).* So is
everything that was lost while your window had no connection: *While you were offline, Ana changed
something that you changed too, and your change to it was lost: "Web store" (deleted).* A message names
eight things at most, and counts the rest: *… and 3 more*.

### Something deleted while you drag it {#drag-ended}

Dragging a box does not select it until you let go of it. A box that was not selected before is therefore
not [locked](#presence-and-locks) for the others during the drag, and somebody else can delete it. The drag
then ends as with ++esc++, nothing is changed, and la-gram says who deleted it: *Ana deleted "Web shop" while
you were dragging it.*

The same holds for a box that you are resizing, a line that you are bending, reconnecting or drawing, an
element that you are dragging something onto (*… while you were dragging something onto it.*), an element
that you are placing from the model tree, and the diagram itself: *Ana deleted the diagram "Deployment"
while you were dragging on it.* If the element is still in the model and only its box is gone, the message
says *removed "Web shop" from the diagram*.

## Replacing a shared model {#replacing-a-shared-model}

In a room, *File › New model*, *Open…* and *Import ArchiMate exchange…* replace the model for everyone, and
ask first, *Shared model*: *This model is shared in room "Acme shop review". Start a new model replaces it for
everyone in the room.* So do moving the model to another namespace in *Model settings*, and restoring a
checkpoint.

1. In a room, choose *File › New model*.
2. *Shared model* asks: choose *Cancel* to keep the room's model.

## Leaving {#leaving}

*Leave the room*, in [the room's menu](#room-menu), takes your window out of the room. The window keeps the
model as a copy of your own: *You left the room "Acme shop review". This window keeps the model as a copy of your
own, and what you change in it stays here.* The room keeps its model, for the others and for you when you join
again.

1. Click the room's name, and choose *Leave the room*.
2. The indicator is *Share* again, and `room` is gone from the page's address, so reloading the page does not
   join the room again. The rest of the address stays, `ws` included.
3. To keep the copy, save it (*File › Save*, or Git). *Share* puts it into a new room, on the same server.

While the room may lose changes of yours, *Leave the room* asks first, and *Cancel* keeps the window in the
room:

| When | *Leave the room* says |
|---|---|
| the server has not received every change of yours, as while the indicator says *offline, changes not sent* | *Your last changes have not reached the room. If you leave now, the room does not get them. This window keeps them, in its copy of the model.* |
| the server cannot save the room (*not saved*), and has changes of yours that it has not saved | *The server cannot save the room at the moment, so the room may lose your last changes. This window keeps them, in its copy of the model.* |

A change that you made without a connection counts as not received until the server has saved it, which takes
up to 10 seconds once the connection is back. The indicator's tooltip then says *Everything is saved on the
server.*

### Closing the window {#closing}

Closing the tab leaves the room too. The room keeps the model, so closing or reloading the tab **asks
nothing** while the server has your changes, whether you have saved the model to a file or not. In the two
cases of the table above, the room may lose changes of yours, and the browser asks first, in its own words.
The desktop app asks in its own dialog ([Desktop app](../getting-started/desktop.md#unsaved-changes)).

1. While the indicator says *offline, changes not sent*, close the tab: the browser asks whether to leave the
   page. Stay on it.
2. Once the indicator is green again and its tooltip says *Everything is saved on the server.*, close the
   tab: nothing is asked.

Outside a room, the tab asks when the model has unsaved changes ([Unsaved changes](files.md#unsaved-changes)).
That holds after *Leave the room* and after [a room was deleted](#deleting), when no room gets what you change,
and until the server has saved a room that you have just created with *Share*.

## Deleting a room {#deleting}

*Delete the room…*, in [the room's menu](#room-menu), has the server delete the room for everybody. The server then
keeps nothing of the room, and the room's address opens nothing. Every window that is in the room keeps the model
that it has, as a copy. To take only your own window out of a room, choose [*Leave the room*](#leaving) instead.

Everybody who is in a room can delete it, because whoever has a room's address can change everything in the room
anyway. la-gram asks first, in *Delete the room*: *Delete the room "Acme shop review"? The server at
collab.example.org deletes the room for everybody, and its address stops working. This cannot be undone. Every
window that is in the room keeps the model.*

1. Click the room's name, and choose *Delete the room…*.
2. Check the room's name and the server in the question, and choose *Delete the room*.
3. la-gram says *The room "Acme shop review" is deleted. This window keeps the model as a copy of your own.* The
   indicator is *Share* again, and `room` is gone from the page's address.
4. To keep the copy, save it (*File › Save*, or Git). *Share* puts it into a new room, which has a new address.

The others in the room read who deleted it, in [*Left the room*](#left-the-room): *Ana deleted the room. The model is
still in this window, which is no longer in the room. You can save the model as a file, or share it as a new room.*
A window with la-gram 0.7.0 says *The server at … no longer has the room.* instead. Whoever opens the room's address
later reads *Cannot join the room* ([When a room cannot be joined](#cannot-join)).

| In the room's menu, *Delete the room…* | Means |
|---|---|
| is missing | the room's server does not delete rooms for the people in them: it is an earlier version, or whoever runs it has switched that off. Ask them to delete the room |
| is greyed out | the server has not saved the new room yet, or your window has no connection to the room. Point at the entry to read which |

If the server cannot delete the room, *Cannot delete the room* gives the server's reason, and the room stays as it
is. If the server does not answer within 30 seconds, for example because your window lost its connection at that
moment, *Cannot delete the room* says that it is not known whether the room is deleted. If your window is still in the
room after that, choose *Delete the room…* again.

!!! warning "A deleted room does not come back"

    The model is then only in the windows that were in the room, and in the files that people have saved. Whoever
    runs the server may also have a copy of its rooms from before. Save the model (*File › Save*) before you close
    the window, if you may need it again.
