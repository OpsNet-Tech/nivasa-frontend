import { describe, expect, it } from "vitest";
import { buildNivasaRegistrySnapshot } from "../../src/nivasa/registry";

describe("buildNivasaRegistrySnapshot", () => {
  it("maps home-scoped states and registry entries into read-only HA entity/device records", () => {
    const snapshot = buildNivasaRegistrySnapshot([
      {
        entity_id: "sensor.living_room_temperature_a1b2c3d4",
        state: "24.5",
        attributes: {
          friendly_name: "Living Room Temperature",
          device_id: "device-1",
          device_name: "WROOM-32",
          unit_of_measurement: "°C",
          suggested_display_precision: 1,
        },
        last_changed: "2026-12-05T10:00:00.000Z",
        last_updated: "2026-12-05T10:00:00.000Z",
      },
    ], [
      {
        entity_id: "sensor.living_room_temperature_a1b2c3d4",
        unique_id: "sensor.living_room_temperature_a1b2c3d4",
        name: "Living Room Temperature",
        platform: "nivasa",
        device_id: "device-1",
        entity_category: null,
        disabled_by: null,
      },
    ]);

    expect(snapshot.states["sensor.living_room_temperature_a1b2c3d4"].state).toBe("24.5");
    expect(snapshot.states["sensor.living_room_temperature_a1b2c3d4"].context).toMatchObject({
      id: "nivasa-sensor.living_room_temperature_a1b2c3d4-2026-12-05T10:00:00.000Z",
      parent_id: null,
      user_id: null,
    });
    expect(snapshot.entities["sensor.living_room_temperature_a1b2c3d4"]).toMatchObject({
      device_id: "device-1",
      name: "Living Room Temperature",
      platform: "nivasa",
      display_precision: 1,
    });
    expect(snapshot.devices["device-1"]).toMatchObject({
      id: "device-1",
      name: "WROOM-32",
      identifiers: [["nivasa", "device-1"]],
    });
  });

  it("normalizes missing timestamps for Home Assistant state compatibility", () => {
    const snapshot = buildNivasaRegistrySnapshot(
      [
        {
          entity_id: "sensor.timestamp_missing",
          state: "unknown",
          attributes: {},
          last_changed: null,
          last_updated: null,
        },
      ],
      []
    );
    expect(snapshot.states["sensor.timestamp_missing"]).toMatchObject({
      last_changed: "1970-01-01T00:00:00.000Z",
      last_updated: "1970-01-01T00:00:00.000Z",
    });
  });

  it("keeps unavailable registry entities discoverable without inventing a state", () => {
    const snapshot = buildNivasaRegistrySnapshot([], [{
      entity_id: "sensor.offline_temperature",
      unique_id: "sensor.offline_temperature",
      name: "Offline temperature",
      platform: "nivasa",
      device_id: "device-2",
      entity_category: null,
      disabled_by: null,
    }]);
    expect(snapshot.entities["sensor.offline_temperature"].name).toBe("Offline temperature");
    expect(snapshot.states["sensor.offline_temperature"]).toBeUndefined();
  });
});
