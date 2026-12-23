// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { TOKEN_META_KEY, TURN_META_KEY } from "./constants";
import type { TurnState } from "./types";

const room = vi.hoisted(() => ({ metadata: {} as Record<string, unknown>, setMetadata: vi.fn() }));
const scene = vi.hoisted(() => ({ ready: true }));
const tokens = [
  { id: "t1", layer: "CHARACTER", visible: true, metadata: { [TOKEN_META_KEY]: { characterId: "ada" } } },
  { id: "t2", layer: "CHARACTER", visible: false, metadata: { [TOKEN_META_KEY]: { characterId: "ada" } } },
  { id: "t3", layer: "CHARACTER", visible: true, metadata: { [TOKEN_META_KEY]: { characterId: "bob" } } },
];
vi.mock("@owlbear-rodeo/sdk", () => ({
  default: {
    isAvailable: true,
    scene: { isReady: async () => scene.ready, items: { getItems: async (filter: string[] | ((item: unknown) => boolean)) => tokens.filter(Array.isArray(filter) ? (item) => filter.includes(item.id) : filter) } },
    room: { id: "r1", getMetadata: async () => room.metadata, setMetadata: room.setMetadata },
  },
  buildImageUpload: vi.fn(), buildText: vi.fn(), isImage: (item: object) => "image" in item,
}));

it("iniziativa dalla scheda: i token del PG entrano nei turni o prendono il nuovo valore", async () => {
  room.metadata = { [TURN_META_KEY]: { round: 1, activeIndex: 0, entries: [{ id: "e1", name: "Ada", initiative: 5, tokenId: "t1", characterId: "ada" }] } satisfies TurnState };
  const { setCharacterTokensInitiative } = await import("./obr");
  await setCharacterTokensInitiative("ada", "Ada", 17, 3);
  const entries = (room.setMetadata.mock.lastCall?.[0][TURN_META_KEY] as TurnState).entries;
  expect(entries.map((entry) => [entry.id === "e1" ? "e1" : "new", entry.tokenId, entry.initiative])).toEqual([["e1", "t1", 17], ["new", "t2", 17]]);
  expect(entries[1]).toMatchObject({ name: "Ada", characterId: "ada", initiativeBonus: 3, hidden: true });
});

it("le immagini dei token nei turni restano dopo il ricaricamento, anche se il token non è nella scena aperta", async () => {
  const { getTokenImages } = await import("./obr");
  const guard = { id: "guard", layer: "CHARACTER", metadata: {}, image: { url: "https://owlbear.example/guard.png" } } as unknown as typeof tokens[number];
  const izek = { id: "izek", layer: "CHARACTER", metadata: {}, image: { url: "https://owlbear.example/izek.png" } } as unknown as typeof tokens[number];
  const both = { guard: "https://owlbear.example/guard.png", izek: "https://owlbear.example/izek.png" };
  tokens.push(guard, izek);
  expect(await getTokenImages(["guard", "izek"])).toEqual(both);
  tokens.splice(tokens.indexOf(guard), 1);
  expect(await getTokenImages(["guard", "izek"])).toEqual(both);
  scene.ready = false;
  expect(await getTokenImages(["guard", "izek"])).toEqual(both);
  // Chi esce dai turni esce anche dalla copia.
  expect(await getTokenImages(["izek"])).toEqual({ izek: both.izek });
  expect(await getTokenImages(["guard", "izek"])).toEqual({ izek: both.izek });
  scene.ready = true;
  tokens.splice(tokens.indexOf(izek), 1);
});
