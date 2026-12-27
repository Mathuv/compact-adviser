# Compact adviser

The Pi Roam plugin of compact-adviser. It compacts a session's context by itself, at a moment when
its agent has finished a piece of work.

After each answer of a session's agent, once its context is above a minimum, TypeSafe's Jev judges
whether the work is finished, with the questions, score and floors of the other hosts. If it is, the
plugin starts Pi Roam's own compaction. It only picks the moment: Pi Roam writes the summary and
keeps the recent messages, and its own compaction near the limit is unchanged.

## Use

1. Set up a TypeSafe model provider in Pi Roam. The adviser asks `jev-latest` through it, for every
   session that may use it.
2. Install the plugin: `pi-roam plugin install <this folder>`.
3. Open "Compact adviser" in the settings, switch on "Compact automatically" and pick the minimum
   context (40,000 tokens at first) and the context budget (200,000 tokens at first).

The context budget is how large you want a context to get. The closer the context is to it, the less
sure the judge has to be that the work is finished. Without one, or with one above the model's
window, the window counts instead, so on a model with a large window the adviser acts late.

It is off until a person switches it on; agents can't. While it is on, recent parts of each
conversation are sent to TypeSafe, as the root README describes. `COMPACT_ADVISER_DISABLE=1` in the
server's environment switches it off whatever the settings say.

## When it leaves the context alone

- The context is below the minimum, or all of it is recent.
- Fewer than three answers or 20,000 new tokens have followed the last compaction.
- The judge fails, times out or is missing. After a failure it waits before it asks again.
- The conversation went on while it was judged.
- The conversation is a subagent's.

## Differences from the other hosts

- There is no hint, command, request log or judge profile.
- There is a context budget from the start; elsewhere it is off until a person sets one.
- It acts only between answers, so a single long run can still reach Pi Roam's own compaction.
- Files an agent writes from a code mode script are not told to the judge, only direct `write`,
  `edit` and `bash` calls.

## Development

The tests need Node 26.15.1 or newer: `npm install`, then `npm run check`.
