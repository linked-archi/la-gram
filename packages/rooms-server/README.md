# rooms-server

The server for rooms in [la-gram](https://app.linked.archi/la-gram/docs/). In a room, several people edit one
architecture model at the same time ([Collaboration](https://app.linked.archi/la-gram/docs/guide/collaboration/)).
The server holds the model of each room, passes every change to the others in the room, and saves the model in
files.

**The server checks nobody.** Whoever reaches its port can read, change, empty and delete every room. That is why
it listens only on the computer that it runs on, until you tell it otherwise. For a team, put a proxy in front of it
that lets only the team in ([Run it for a team](#run-it-for-a-team)).

- [Try it](#try-it)
- [Settings](#settings)
- [How much memory it needs](#how-much-memory-it-needs)
- [Run it for a team](#run-it-for-a-team)
- [Commands](#commands)
- [Back up the rooms](#back-up-the-rooms)
- [Update the server](#update-the-server)
- [Which la-gram works with it](#which-la-gram-works-with-it)
- [When something goes wrong](#when-something-goes-wrong)

## Try it

You need Node.js 22 or later.

```console
$ npx @linked.archi/rooms-server
[rooms-server] 0.1.0, protocol 2: ws://localhost:1234, rooms in /home/ana/data/rooms
```

The server runs until you stop it with Ctrl+C, and it saves every room before it ends. Started again in the same
folder, it has the same rooms.

Which la-gram can use a server on your own computer depends on where that la-gram comes from:

- **The desktop app** uses the server at `ws://localhost:1234`. Choose *Share* in its toolbar.
- **A la-gram on an `http:` page**, such as one that you serve on your own computer, uses `ws://localhost:1234` too,
  unless its address or its site names another server ([The address](#the-address)).
- **A la-gram on an `https:` page**, such as app.linked.archi, connects to `wss:` addresses only. The server needs a
  [proxy with TLS](#the-proxy) for it.

## Settings

The settings are environment variables:

| Variable | What it sets | Default |
|---|---|---|
| `PORT` | the TCP port that the server listens on | `1234` |
| `HOST` | the address that the server listens on. Only this computer reaches `127.0.0.1`. With `0.0.0.0`, every network that the computer is in reaches the server | `127.0.0.1` |
| `DATA_DIR` | the folder with the rooms. The server creates it if it is missing | `data/rooms` in the folder where you start the server |
| `MAX_TRIPLES` | the largest number of triples that the model of a room can have. A larger model needs [more memory](#how-much-memory-it-needs) | `100000` |
| `MAX_ROOMS` | the largest number of rooms on the server | no limit |
| `DELETE_AFTER_DAYS` | the number of days after which the server deletes a room that nobody has changed | rooms are not deleted |
| `DELETABLE_BY` | who can delete a room while they are in it, with *Delete the room…* in la-gram: `everybody` or `nobody` | `everybody` |

With another `HOST`, the server says what that means:

```console
$ PORT=4000 HOST=0.0.0.0 DATA_DIR=/srv/rooms npx @linked.archi/rooms-server
[rooms-server] 0.1.0, protocol 2: ws://localhost:4000, rooms in /srv/rooms
[rooms-server] Whoever can reach this port can read and change every room, because the server checks nobody.
```

`MAX_TRIPLES`, `MAX_ROOMS` and `DELETE_AFTER_DAYS` are limits, for a server that many people can reach. The server also
says which of them you have set:

```console
$ MAX_TRIPLES=20000 MAX_ROOMS=1000 DELETE_AFTER_DAYS=14 DATA_DIR=/srv/rooms npx @linked.archi/rooms-server
[rooms-server] 0.1.0, protocol 2: ws://localhost:1234, rooms in /srv/rooms
[rooms-server] The model of a room can have 20,000 triples at most. There can be 1,000 rooms at most. A room that nobody has changed for 14 days is deleted.
```

When people meet a limit, la-gram shows them the server's words. For example, somebody who shares a model that is too
large reads *The model has 55,909 triples, and this server takes 20,000 at most.* What each limit does exactly is in
[Limits](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#limits) in *Hosting la-gram*.

**A deleted room does not come back.** If the server has rooms already, make [a copy of them](#back-up-the-rooms) before
you set `DELETE_AFTER_DAYS`. The server deletes the old ones as soon as it has started.

**Everybody who is in a room can delete it**, with *Delete the room…* in the room's menu of la-gram. The server checks
nobody, and whoever is in a room can empty it anyway. So a person who shared a model by mistake can take it back without
writing to you. If rooms are to be deleted only by their age and by you, set `DELETABLE_BY=nobody`. la-gram's menu then
has no such entry. [Deleting a room](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#deleting-a-room) in
*Hosting la-gram* says what the server does when somebody deletes a room.

## How much memory it needs

While somebody is in a room, the server has the room's whole model in its memory. The table has the most memory that the
server held with one room, while somebody created the room and changed its model (Node.js 22):

| Triples | Elements | Memory |
|---|---|---|
| 5,000 | 150 | 210 MB |
| 20,000 | 600 | 280 MB |
| 50,000 | 1,500 | 410 MB |
| 100,000 (the default limit) | 3,000 | 640 MB |
| 200,000 | 6,000 | 920 MB |

- **More rooms:** each further room that somebody was in at the same time added 6 MB with 5,000 triples, 17 MB with
  20,000, and 75 MB with 100,000. A room that nobody is in needs no memory.
- **More people:** each further person in a room added less than 2 MB.

## Run it for a team

Run the server's container image on a computer that is always on, and put a proxy in front of it.

### The image

```sh
docker run --detach --name rooms --restart unless-stopped \
  --publish 127.0.0.1:1234:1234 --volume rooms:/data \
  ghcr.io/linked-archi/rooms-server:0
```

The same with Docker Compose, in `compose.yaml`:

```yaml
services:
  rooms:
    image: ghcr.io/linked-archi/rooms-server:0
    restart: unless-stopped
    ports:
      - 127.0.0.1:1234:1234
    volumes:
      - rooms:/data

volumes:
  rooms:
```

- **The volume** at `/data` keeps the rooms, in `/data/rooms`. Without a volume of your own, the rooms are gone when
  the container is removed.
- **The port** is published at `127.0.0.1`, so only this computer reaches it, and the proxy runs there. With
  `--publish 1234:1234`, whoever reaches the computer can read and change every room.
- **The limits** are environment variables. Add them to the command, as in `--env MAX_TRIPLES=20000`, or list them
  under `environment:` in the Compose file.
- **The memory** that you give the container has to be enough for [the models](#how-much-memory-it-needs). With
  `--memory 1g`, five rooms of 100,000 triples were open at the same time, and a sixth one ended the server. Without
  `--memory`, the container can use all the memory of the computer.
- **The restart policy** starts the server again after a crash and after the computer has restarted. It also helps
  when you replace a container that was killed. The killed server leaves a lock on the rooms, and the new one can
  start once the lock is 30 seconds old. Docker tries until it can, which takes about a minute.
- **A folder instead of a volume** works too: `--volume /srv/rooms:/data`. The server runs as the user with the
  number 1000, so this user needs to be allowed to write there: `sudo chown 1000:1000 /srv/rooms`.
- **The health check** asks every 30 seconds whether the server answers. `docker ps` shows the result.
- **Tags:** each version (`0.1.0`), its major version (`0`) and `latest`, for `linux/amd64` and `linux/arm64`.

### The proxy

The proxy adds what the server does not have: TLS, and a check of who may come in. It also has to pass WebSocket
connections on. *Hosting la-gram* has [the rules for nginx](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#tls-in-front-of-it),
and says [what the server does not check](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#security).

### The address

People open la-gram with the server's address in `ws`:

```text
https://app.linked.archi/la-gram/?ws=wss://collab.example.org
```

*Share* then makes a room on that server. The room's menu, under its name in the toolbar, has *Copy address*, which
gives the address for the others.

If you host la-gram yourself, name the server in the file `la-gram.config.json` beside la-gram's page. Then nobody
needs `ws` in an address:

```json
{
  "rooms": {
    "server": "wss://collab.example.org",
    "notice": ["Everybody in Acme's network can read and change every room."]
  }
}
```

People read the `notice` before they share a model, and in *Room details…*. The
[configuration reference](https://app.linked.archi/la-gram/docs/reference/configuration/#rooms) has the details.

## Commands

With a command after its name, `rooms-server` does not start the server. It works on the folder with the rooms, and
`DATA_DIR` names the folder as it does for the server. Stop the server first: while a server uses the folder, a
command changes nothing and says so.

| Command | What it does |
|---|---|
| `compact <id>` | makes a room's `state.yjs` small again. The file holds the history of every edit, so it grows while people work. The model stays as it is |
| `restore <id> <folder>` | puts a room back as it is in a copy of its folder |
| `delete <id>` | deletes a room, with everything that the server keeps of it. Only [a copy](#back-up-the-rooms) still has the room then |
| `migrate` | moves the rooms of a server from before la-gram 0.7.0 into folders. The server also does this by itself when it starts |
| `help` | prints the commands and the settings |
| `--version` | prints the version |

```sh
npx @linked.archi/rooms-server compact f6r2regwm7tmvgseslxbcqkivy
```

With the image, run the command in a second container on the same volume:

```sh
docker stop rooms
docker run --rm --volume rooms:/data ghcr.io/linked-archi/rooms-server:0 \
  rooms-server compact f6r2regwm7tmvgseslxbcqkivy
docker start rooms
```

With Compose, the second command is
`docker compose run --rm rooms rooms-server compact f6r2regwm7tmvgseslxbcqkivy`.

The id is the one in the room's address, after `room=`. It is also the name of the room's folder.
[Commands](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#commands) in *Hosting la-gram* shows each
command at work.

## Back up the rooms

The server keeps everything in the folder with the rooms. Stop the server, copy the folder, and start the server
again:

```sh
docker stop rooms
docker cp rooms:/data/rooms rooms-copy
docker start rooms
```

The copy has a folder for each room. This puts one room back as it is in the copy:

```sh
docker stop rooms
docker run --rm --volume rooms:/data --volume "$PWD/rooms-copy:/copy:ro" ghcr.io/linked-archi/rooms-server:0 \
  rooms-server restore f6r2regwm7tmvgseslxbcqkivy /copy/f6r2regwm7tmvgseslxbcqkivy
docker start rooms
```

To put all of them back, start a server on a new volume with the copy in it, as the end of the next section shows.

- **With `DELETE_AFTER_DAYS`**, a room that `restore` has put back counts as changed on that day. A folder that you put
  back by hand keeps its old date, so the server may delete the room again when it starts.
- **A copy still has the rooms that were deleted since.** If a room has to be gone everywhere, delete its folder in your
  copies too.

## Update the server

1. Look at [the table below](#which-la-gram-works-with-it). The new version has to speak the protocol of the la-gram
   that your team uses.
2. Stop the server. It saves every room before it ends.
3. Copy the folder with the rooms, as above.
4. Start the new version on the same folder. The windows that are open connect again by themselves, and send what
   people changed meanwhile.

```sh
docker pull ghcr.io/linked-archi/rooms-server:0
docker stop rooms
docker cp rooms:/data/rooms rooms-copy
docker rm rooms
docker run --detach --name rooms --restart unless-stopped \
  --publish 127.0.0.1:1234:1234 --volume rooms:/data \
  ghcr.io/linked-archi/rooms-server:0
```

**Keep the copy.** A new version may write a room's files in a new way, and an older server does not open such a
room. If you have to go back, start the old version on a new volume with the copy in it. It has the rooms as they
were when you made the copy:

```sh
docker rm --force rooms
docker run --rm --user root --volume rooms-before:/data --volume "$PWD/rooms-copy:/copy:ro" \
  ghcr.io/linked-archi/rooms-server:0.1.0 \
  sh -c 'cp -R /copy/. /data/rooms && chown -R node:node /data/rooms'
docker run --detach --name rooms --restart unless-stopped \
  --publish 127.0.0.1:1234:1234 --volume rooms-before:/data \
  ghcr.io/linked-archi/rooms-server:0.1.0
```

## Which la-gram works with it

la-gram and the server work together when they speak the same protocol. The server prints its protocol's number
when it starts.

| rooms-server | Protocol | la-gram and rooms-client |
|---|---|---|
| 0.1.0 | 2 | 0.7.0 and later |
| 0.2.0 | 2 | 0.7.0 and later |

la-gram 0.6.0 and earlier speak protocol 1, and this server refuses them. Those versions do not say so. They show the
room as connected, but nothing that somebody changes there reaches the others. So when you replace a server from before
la-gram 0.7.0, ask everybody to reload la-gram's page, or to update the desktop app.

*Delete the room…* needs rooms-server 0.2.0 or later, and la-gram 0.7.1 or later. If one of the two is an earlier
version, la-gram's menu has no such entry, and everything else works as before.

Other programs join a room with [`@linked.archi/rooms-client`](https://github.com/linked-archi/la-gram/tree/main/packages/rooms-client).
It has la-gram's version number.

A new protocol comes to the server one release of la-gram before la-gram uses it. If you update the server whenever
a new la-gram comes out, everybody can always join.

## When something goes wrong

| What you see | Why | What to do |
|---|---|---|
| Others cannot connect, but la-gram on the server's own computer can | the server listens on `127.0.0.1` | for a team, set up [the proxy](#the-proxy). In a network where you trust everybody, set `HOST=0.0.0.0` |
| `Port 1234 is already in use, so the server does not start.` | another program has the port, perhaps another rooms-server | stop that program, or set `PORT` to another port |
| `This computer has no address …, so the server does not start.` | `HOST` is not an address of this computer. Some shells and tools set `HOST` to the computer's name | set `HOST` to `127.0.0.1` or to `0.0.0.0` |
| `MAX_TRIPLES is "20,000", so the server does not start.` | a limit is a whole number from 1, without commas, spaces or a unit | write `20000` |
| `DELETABLE_BY is "no", so the server does not start.` | the setting takes one of two words | write `everybody` or `nobody` |
| `The data folder … is in use by process …` | another server uses the folder, or the last one was killed less than 30 seconds ago | stop the other server. After a kill, start the server again half a minute later, or leave it to the container's restart policy |
| `EACCES: permission denied, mkdir '/data/rooms'` | the folder that you mounted at `/data` belongs to another user | `sudo chown 1000:1000` for that folder |
| The rooms are gone after you replaced the container | the old container had no volume at `/data` | start it with `--volume rooms:/data` |
| la-gram says *The collaboration server at … is older than this la-gram, or is not la-gram's.* | they speak different protocols | update the server |
| la-gram says *The collaboration server at … is newer than this la-gram.* | they speak different protocols | reload la-gram's page, or update la-gram |
| la-gram says *The server at … has no room with the id ….* | the room is on another server, or its folder is no longer in `DATA_DIR` | compare the address in the message with your server's, and look for a folder with the room's id |
| la-gram says *The model has … triples, and this server takes … at most.* | the model is larger than `MAX_TRIPLES` allows | start the server again with a higher number, if it has [the memory](#how-much-memory-it-needs) for it |
| la-gram says *The model is larger than the server takes.*, or *The model has … MB, and this server takes … at most. Pictures make a model large.* | a model can have 500 bytes for each triple of `MAX_TRIPLES`, and at least 1 MB | use smaller pictures in the model, or start the server again with a higher number |
| la-gram says *This server takes … rooms at most, and it has that many now.* | the server has as many rooms as `MAX_ROOMS` allows | [delete](#commands) a room that nobody needs, or start the server again with a higher number |
| la-gram shows *not saved*, and the log says `Room … is not saved. The model has …` | the people in the room have made its model larger than the server takes | ask them to keep la-gram open, and start the server again with a higher `MAX_TRIPLES`. Their windows connect again and send their changes. Or they make the model smaller |
| `Everybody has left room …, so the server has dropped the changes after revision …` | the room was still too large to be saved when the last person left | the room has its last saved revision. Whoever saved the model to a file can share it as a new room |
| `Room … is deleted, because somebody in it asked the server to delete it.` | somebody chose *Delete the room…* in la-gram | nothing. If only you are to delete rooms, set `DELETABLE_BY=nobody` |
| The room's menu of la-gram has no *Delete the room…* | the server is set to `DELETABLE_BY=nobody`, or the server or that la-gram is an earlier version | delete the room with [`delete`](#commands), or update the older of the two |
| `Room … is deleted, because nobody has changed it for … days.` right after the server has started | the days on which the server did not run count too | put the room back with [`restore`](#back-up-the-rooms) |
| `WebSocket error for peer`, `Max payload size exceeded` and a stack trace | somebody sent more at once than the server takes, such as a very large model. la-gram has told that person why. The server goes on for the others | nothing, or start the server again with a higher `MAX_TRIPLES` |
| The container's log has the server's first line again and again, and nothing says why | the server needed more memory than the container has. Docker then ends it without a word, and the restart policy starts it again | give the container [more memory](#how-much-memory-it-needs), or set a lower `MAX_TRIPLES` |
| la-gram shows the room as connected, but the others do not get what one person changes | that person has la-gram 0.6.0 or earlier. The server refuses it, and that version does not say so | reload la-gram's page, or update the desktop app. *About la-gram* shows the version |

[Hosting la-gram](https://github.com/linked-archi/la-gram/blob/main/HOSTING.md#collaboration-server) describes a
room's files, the HTTP interface that lists the rooms and serves their models, and what happens when a save fails.

## Licence

Apache License 2.0. The metamodel files under `assets/` are Linked.Archi's, each under the licence that it states.
