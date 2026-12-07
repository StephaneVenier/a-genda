import assert from "node:assert/strict";
import { test } from "node:test";
import { emptyFilters, filterEvents, filterKey, readFilters } from "../src/lib/calendarFilters.ts";
import { categoryDisplay } from "../src/lib/calendarCategories.ts";
import { categories } from "../src/lib/calendarModel.ts";

const group = { category: "family", attribution: "group", people: [] };
const mine = { category: "sport", attribution: "people", people: [{ kind: "account", id: "me" }] };
const historical = { category: "custom:123", attribution: "people", people: [{ kind: "familyProfile", id: "archived" }, { kind: "account", id: "removed" }] };
const unrelated = { category: "work", attribution: "people", people: [{ kind: "account", id: "other" }] };
const events = [group, mine, historical, unrelated];

test("category selections union, then intersect with person filters; collective events bypass only the person filter", () => {
  assert.deepEqual(filterEvents(events, { ...emptyFilters, categories: ["family", "custom:123"] }), [group, historical]);
  assert.deepEqual(filterEvents(events, { ...emptyFilters, mode: "mine" }, "me"), [group, mine]);
  assert.deepEqual(filterEvents(events, { ...emptyFilters, mode: "people", people: ["familyProfile:archived", "account:me"] }), [group, mine, historical]);
  assert.deepEqual(filterEvents(events, { ...emptyFilters, mode: "people", people: ["account:removed"], categories: ["custom:123", "sport"] }), [historical]);
  assert.deepEqual(filterEvents(events, { ...emptyFilters, mode: "people" }), [group]);
  assert.deepEqual(filterEvents(events, emptyFilters), events);
});

test("local filter preferences are distinct by group and account, and tolerate unusable storage", () => {
  const map = new Map();
  const storage = { getItem: (key) => map.get(key) };
  const key = filterKey("maison", "alice");
  map.set(key, JSON.stringify({ categories: ["sport", "sport"], mode: "mine", people: [] }));
  assert.deepEqual(readFilters(storage, key), { categories: ["sport"], mode: "mine", people: [] });
  assert.deepEqual(readFilters(storage, filterKey("vacances", "alice")), emptyFilters);
  assert.deepEqual(readFilters(storage, filterKey("maison", "bob")), emptyFilters);
  map.set(key, "{");
  assert.deepEqual(readFilters(storage, key), emptyFilters);
  assert.deepEqual(readFilters({ getItem() { throw new Error("storage"); } }, key), emptyFilters);
});

test("native IDs/colors and custom snapshots render independently of any catalogue", () => {
  assert.equal(Object.keys(categories).length, 8);
  for (const [category, [label, , style]] of Object.entries(categories)) {
    assert.deepEqual(categoryDisplay({ category, color: "spoofed" }), { label, style });
  }
  assert.deepEqual(categoryDisplay({ category: "custom:123", categoryLabel: "Ancien nom", color: "pink" }),
    { label: "Ancien nom", style: "bg-pink-100 text-pink-900" });
  assert.equal(categoryDisplay({ category: "custom:123", color: "invalid" }).label, "Catégorie indisponible");
});
