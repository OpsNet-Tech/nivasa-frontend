import type { Connection } from "home-assistant-js-websocket";
import type { NivasaClient } from "./client";

const clients = new WeakMap<Connection, NivasaClient>();

/** Bind one Nivasa API client to the frontend connection used by Lovelace. */
export const registerNivasaConnection = (connection: Connection, client: NivasaClient) => {
  clients.set(connection, client);
};

export const getNivasaClient = (connection: Connection): NivasaClient | undefined =>
  clients.get(connection);
