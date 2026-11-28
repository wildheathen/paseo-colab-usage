import type { PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { startWatcher } from "./server/alerts";
import {
  createDiscovery,
  createUsageCache,
  fetchUsage,
  latestUsage,
  readUsage,
} from "./server/colab";
import { alertSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  // One cache for the Usage panel and the alert: they share the readings in progress and, with no
  // active runtime, the last result.
  const usage = createUsageCache({ read: () => readUsage(), now: () => Date.now() });
  server.registerUsageSource({
    id: "colab",
    label: "Google Colab",
    icon: "icon.svg",
    input: z.strictObject({}),
    discover: createDiscovery({ cache: usage, now: () => Date.now() }),
    fetch: () => fetchUsage(usage),
  });

  const settings = server.registerSettings(alertSettings);
  return startWatcher({
    readSettings: async () => {
      const state = await settings.read();
      return state.status === "ready" ? state.values : null;
    },
    onSettingsChange: (listener) => settings.subscribe(() => listener()),
    readUsage: () => latestUsage(usage),
    send: (alert) => server.notifications.send(alert),
    now: () => Date.now(),
    setTimer: (run, delayMs) => {
      const timer = setTimeout(run, delayMs);
      return () => clearTimeout(timer);
    },
    log: (message) => console.error(message),
  });
}
