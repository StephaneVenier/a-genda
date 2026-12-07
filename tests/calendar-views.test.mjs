import assert from "node:assert/strict";
import { test } from "node:test";
import { calendarPeriod, civilDate, layoutIntervals, midnight, moveDate, overlapsDays, plusDays, sliceDay } from "../src/lib/calendarViews.ts";

const date = (value) => new Date(value + "T00:00Z");
const stamp = (value) => ({ toMillis: () => value });

test("calendar periods use Mondays, handle six rows and preserve the selected civil day when possible", () => {
  const selected = date("2026-03-31");
  assert.equal(civilDate(calendarPeriod("week", selected).from), "2026-03-30");
  assert.equal(civilDate(calendarPeriod("day", selected).from), "2026-03-31");
  assert.equal(calendarPeriod("list", selected).days.length, 30);
  assert.equal(civilDate(moveDate("list", selected, 1)), "2026-04-30");
  assert.equal(civilDate(moveDate("month", date("2024-01-31"), 1)), "2024-02-29");
  assert.equal(civilDate(moveDate("month", date("2026-12-24"), 1)), "2027-01-24");
  const grid = calendarPeriod("month", date("2026-03-15"));
  assert.equal(grid.days.length, 42);
  assert.equal(civilDate(grid.from), "2026-02-23");
  assert.equal(civilDate(grid.to), "2026-04-06");
});

test("exclusive intervals split on midnight in Paris, including DST and all-day spans", () => {
  for (const [key, hours] of [["2026-03-29", 23], ["2026-10-25", 25]]) {
    const day = date(key);
    const start = midnight(day);
    const end = midnight(plusDays(day, 1));
    const event = { startAt: stamp(start - 3600000), endAt: stamp(end) };
    assert.equal((end - start) / 3600000, hours);
    assert.deepEqual(sliceDay(event, start, end), { from: start, to: end });
    assert.equal(sliceDay(event, end, midnight(plusDays(day, 2))), null);
    assert.equal(overlapsDays(event), true);
  }
});

test("simultaneous events occupy distinct lanes, while touching intervals share a lane", () => {
  const layout = layoutIntervals([{ from: 4, to: 5 }, { from: 1, to: 2 }, { from: 0, to: 4 }, { from: 2, to: 3 }]);
  assert.deepEqual(layout.map(({ lane, lanes }) => [lane, lanes]), [[0, 2], [1, 2], [1, 2], [0, 1]]);
});
