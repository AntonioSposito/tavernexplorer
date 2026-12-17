import { beforeEach, expect, it, vi } from "vitest";

import { store } from "./fakeRedis";
vi.mock("@upstash/redis", async () => (await import("./fakeRedis")).fakeRedisModule);

const { GET, PUT, DELETE } = await import("../api/sheets");
const sheet = (id = "pg1", extra = {}) => ({ schemaVersion: 1, id, name: "Aria", identity: {}, ...extra });
const monster = { schemaVersion: 1, id: "npc1", name: "Goblin", challengeRating: "1/4" };
const call = (handler: (request: Request) => Promise<Response>, method: string, body: unknown) =>
  handler(new Request("http://test/api/sheets", { method, body: JSON.stringify(body) }));
const put = (rev: number, entry: unknown) => call(PUT, "PUT", { room: "r1", rev, entry });
const entry = (extra = {}) => ({ kind: "pc", sheet: sheet(), acl: { view: [], edit: [] }, updatedBy: "GM", ...extra });

beforeEach(() => store.clear());

it("crea con rev 1 e rifiuta la seconda scrittura con la stessa rev di partenza", async () => {
  const first = await put(0, entry());
  expect(first.status).toBe(200);
  expect((await first.json()).entry.rev).toBe(1);
  expect((await put(1, entry({ updatedBy: "Marco" }))).status).toBe(200);
  const stale = await put(1, entry({ updatedBy: "Luca" }));
  expect(stale.status).toBe(409);
  expect((await stale.json()).entry).toMatchObject({ rev: 2, updatedBy: "Marco" });
});

it("non sovrascrive una scheda esistente come se fosse nuova", async () => {
  await put(0, entry());
  expect((await put(0, entry())).status).toBe(409);
});

it("rifiuta schede non valide o troppo grandi", async () => {
  expect((await put(0, entry({ acl: { view: "Marco", edit: [] } }))).status).toBe(400);
  expect((await put(0, entry({ sheet: sheet("../x") }))).status).toBe(400);
  expect((await put(-1, entry())).status).toBe(400);
  expect((await put(0, entry({ sheet: sheet("pg1", { biography: "x".repeat(200_001) }) }))).status).toBe(413);
});

it("la cancellazione è logica e passa dal controllo di rev", async () => {
  await put(0, entry());
  expect((await call(DELETE, "DELETE", { room: "r1", id: "pg1", rev: 0, updatedBy: "GM" })).status).toBe(409);
  expect((await call(DELETE, "DELETE", { room: "r1", id: "pg1", rev: 1, updatedBy: "GM" })).status).toBe(200);
  expect((await call(DELETE, "DELETE", { room: "r1", id: "nope", rev: 0, updatedBy: "GM" })).status).toBe(404);
  const { sheets } = await (await GET(new Request("http://test/api/sheets?room=r1"))).json();
  expect(sheets).toHaveLength(1);
  expect(sheets[0]).toMatchObject({ rev: 2, sheet: { id: "pg1" } });
  expect(sheets[0].deletedAt).toEqual(expect.any(Number));
});

it("accetta PG e NPC solo con il formato giusto", async () => {
  expect((await put(0, entry({ kind: "npc", sheet: monster }))).status).toBe(200);
  expect((await put(0, entry({ kind: "npc" }))).status).toBe(400);
  expect((await put(0, entry({ sheet: { ...monster, id: "npc2" } }))).status).toBe(400);
  expect((await put(0, entry({ kind: "boss" }))).status).toBe(400);
  const { sheets } = await (await GET(new Request("http://test/api/sheets?room=r1"))).json();
  expect(sheets[0]).toMatchObject({ kind: "npc", rev: 1, sheet: { name: "Goblin" } });
});

it("accetta note e cartelle del Journal con riferimenti validi", async () => {
  const note = { schemaVersion: 1, id: "n1", name: "Indizi", body: "La chiave è nel pozzo.", folderId: "f1" };
  const folder = { schemaVersion: 1, id: "f1", name: "Avventura", parentId: "f0" };
  expect((await put(0, entry({ kind: "note", sheet: note }))).status).toBe(200);
  expect((await put(0, entry({ kind: "folder", sheet: folder }))).status).toBe(200);
  expect((await put(0, entry({ kind: "folder", sheet: { schemaVersion: 1, id: "f2", name: "Radice" } }))).status).toBe(200);
  expect((await put(0, entry({ kind: "note", sheet: { ...note, id: "n2", body: 3 } }))).status).toBe(400);
  expect((await put(0, entry({ kind: "note", sheet: { ...note, id: "n3", folderId: "../x" } }))).status).toBe(400);
  expect((await put(0, entry({ kind: "folder", sheet: { ...folder, id: "f3", parentId: 7 } }))).status).toBe(400);
});

it("al limite di 500 voci le schede cancellate da più di 30 giorni fanno posto, quelle recenti no", async () => {
  const fill = (deletedAt: number) => new Map(Array.from({ length: 500 }, (_, index) => [`s${index}`, JSON.stringify({ ...entry({ sheet: sheet(`s${index}`) }), rev: 1, deletedAt })]));
  store.set("te:room:r1:sheets", fill(Date.now() - 1000));
  expect((await put(0, entry())).status).toBe(413);
  store.set("te:room:r1:sheets", fill(Date.now() - 31 * 24 * 60 * 60 * 1000));
  expect((await put(0, entry())).status).toBe(200);
  expect(store.get("te:room:r1:sheets")!.size).toBe(1);
});

it("scrive più voci insieme, tutte o nessuna", async () => {
  const stash = (inventory: unknown = []) => entry({ kind: "stash", sheet: { schemaVersion: 1, id: "shared-inventory", name: "Inventario comune", inventory, currency: {} } });
  const putAll = (...changes: unknown[]) => call(PUT, "PUT", { room: "r1", changes });
  await put(0, entry());
  const saved = await putAll({ rev: 1, entry: entry({ updatedBy: "Ada" }) }, { rev: 0, entry: stash() });
  expect(saved.status).toBe(200);
  expect((await saved.json()).entries.map((item: { rev: number }) => item.rev)).toEqual([2, 1]);
  const stale = await putAll({ rev: 2, entry: entry({ updatedBy: "Luca" }) }, { rev: 0, entry: stash() });
  expect(stale.status).toBe(409);
  expect((await stale.json()).entries).toMatchObject([{ rev: 2, updatedBy: "Ada" }, { rev: 1 }]);
  const { sheets } = await (await GET(new Request("http://test/api/sheets?room=r1"))).json();
  expect(sheets).toMatchObject([{ rev: 2, updatedBy: "Ada" }, { rev: 1 }]);
  expect((await putAll()).status).toBe(400);
  expect((await putAll({ rev: 2, entry: entry() }, { rev: 2, entry: entry() })).status).toBe(400);
  expect((await putAll({ rev: 1, entry: stash([{ id: 3 }]) })).status).toBe(400);
});
