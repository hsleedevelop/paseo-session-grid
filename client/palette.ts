import type { PluginTheme } from "@getpaseo/plugin";
import type { StatusFilter } from "./filters";

/** `color` at `alpha` opacity. Theme colors are hex in Paseo's themes; anything else passes through. */
export function withAlpha(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color.trim());
  if (!hex) return color;
  const value = hex[1] ?? "";
  const full = value.length === 3 ? [...value].map((c) => c + c).join("") : value;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Status colors follow Better Paseo's board: amber waiting, blue running, green done, red error. */
export function statusColor(theme: PluginTheme, status: StatusFilter): string {
  const { colors } = theme;
  switch (status) {
    case "waiting":
      return colors.statusWarning;
    case "running":
      return colors.accent;
    case "finished":
      return colors.statusSuccess;
    case "error":
      return colors.statusDanger;
    case "terminal":
      return TERMINAL_COLOR;
    default:
      return colors.foregroundMuted;
  }
}

const TERMINAL_COLOR = "#A78BFA";

/*
 * Project colors: handed out in the order projects are first seen, so up to PROJECT_COLORS.length
 * projects never share a color (a hash could collide). Keyed by display name, so the same repo on
 * two hosts keeps one color. Assignments last for the app session.
 */
const PROJECT_COLORS = [
  "#60A5FA", // blue
  "#F472B6", // pink
  "#34D399", // emerald
  "#FBBF24", // amber
  "#A78BFA", // violet
  "#F87171", // red
  "#22D3EE", // cyan
  "#A3E635", // lime
  "#FB923C", // orange
  "#E879F9", // fuchsia
  "#2DD4BF", // teal
  "#FACC15", // yellow
];
const projectColors = new Map<string, string>();

export function projectColor(project: string): string {
  let color = projectColors.get(project);
  if (!color) {
    color = PROJECT_COLORS[projectColors.size % PROJECT_COLORS.length] ?? PROJECT_COLORS[0] ?? "#60A5FA";
    projectColors.set(project, color);
  }
  return color;
}

/** Provider brand tints for the model pill; unknown providers use the theme accent. */
const PROVIDER_COLORS: Record<string, string> = {
  claude: "#D97757",
  codex: "#10A37F",
  cursor: "#8B8B8B",
  antigravity: "#4285F4",
};

export function providerColor(theme: PluginTheme, provider: string): string {
  return PROVIDER_COLORS[provider.split("/")[0] ?? ""] ?? theme.colors.accent;
}
