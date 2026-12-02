# Rounded bends and line jumps

Recorded 2026-11-30. This follow-up to the [ArchiMate exchange work](../archimate-exchange/README.md)
is awaiting the decisions below.

## Goal

Two display options for lines:

1. **Rounded bends.** A line is drawn with a small arc at each bend instead of a sharp corner.
2. **Line jumps.** Where two lines cross, one of them is drawn with a small hop over the other, so that a
   crossing does not read as a junction.

Both change how a line is drawn, not where it runs. The route stays as stored, and nothing in the model changes.

## Why

Archi draws imported diagrams with both options by default. Matching those display options makes crossing
lines and routes easier to read in la-gram.

## To decide before starting

1. **Where the setting is kept.**
   - In *Settings…*, for each person, in this browser or app. Nothing in the file. Other readers (rdf2docs, a
     collaborator with other settings) draw the same model differently.
   - In the model, so it goes with the file and every reader can follow it. This needs a core-vis term: meta
     first, then the kernel, then la-gram and rdf2docs.
2. **Defaults.** On or off for a new person; whether a model imported from an exchange file starts with them on.
3. **Which line jumps.** Which of two crossing lines hops (the later one drawn, or the horizontal one), and how
   wide and in what shape the hop is.
4. **The exports.** Whether SVG and PNG exports draw as the canvas does (expected: yes).

## What to watch

- **Speed.** Line jumps need every crossing between lines. A view of 20 000 lines was made to open fast (Task 22),
  so the crossings must be found without slowing it: by a spatial index, only for what is visible, or computed
  once per change.
- **What depends on the drawn path.** Hit areas, the selection outline, the labels' middle of the route, and the
  end markers all read the drawn path. Arcs and hops must not move a line's middle or its ends.
- **Lines that end on lines.** A relationship ending on another relationship's line must still meet it where it
  did.
