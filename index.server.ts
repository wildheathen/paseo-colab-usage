import type { PluginServerContext } from "@getpaseo/plugin/server";
import { z } from "zod";
import { discover, fetchUsage } from "./server/colab";

export default function contribute(server: PluginServerContext) {
  server.registerUsageSource({
    id: "colab",
    label: "Google Colab",
    icon: "icon.svg",
    input: z.strictObject({}),
    discover: (scope) => discover(scope),
    fetch: (input) => fetchUsage(input),
  });
  return () => {};
}
