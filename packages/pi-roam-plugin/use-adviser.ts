// The settings thing as a session has it, on the page: the nearest one coming down to it.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import { idOf } from "@earendil-works/pi-roam/v1";
import { useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { AdviserKind } from "./contract.ts";
import { SETTINGS_READ } from "./settings-page.tsx";

/** The settings and what the reader may do with them; `undefined` while loading or not readable. */
export function useAdviser(session: SessionId) {
  const listed = useThings(session, { kind: AdviserKind });
  const row = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
  const hold = useThing(AdviserKind, session, row && idOf(AdviserKind, row), SETTINGS_READ);
  return hold.kind === "ready" ? hold.held : undefined;
}
