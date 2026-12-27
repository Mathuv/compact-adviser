// A Pi Roam conversation's context as the snapshot reads it. Only what a person typed is a user's
// message: the harness puts a sender block and mentions around it, and also passes on what other
// agents and plugins send, which the other hosts leave out of the judgment too.

import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import {
  CompactionEntry,
  type ContextView,
  type EntryRecord,
  type Message,
  ResetEntry,
  UserEntry,
} from "@earendil-works/pi-roam/v1/worker";
import type { Said } from "./snapshot.ts";

export function transcript(view: ContextView): Said[] {
  return view.entries.flatMap((entry, index) =>
    (view.contributions[index] ?? []).flatMap((message) => said(entry, message)),
  );
}

function said(entry: EntryRecord, message: Message): Said[] {
  switch (message.role) {
    case "system":
      return [];
    case "assistant":
      return [
        {
          role: "assistant",
          text: textOf(message.content),
          calls: message.content.flatMap((part) => {
            if (part.type !== "toolCall") return [];
            const { path, command } = part.arguments as Record<string, unknown>;
            return [
              {
                id: part.id,
                name: part.name,
                ...(typeof path === "string" ? { path } : {}),
                ...(typeof command === "string" ? { command } : {}),
              },
            ];
          }),
        },
      ];
    case "toolResult":
      return [
        {
          role: "toolResult",
          callId: message.toolCallId,
          tool: message.toolName,
          error: message.isError === true,
          text: textOf(message.content),
          images: hasImages(message.content),
        },
      ];
    case "user": {
      const { content } = message;
      if (CompactionEntry.is(entry) || ResetEntry.is(entry))
        return [{ role: "summary", text: textOf(content) }];
      const author = inputAuthor(entry);
      if (author === undefined ? !UserEntry.is(entry) : author.kind !== "person")
        return [{ role: "other", text: textOf(content) }];
      const parts =
        author === undefined || typeof content === "string" ? content : saidParts(content, entry);
      return [{ role: "user", text: textOf(parts), images: hasImages(parts) }];
    }
  }
}

type Content = string | readonly { readonly type: string; readonly text?: string }[];

function textOf(content: Content): string {
  if (typeof content === "string") return content;
  return content.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : [])).join("\n");
}

function hasImages(content: Content): boolean {
  return typeof content !== "string" && content.some((part) => part.type === "image");
}
