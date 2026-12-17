import { expect, it } from "vitest";
import { import5eToolsItems } from "./import5etools";
import { createBlankSheet } from "./blankSheet";
import { actionFromItem } from "./itemModifiers";

it("converte gli oggetti 5e.tools nei campi dello zaino, edizione 2024 prima", async () => {
  const items = await import5eToolsItems(
    { baseitem: [
      { name: "Leather Armor", source: "PHB", type: "LA", ac: 11, weight: 10, reprintedAs: ["Leather Armor|XPHB"] },
      { name: "Leather Armor", source: "XPHB", type: "LA|XPHB", ac: 11, weight: 10 },
      { name: "Shield", source: "XPHB", type: "S|XPHB", ac: 2, weight: 6 },
      { name: "Dagger", source: "XPHB", type: "M|XPHB", weight: 1, dmg1: "1d4", dmgType: "P", property: ["F|XPHB", { uid: "T|XPHB" }], range: "20/60", mastery: ["Nick|XPHB"] },
    ], itemMastery: [{ name: "Nick", source: "XPHB", entries: ["The extra attack of the {@variantrule Light|XPHB} property is part of the Attack action."] }] },
    { item: [
      { name: "Ring of Protection", source: "XDMG", type: "RG|XDMG", rarity: "rare", bonusAc: "+1", bonusSavingThrow: "+1", entries: ["You gain a {@b +1} bonus."] },
      { name: "Copia", source: "X", _copy: { name: "Shield" } },
    ] },
  );
  expect(items.map((item) => item.id)).toEqual(["Dagger|XPHB", "Leather Armor|XPHB", "Ring of Protection|XDMG", "Shield|XPHB"]);
  expect(items.find((item) => item.name === "Leather Armor")!.item).toMatchObject({ weight: 10, modifiersText: "Item Type: Light Armor, AC 11" });
  expect(items.find((item) => item.name === "Shield")!.item.modifiersText).toBe("Item Type: Shield, AC +2");
  expect(items.find((item) => item.name === "Dagger")!.item.properties).toBe("1d4 Perforante, Finesse, Thrown, Gittata 20/60, Mastery: Nick");
  expect(items.find((item) => item.name === "Dagger")!.item.description).toBe("Mastery: Nick. The extra attack of the Light property is part of the Attack action.");
  const ring = items.find((item) => item.name === "Ring of Protection")!;
  expect(ring.detail).toBe("XDMG · Ring · rare");
  expect(ring.item).toMatchObject({ weight: null, modifiersText: "AC +1, Saving Throws +1", description: "You gain a +1 bonus." });
});

it("include i gruppi (Arcane Focus) e gli oggetti copiati da un altro, con le modifiche", async () => {
  const items = await import5eToolsItems({ baseitem: [] }, {
    item: [
      { name: "Ashen Band of Courage", source: "ICC", type: "RG", rarity: "rare", reprintedAs: ["Band|XX"], entries: ["While wearing this ring, you can't be frightened.", "It glows."] },
      { name: "Ashen Band of Endless Courage", source: "ICC", _copy: { name: "Ashen Band of Courage", source: "ICC", _mod: { entries: { mode: "replaceArr", replace: { regex: "^While wearing this ring," }, items: "While wearing this ring, you are immune to Charmed." } } }, rarity: "legendary" },
      { name: "Orfano", source: "X", _copy: { name: "Assente", source: "X" } },
    ],
    itemGroup: [
      { name: "Arcane Focus", source: "PHB", type: "SCF", reprintedAs: ["Arcane Focus|XPHB"], items: ["Crystal|PHB"] },
      { name: "Arcane Focus", source: "XPHB", type: "SCF|XPHB", entries: ["A focus."], items: ["Crystal|XPHB", "Orb|XPHB"] },
    ],
  });
  expect(items.map((item) => item.id)).toEqual(["Arcane Focus|XPHB", "Ashen Band of Endless Courage|ICC"]);
  expect(items[0]).toMatchObject({ detail: "XPHB · Spellcasting Focus", item: { description: "A focus.\n\nVarianti: Crystal, Orb." } });
  expect(items[1]).toMatchObject({ detail: "ICC · Ring · legendary", item: { description: "While wearing this ring, you are immune to Charmed.\n\nIt glows." } });
});

