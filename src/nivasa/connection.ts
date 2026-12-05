import type { Connection } from "home-assistant-js-websocket";
import type { NivasaClient, NivasaStateSubscription } from "./client";
import { buildNivasaRegistrySnapshot } from "./registry";
import type { NivasaRegistrySnapshot } from "./registry";

const clients = new WeakMap<Connection, NivasaClient>();

/** Bind one Nivasa API client to the frontend connection used by Lovelace. */
export const registerNivasaConnection = (connection: Connection, client: NivasaClient) => {
  clients.set(connection, client);
};

export const getNivasaClient = (connection: Connection): NivasaClient | undefined =>
  clients.get(connection);

/** Subscribe to the combined, read-only Nivasa entity and device registry. */
export const subscribeNivasaRegistry = (
  connection: Connection,
  listener: (snapshot: NivasaRegistrySnapshot) => void,
  onError?: (error: unknown) => void
): NivasaStateSubscription | undefined => {
  const client = getNivasaClient(connection);
  if (!client) return undefined;
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight = false;
  let previous = "";
  const poll = async () => {
    if (!active || inFlight) return;
    inFlight = true;
    try {
      const [states, entities] = await Promise.all([client.getStates(), client.getEntities()]);
      const snapshot = buildNivasaRegistrySnapshot(states, entities);
      const fingerprint = JSON.stringify(snapshot);
      if (fingerprint !== previous) {
        previous = fingerprint;
        listener(snapshot);
      }
    } catch (error) {
      if (active) onError?.(error);
    } finally {
      inFlight = false;
      if (active) timer = setTimeout(poll, 5_000);
    }
  };
  void poll();
  return {
    unsubscribe: () => {
      active = false;
      if (timer !== undefined) clearTimeout(timer);
    },
  };
};
