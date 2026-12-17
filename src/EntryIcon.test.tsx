// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { EntryIcon } from "./EntryIcon";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("una variante usa l'icona propria o quella dell'oggetto di base", async () => {
  const names = ["Longsword", "Greataxe", "Plate Armor", "Half-Plate Armor", "Arrows"];
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ items: names.map((name) => ({ name, file: `${name}.svg` })) })));
  const box = document.createElement("div");
  const shown = createRoot(box);
  const icon = async (name: string) => { await act(async () => { shown.render(<EntryIcon key={name} name={name}/>); await new Promise((resolve) => setTimeout(resolve)); }); return box.querySelector("img")?.getAttribute("src"); };
  const sword = await icon("Longsword");
  expect(sword).toBe("/icons/Longsword.svg");
  expect(await icon("+1 Longsword")).toBe(sword);
  expect(await icon("Silvered Longsword")).toBe(sword);
  expect(await icon("Greataxe (silvered)")).toBe("/icons/Greataxe.svg");
  expect(await icon("Half Plate Armor of Fire Resistance")).toBe("/icons/Half-Plate Armor.svg");
  expect(await icon("Arrow of Slaying")).toBe("/icons/Arrows.svg");
  expect(await icon("Chiave cantina")).toBeUndefined();
  await act(async () => { shown.unmount(); });
});
