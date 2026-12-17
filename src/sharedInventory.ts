import { EVERYONE } from "./cloudSheets";
import { earnCoins, spendCoins, type Coins } from "./coins";
import { STASH_ID } from "./constants";
import { unlinkCounters } from "./resources";
import type { CharacterSheet, CloudSheet, InventoryEntry, SharedInventoryItem, SharedStash } from "./types";

// Una scheda o l'inventario comune: chi ha oggetti e monete.
export type Holder = CharacterSheet | SharedStash;

export const newStash = (inventory: InventoryEntry[]): CloudSheet => ({
  kind: "stash", sheet: { schemaVersion: 1, id: STASH_ID, name: "Inventario comune", inventory, currency: {} },
  // Chi può modificarlo lo decide il permesso della stanza, non la voce.
  acl: { view: [EVERYONE], edit: [EVERYONE] }, rev: 0, updatedAt: 0, updatedBy: "",
});

// Il vecchio inventario comune assegnava un oggetto a un PG solo come etichetta: resta scritto nella descrizione.
export const fromShared = (items: SharedInventoryItem[], nameOf: (id: string) => string | undefined): InventoryEntry[] => items.map(({ id, name, quantity, count, description, weight, properties, modifiers, modifiersText, assignedTo }) => {
  const owner = assignedTo && nameOf(assignedTo);
  return { id, name, count: count === undefined ? quantity : count, equipped: false, weight, properties, modifiers, modifiersText, description: [description, owner && `Assegnato a ${owner}`].filter(Boolean).join("\n") || undefined };
});
export const toShared = (inventory: InventoryEntry[]): SharedInventoryItem[] => inventory.map((item) => ({ ...item, quantity: item.count ?? 1, description: item.description ?? "", updatedAt: Date.now() }));

const sameItem = (a: InventoryEntry, b: InventoryEntry) => {
  const key = (item: InventoryEntry) => JSON.stringify([item.name, item.weight ?? null, item.properties ?? "", item.modifiers ?? [], item.modifiersText ?? "", item.description ?? ""]);
  return key(a) === key(b);
};

// Un oggetto senza quantità conta come uno. id: quello dell'oggetto all'arrivo, se non si somma a uno uguale.
export function moveItem(from: Holder, to: Holder, itemId: string, count: number, id: string): void {
  const item = from.inventory.find((entry) => entry.id === itemId);
  const available = item?.count ?? 1;
  if (!item || !(count > 0) || count > available) throw new Error("L'oggetto non è più disponibile in quella quantità");
  const moved: InventoryEntry = { ...item, id, count: item.count == null ? null : count, equipped: false };
  if (count < available) item.count = available - count;
  else {
    if ("counters" in from) unlinkCounters(from, "itemId", itemId);
    from.inventory = from.inventory.filter((entry) => entry !== item);
  }
  const same = moved.count == null ? undefined : to.inventory.find((entry) => entry.count != null && sameItem(entry, moved));
  if (same) same.count = same.count! + count; else to.inventory.push(moved);
}

export function moveCoins(from: Holder, to: Holder, amount: Coins): void {
  const left = spendCoins(from.currency, amount);
  if (!left) throw new Error("Monete insufficienti");
  from.currency = left;
  to.currency = earnCoins(to.currency, amount);
}