it("un'arma magica senza maestria prende quella dell'arma di base", async () => {
  const items = await import5eToolsItems(
    { baseitem: [{ name: "Shortsword", source: "PHB", type: "M", reprintedAs: ["Shortsword|XPHB"] }, { name: "Shortsword", source: "XPHB", type: "M|XPHB", dmg1: "1d6", dmgType: "P", mastery: ["Vex|XPHB"] }], itemMastery: [{ name: "Vex", source: "XPHB", entries: ["Advantage."] }] },
    { item: [{ name: "Flame Tongue Shortsword", source: "DMG", baseItem: "shortsword|phb", type: "M", dmg1: "1d6", dmgType: "P" }] },
  );
  expect(items.find((item) => item.name === "Flame Tongue Shortsword")!.item.properties).toBe("1d6 Perforante, Mastery: Vex");
});

it("crea le varianti magiche 2024 dagli oggetti di base, col bonus dell'arma nell'azione", async () => {
  const items = await import5eToolsItems(
    { baseitem: [
      { name: "Longsword", source: "PHB", type: "M", weapon: true, reprintedAs: ["Longsword|XPHB"] },
      { name: "Longsword", source: "XPHB", type: "M|XPHB", weapon: true, rarity: "none", weight: 3, dmg1: "1d8", dmgType: "S" },
      { name: "Net", source: "XPHB", type: "M|XPHB", weapon: true },
      { name: "Arrow", source: "XPHB", type: "A|XPHB", entries: ["An arrow."] },
      { name: "Arrows (20)", source: "XPHB", type: "A|XPHB", packContents: ["arrow|xphb"] },
      { name: "Shield", source: "XPHB", type: "S|XPHB", ac: 2 },
    ] },
    { item: [{ name: "+1 Shield", source: "XDMG", type: "S|XPHB", ac: 2, bonusAc: "+1" }] },
    { magicvariant: [
      { name: "+1 Weapon", requires: [{ weapon: true }], excludes: { name: "Net" }, inherits: { namePrefix: "+1 ", source: "XDMG", rarity: "uncommon", bonusWeapon: "+1", entries: ["You have a {=bonusWeapon} bonus."] } },
      { name: "Ammunition of Slaying", requires: [{ type: "AF|XDMG" }, { type: "A|XPHB" }], inherits: { nameSuffix: " of Slaying", source: "XDMG", entries: ["It slays."] } },
      { name: "+1 Shield (*)", requires: [{ type: "S|XPHB" }], inherits: { namePrefix: "+1 ", source: "XDMG", bonusAc: "+1" } },
      { name: "Silvered Weapon", requires: [{ weapon: true }], inherits: { namePrefix: "Silvered ", source: "PHB", reprintedAs: ["Silvered Weapon|XDMG"] } },
      { name: "Senza regole", _copy: { name: "Altro" } },
    ] },
  );
  expect(items.map((item) => item.id).sort()).toEqual(["+1 Longsword|XDMG", "+1 Shield|XDMG", "Arrow of Slaying|XDMG", "Arrows (20)|XPHB", "Arrow|XPHB", "Longsword|XPHB", "Net|XPHB", "Shield|XPHB"]);
  const sword = items.find((item) => item.name === "+1 Longsword")!;
  expect(sword).toMatchObject({ detail: "XDMG · Melee Weapon · uncommon · 3 lb", item: { weight: 3, properties: "1d8 Tagliente, Bonus magico +1", description: "You have a +1 bonus." } });
  expect(items.find((item) => item.name === "Arrow of Slaying")!.item.description).toBe("An arrow.\n\nIt slays.");
  const action = actionFromItem({ id: "s", count: 1, equipped: true, ...sword.item }, createBlankSheet("Ada"));
  expect(action).toMatchObject({ name: "+1 Longsword", weapon: "Longsword", magicBonus: 1 });
  expect(actionFromItem({ id: "l", count: 1, equipped: true, ...items.find((item) => item.name === "Longsword")!.item }, createBlankSheet("Ada")).magicBonus).toBeUndefined();
});
