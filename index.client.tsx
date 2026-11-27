import type { PluginClientContext } from "@getpaseo/plugin/client";
import { AlertSettingsScreen } from "./client/settings";

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({
    id: "alerts",
    title: "Alerts",
    icon: "Bell",
    Component: AlertSettingsScreen,
  });
  return () => {};
}
