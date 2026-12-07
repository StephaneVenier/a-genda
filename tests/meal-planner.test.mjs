import assert from "node:assert/strict";
import { test } from "node:test";
import { currentMealDate, isMealDate, mealId, mealWeek, shiftMealWeek } from "../src/lib/mealPlanner.ts";

test("meal dates are civil and validated strictly, including leap years", () => {
  for (const date of ["2024-02-29", "2000-02-29", "1900-01-01"]) assert(isMealDate(date));
  for (const date of ["1900-02-29", "2026-02-29", "2026-02-30", "2026-13-01", "2026-3-01", "2026-12-07T00:00Z", null]) assert(!isMealDate(date));
  assert.equal(mealId("2026-12-07", "lunch"), "2026-12-07_lunch");
  assert.equal(mealId("2026-12-07", "dinner"), "2026-12-07_dinner");
});

test("weeks start on Monday, cross years and follow Paris rather than device or UTC time", () => {
  const date = currentMealDate(Date.parse("2026-12-06T23:10:00Z"));
  assert.equal(date, "2026-12-07");
  assert.equal(mealWeek(date).start, date);
  const week = mealWeek("2027-01-03");
  assert.deepEqual(week.days, ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  assert.equal(week.end, "2027-01-04");
  assert.equal(mealWeek(shiftMealWeek("2027-01-03", 1)).start, "2027-01-04");
  assert.equal(mealWeek(shiftMealWeek("2027-01-03", -1)).start, "2026-12-21");
});
