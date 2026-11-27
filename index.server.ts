import type { PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { startWatcher } from "./server/alerts";
import { discover, fetchUsage, readUsage } from "./server/colab";
import { alertSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  server.registerUsageSource({
    id: "colab",
    label: "Google Colab",
    icon: "icon.svg",
    input: z.strictObject({}),
    discover: (scope) => discover(scope),
    fetch: (input) => fetchUsage(input),
  });

  const settings = server.registerSettings(alertSettings);
  return startWatcher({
    readSettings: async () => {
      const state = await settings.read();
      return state.status === "ready" ? state.values : null;
    },
    onSettingsChange: (listener) => settings.subscribe(() => listener()),
    readUsage: async () => {
      const result = await readUsage();
      return "usage" in result ? result.usage : null;
    },
    send: (alert) => server.notifications.send(alert),
    now: () => Date.now(),
    setTimer: (run, delayMs) => {
      const timer = setTimeout(run, delayMs);
      return () => clearTimeout(timer);
    },
    log: (message) => console.error(message),
  });
}
