// The adviser on the page: its settings, its command, and its advice under a session's composer.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { CompressIcon, command, thingPage } from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { AdvicePart } from "./advice-part.tsx";
import { CompactAdviser } from "./commands.tsx";
import { AdviserKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { adviserPlugin } from "./plugin.ts";
import { AdviserSettings, SETTINGS_READ } from "./settings-page.tsx";

export default defineFacet((_host, self) => {
  thingPage(self, AdviserKind, {
    title: messages.message("kindTitle"),
    icon: CompressIcon,
    views: [],
    configuration: true,
    settings: { component: AdviserSettings, read: SETTINGS_READ },
  });
  command(self, CompactAdviser);
  composerPart(self, { slot: "below", part: adviserPlugin.id("advice"), component: AdvicePart });
  self.contribute(Translations, messages.translations);
});
