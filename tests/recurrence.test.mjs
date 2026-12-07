import assert from "node:assert/strict";
import { test } from "node:test";
import { Timestamp } from "firebase/firestore";
import { expandEvents, occurrences, parseRule } from "../src/lib/recurrence.ts";
import { parisInstant, parisLocal } from "../src/lib/calendarModel.ts";
import { calendarPeriod, midnight } from "../src/lib/calendarViews.ts";

const rule = (frequency, interval = 1, days = [], end = { type: "never" }) =>
  ({ version: 1, frequency, interval, days, end });
const schedule = (start, end, recurrence) => ({ start, end, before: null, rule: parseRule(recurrence, start) });
const dates = (series, from, to) => Array.from(occurrences(series, from, to), ({ key }) => key);
const t = (value) => Timestamp.fromMillis(parisInstant(value));
const weekly = schedule("2026-03-16T18:00", "2026-03-16T19:00", rule("weekly", 2, [0, 3]));

test("daily, weekly intervals and multiple days, including partial weeks", () => {
  const daily = schedule("2026-03-02", "2026-03-03", rule("daily", 3));
  assert.deepEqual(dates(daily, "2026-03-04", "2026-03-12"), ["2026-03-05", "2026-03-08", "2026-03-11"]);
  assert.deepEqual(dates(weekly, "2026-03-17", "2026-04-04"), ["2026-03-19", "2026-03-30", "2026-04-02"]);
  assert.deepEqual(Array.from(occurrences(weekly, "2026-03-19", "2026-04-04"), ({ start }) => parisLocal(start).slice(-5)), ["18:00", "18:00", "18:00"]);
  assert.deepEqual(dates(schedule("2026-03-04", "2026-03-05", rule("weekly", 2, [2])),
    "2026-03-04", "2026-04-01"), ["2026-03-04", "2026-03-18"]);
});

test("monthly and yearly skip invalid civil dates; until is inclusive", () => {
  const monthly = schedule("2026-01-31", "2026-02-01", rule("monthly", 1, [], { type: "until", date: "2026-05-31" }));
  assert.deepEqual(dates(monthly, "2026-01-01", "2027-01-01"), ["2026-01-31", "2026-03-31", "2026-05-31"]);
  const yearly = schedule("2024-02-29", "2024-03-01", rule("yearly"));
  assert.deepEqual(dates(yearly, "2025-01-01", "2033-01-01"), ["2028-02-29", "2032-02-29"]);
});

test("DST skips nonexistent endpoints without consuming count; folds use first instant", () => {
  const spring = schedule("2026-03-28T02:30", "2026-03-28T04:30", rule("daily", 1, [], { type: "count", count: 2 }));
  assert.deepEqual(dates(spring, "2026-03-29", "2026-04-04"), ["2026-03-30"]);
  const autumn = schedule("2026-10-24T02:30", "2026-10-24T04:30", rule("daily"));
  assert.equal(new Date(occurrences(autumn, "2026-10-25", "2026-10-26").next().value.start).toISOString(), "2026-10-25T00:30:00.000Z");
  const allDay = schedule("2026-03-21", "2026-03-23", rule("weekly", 1, [5]));
  const { start, end } = occurrences(allDay, "2026-03-28", "2026-03-29").next().value;
  assert.equal((end - start) / 3600000, 47);
  const overnight = schedule("2026-03-28T23:00", "2026-03-29T04:00", rule("daily"));
  const slot = occurrences(overnight, "2026-03-28", "2026-03-29").next().value;
  assert.equal((slot.end - slot.start) / 3600000, 4);
});

test("validates malformed rules and end dates", () => {
  const start = "2026-03-16";
  for (const invalid of [rule("daily", 0), rule("daily", 53), rule("weekly", 1, [1]),
    rule("weekly", 1, [0, 0]), rule("daily", 1, [], { type: "until", date: "2026-02-30" }),
    rule("daily", 1, [], { type: "count", count: 5001 })]) {
    assert.throws(() => parseRule(invalid, start), /invalid-recurrence/);
  }
});

test("four views include overlapping and moved-in occurrences with stable IDs", () => {
  const event = { id: "master", title: "Test", allDay: true };
  const moved = { ...event, startAt: t("2026-03-29T00:00"), endAt: t("2026-03-31T00:00"), startDate: "2026-03-29", endDate: "2026-03-31" };
  const series = { ...schedule("2026-04-04", "2026-04-06", rule("weekly", 1, [5])), lineage: "master", revision: 1,
    exceptions: [{ key: "2026-04-04", replacement: moved }, { key: "2026-04-11", replacement: null }] };
  for (const view of ["month", "week", "day", "list"]) {
    const period = calendarPeriod(view, new Date("2026-03-30T00:00Z"));
    const { items, incomplete } = expandEvents([{ ...event, series }], midnight(period.from), midnight(period.to), Timestamp.fromMillis);
    assert.equal(incomplete, false);
    assert.equal(items.find(({ id }) => id === "master:2026-04-04")?.startDate, "2026-03-29");
    assert(!items.some(({ id }) => id === "master:2026-04-11"));
  }
});

test("both document and occurrence overflow are reported", () => {
  const start = parisInstant("2026-03-01T00:00");
  const end = parisInstant("2026-04-01T00:00");
  const base = { startAt: t("2026-03-01T09:00"), endAt: t("2026-03-01T10:00") };
  const singles = Array.from({ length: 201 }, (_, id) => ({ ...base, id: String(id) }));
  const series = Array.from({ length: 7 }, (_, id) => ({ ...base, id: String(id), series: {
    ...schedule("2026-03-01T09:00", "2026-03-01T10:00", rule("daily")), lineage: String(id), revision: 1, exceptions: [],
  } }));
  for (const docs of [singles, series]) {
    const result = expandEvents(docs, start, end, Timestamp.fromMillis);
    assert.equal(result.items.length, 200);
    assert.equal(result.incomplete, true);
  }
});
