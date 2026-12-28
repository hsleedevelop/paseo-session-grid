import type { PluginClientContext } from "@getpaseo/plugin/client";
import { useSyncExternalStore } from "react";
import { importPinsRpc, pinsSubscription, setPinRpc } from "../shared/pins";
import type { HostPins } from "./pins-model";
import { shared } from "./shared-state";

/**
 * One host's pins. A plugin can only ask its own host, so every host's copy of the plugin adds a
 * source, and the pins of all hosts are read across them.
 */
export interface PinSource {
  hostId(): string | null;
  /** When each session was pinned, by its key without the host. Null until the host has answered. */
  pins: ReadonlyMap<string, number> | null;
  set(id: string, pinned: boolean): Promise<void>;
  add(pins: { id: string; at: number }[]): Promise<void>;
}

const RETRY_MS = 10_000;

const { hostPins } = shared;
const notify = () => {
  hostPins.version++;
  hostPins.listeners.forEach((listener) => listener());
};

export function addPinSource(client: PluginClientContext): () => void {
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let release = () => {};
  const source: PinSource = {
    hostId() {
      try {
        return client.paseo.agents.ref("host").address.serverId;
      } catch {
        // Not connected yet.
        return null;
      }
    },
    pins: null,
    set: async (id, pinned) => void (await client.rpc(setPinRpc, { id, pinned })),
    add: async (pins) => void (await client.rpc(importPinsRpc, { pins })),
  };
  // Always open, as the sidebar and the composer show pins too. Paseo opens it again after a lost connection.
  const open = () => {
    const again = () => {
      if (stopped) return;
      clearTimeout(retry);
      retry = setTimeout(open, RETRY_MS);
    };
    const handle = client.subscribe(
      pinsSubscription,
      {},
      ({ pins }) => {
        source.pins = new Map(pins.map(({ id, at }) => [id, at]));
        notify();
      },
      { onClosed: again },
    );
    release = () => void handle.release().catch(() => {});
    handle.ready.catch(again);
  };
  hostPins.sources.add(source);
  open();
  return () => {
    stopped = true;
    clearTimeout(retry);
    hostPins.sources.delete(source);
    release();
    notify();
  };
}

export const findPinSource = (hostId: string) => [...hostPins.sources].find((source) => source.pins && source.hostId() === hostId);

let read: { version: number; pins: HostPins } | null = null;

/** The pins of every host that has answered. The same map until one changes. */
function readHostPins(): HostPins {
  if (read?.version !== hostPins.version) {
    const pins = new Map<string, ReadonlyMap<string, number>>();
    for (const source of hostPins.sources) {
      const hostId = source.hostId();
      if (hostId !== null && source.pins) pins.set(hostId, source.pins);
    }
    read = { version: hostPins.version, pins };
  }
  return read.pins;
}

function subscribe(listener: () => void) {
  hostPins.listeners.add(listener);
  return () => void hostPins.listeners.delete(listener);
}

export const useHostPins = (): HostPins => useSyncExternalStore(subscribe, readHostPins, readHostPins);
