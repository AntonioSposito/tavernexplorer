import { STASH_ID } from "./constants";
import { storage } from "./storage";
import type { CloudSheet } from "./types";

export interface Viewer { name: string; role: "GM" | "PLAYER" }
// loading: solo nello stato iniziale dell'app, prima della prima risposta del server.
export interface LibraryState { entries: CloudSheet[]; offline: boolean; conflict: string | null; loading?: boolean }

// Permessi applicati solo dall'estensione: chi conosce la stanza può aggirarli via API.
// EVERYONE nelle liste ACL vale per tutti i giocatori della stanza.
export const EVERYONE = "*";
const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase("it") === b.trim().toLocaleLowerCase("it");
const allows = (names: string[], viewer: Viewer) => names.some((name) => name === EVERYONE || sameName(name, viewer.name));
export const canEditCloudSheet = (entry: CloudSheet, viewer: Viewer) => viewer.role === "GM" || allows(entry.acl.edit, viewer);
export const canViewCloudSheet = (entry: CloudSheet, viewer: Viewer) => canEditCloudSheet(entry, viewer) || allows(entry.acl.view, viewer);
// Proposte nei selettori dei permessi: giocatori connessi più i nomi già usati in qualunque voce della libreria.
const nameKey = (name: string) => name.trim().toLocaleLowerCase("it");
export const aclCandidates = (entries: CloudSheet[], members: Array<{ name: string; role: "GM" | "PLAYER" }>) =>
  [...new Map([EVERYONE, ...members.filter((member) => member.role !== "GM").map((member) => member.name), ...entries.flatMap((entry) => [...entry.acl.view, ...entry.acl.edit])].map((name) => [nameKey(name), name])).values()];

interface Options {
  room: string;
  viewer: Viewer;
  onChange: (state: LibraryState) => void;
  fetch?: typeof fetch;
  // Avviso agli altri client dopo ogni salvataggio (es. broadcast Owlbear) e relativo ascolto.
  notify?: () => void;
  subscribe?: (onChange: () => void) => () => void;
  // Inventario comune da mostrare finché la stanza non ne ha uno salvato (rev 0): si crea alla prima modifica.
  loadStash?: (entries: CloudSheet[]) => Promise<CloudSheet>;
  pollMs?: number;
  debounceMs?: number;
}

// Modifica di una o più voci insieme. Riceve copie delle voci e può essere rifatta su versioni più nuove: se non è più possibile, lancia un errore.
export type EntriesChange = (entries: CloudSheet[]) => CloudSheet[];

export class SheetExistsError extends Error {}

const OFFLINE = "Offline: modifiche disabilitate finché il server non risponde";

