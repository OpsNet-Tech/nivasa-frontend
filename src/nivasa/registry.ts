import type { HassEntityState } from "home-assistant-js-websocket";
import type { NivasaEntityRegistryEntry, NivasaEntityState } from "./client";

export interface NivasaEntityDisplayEntry {
  entity_id: string;
  device_id?: string;
  area_id?: string;
  name?: string;
  icon?: string;
  labels: string[];
  platform: "nivasa";
  entity_category?: string;
  display_precision?: number;
}

export interface NivasaDeviceDisplayEntry {
  id: string;
  name: string | null;
  name_by_user: string | null;
  manufacturer: string | null;
  model: string | null;
  area_id: string | null;
  config_entries: string[];
  config_entries_subentries: Record<string, (string | null)[]>;
  connections: [string, string][];
  identifiers: [string, string][];
  labels: string[];
  disabled_by: null;
  via_device_id: null;
  entry_type: null;
  configuration_url: null;
  primary_config_entry: null;
  parent_device_id: null;
  serial_number: null;
  sw_version: null;
  hw_version: null;
  model_id: null;
}

export interface NivasaRegistrySnapshot {
  states: Record<string, NivasaEntityState & HassEntityState>;
  entities: Record<string, NivasaEntityDisplayEntry>;
  devices: Record<string, NivasaDeviceDisplayEntry>;
}

/**
 * Convert Nivasa's canonical home-scoped REST records into the read-only
 * registry shape consumed by Home Assistant's Lovelace cards and selectors.
 * This intentionally does not synthesize areas, floors, services or controls.
 */
export function buildNivasaRegistrySnapshot(
  states: readonly NivasaEntityState[],
  registry: readonly NivasaEntityRegistryEntry[]
): NivasaRegistrySnapshot {
  const stateMap: NivasaRegistrySnapshot["states"] = {};
  const entities: NivasaRegistrySnapshot["entities"] = {};
  const devices: NivasaRegistrySnapshot["devices"] = {};
  const registryById = new Map(registry.map((entry) => [entry.entity_id, entry]));

  for (const state of states) {
    const lastChanged =
      state.last_changed ?? state.last_updated ?? "1970-01-01T00:00:00.000Z";
    const lastUpdated =
      state.last_updated ?? state.last_changed ?? "1970-01-01T00:00:00.000Z";
    stateMap[state.entity_id] = {
      ...state,
      last_changed: lastChanged,
      last_updated: lastUpdated,
      context: {
        id: `nivasa-${state.entity_id}-${lastUpdated}`,
        parent_id: null,
        user_id: null,
      },
    };
    const entry = registryById.get(state.entity_id);
    const deviceId = entry?.device_id ?? String(state.attributes.device_id ?? "");
    const deviceName = typeof state.attributes.device_name === "string"
      ? state.attributes.device_name : null;
    entities[state.entity_id] = {
      entity_id: state.entity_id,
      ...(deviceId ? { device_id: deviceId } : {}),
      name: entry?.name || String(state.attributes.friendly_name ?? state.entity_id),
      ...(typeof state.attributes.icon === "string" ? { icon: state.attributes.icon } : {}),
      labels: [],
      platform: "nivasa",
      ...(entry?.entity_category ? { entity_category: entry.entity_category } : {}),
      ...(typeof state.attributes.suggested_display_precision === "number"
        ? { display_precision: state.attributes.suggested_display_precision } : {}),
    };

    if (deviceId && !devices[deviceId]) {
      devices[deviceId] = {
        id: deviceId,
        name: deviceName,
        name_by_user: null,
        manufacturer: null,
        model: null,
        area_id: null,
        config_entries: [],
        config_entries_subentries: {},
        connections: [],
        identifiers: [["nivasa", deviceId]],
        labels: [],
        disabled_by: null,
        via_device_id: null,
        entry_type: null,
        configuration_url: null,
        primary_config_entry: null,
        parent_device_id: null,
        serial_number: null,
        sw_version: null,
        hw_version: null,
        model_id: null,
      };
    }
  }

  // Registry entries can arrive before a state snapshot for unavailable entities.
  for (const entry of registry) {
    if (!entities[entry.entity_id]) {
      entities[entry.entity_id] = {
        entity_id: entry.entity_id,
        ...(entry.device_id ? { device_id: entry.device_id } : {}),
        name: entry.name || entry.entity_id,
        labels: [],
        platform: "nivasa",
        ...(entry.entity_category ? { entity_category: entry.entity_category } : {}),
      };
    }
  }

  return { states: stateMap, entities, devices };
}
