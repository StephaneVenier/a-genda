import assert from "node:assert/strict";
import { test } from "node:test";
import { consolidateShopping, normalizeIngredient } from "../src/lib/shoppingConsolidation.ts";

const row = (id, name, quantity, unit, category = "other") => ({ id, name, quantity, unit, category });

test("consolidates exact normalized names and compatible units without binary-sum artifacts", () => {
  const rows = [row("1", "  PÂTES  fines ", 500, "g"), row("2", "pates fines", 0.5, "kg"),
    row("3", "Eau", 250, "ml"), row("4", "eau", 0.75, "l"),
    row("5", "Tomate", 2, "piece"), row("6", "Tomate", 3, "piece"),
    row("7", "Sel", 0.1, "g"), row("8", "sel", 0.2, "g")];
  assert.equal(normalizeIngredient("  PÂTES\t fines "), "pates fines");
  assert.deepEqual(consolidateShopping(rows, true).map(({ quantity, unit }) => [quantity, unit]),
    [[1, "kg"], [1, "l"], [5, "piece"], [0.3, "g"]]);
  assert.equal(consolidateShopping(rows, false).length, 8);
  assert.equal(consolidateShopping(rows.slice(1, 2), true)[0].quantity, 0.5);
  assert.equal(consolidateShopping([rows[0], { ...rows[1], quantity: 0.75 }], true)[0].quantity, 1.25);
});

test("keeps unknowns, other units, different categories and near matches separate", () => {
  const rows = [row("1", "Tomates", 400, "g"), row("2", "Tomates", null, "g"),
    row("3", "Tomates cerises", 100, "g"), row("4", "Tomates", 2, "piece"),
    row("5", "Tomates", 2, "other"), row("6", "Tomates", 2, "other"), row("7", "Tomates", 1, "g", "produce"),
    row("8", "Tomates", 2, null)];
  assert.equal(consolidateShopping(rows, true).length, rows.length);
  const limits = consolidateShopping([row("1", "Sel", 100000, "kg"), row("2", "Sel", 1, "g")], true);
  assert.equal(limits[0].invalid, true);
  assert.equal(consolidateShopping([row("1", "Eau", 10, "l"), row("2", "Eau", 0.3333333333333333, "l")], true)[0].invalid, true);
});