// Libreria della stanza: il server è la fonte di verità, il browser tiene solo una cache di lettura.
export function createCloudLibrary({ room, viewer, onChange, fetch: request = fetch, notify = () => undefined, subscribe, loadStash, pollMs = 90_000, debounceMs = 1_500 }: Options) {
  const url = "/api/sheets";
  const server = new Map<string, CloudSheet>();
  const pending = new Map<string, CloudSheet>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const inFlight = new Set<string>();
  // Voci nuove non ancora salvate: si vedono subito, e spariscono se il salvataggio fallisce.
  const adding = new Map<string, CloudSheet>();
  // Modifiche di `change` non ancora salvate: si vedono subito sopra le voci, e toglierle dalla lista le annulla.
  const changes: Array<{ ids: string[]; apply: EntriesChange }> = [];
  let changeQueue: Promise<unknown> = Promise.resolve();
  let saves = 0;
  let stash: CloudSheet | undefined;
  let offline = false;
  let conflict: string | null = null;

  const send = (method: string, body: unknown) => request(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify({ room, ...body as object }) });

  function emit() {
    const known = new Map([...stash ? [stash] : [], ...adding.values(), ...server.values()].map((entry) => [entry.sheet.id, pending.get(entry.sheet.id) ?? entry]));
    for (const { ids, apply } of changes) {
      const found = ids.flatMap((id) => known.get(id) ?? []);
      try { if (found.length === ids.length) for (const entry of apply(structuredClone(found))) known.set(entry.sheet.id, entry); }
      catch { /* non più possibile: l'errore lo dà il salvataggio */ }
    }
    const merged = [...known.values()];
    // Le cartelle del Journal arrivano a tutti: quali mostrare lo decide il contenuto visibile (come Roll20).
    const entries = merged.filter((entry) => !entry.deletedAt && (entry.kind === "folder" || canViewCloudSheet(entry, viewer)));
    // pending: un'altra finestra senza modifiche riscrive la cache con la sua copia, più vecchia ma con la stessa rev.
    if (!offline) storage.cloudCache.set(room, entries.map((entry) => ({ ...entry, pending: pending.has(entry.sheet.id) || adding.has(entry.sheet.id) || changes.some(({ ids }) => ids.includes(entry.sheet.id)) })));
    onChange({ entries, offline, conflict });
  }

  async function refresh(): Promise<void> {
    const started = saves;
    try {
      const response = await request(`${url}?room=${encodeURIComponent(room)}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { sheets } = await response.json() as { sheets: CloudSheet[] };
      // Letta prima di uno spostamento appena salvato: farebbe ricomparire l'oggetto nel vecchio posto.
      if (started !== saves) return refresh();
      server.clear();
      for (const entry of sheets) server.set(entry.sheet.id, entry);
      offline = false;
      for (const id of pending.keys()) schedule(id);
    } catch {
      offline = true;
      if (!server.size) for (const entry of storage.cloudCache.get(room)) server.set(entry.sheet.id, entry);
    }
    emit();
    if (offline || stash || !loadStash || server.has(STASH_ID)) return;
    stash = await loadStash([...server.values()]).catch(() => undefined);
    if (stash) emit();
  }

  // Risposta comune a PUT e DELETE: 200 salva, 409 adotta la versione del server e segnala il conflitto.
  async function apply(id: string, response: Response): Promise<boolean> {
    if (response.status !== 200 && response.status !== 409) throw new Error((await response.json().catch(() => null))?.error ?? `HTTP ${response.status}`);
    const { entry } = await response.json() as { entry: CloudSheet | null };
    if (entry) server.set(id, entry); else server.delete(id);
    if (response.status === 200) notify();
    if (response.status === 409) conflict = `${entry?.sheet.name ?? "Una scheda"} è stata modificata da qualcun altro: è stata ricaricata la versione del server.`;
    return response.status === 200;
  }

  function schedule(id: string) {
    clearTimeout(timers.get(id));
    timers.set(id, setTimeout(() => void flush(id), debounceMs));
  }

  async function flush(id: string) {
    timers.delete(id);
    const entry = pending.get(id);
    if (!entry) return;
    if (inFlight.has(id)) return schedule(id);
    inFlight.add(id);
    try {
      const { kind, sheet, acl } = entry;
      // La rev è quella da cui è partita la modifica: se nel frattempo qualcuno ha salvato, il server risponde 409 invece di perdere la sua.
      const saved = await apply(id, await send("PUT", { rev: entry.rev, entry: { kind, sheet, acl, updatedBy: viewer.name } }));
      // Una modifica arrivata durante l'invio resta in coda e riparte con la nuova rev.
      const newer = pending.get(id);
      if (!saved || !newer || newer === entry) pending.delete(id);
      else { pending.set(id, { ...newer, rev: server.get(id)!.rev }); schedule(id); }
    } catch {
      offline = true;
    } finally {
      inFlight.delete(id);
      emit();
    }
  }

  function editable(id: string): CloudSheet {
    if (offline) throw new Error(OFFLINE);
    const entry = pending.get(id) ?? server.get(id) ?? adding.get(id) ?? (id === STASH_ID ? stash : undefined);
    if (!entry || entry.deletedAt) throw new Error("Scheda non trovata");
    if (!canEditCloudSheet(entry, viewer)) throw new Error("Non hai il permesso di modificare questa scheda");
    return entry;
  }

  // Salva le voci insieme, tutte o nessuna. Se qualcuno le ha cambiate nel frattempo, rifà la modifica sulle versioni nuove.
  async function commit(ids: string[], apply: EntriesChange) {
    for (let tries = 0; tries < 5; tries++) {
      while (ids.some((id) => inFlight.has(id))) await new Promise((resolve) => setTimeout(resolve, 50));
      const before = ids.map(editable);
      const after = apply(structuredClone(before));
      for (const id of ids) inFlight.add(id);
      try {
        const response = await send("PUT", { changes: after.map(({ kind, sheet, acl }, index) => ({ rev: before[index].rev, entry: { kind, sheet, acl, updatedBy: viewer.name } })) })
          .catch(() => { throw new Error("Modifica non salvata: server non raggiungibile"); });
        if (response.status !== 200 && response.status !== 409) throw new Error((await response.json().catch(() => null))?.error ?? `HTTP ${response.status}`);
        const { entries } = await response.json() as { entries: Array<CloudSheet | null> };
        const saved = response.status === 200;
        ids.forEach((id, index) => {
          const entry = entries[index];
          if (entry) server.set(id, entry); else server.delete(id);
          // Le modifiche in attesa sono partite insieme a questa; con un conflitto su quella voce si perdono, come in flush.
          if (!pending.has(id) || !saved && entry?.rev === before[index].rev) return;
          pending.delete(id);
          if (!saved) conflict = `${before[index].sheet.name} è stata modificata da qualcun altro: è stata ricaricata la versione del server.`;
        });
        if (saved) { saves++; return; }
      } finally {
        for (const id of ids) inFlight.delete(id);
      }
    }
    throw new Error("Altri stanno modificando lo stesso inventario: riprova");
  }

  // Si vede subito; la promessa si risolve a salvataggio fatto e fallisce se la modifica è stata annullata.
  async function change(ids: string[], apply: EntriesChange): Promise<void> {
    ids.forEach(editable);
    const item = { ids, apply };
    changes.push(item);
    emit();
    const done = changeQueue.then(() => commit(ids, apply)).then(
      () => { changes.splice(changes.indexOf(item), 1); emit(); notify(); },
      // La risposta può essersi persa dopo il salvataggio: si rilegge com'è andata davvero.
      (error: unknown) => { changes.splice(changes.indexOf(item), 1); emit(); void refresh(); throw error; },
    );
    changeQueue = done.catch(() => undefined);
    return done;
  }

  let poll: ReturnType<typeof setInterval> | undefined;
  return {
    start() {
      for (const entry of storage.cloudCache.get(room)) server.set(entry.sheet.id, entry);
      if (server.size) emit();
      void refresh();
      // Gli avvisi coprono le modifiche altrui; il polling lento recupera solo quelli persi.
      const unsubscribe = subscribe?.(() => void refresh()) ?? (() => undefined);
      const visible = () => typeof document === "undefined" || document.visibilityState === "visible";
      const onVisible = () => { if (visible()) void refresh(); };
      poll = setInterval(() => { if (visible()) void refresh(); }, pollMs);
      if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisible);
      return () => {
        clearInterval(poll);
        unsubscribe();
        if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisible);
        for (const id of [...timers.keys()]) { clearTimeout(timers.get(id)); void flush(id); }
      };
    },
    refresh,
    // Prima di chiudere la finestra: invia subito le modifiche in attesa. false se qualcuna non è arrivata al server.
    async saveNow(): Promise<boolean> {
      await changeQueue;
      for (let tries = 0; pending.size && !offline && tries < 20; tries++) {
        for (const id of [...pending.keys()]) if (!inFlight.has(id)) { clearTimeout(timers.get(id)); await flush(id); }
        if (pending.size) await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return !pending.size;
    },
    change,
    update(id: string, updater: (entry: CloudSheet) => CloudSheet) {
      // Con uno spostamento in corso sulla stessa voce si accoda: la modifica può riguardare l'oggetto appena arrivato.
      if (changes.some(({ ids }) => ids.includes(id))) { editable(id); void change([id], ([entry]) => [updater(entry)]).catch((error: unknown) => { conflict = error instanceof Error ? error.message : "Modifica non salvata"; emit(); }); return; }
      pending.set(id, updater(structuredClone(editable(id))));
      emit();
      schedule(id);
    },
    async add(entry: CloudSheet) {
      if (offline) throw new Error(OFFLINE);
      const { kind, sheet, acl } = entry;
      const { id } = sheet;
      adding.set(id, entry);
      // Le modifiche fatte intanto aspettano in pending, e partono con la rev appena salvata.
      inFlight.add(id);
      emit();
      let saved = false;
      try {
        saved = await apply(id, await send("PUT", { rev: 0, entry: { kind, sheet, acl, updatedBy: viewer.name } }));
        if (!saved) conflict = null;
      } finally {
        adding.delete(id);
        inFlight.delete(id);
        const edited = pending.get(id);
        if (edited && saved) { pending.set(id, { ...edited, rev: server.get(id)!.rev }); schedule(id); }
        else if (edited) { pending.delete(id); clearTimeout(timers.get(id)); timers.delete(id); }
        emit();
      }
      if (!saved) throw new SheetExistsError(`${sheet.name} esiste già nella libreria`);
    },
    async remove(id: string) {
      editable(id);
      pending.delete(id);
      clearTimeout(timers.get(id));
      await apply(id, await send("DELETE", { id, rev: server.get(id)?.rev ?? 0, updatedBy: viewer.name }));
      emit();
    },
    clearConflict() { conflict = null; emit(); },
  };
}
