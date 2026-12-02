# Narrow windows — tasks

- [x] Top toolbar: steps 0–7, `fit()` on resize and updates, ⋯ with sections in place, compact la-gram menu and
      *Share* (a button), menus kept in the window, the window-width steps by the bar's width (NW-1–NW-6)
- [x] Canvas toolbar: folds 0–3 into the Arrange ▾ menu, measured on a ruler; wraps past the last (NW-7, NW-8)
- [x] Shell: `narrow` below 1100 px, side panels over the canvas; `mount-ui` closes and reopens them (NW-9–NW-11)
- [x] Bottom tabs: one line each, the strip scrolling (NW-12)
- [x] Unit tests: the toolbar's steps and ⋯, the canvas toolbar's folds, the shell's narrow layout and tabs
- [x] Browser test: at 1600, 1280, 1024, 768 and 390 px nothing in the bar cut off and every command in the bar or in
      ⋯; the canvas toolbar on one row at 1024; the panels over the canvas at 900
- [x] Specs: Req 15.7 rewritten, Req 15.13–15.15; design; tasks and the change log; README; the guide's *Narrow windows*,
      *Getting started*, the canvas page
- [x] typecheck, unit, build, browser, docs build

## Where it stopped

2026-11-29: done. Measured in Chrome on the docs' example: the toolbar cuts nothing off from 1600 down to 320 px, the
canvas toolbar keeps one row down to 320 px, the side panels lie over the canvas below 1100 px. Left as a known
limitation (la-gram's tasks.md): in a window as narrow as a phone's, the Properties tab's own fields are cut off.
