import { shoppingLimits } from "./shopping.ts";
import type { ShoppingDetails } from "./shopping.ts";

type Line = Pick<ShoppingDetails, "name" | "quantity" | "unit" | "category"> & { id: string };
export const normalizeIngredient = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("fr").trim().replace(/\s+/gu, " ");

function decimal(value: number) {
  const [base, exponent = "0"] = String(value).split("e");
  const [whole, fraction = ""] = base.split(".");
  return { digits: BigInt(whole + fraction), scale: fraction.length - Number(exponent) };
}
const ten = (power: number) => BigInt(10) ** BigInt(power);

function total(lines: Line[], unit: Line["unit"]) {
  // Sum each number's decimal representation, then require a lossless decimal round trip.
  const terms = lines.map((line) => {
    const term = decimal(line.quantity!);
    if ((unit === "kg" && line.unit === "g") || (unit === "l" && line.unit === "ml")) term.scale += 3;
    return term;
  });
  const scale = Math.max(0, ...terms.map((term) => term.scale));
  const digits = terms.reduce((sum, term) => sum + term.digits * ten(scale - term.scale), BigInt(0));
  const value = Number(digits.toString() + "e-" + scale);
  if (!Number.isFinite(value) || value < shoppingLimits.minQuantity || value > shoppingLimits.maxQuantity) return null;
  const roundTrip = decimal(value);
  const common = Math.max(scale, roundTrip.scale);
  return digits * ten(common - scale) === roundTrip.digits * ten(common - roundTrip.scale) ? value : null;
}

export function consolidateShopping<T extends Line>(lines: T[], enabled: boolean) {
  const groups = new Map<string, T[]>();
  for (const line of lines.toSorted((a, b) => a.id.localeCompare(b.id))) {
    const { name, category, quantity, unit } = line;
    const family = unit === "g" || unit === "kg" ? "weight" : unit === "ml" || unit === "l" ? "volume" : unit;
    const normalized = normalizeIngredient(name);
    const key = enabled && quantity !== null && Number.isFinite(quantity) && quantity > 0 && unit && unit !== "other" && normalized
      ? JSON.stringify([normalized, category, family]) : JSON.stringify([line.id]);
    const group = groups.get(key);
    if (group) group.push(line);
    else groups.set(key, [line]);
  }
  return [...groups.values()].map((members) => {
    const first = members[0];
    if (members.length === 1) return { name: first.name, category: first.category, unit: first.unit, quantity: first.quantity, members, invalid: false };
    const unit = members.some((line) => line.unit === "kg") ? "kg" : members.some((line) => line.unit === "l") ? "l" : first.unit;
    const quantity = total(members, unit);
    return { name: first.name, category: first.category, unit, quantity, members, invalid: quantity === null };
  });
}
