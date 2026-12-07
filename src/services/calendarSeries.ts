import { Timestamp } from "firebase-admin/firestore";
import { parisInstant } from "../lib/calendarModel.ts";
import { civilSpan, maxExceptions, occurrences, parseRule } from "../lib/recurrence.ts";
import type { Series } from "../lib/recurrence.ts";
import { GroupDeletionError as CalendarError } from "./deleteFamilyGroup.ts";

export const seriesError = (code: string, status = 400) => new CalendarError(status, code);

export function readRule(value: unknown, start: string) {
  try { return value == null ? null : parseRule(value, start); }
  catch { throw seriesError("invalid-recurrence"); }
}

export function seriesFields<T extends { startAt: Timestamp; endAt: Timestamp }>(series: Series<T>) {
  const anchor = series.start.slice(0, 10);
  if (civilSpan(series) > 31 || Number(series.end.slice(0, 4)) >= 9900) throw seriesError("series-duration");
  const cutoff = "9998-01-01";
  let startAt = parisInstant(series.start.length === 10 ? series.start + "T00:00" : series.start);
  let endAt: number;
  let last: string | null = null;
  if (series.rule.end.type === "count") {
    endAt = startAt;
    let rank = 0;
    for (const slot of occurrences(series, anchor, cutoff)) { endAt = slot.end; rank = slot.rank; last = slot.key; }
    if (!series.before && rank < series.rule.end.count) throw seriesError("invalid-recurrence");
  } else {
    const until = series.rule.end.type === "until" ? series.rule.end.date : cutoff;
    const bound = series.before && series.before < until ? series.before : until;
    // Conservative bound: midnight plus civil duration, end time and a DST cushion.
    endAt = parisInstant(bound + "T00:00") + (civilSpan(series) + 2) * 86400000;
  }
  for (const { replacement } of series.exceptions) {
    if (!replacement) continue;
    startAt = Math.min(startAt, replacement.startAt.toMillis());
    endAt = Math.max(endAt, replacement.endAt.toMillis());
  }
  return { series: { ...series, last }, startAt: Timestamp.fromMillis(startAt), endAt: Timestamp.fromMillis(endAt) };
}

export function setException<T>(series: Series<T>, key: string, replacement: T | null) {
  const exceptions = [...series.exceptions.filter((item) => item.key !== key), { key, replacement }];
  if (exceptions.length > maxExceptions) throw seriesError("too-many-exceptions", 409);
  return { ...series, revision: series.revision + 1, exceptions };
}
