import type { PluginClientContext } from "@getpaseo/plugin/client";
import { GridScreen } from "./client/grid-screen";
import { GridSettingsScreen } from "./client/settings-screen";
import { GridSidebarItem } from "./client/sidebar-item";
import { setWorkspaceLayoutSource } from "./client/use-terminal-attention";

export default function contribute(client: PluginClientContext) {
  setWorkspaceLayoutSource((workspaceId) => client.workspaceLayout(workspaceId));
  const removers = [
    client.addScreen({ id: "grid", title: "Session grid", Component: GridScreen }),
    client.addSettingsScreen({ id: "settings", title: "Session grid", icon: "LayoutGrid", Component: GridSettingsScreen }),
    client.addSidebarHeaderItem({ id: "grid", title: "Session grid", Component: GridSidebarItem }),
    client.addCommandCenterItem({
      id: "open-grid",
      title: "Open session grid",
      icon: "LayoutGrid",
      context: "global",
      onSelect: ({ openScreen }) => openScreen({ screenId: "grid" }),
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
