import type { PluginClientContext } from "@getpaseo/plugin/client";
import { useEffect, useSyncExternalStore } from "react";
import { panoramaCreateRpc, panoramaListRpc, type PanoramaProject } from "../shared/panorama";
import { shared } from "./shared-state";

/**
 * One host's projects and their documents. A plugin can only ask its own host, so every host's copy
 * adds a source. They stay in memory: a Mac's documents are not stored on another one.
 */
export interface PanoramaSource {
  hostId(): string | null;
  /** Null until the first read. A later read that fails keeps the last one. */
  projects: readonly PanoramaProject[] | null;
  refresh(): Promise<void>;
  create(projectId: string): Promise<string>;
  /** Adds a file as a tab of the workspace, without going there. */
  openFile(workspaceId: string, path: string): void;
}

/** A project's copy on one host. */
export interface ProjectCopy extends PanoramaProject {
  hostId: string;
}

const REFRESH_MS = 15_000;

const { panoramas } = shared;
const notify = () => {
  panoramas.version++;
  panoramas.listeners.forEach((listener) => listener());
};

export function addPanoramaSource(client: PluginClientContext): () => void {
  let version: string | null = null;
  let reading: Promise<void> | null = null;
  const source: PanoramaSource = {
    hostId() {
      try {
        return client.paseo.agents.ref("host").address.serverId;
      } catch {
        // Not connected yet.
        return null;
      }
    },
    projects: null,
    refresh() {
      reading ??= client
        .rpc(panoramaListRpc, { version })
        .then((answer) => {
          if (answer.projects === null) return;
          version = answer.version;
          source.projects = answer.projects;
          notify();
        })
        // A host that is away keeps its last documents; the screen names it.
        .catch(() => {})
        .finally(() => (reading = null));
      return reading;
    },
    async create(projectId) {
      return (await client.rpc(panoramaCreateRpc, { projectId })).agentId;
    },
    openFile(workspaceId, path) {
      try {
        client.workspaceLayout(workspaceId).open({ panelId: "paseo/file", params: { path } });
      } catch {
        // This device does not know the workspace's layout; the workspace itself still opens.
      }
    },
  };
  panoramas.sources.add(source);
  notify();
  return () => {
    panoramas.sources.delete(source);
    notify();
  };
}

/** Every host's projects, and which hosts have answered. */
export interface ProjectCopies {
  copies: readonly ProjectCopy[];
  hostIds: ReadonlySet<string>;
}

let read: { version: number; all: ProjectCopies } | null = null;

/** The same object until one changes. */
function readCopies(): ProjectCopies {
  if (read?.version !== panoramas.version) {
    const hostIds = new Set<string>();
    const copies = [...panoramas.sources].flatMap((source) => {
      const hostId = source.hostId();
      if (hostId === null || source.projects === null) return [];
      hostIds.add(hostId);
      return source.projects.map((project) => ({ ...project, hostId }));
    });
    read = { version: panoramas.version, all: { copies, hostIds } };
  }
  return read.all;
}

function subscribe(listener: () => void) {
  panoramas.listeners.add(listener);
  return () => void panoramas.listeners.delete(listener);
}

/** The projects of every host with this version of the plugin, read again while the screen is open and `active`. */
export function useProjectCopies(active: boolean): ProjectCopies {
  const all = useSyncExternalStore(subscribe, readCopies, readCopies);
  useEffect(() => {
    if (!active) return;
    const refresh = () => panoramas.sources.forEach((source) => void source.refresh());
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [active]);
  return all;
}

const sourceOf = (hostId: string) => [...panoramas.sources].find((candidate) => candidate.hostId() === hostId);

/** Opens the session that drafts the project's documents on its host, and gives its id. */
export async function createPanorama({ hostId, projectId }: Pick<ProjectCopy, "hostId" | "projectId">): Promise<string> {
  const source = sourceOf(hostId);
  if (!source) throw new Error("This Mac is not connected.");
  return source.create(projectId);
}

/** Adds a file of the project as a tab of one of its workspaces. */
export const openProjectFile = ({ hostId, root }: Pick<ProjectCopy, "hostId" | "root">, workspaceId: string, path: string): void =>
  sourceOf(hostId)?.openFile(workspaceId, `${root}/${path}`);
