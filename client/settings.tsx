import { useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsCard,
  SettingsRow,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { AFTER_MINUTES, alertSettings, REPEAT_MINUTES } from "../shared/settings";

/** Offers the preset values, plus the saved one if it is not a preset. */
function minuteOptions(presets: readonly number[], current: number) {
  return [...new Set([...presets, current])]
    .sort((a, b) => a - b)
    .map((minutes) => ({ label: `${minutes} minutes`, value: String(minutes) }));
}

export function AlertSettingsScreen() {
  const settings = useSettings(alertSettings);

  if (settings.status !== "ready") {
    return (
      <SettingsSection title="Active machine alert">
        <SettingsCard>
          {settings.status === "loading" ? (
            <SettingsRow label="Loading" />
          ) : settings.status === "invalid" ? (
            <SettingsAction
              label="Saved settings are invalid"
              error={settings.error}
              actionLabel="Reset"
              onPress={() => void settings.reset()}
            />
          ) : (
            <SettingsAction
              label="Settings could not be read"
              error={settings.error}
              actionLabel="Retry"
              onPress={() => void settings.reload()}
            />
          )}
        </SettingsCard>
      </SettingsSection>
    );
  }

  const { values, revision, saving } = settings;
  const save = (change: Partial<typeof values>) =>
    void settings.save({ ...values, ...change }, revision);

  return (
    <SettingsSection title="Active machine alert">
      <SettingsCard>
        <SettingsSwitch
          label="Alert me about running machines"
          hint="Checks Colab in the background while Paseo is running. It never stops a machine."
          error={settings.saveError}
          value={values.enabled}
          disabled={saving}
          onValueChange={(enabled) => save({ enabled })}
        />
        <SettingsSelect
          label="First alert after"
          value={String(values.afterMinutes)}
          options={minuteOptions(AFTER_MINUTES, values.afterMinutes)}
          disabled={saving || !values.enabled}
          onValueChange={(value) => save({ afterMinutes: Number(value) })}
        />
        <SettingsSelect
          label="Repeat every"
          value={String(values.repeatMinutes)}
          options={minuteOptions(REPEAT_MINUTES, values.repeatMinutes)}
          disabled={saving || !values.enabled}
          onValueChange={(value) => save({ repeatMinutes: Number(value) })}
        />
      </SettingsCard>
    </SettingsSection>
  );
}
