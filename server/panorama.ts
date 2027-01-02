import type { PluginServerContext } from "@getpaseo/plugin/server";
import { panoramaCreateRpc, panoramaListRpc } from "../shared/panorama.ts";
import { createDrafter } from "./panorama-draft.ts";
import { createProjectReader } from "./panorama-projects.ts";

export function registerPanorama(server: PluginServerContext) {
  const read = createProjectReader();
  const draft = createDrafter();
  server.handle(panoramaListRpc, async ({ version }, { paseo }) => read((await paseo.projects.list()).projects, version));
  // Takes a project instead of a folder, so a session can only start where the user already works.
  server.handle(panoramaCreateRpc, async ({ projectId }, { paseo }) => {
    const project = (await paseo.projects.list()).projects.find((one) => one.projectId === projectId);
    if (!project) throw new Error("This project is no longer on the host.");
    return draft(paseo, project);
  });
}
