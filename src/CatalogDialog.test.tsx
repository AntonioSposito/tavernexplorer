// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { CatalogDialog } from "./CatalogDialog";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("mostra 100 righe alla volta, cerca in tutte e mette prima il nome esatto", async () => {
  const box = document.body.appendChild(document.createElement("div"));
  const root = createRoot(box);
  const items = [...Array.from({ length: 150 }, (_, index) => ({ id: `a${index}`, label: `+1 Cosa ${index}`, detail: "" })), { id: "x", label: "+1 Longsword", detail: "" }, { id: "y", label: "Longsword", detail: "" }];
  await act(async () => root.render(<CatalogDialog open title="T" description="D" items={items} selectedId="" onSelect={() => undefined} onClose={() => undefined}/>));
  const labels = () => [...document.querySelectorAll(".catalog-option strong")].map((item) => item.textContent);
  expect(labels()).toHaveLength(100);
  expect(document.body.textContent).toContain("Primi 100 di 152");
  const input = document.querySelector<HTMLInputElement>('[aria-label="Cerca nel catalogo"]')!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "longsword"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(labels()).toEqual(["Longsword", "+1 Longsword"]);
  await act(async () => root.unmount());
});
