import type { PluginClientContext } from "@getpaseo/plugin/client";
import { NEXT_EXPIRING_SCREEN, NextExpiringScreen, nextExpiringScreen } from "./client/next-expiring-screen";
import { NextWaitingScreen } from "./client/next-waiting-screen";
import { GridScreen } from "./client/grid-screen";
import { PIN_SCREEN, PinScreen, runPinAction } from "./client/pin-action";
import { PinBadge, PinPill } from "./client/pin-surfaces";
import { addComposerSource } from "./client/composer-source";
import { addNoteSource } from "./client/note-source";
import { addPanoramaSource } from "./client/panorama-source";
import { addPinSource } from "./client/pin-source";
import { addReplyWaitSource } from "./client/reply-wait-source";
import { GridSettingsScreen } from "./client/settings-screen";
import { GridSidebarItem } from "./client/sidebar-item";
import { StatsScreen } from "./client/stats-screen";
import { NEXT_WAITING_SCREEN, nextWaitingScreen } from "./client/waiting-queue";
import { addUnlistedSource } from "./client/unlisted-source";
import { addCacheSource } from "./client/use-cache-times";
import { setWorkspaceLayoutSource } from "./client/use-terminal-attention";

export default function contribute(client: PluginClientContext) {
  setWorkspaceLayoutSource((workspaceId) => client.workspaceLayout(workspaceId));
  const removers = [
    addCacheSource(client),
    addUnlistedSource(client),
    addPinSource(client),
    addReplyWaitSource(client),
    addNoteSource(client),
    addPanoramaSource(client),
    addComposerSource(client),
    client.addScreen({ id: "grid", title: "Session grid", Component: GridScreen }),
    client.addSettingsScreen({ id: "settings", title: "Session grid", icon: "LayoutGrid", Component: GridSettingsScreen }),
    client.addScreen({ id: "stats", title: "Session stats", Component: StatsScreen }),
    client.addCommandCenterItem({
      id: "open-todo",
      title: "Open session dashboard",
      icon: "LayoutDashboard",
      context: "global",
      keywords: ["todo", "to-do", "next", "summary", "할 일"],
      onSelect: ({ openScreen }) => openScreen({ screenId: "grid", params: { view: "dashboard", at: String(Date.now()) } }),
    }),
    client.addScreen({ id: NEXT_WAITING_SCREEN, title: "Next waiting session", Component: NextWaitingScreen }),
    client.addAction({
      id: "next-waiting",
      title: "Open next waiting session",
      icon: "BellRing",
      context: "global",
      run: ({ openScreen }) => openScreen(nextWaitingScreen()),
    }),
    client.addKeybinding({ action: "next-waiting", combo: "Mod+Shift+." }),
    client.addCommandCenterItem({ id: "next-waiting", action: "next-waiting", keywords: ["approval", "question", "inbox"] }),
    client.addScreen({ id: NEXT_EXPIRING_SCREEN, title: "Next expiring session", Component: NextExpiringScreen }),
    client.addAction({
      id: "next-expiring",
      title: "Open next session with an expiring cache",
      icon: "Snowflake",
      context: "global",
      run: ({ openScreen }) => openScreen(nextExpiringScreen()),
    }),
    client.addKeybinding({ action: "next-expiring", combo: "Mod+Shift+," }),
    client.addCommandCenterItem({ id: "next-expiring", action: "next-expiring", keywords: ["prompt cache", "snowflake", "idle"] }),
    client.addScreen({ id: PIN_SCREEN, title: "Pin session", Component: PinScreen }),
    client.addCommandCenterItem({
      id: "toggle-pin",
      title: "Pin or unpin this session",
      icon: "Pin",
      context: "workspace",
      keywords: ["pinboard", "chat", "terminal"],
      onSelect: runPinAction,
    }),
    client.addComposerPillItem({ id: "pin", title: "Pin session", Component: PinPill }),
    client.addWorkspaceRowBadgeItem({ id: "pins", title: "Pinned sessions", icon: "Pin", Component: PinBadge }),
    client.addSidebarHeaderItem({ id: "grid", title: "Session grid", Component: GridSidebarItem }),
    client.addCommandCenterItem({
      id: "open-grid",
      title: "Open session grid",
      icon: "LayoutGrid",
      context: "global",
      onSelect: ({ openScreen }) => openScreen({ screenId: "grid", params: { view: "grid", at: String(Date.now()) } }),
    }),
    client.addCommandCenterItem({
      id: "open-stats",
      title: "Open session stats",
      icon: "BarChart3",
      context: "global",
      onSelect: ({ openScreen }) => openScreen({ screenId: "stats" }),
    }),
    client.addCommandCenterItem({
      id: "open-projects",
      title: "Open session projects",
      icon: "Folder",
      context: "global",
      keywords: ["project list", "all projects"],
      onSelect: ({ openScreen }) => openScreen({ screenId: "grid", params: { view: "projects", at: String(Date.now()) } }),
    }),
    client.addCommandCenterItem({
      id: "open-pinboard",
      title: "Open session pinboard",
      icon: "Pin",
      context: "global",
      keywords: ["pinned sessions", "pins"],
      onSelect: ({ openScreen }) => openScreen({ screenId: "grid", params: { view: "pinboard", at: String(Date.now()) } }),
    }),
    client.addCommandCenterItem({
      id: "open-timeline",
      title: "Open session timeline",
      icon: "CalendarClock",
      context: "global",
      keywords: ["history", "all sessions", "archived", "calendar"],
      onSelect: ({ openScreen }) => openScreen({ screenId: "grid", params: { view: "timeline", at: String(Date.now()) } }),
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
