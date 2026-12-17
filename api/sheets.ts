import { Redis } from "@upstash/redis";
import type { CharacterSheet, CloudSheet, JournalFolder, JournalNote, MonsterSheet, SharedStash } from "../src/types.js";
import { dropOldTombstones } from "./_tombstones.js";

// Le schede di una stanza stanno in un hash: campo = id scheda, valore = CloudSheet.
// L'ID della stanza Owlbear fa da chiave condivisa: chi non lo conosce non legge nulla.
// I permessi (acl) li applica solo il client: chi conosce la stanza può leggere e scrivere tutto.
const redis = Redis.fromEnv();
const ID = /^[A-Za-z0-9_-]{1,100}$/;
// Schede, NPC, note, cartelle del Journal e inventario comune insieme.
const MAX_SHEETS = 500;
const MAX_SHEET_BYTES = 200_000;
const MAX_NAMES = 50;
// Voci scritte insieme: uno spostamento tocca al massimo due inventari.
const MAX_CHANGES = 2;

// ARGV: id, revisione attesa (0 = scheda nuova) e valore di ogni voce. Scrive tutte le voci o nessuna.
// Il JSON della scheda non passa per cjson.encode: trasformerebbe gli array vuoti in oggetti.
const WRITE_IF_REV = `
for i = 1, #ARGV, 3 do
  local current = redis.call("HGET", KEYS[1], ARGV[i])
  local rev = current and cjson.decode(current).rev or 0
  if rev ~= tonumber(ARGV[i + 1]) then return "conflict" end
end
for i = 1, #ARGV, 3 do redis.call("HSET", KEYS[1], ARGV[i], ARGV[i + 2]) end
return "ok"`;

const roomKey = (room: string) => `te:room:${room}:sheets`;
const json = (body: unknown, status = 200) => Response.json(body, { status });
const fail = (message: string, status = 400) => json({ error: message }, status);
const validRev = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 0;
const validName = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 100;
const validNames = (value: unknown): value is string[] => Array.isArray(value) && value.length <= MAX_NAMES && value.every(validName);

type Entry = Pick<CloudSheet, "kind" | "sheet" | "acl" | "updatedBy">;

const optionalId = (value: unknown) => value === undefined || typeof value === "string" && ID.test(value);

// Controllo strutturale minimo: PG riconoscibili da identity, NPC da challengeRating, note da body, cartelle dal genitore, inventario comune da oggetti e monete.
function validEntry(value: unknown): value is Entry {
  const entry = value as CloudSheet | null;
  if (!entry || typeof entry !== "object" || !validName(entry.updatedBy)) return false;
  if (!entry.acl || !validNames(entry.acl.view) || !validNames(entry.acl.edit)) return false;
  const sheet = entry.sheet as Partial<CharacterSheet & MonsterSheet & JournalNote & JournalFolder & SharedStash> | null;
  if (!sheet || sheet.schemaVersion !== 1 || typeof sheet.id !== "string" || !ID.test(sheet.id) || typeof sheet.name !== "string") return false;
  if (entry.kind === "note") return typeof sheet.body === "string" && optionalId(sheet.folderId);
  if (entry.kind === "folder") return optionalId(sheet.parentId);
  if (entry.kind === "stash") return !!sheet.currency && typeof sheet.currency === "object" && Array.isArray(sheet.inventory) && sheet.inventory.every((item) => !!item && typeof item.id === "string" && typeof item.name === "string");
  return entry.kind === "pc" ? !!sheet.identity && typeof sheet.identity === "object"
    : entry.kind === "npc" && typeof sheet.challengeRating === "string";
}

async function readBody(request: Request): Promise<{ room: string; [key: string]: unknown } | null> {
  try {
    const body = await request.json() as { room?: unknown };
    return typeof body.room === "string" && ID.test(body.room) ? body as { room: string } : null;
  } catch {
    return null;
  }
}

// 200 con le versioni salvate, 409 con quelle del server (null se non esistono).
async function writeIfRev(room: string, changes: Array<{ rev: number; entry: CloudSheet }>): Promise<{ status: number; entries: Array<CloudSheet | null> } | Response> {
  const args = changes.flatMap(({ rev, entry }) => [entry.sheet.id, rev, JSON.stringify(entry)]);
  if (args.some((value) => typeof value === "string" && value.length > MAX_SHEET_BYTES)) return fail("Scheda troppo grande", 413);
  if (await redis.eval<Array<string | number>, string>(WRITE_IF_REV, [roomKey(room)], args) === "ok") return { status: 200, entries: changes.map(({ entry }) => entry) };
  const ids = changes.map(({ entry }) => entry.sheet.id);
  const current = await redis.hmget<Record<string, CloudSheet | null>>(roomKey(room), ...ids);
  return { status: 409, entries: ids.map((id) => current?.[id] ?? null) };
}

async function writeOne(room: string, rev: number, entry: CloudSheet): Promise<Response> {
  const result = await writeIfRev(room, [{ rev, entry }]);
  return result instanceof Response ? result : json({ entry: result.entries[0] }, result.status);
}

export async function GET(request: Request): Promise<Response> {
  const room = new URL(request.url).searchParams.get("room") ?? "";
  if (!ID.test(room)) return fail("Stanza non valida");
  const entries: CloudSheet[] = await redis.hvals(roomKey(room));
  return json({ sheets: entries });
}

export async function PUT(request: Request): Promise<Response> {
  const body = await readBody(request);
  if (!body) return fail("Richiesta non valida");
  // `changes`: più voci insieme, tutte o nessuna. Altrimenti una voce sola, in `rev` ed `entry`.
  const changes = (Array.isArray(body.changes) ? body.changes : [body]) as Array<{ rev?: unknown; entry?: unknown } | null>;
  if (!changes.length || changes.length > MAX_CHANGES || !changes.every((change): change is { rev: number; entry: Entry } => !!change && validRev(change.rev) && validEntry(change.entry))) return fail("Richiesta non valida");
  if (new Set(changes.map(({ entry }) => entry.sheet.id)).size < changes.length) return fail("Richiesta non valida");
  if (changes.some(({ rev }) => rev === 0) && await redis.hlen(roomKey(body.room)) >= MAX_SHEETS && Object.keys(await dropOldTombstones(redis, roomKey(body.room))).length >= MAX_SHEETS) return fail("Troppe schede nella stanza", 413);
  const updatedAt = Date.now();
  const next = changes.map(({ rev, entry: { kind, sheet, acl, updatedBy } }) => ({ rev, entry: { kind, sheet, acl, updatedBy, rev: rev + 1, updatedAt } as CloudSheet }));
  if (!Array.isArray(body.changes)) return writeOne(body.room, next[0].rev, next[0].entry);
  const result = await writeIfRev(body.room, next);
  return result instanceof Response ? result : json({ entries: result.entries }, result.status);
}

// Cancellazione logica: la scheda resta con deletedAt, così i client offline non la ricreano.
export async function DELETE(request: Request): Promise<Response> {
  const body = await readBody(request);
  if (!body || typeof body.id !== "string" || !ID.test(body.id) || !validRev(body.rev) || !validName(body.updatedBy)) return fail("Richiesta non valida");
  const current = await redis.hget<CloudSheet>(roomKey(body.room), body.id);
  if (!current) return fail("Scheda non trovata", 404);
  const now = Date.now();
  return writeOne(body.room, body.rev, { ...current, rev: body.rev + 1, updatedAt: now, updatedBy: body.updatedBy, deletedAt: now });
}
