import { getPaseoClient, useHosts, useSettings, type PluginHostSummary, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";
import { STALL_CHOICES, STALL_SETTINGS } from "../shared/stall";

function HostHooksSwitch({ host }: { host: PluginHostSummary }) {
  const [value, setValue] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const online = host.status === "online";

  useEffect(() => {
    if (!online) return;
    let cancelled = false;
    getPaseoClient(host.serverId)
      .config.get()
      .then((result) => {
        if (!cancelled) setValue(result.config.enableTerminalAgentHooks);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(String(caught));
      });
    return () => {
      cancelled = true;
    };
  }, [host.serverId, online]);

  const change = async (next: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const result = await getPaseoClient(host.serverId).config.patch({ enableTerminalAgentHooks: next });
      setValue(result.config.enableTerminalAgentHooks);
    } catch (caught) {
      setError(String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsSwitch
      label={host.label}
      hint={online ? (value === null && !error ? "Loading…" : undefined) : `Host is ${host.status}`}
      error={error}
      value={value ?? false}
      disabled={!online || value === null || busy}
      onValueChange={(next) => void change(next)}
    />
  );
}

function StallSelect() {
  const settings = useSettings(STALL_SETTINGS);
  const [error, setError] = useState<string | null>(null);
  const ready = settings.status === "ready";
  return (
    <SettingsSelect
      label="Mark a running session as silent after"
      hint="A long build or test run can be silent too, so the card also names the tool that is still running."
      error={error}
      value={String(ready ? settings.values.minutes : 10)}
      options={STALL_CHOICES.map((minutes) => ({ value: String(minutes), label: minutes === 0 ? "Off" : `${minutes} minutes` }))}
      disabled={!ready}
      onValueChange={(value) => {
        const minutes = STALL_CHOICES.find((choice) => String(choice) === value);
        if (settings.status !== "ready" || minutes === undefined) return;
        setError(null);
        settings.save({ minutes }, settings.revision).catch((caught: unknown) => setError(String(caught)));
      }}
    />
  );
}

/**
 * Per-host switch for Paseo's terminal agent hooks. With them on, Claude Code, Codex and OpenCode
 * running inside Paseo terminals report when they need input or finish, and the grid shows it.
 */
export function GridSettingsScreen({ theme }: PluginSurfaceProps) {
  const hosts = useHosts();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.surface0 }} contentContainerStyle={{ padding: 16 }}>
      <SettingsSection title="Silent sessions" info="Kept on this device.">
        <StallSelect />
      </SettingsSection>
      <SettingsSection
        title="Terminal agent status"
        info="Turns on Paseo's terminal agent hooks on each host. The host adds hook entries to ~/.claude/settings.json, ~/.codex/hooks.json and OpenCode's plugin folder, and removes them when turned off. The hooks run only inside Paseo terminals. Agents started before the change need a restart to pick them up."
      >
        {hosts.map((host) => (
          <HostHooksSwitch key={host.serverId} host={host} />
        ))}
      </SettingsSection>
    </ScrollView>
  );
}
