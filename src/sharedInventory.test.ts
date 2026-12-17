import { expect, it } from "vitest";
import { createBlankSheet } from "./blankSheet";
import { fromShared, moveCoins, moveItem, newStash, toShared } from "./sharedInventory";
import type { SharedStash } from "./types";

const arrows = { id: "a", name: "Frecce", count: 20, equipped: true, weight: 0.05 };
const setup = () => {
  const sheet = { ...createBlankSheet("Ada"), id: "ada", inventory: [{ ...arrows }], counters: [{ id: "c", name: "Frecce", current: 20, max: 20, recovery: "none" as const, itemId: "a" }] };
  return { sheet, stash: newStash([]).sheet as SharedStash };
};

it("sposta una parte degli oggetti, poi il resto si somma a quelli uguali", () => {
  const { sheet, stash } = setup();
  moveItem(sheet, stash, "a", 5, "n1");
  expect(sheet.inventory).toEqual([{ ...arrows, count: 15 }]);
  expect(stash.inventory).toEqual([{ ...arrows, id: "n1", count: 5, equipped: false }]);
  moveItem(sheet, stash, "a", 15, "n2");
  expect(sheet.inventory).toEqual([]);
  expect(stash.inventory).toMatchObject([{ id: "n1", count: 20 }]);
  // La risorsa collegata resta nella scheda, scollegata.
  expect(sheet.counters[0].itemId).toBeUndefined();
});

it("non sposta più di quanto c'è e non somma oggetti diversi o senza quantità", () => {
  const { sheet, stash } = setup();
  expect(() => moveItem(sheet, stash, "a", 21, "n")).toThrow("non è più disponibile");
  expect(() => moveItem(sheet, stash, "sparito", 1, "n")).toThrow("non è più disponibile");
  expect(() => moveItem(sheet, stash, "a", Number.NaN, "n")).toThrow();
  stash.inventory = [{ ...arrows, id: "magic", description: "+1" }, { id: "r", name: "Corda", count: null, equipped: false }];
  moveItem(sheet, stash, "a", 1, "n");
  moveItem(stash, sheet, "r", 1, "r2");
  expect(stash.inventory.map(({ id, count }) => [id, count])).toEqual([["magic", 20], ["n", 1]]);
  expect(sheet.inventory.at(-1)).toMatchObject({ id: "r2", name: "Corda", count: null });
});

it("sposta le monete con il cambio e rifiuta se non bastano", () => {
  const { sheet, stash } = setup();
  sheet.currency = { gp: 2 };
  moveCoins(sheet, stash, { sp: 5 });
  expect(sheet.currency).toMatchObject({ gp: 1, sp: 5 });
  expect(stash.currency).toMatchObject({ sp: 5, gp: 0 });
  expect(() => moveCoins(sheet, stash, { gp: 9 })).toThrow("Monete insufficienti");
});

it("legge il vecchio formato e conserva tutto in un giro di TavernPack", () => {
  expect(fromShared([{ id: "i", name: "Corda", quantity: 2, description: "Seta", assignedTo: "ada", updatedAt: 1 }], () => "Ada")).toMatchObject([{ id: "i", count: 2, equipped: false, description: "Seta\nAssegnato a Ada" }]);
  const item = { id: "i", name: "Scudo", count: null, equipped: false, weight: 6, properties: "x", modifiers: [{ id: "m", target: "ac", amount: 2 }], modifiersText: undefined, description: "Legno" };
  expect(fromShared(toShared([item]), () => undefined)).toEqual([item]);
});
