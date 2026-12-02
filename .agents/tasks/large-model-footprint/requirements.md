# Requirements: large models

These become criteria of la-gram's Req 15 (*Web & Desktop*) and Req 6 (validation), and of the kernel's KReq 1 and
KReq 6. The numbers are for the large model (365 126 triples) on the machine `README.md` names. Part 0 measures them
again before any change, and a target the baseline shows to be wrong is revised here, with the reason.

**LM-1. The same findings.** Each rule rewritten finds what it found before, on meta's fixtures and on the large model:
the same focus nodes, values and messages. The SPARQL-based rules give 2 448 distinct findings in Node today.

**LM-2. Validation in time.** The whole large model is validated in the worker in at most 20 s (now 120 s), and the
SPARQL-based rules take at most 10 s of that (now 111 s).

**LM-3. No rule over budget.** No bundled SPARQL-based rule takes longer than 10 s on the generated 300 000-triple
model with nesting (LM-9), in Node. The kernel's timing tests fail when one does. This catches the next slow rule when
the assets are synced.

**LM-4. A slow rule named.** When a whole validation takes longer than 1 s, the console note names each SPARQL-based
rule that took 500 ms or more, with its time, slowest first.

**LM-5. The UI held briefly.** Importing the large exchange file holds the UI thread for at most 5 s at a time (now 14
s), and the import itself takes at most 6 s on it (now 13.6 s).

**LM-6. Oxigraph holds the model only for SPARQL.**
- The model reaches Oxigraph only when a SPARQL query, a SPARQL update, a bulk load into the model or the store's
  size asks for it.
- Reads and writes before then give what they give today.
- The first SPARQL query on the large model, the model given then, answers within 3 s.

**LM-7. Memory.** The renderer, page and worker, stays under 2.6 GiB while the large model is imported and validated (now
3.27 GiB). Opening and closing it three times grows it by less than 300 MiB after the first. Below 2.0 GiB is the
spike's question (part F), not a requirement.

**LM-8. A lost window, said.**
- The desktop app whose renderer goes, killed, crashed or out of memory, shows why in a dialog.
- The dialog says that changes not saved are lost and that checkpoints are kept, and offers *Reload* and *Close*.
- On Linux, "killed" says the system usually does that when memory runs out.
- A renderer still unresponsive 20 s after Electron says so offers *Wait* and *Reload*. The dialog goes when it
  responds again.
- A clean exit says nothing.

**LM-9. Benchmarks that nest.** The generated model can draw a share of each view's nodes inside container nodes, as
the converters and the exchange import write `arch-vis:inNode`. `npm run bench` takes an exchange file as well as a
model file, and reports for it:
- the renderer's peak resident memory, not only the heap;
- the longest time without a frame;
- the validation's timing.
