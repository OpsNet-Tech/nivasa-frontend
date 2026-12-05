import type { NivasaClient } from "./client";

export type NivasaHistoryStates = Record<
  string,
  { s: string; a?: Record<string, unknown>; lc?: number; lu: number }[]
>;

/** Read bounded Nivasa history and adapt it to Home Assistant's stream shape. */
export const fetchNivasaHistoryStates = async (
  client: Pick<NivasaClient, "getHistory">,
  entityIds: string[],
  startTime: Date,
  endTime: Date,
  signal?: AbortSignal,
  cursors?: Map<string, Set<string>>
): Promise<NivasaHistoryStates> => {
  const histories = await Promise.all(
    entityIds.map((entityId) => {
      const cursor = cursors?.get(entityId);
      const latest = cursor?.size
        ? Math.max(...[...cursor].map((key) => Number(key.split("|", 1)[0])))
        : undefined;
      const from =
        latest === undefined
          ? startTime
          : new Date(Math.max(startTime.getTime(), latest * 1000 - 1000));
      return client.getHistory(
        entityId,
        { from, to: endTime, limit: 1000 },
        signal
      );
    })
  );
  const result: NivasaHistoryStates = {};
  for (const history of histories.flat()) {
    const seen = cursors?.get(history.entity_id) ?? new Set<string>();
    const samples = history.samples.flatMap((sample) => {
      const updated = Date.parse(sample.last_updated);
      const changed = Date.parse(sample.last_changed);
      if (!Number.isFinite(updated)) return [];
      const key = String(updated / 1000) + "|" + sample.state;
      if (seen.has(key)) return [];
      seen.add(key);
      return [
        {
          s: sample.state,
          a: sample.attributes,
          ...(Number.isFinite(changed) && changed !== updated
            ? { lc: changed / 1000 }
            : {}),
          lu: updated / 1000,
        },
      ];
    });
    if (samples.length) result[history.entity_id] = samples;
    if (cursors) {
      while (seen.size > 1200) {
        seen.delete(seen.values().next().value as string);
      }
      cursors.set(history.entity_id, seen);
    }
  }
  return result;
};
