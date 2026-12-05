import { describe, expect, it, vi } from "vitest";
import type { NivasaClient } from "../../src/nivasa/client";
import { fetchNivasaHistoryStates } from "../../src/nivasa/history";

describe("Nivasa history adapter", () => {
  it("converts REST samples to native history stream states and deduplicates polls", async () => {
    const entityId = "sensor.living_room_temperature";
    const start = new Date("2026-12-05T08:00:00.000Z");
    const end = new Date("2026-12-05T09:00:00.000Z");
    const first = {
      entity_id: entityId,
      state: "22.5",
      last_changed: "2026-12-05T08:10:00.000Z",
      last_updated: "2026-12-05T08:10:00.000Z",
      attributes: { unit_of_measurement: "°C" },
    };
    const second = {
      entity_id: entityId,
      state: "23",
      last_changed: "2026-12-05T08:20:00.000Z",
      last_updated: "2026-12-05T08:20:00.000Z",
      attributes: { unit_of_measurement: "°C" },
    };
    const third = {
      entity_id: entityId,
      state: "23.5",
      last_changed: "2026-12-05T08:30:00.000Z",
      last_updated: "2026-12-05T08:30:00.000Z",
      attributes: { unit_of_measurement: "°C" },
    };
    const getHistory = vi
      .fn()
      .mockResolvedValueOnce([
        { entity_id: entityId, samples: [first, second] },
      ])
      .mockResolvedValueOnce([
        { entity_id: entityId, samples: [first, second, third] },
      ]);
    const client = { getHistory } as unknown as Pick<
      NivasaClient,
      "getHistory"
    >;
    const cursors = new Map<string, Set<string>>();

    const initial = await fetchNivasaHistoryStates(
      client,
      [entityId],
      start,
      end,
      undefined,
      cursors
    );
    expect(initial[entityId]).toEqual([
      {
        s: "22.5",
        a: first.attributes,
        lu: Date.parse(first.last_updated) / 1000,
      },
      {
        s: "23",
        a: second.attributes,
        lu: Date.parse(second.last_updated) / 1000,
      },
    ]);

    const next = await fetchNivasaHistoryStates(
      client,
      [entityId],
      start,
      new Date("2026-12-05T09:01:00.000Z"),
      undefined,
      cursors
    );
    expect(next[entityId]).toEqual([
      {
        s: "23.5",
        a: third.attributes,
        lu: Date.parse(third.last_updated) / 1000,
      },
    ]);
    expect(getHistory).toHaveBeenCalledTimes(2);
  });

  it("passes cancellation through to the scoped history request", async () => {
    const entityId = "sensor.living_room_temperature";
    const start = new Date("2026-12-05T08:00:00.000Z");
    const end = new Date("2026-12-05T09:00:00.000Z");
    const signal = new AbortController().signal;
    const getHistory = vi
      .fn()
      .mockResolvedValue([{ entity_id: entityId, samples: [] }]);
    const client = { getHistory } as unknown as Pick<
      NivasaClient,
      "getHistory"
    >;

    await fetchNivasaHistoryStates(client, [entityId], start, end, signal);

    expect(getHistory).toHaveBeenCalledWith(
      entityId,
      { from: start, to: end, limit: 1000 },
      signal
    );
  });
});
