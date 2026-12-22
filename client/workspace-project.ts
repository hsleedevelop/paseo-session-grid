export const NO_PROJECT = "No project";

/**
 * A workspace's project for grouping. Paseo 0.22 has workspaces that belong to no project, whose
 * project is null; the SDK version this plugin builds with does not type that yet.
 */
export function workspaceProject(workspace: {
  hostId: string;
  project: { key: string } | null;
  projectDisplayName: string | null;
}): { key: string; title: string } {
  return workspace.project
    ? { key: workspace.project.key, title: workspace.projectDisplayName ?? "" }
    : { key: `none/${workspace.hostId}`, title: NO_PROJECT };
}
