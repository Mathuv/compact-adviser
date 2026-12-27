# Compact adviser

The Pi Roam plugin of compact-adviser. It finds a good moment to compact a session: when its agent
has finished a piece of work.

After each answer of a session's agent, once its context is above a minimum, TypeSafe's Jev judges
whether the work is finished, with the questions, score and floors of the other hosts. If it is, the
plugin tells you, or starts Pi Roam's own compaction. It only picks the moment: Pi Roam writes the
summary and keeps the recent messages, and its own compaction near the limit is unchanged.

## Use

1. Set up a TypeSafe model provider in Pi Roam. The adviser asks `jev-latest` through it, for every
   session that may use it. Without one it does nothing.
2. Install the plugin: `pi-roam plugin install <this folder>`.
3. Work on. At a good moment "work appears completed or recorded" shows under the message box, with
   Compact and Snooze. It goes away as soon as you write, and the agent never reads it.

While it is on, recent parts of each conversation are sent to TypeSafe, as the root README describes.
`COMPACT_ADVISER_DISABLE=1` in the server's environment switches it off whatever the settings say.

## Settings

They hold for every session. Only people change them: in "Compact adviser" in the settings, or with
"Compact adviser…" in the command menu (Cmd+K) of a session.

| Setting | At first | What it does |
| --- | --- | --- |
| Mode | Hints only | Hints only, Automatic (experimental) or Off. Automatic asks you to confirm the first time |
| Minimum context | 40,000 tokens | Below it nothing is judged |
| Context budget | 200,000 tokens | How large you want a context to get. The closer the context is to it, the less sure the judge has to be. Without one, or with one above the model's window, the window counts, so on a model with a large window the adviser acts late |
| Log TypeSafe requests | Off | Appends each request and its outcome to a file in the session worker's directory; Status says where |
| Judge profile | As shipped | Changes the judge's questions or thresholds: see docs/judge-profiles.md in the repository |

## `/compact-adviser` on Pi, here

| On Pi | In the command menu, under "Compact adviser…" |
| --- | --- |
| `auto`, `hint`, `off` | Mode |
| `threshold <tokens>`, `threshold default` | Minimum context: pick a size or type one, such as `60000` or `60k` |
| `budget <tokens>`, `budget off` | Context budget, the same way |
| `status` | Status |
| `snooze` | Snooze for the next 3 answers |
| `dismiss` | Dismiss the message, or its × |
| The TypeSafe API key | Your TypeSafe model provider's, never this plugin's |

## When it leaves the context alone

- The context is below the minimum, or all of it is recent.
- Fewer than three answers or 20,000 new tokens have followed the last compaction.
- The judge fails, times out or is missing. After a failure it says so once and waits before it asks
  again.
- You wrote, or changed the settings, while it was judging.
- The conversation is a subagent's.
- Automatic only: the session keeps fewer than 20,000 recent tokens in a compaction.

## Differences from the other hosts

- There is a context budget from the start; elsewhere it is off until a person sets one.
- A hint shows only to a person who may compact the session.
- A draft in your message box doesn't hold it back: only your browser knows of it.
- It acts only between answers, so a single long run can still reach Pi Roam's own compaction.
- Files an agent writes from a code mode script are not told to the judge, only direct `write`,
  `edit` and `bash` calls.

## Development

The tests need Node 26.15.1 or newer: `npm install`, then `npm run check`. `npm run test:e2e` opens
the plugin in Chrome or Chromium on a real Pi Roam server with a scripted model.
