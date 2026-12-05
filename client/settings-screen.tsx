import { getPaseoClient, useHosts, type PluginHostSummary, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsSection, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useEffect, useState } from "react";
import { ScrollView } from "react-native";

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

/**
 * Per-host switch for Paseo's terminal agent hooks. With them on, Claude Code, Codex and OpenCode
 * running inside Paseo terminals report when they need input or finish, and the grid shows it.
 */
export function GridSettingsScreen({ theme }: PluginSurfaceProps) {
  const hosts = useHosts();
  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.surface0 }} contentContainerStyle={{ padding: 16 }}>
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
