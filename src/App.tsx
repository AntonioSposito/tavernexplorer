import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type SyntheticEvent } from "react";
import { ABILITY_LABELS, ABILITY_SHORT, ABILITY_TAGS, SKILL_ABILITIES, SKILL_LABELS, STASH_ID, TOKEN_META_KEY } from "./constants";
import { conditionRoll, isConcentration, rollSources, startConcentration, type D20Roll } from "./conditions";
import { chatRollFormula, combineModes, roll, type RollResult } from "./dice";
import { decodeLegacy } from "./roll20Text";
import { mergeMonsters } from "./monsterImport";
import { canViewMessage, messageTime } from "./messageVisibility";
import { publishGmMessageKey } from "./privateMessages";
import { Journal } from "./Journal";
import { EffectsEditor } from "./EffectsEditor";
import { LevelUpNotes } from "./LevelUpNotes";
import { XpControl } from "./XpControl";
import { PartyXp } from "./PartyXp";
import { parseXp } from "./experience";
import { DeathSaveControl, ExhaustionControl, HitDiceControl, HitPointControl } from "./HitPointControl";
import { AssignmentPanel } from "./AssignmentPanel";
import { useFreshMessages } from "./freshMessages";
import { fetchRoomState, putRoomState, ROOM_STATE_POLL_MS } from "./cloudState";
import { BESTIARY_POLL_MS, deleteCloudMonster, fetchBestiary, mergeBestiary, putMonsters } from "./cloudBestiary";
import { AclPicker, LibraryPanel } from "./LibraryPanel";
import { FolderDialog, FolderPick, FolderTree, type FolderDraft } from "./FolderTree";
import { metersText, SQUARE_METERS, speedMeters, speedSquares } from "./speed";
import { MonsterEntryForm, MonsterForm } from "./MonsterForm";
import { blankMonster, MONSTER_ABILITIES, monsterCasterSheet, monsterHasBonusActions, monsterLegendaryUses, monsterReactionUses, monsterSectionNote, MONSTER_DETAILS, MONSTER_SECTIONS, MONSTER_SKILLS, monsterProficiency, monsterSkillLabel, monsterXp, type MonsterSection } from "./monsterSheet";
import { canMoveFolder, folderTargets, visibleFolders } from "./journalTree";
import { isSameCharacter, mergeReimport } from "./reimport";
import { ArmorClassControl } from "./ArmorClassControl";
import { CatalogDialog } from "./CatalogDialog";
import { EntryIcon } from "./EntryIcon";
import { COIN_LABELS, COINS, coinsText } from "./coins";
import { createBlankSheet } from "./blankSheet";
import { BringFrontIcon, ChatIcon, EditIcon } from "./icons";
import { screenScale, trackScreenScale } from "./screenScale";
import { InventoryPanel, type InventoryMoves } from "./InventoryPanel";
import { DefensesPanel } from "./DefensesPanel";
import { ProficiencyPanel } from "./ProficiencyPanel";
import { fromShared, moveCoins, moveItem, newStash, toShared, type Holder } from "./sharedInventory";
import { SheetOptionsPanel } from "./SheetOptionsPanel";
import { TraitForm } from "./TraitForm";
import { CreateResource, ResourceDialog, ResourcePanel } from "./ResourcePanel";
import { counterCurrent, counterForTrait, counterFromTrait, spendCounter, unlinkCounters } from "./resources";
import { armorClass, asEffect, effectiveSheet, effectsTotal, explainCheck, explainValue, fixProficiencyChoice, modifierSources, modifierTags, modifierTotal } from "./effects";
import { setHitPointTotal } from "./hitPoints";
import { resolveAction, type ResolvedAction } from "./actions";
import { reachLabel } from "./attackReach";
import { buildRollCard, describeRoll, DESCRIPTION_LIMIT, labeledBonus, type AttackRoll } from "./rollCards";
import { ActionForm } from "./ActionForm";
import { SpellForm } from "./SpellForm";
import { higherLevelBonus, preparedCount } from "./spells";
import { TurnOrder } from "./TurnOrder";
import { regenerateSheet, stepTurn, tickSheetEffects, undoTurnStart } from "./turns";
import type { FiveToolsSource } from "./fivetoolsApi";
import { fivetools, roll20Importer } from "./loadPart";
import type { SpellOption } from "./fivetoolsCharacter";
import { fetchCloudMessages, mergeMessages, postCloudMessage } from "./cloudMessages";
import { GmChatLink } from "./GmChatLink";
import { DEFAULT_RULESET, getRuleset } from "./rulesets";
import { aclCandidates, canEditCloudSheet, canViewCloudSheet, EVERYONE, createCloudLibrary, SheetExistsError, type LibraryState } from "./cloudSheets";
import { preparedMax } from "./classSync";
import { devSheetsFetch } from "./devSheets";
import { storage, type PhoneSession } from "./storage";
import { createTavernPack, parseCharacterSheet, parseTavernPack } from "./tavernpack";
import { Alert, Button, Card, Dialog, Input, Select, Skeleton, Spinner } from "./ui";
import { ThemePicker } from "./ThemePicker";
import {
  DEFAULT_PERMISSIONS, OBR, setCharacterTokensInitiative, addSelectedTokenToTurns, broadcastMessage, getPermissions, getPlayerInfo, getTurnState,
  getSharedInventory, highlightToken, notifySheetsChanged, onSheetsChanged, getPartyMembers, onBroadcastMessage, onPermissionsChange, onTurnStateChange, clearRaisedState, getFloatingPanelPosition, getFloatingPanelSize, getRaisedState, getScreenSize, getTokenImages, openFloatingPanel, raiseFloatingPanel, pickOwlbearImage, openPanelForPlayers, resizeFloatingPanel, type PanelSize, setActiveCharacter, setPermissions, setTurnState, showRollOnMap, uploadMonsterTokens,
} from "./obr";
import { initiativeRoll } from "./initiative";
import { TOKEN_ACTIONS_ID, TOKEN_SHEET_SECTIONS, type TokenSheetSection } from "./tokenMenuActions";
import type { ActionEntry, InventoryEntry, SharedStash, SheetTab, ResourceCounter, StatModifier, TraitEntry, AppTab, CharacterEffect, CharacterSheet, ChatMessage, JournalFolder, MonsterSheet, PermissionSettings, CloudSheet, Roll20Export, RollCard, RollMode, SharedInventoryItem, SpellEntry, TavernPack, TurnState, Visibility } from "./types";

// Senza gli avvisi broadcast di Owlbear il telefono rilegge le schede più spesso.
const PHONE_POLL_MS = 15_000;
const CHAT_POLL_MS = 15_000;
const TAB_LABELS: Record<AppTab, string> = { sheet: "Scheda", turns: "Turni", messages: "Messaggi", notes: "Note", compendium: "Bestiario", shared: "Inventario comune", library: "Libreria", settings: "Impostazioni" };
const SHEET_TAB_LABELS: Record<SheetTab, string> = { main: "Base", actions: "Azioni", spells: "Magia", inventory: "Zaino", traits: "Tratti", bio: "Bio", options: "Modifica" };

const signed = (value: number) => `${value >= 0 ? "+" : ""}${value}`;
// Solo indirizzi: un'immagine incorporata (data:) gonfierebbe ogni messaggio salvato nel cloud.
const chatAvatar = (url?: string) => url && /^https?:\/\//.test(url) ? url : undefined;
// Prima voce dell'inventario comune di una stanza: parte dagli oggetti che stavano nei metadata.
const stashFrom = (load: () => Promise<SharedInventoryItem[]>) => async (entries: CloudSheet[]) => newStash(fromShared(await load(), (id) => entries.find((entry) => entry.kind === "pc" && entry.sheet.id === id)?.sheet.name));

const makeMessage = (partial: Partial<ChatMessage>): ChatMessage => ({
  id: crypto.randomUUID(), kind: "text", author: "Giocatore", body: "", visibility: "everyone", createdAt: Date.now(), ...partial,
});

// Migrazione una tantum: le schede salvate nel browser passano al cloud, poi il browser le dimentica.
async function migrateLocalSheets(cloud: ReturnType<typeof createCloudLibrary>, viewer: { name: string; role: "GM" | "PLAYER" }) {
  const local = storage.characters.get();
  if (!local.length) return;
  const acl = viewer.role === "GM" ? { view: [], edit: [] } : { view: [], edit: [viewer.name] };
  for (const sheet of local) {
    try { await cloud.add({ kind: "pc", sheet, acl, rev: 0, updatedAt: 0, updatedBy: viewer.name }); }
    catch (error) { if (!(error instanceof SheetExistsError)) throw error; }
  }
  storage.characters.set([]);
}

// Più stretto del pannello Owlbear (480px) la barra di lato ruba troppo spazio: le tab stanno sempre in alto.
const NARROW_SCREEN = "(max-width: 479px)";
const watchNarrow = (onChange: () => void) => { const query = window.matchMedia(NARROW_SCREEN); query.addEventListener("change", onChange); return () => query.removeEventListener("change", onChange); };

export default function App({ phone, onPhoneExit }: { phone?: PhoneSession; onPhoneExit?: () => void }) {
  const narrow = useSyncExternalStore(watchNarrow, () => window.matchMedia(NARROW_SCREEN).matches);
  const viewParam = new URLSearchParams(window.location.search).get("view");
  const floatingView = viewParam && viewParam in TAB_LABELS ? viewParam as AppTab : null;
  // Finestra del menu del token: una sola parte della scheda (azioni, magia, risorse, prove, TS o abilità), senza maniglie (si chiude cliccando fuori).
  const sectionParam = new URLSearchParams(window.location.search).get("section");
  const section = floatingView === "sheet" && sectionParam && Object.hasOwn(TOKEN_SHEET_SECTIONS, sectionParam) ? sectionParam as TokenSheetSection : undefined;
  // Finestra chiusa e riaperta per passare davanti: riprende da dove era.
  const [raised] = useState(() => floatingView && !section ? getRaisedState(floatingView) : null);
  useEffect(() => { if (floatingView && !section) clearRaisedState(floatingView); }, [floatingView, section]);
  const [library, setLibrary] = useState<LibraryState>({ entries: [], offline: false, conflict: null, loading: true });
  const libraryRef = useRef<ReturnType<typeof createCloudLibrary> | null>(null);
  const characters = useMemo(() => library.entries.flatMap((entry) => entry.kind === "pc" ? [entry.sheet] : []), [library.entries]);
  // Menu delle schede in ordine alfabetico.
  const sortedCharacters = useMemo(() => [...characters].sort((a, b) => a.name.localeCompare(b.name, "it")), [characters]);
  // PF e CA dei PG per il turn order del GM: come sui token, con effetti e oggetti.
  const pcStats = useMemo(() => Object.fromEntries(characters.map((sheet) => { const view = effectiveSheet(sheet); return [sheet.id, { current: view.combat.hp.current, max: view.combat.hp.max, temp: view.combat.hp.temp, ac: armorClass(sheet, view.abilities.dexterity?.mod ?? 0).total }]; })), [characters]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>(storage.messages.get());
  const [gmToken, setGmToken] = useState(() => phone?.gmToken ?? storage.gmToken.get());
  const [monsters, setMonsters] = useState<MonsterSheet[]>(storage.monsters.get());
  const [permissions, setPermissionState] = useState<PermissionSettings>(DEFAULT_PERMISSIONS);
  const [partyMembers, setPartyMembers] = useState<Array<{ id: string; name: string; role: "GM" | "PLAYER" }>>([]);
  const [selectedMonsterId, setSelectedMonsterId] = useState<string | null>(raised?.selectedMonsterId ?? null);
  const [pendingMonsters, setPendingMonsters] = useState<MonsterSheet[]>([]);
  const [tokenNotice, setTokenNotice] = useState("");
  // Scheda del token non ancora tra quelle caricate: si apre appena arriva dal cloud.
  const [pendingTokenSheetId, setPendingTokenSheetId] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState("");
  // Avvisi dell'importer mostrati subito dopo l'import (restano anche nella tab Modifica).
  const [importNotes, setImportNotes] = useState<{ name: string; warnings: string[] } | null>(null);
  const [turns, setTurns] = useState<TurnState>({ round: 1, activeIndex: 0, entries: [] });
  // Scritture dei turni in corso: nel frattempo gli avvisi di Owlbear sono più vecchi di ciò che si vede e si ignorano.
  const turnWrites = useRef(0);
  // Dal telefono: numero dell'ultima modifica, per scartare le riletture partite prima, e ultimo stato salvato, a cui tornare se la rete fallisce.
  const turnChanges = useRef(0);
  const savedTurns = useRef(turns);
  // Solo dentro Owlbear: fino alla prima lettura dei metadati il turn order mostra lo skeleton.
  const [turnsLoading, setTurnsLoading] = useState(() => OBR.isAvailable && !phone);
  const [tokenImages, setTokenImages] = useState<Record<string, string>>({});
  const [tab, setTab] = useState<AppTab>(raised?.tab ?? floatingView ?? "sheet");
  const [tabsOnTop, setTabsOnTop] = useState(() => !!phone && storage.phoneTabsOnTop.get());
  const [sheetTab, setSheetTab] = useState<SheetTab>(section === "actions" || section === "spells" ? section : raised?.sheetTab ?? "main");
  const [rollMode, setRollMode] = useState<RollMode>("normal");
  const [visibility, setVisibility] = useState<Visibility>("everyone");
  // Tiri e condivisioni dei mostri: separati da quelli del personaggio, di default solo al GM.
  const [monsterRoll, setMonsterRoll] = useState<MonsterRoll>({ mode: "normal", visibility: "gm" });
  const [player, setPlayer] = useState({ id: "preview", name: "Giocatore", role: "PLAYER" as "GM" | "PLAYER" });
  const [draft, setDraft] = useState(raised?.draft ?? "");
  const [messagesSeenAt, setMessagesSeenAt] = useState(storage.messagesSeen.get);
  const fileRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLInputElement>(null);
  const charactersRef = useRef(characters);
  const active = characters.find((character) => character.id === activeId) ?? null;

  const saveMessages = (next: ChatMessage[]) => { const trimmed = next.slice(-200); setMessages(trimmed); storage.messages.set(trimmed); };
  // Per il collegamento dei token: il proprietario è il primo giocatore connesso che può modificare la scheda.
  const assignableSheets = library.entries.flatMap((entry) => entry.kind === "pc" ? [{
    id: entry.sheet.id, name: entry.sheet.name,
    ownerId: partyMembers.find((member) => member.role !== "GM" && canEditCloudSheet(entry, { name: member.name, role: "PLAYER" }))?.id,
  }] : []);
  // Bestiario: il GM vede tutti i suoi mostri, un giocatore solo quelli condivisi con lui (voci "npc" della libreria).
  const sharedMonsters = library.entries.flatMap((entry) => entry.kind === "npc" ? [entry.sheet] : []);
  const bestiaryFolders = library.entries.flatMap((entry) => entry.kind === "folder" && entry.sheet.area === "bestiary" ? [entry.sheet] : []);
  const visibleMonsters = player.role === "GM" ? monsters : sharedMonsters;
  const selectedMonster = visibleMonsters.find((monster) => monster.id === selectedMonsterId);
  // Effetti del token da cui è aperta la finestra, se è collegato a questo mostro: valgono nei suoi tiri.
  const tokenEffects = (monsterId: string) => { const tokenId = new URLSearchParams(window.location.search).get("token"); return turns.entries.find((entry) => !!tokenId && entry.tokenId === tokenId && entry.characterId === monsterId)?.conditions?.map(asEffect); };
  const canRollMonster = (id: string) => player.role === "GM" || library.entries.some((entry) => entry.kind === "npc" && entry.sheet.id === id && canEditCloudSheet(entry, player));
  const activeEntry = library.entries.find((entry) => entry.sheet.id === activeId);
  const activeEditable = !library.offline && !!activeEntry && canEditCloudSheet(activeEntry, player);
  // "Parla come" della chat: il proprio nome o un personaggio che si può modificare. null = la scheda aperta, se è propria.
  const speakers = library.entries.flatMap((entry) => entry.kind === "pc" && canEditCloudSheet(entry, player) ? [entry.sheet] : []);
  const [speakAs, setSpeakAs] = useState<string | null>(null);
  const speaker = speakers.find((sheet) => sheet.id === (speakAs ?? (activeEditable ? active?.id : undefined)));
  // Ogni modifica passa dalla libreria cloud: errori di permesso o rete diventano un avviso.
  const updateSheet = (id: string, update: (sheet: CharacterSheet) => CharacterSheet) => {
    try { libraryRef.current?.update(id, (entry) => ({ ...entry, sheet: update(entry.sheet as CharacterSheet) }) as CloudSheet); }
    catch (error) { setSyncNotice(error instanceof Error ? error.message : "Modifica non salvata"); }
  };
  const stash = library.entries.find((entry) => entry.kind === "stash")?.sheet as SharedStash | undefined;
  const stashEditable = !!stash && !library.offline && (player.role === "GM" || permissions.playersEditInventory);
  const updateActive = (update: (sheet: CharacterSheet) => CharacterSheet) => { if (active) updateSheet(active.id, update); };

  useEffect(() => {
    if (phone) {
      // Il ruolo qui decide solo l'interfaccia: i "Solo GM" li protegge il token, controllato dal server.
      const info = { id: `phone:${phone.name}`, name: phone.name, role: phone.gmToken ? "GM" as const : "PLAYER" as const };
      setPlayer(info);
      const cloud = createCloudLibrary({ room: phone.room, viewer: info, onChange: setLibrary, pollMs: PHONE_POLL_MS, loadStash: stashFrom(async () => (await fetchRoomState(phone.room)).inventory?.value ?? []) });
      libraryRef.current = cloud;
      return cloud.start();
    }
    if (!OBR.isAvailable) {
      const info = { id: "preview", name: "Modalità anteprima", role: "GM" as const };
      setPlayer(info);
      if (!import.meta.env.DEV) { setLibrary((state) => ({ ...state, loading: false })); return; }
      // In sviluppo le schede di prova stanno nel localStorage (devSheets): si provano creazione e salita di livello senza Owlbear.
      const cloud = createCloudLibrary({ room: "dev", viewer: info, onChange: setLibrary, fetch: devSheetsFetch, debounceMs: 300, loadStash: stashFrom(async () => []) });
      libraryRef.current = cloud;
      return cloud.start();
    }
    let cleanup = () => undefined;
    let stopLibrary: () => void = () => undefined;
    let disposed = false;
    OBR.onReady(() => {
      if (disposed) return;
      getPlayerInfo().then((info) => {
        if (disposed) return;
        setPlayer(info);
        const cloud = createCloudLibrary({ room: OBR.room.id, viewer: info, onChange: setLibrary, notify: notifySheetsChanged, subscribe: onSheetsChanged, loadStash: stashFrom(getSharedInventory) });
        libraryRef.current = cloud;
        stopLibrary = cloud.start();
        if (!floatingView) void migrateLocalSheets(cloud, info).catch((error) => setSyncNotice(error instanceof Error ? `Schede locali non caricate nel cloud: ${error.message}` : "Schede locali non caricate nel cloud"));
        setMessages((current) => { const visible = current.filter((message) => canViewMessage(message, info.id, info.role)); storage.messages.set(visible); return visible; });
      });
      void publishGmMessageKey().catch((error) => OBR.notification.show(error instanceof Error ? error.message : "Chiave GM non disponibile", "ERROR"));
      getTurnState().then((state) => { setTurns(state); setTurnsLoading(false); });
      getPermissions().then(setPermissionState);
      getPartyMembers().then(setPartyMembers);
      const tokenId = new URLSearchParams(window.location.search).get("token");
      if (tokenId && !raised) void OBR.scene.items.getItems([tokenId]).then(async (items) => {
        const token = items[0];
        if (!token) { setTokenNotice("Il token selezionato non è più nella scena."); return; }
        const linkedId = (token.metadata[TOKEN_META_KEY] as { characterId?: string } | undefined)?.characterId;
        if (!linkedId) { setTokenNotice(`Il token “${token.name || "senza nome"}” non ha una scheda collegata. Il GM può collegarla dalla tab Turni.`); setTab("library"); return; }
        if (charactersRef.current.some((sheet) => sheet.id === linkedId)) { setActiveId(linkedId); setTab("sheet"); return; }
        // Anche le finestre del menu del token (azioni, prove, TS, abilità, magia): lì il Bestiario mostra solo quella parte del mostro.
        if (await OBR.player.getRole() === "GM" && storage.monsters.get().some((monster) => monster.id === linkedId)) { setSelectedMonsterId(linkedId); setTab("compendium"); return; }
        setPendingTokenSheetId(linkedId);
        setTokenNotice(`La scheda collegata a “${token.name || "senza nome"}” non è disponibile su questo browser.`); setTab("library");
      }).catch(() => setTokenNotice("Impossibile leggere il token selezionato."));
      const stopTurns = onTurnStateChange((state) => { if (!turnWrites.current) setTurns(state); });
      const stopMessages = onBroadcastMessage((message) => {
        void getPlayerInfo().then((recipient) => {
          if (!canViewMessage(message, recipient.id, recipient.role)) return;
          setMessages((current) => { const next = [...current.filter((item) => item.id !== message.id), message].slice(-200); storage.messages.set(next); return next; });
        });
      });
      const stopPermissions = onPermissionsChange(setPermissionState);
      const stopMembers = OBR.party.onChange((members) => setPartyMembers(members.map((member) => ({ id: member.id, name: member.name, role: member.role }))));
      cleanup = () => { stopTurns(); stopMessages(); stopPermissions(); stopMembers(); stopLibrary(); };
    });
    return () => { disposed = true; cleanup(); };
  }, [floatingView, phone, raised]);

  // Le modifiche dal telefono non avvisano Owlbear: aprendo l'inventario comune si rilegge subito.
  useEffect(() => { if (tab === "shared") void libraryRef.current?.refresh(); }, [tab]);

  // Owlbear non raggiunge il telefono: la chat si rilegge dal cloud (solo la finestra principale; i pannelli la seguono da storage).
  const chatRoom = () => phone?.room ?? (OBR.isReady ? OBR.room.id : null);
  useEffect(() => {
    const room = chatRoom();
    if (!room || floatingView) return;
    const refresh = () => { if (!document.hidden) void fetchCloudMessages(room, gmToken).then((incoming) => setMessages((current) => {
      const next = mergeMessages(current, incoming.filter((message) => canViewMessage(message, player.id, player.role)));
      if (next !== current) storage.messages.set(next);
      return next;
    })).catch(() => undefined); };
    refresh();
    const timer = setInterval(refresh, CHAT_POLL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chatRoom dipende da phone e da OBR pronto, che arriva con player
  }, [phone, floatingView, gmToken, player.id, player.role]);

  // Turni e permessi arrivano al telefono dal cloud: li tiene allineati lo sfondo Owlbear del GM.
  useEffect(() => {
    if (!phone) return;
    const refresh = () => { const change = turnChanges.current; if (!document.hidden) void fetchRoomState(phone.room).then((state) => {
      if (state.turns && !turnWrites.current && change === turnChanges.current) { savedTurns.current = state.turns.value; setTurns(state.turns.value); }
      if (state.permissions) setPermissionState({ ...DEFAULT_PERMISSIONS, ...state.permissions.value });
    }).catch(() => undefined); };
    refresh();
    const timer = setInterval(refresh, ROOM_STATE_POLL_MS);
    return () => clearInterval(timer);
  }, [phone]);

  // Serve il token GM: chi non ha collegato questo browser in Permessi tiene il bestiario solo qui.
  useEffect(() => {
    const room = chatRoom();
    if (!room || floatingView || player.role !== "GM" || !gmToken) return;
    const refresh = () => { if (!document.hidden) void fetchBestiary(room, gmToken).then(async (remote) => {
      const { monsters: next, upload, changed } = mergeBestiary(storage.monsters.get(), remote);
      if (changed) { storeMonsters(next); }
      await putMonsters(room, gmToken, upload);
    }).catch((error) => setSyncNotice(error instanceof Error ? error.message : "Bestiario non sincronizzato")); };
    refresh();
    const timer = setInterval(refresh, BESTIARY_POLL_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chatRoom dipende da phone e da OBR pronto, che arriva con player
  }, [phone, floatingView, gmToken, player.role]);

  // Mostri e NPC sono una cosa sola: le voci "npc" della libreria (i mostri condivisi, e gli NPC di prima) stanno anche nel bestiario del GM.
  useEffect(() => {
    if (player.role !== "GM" || floatingView) return;
    const known = new Set(storage.monsters.get().map((monster) => monster.id));
    const missing = library.entries.flatMap((entry) => entry.kind === "npc" && !known.has(entry.sheet.id) ? [entry.sheet] : []);
    if (!missing.length) return;
    const next = [...storage.monsters.get(), ...missing];
    storeMonsters(next);
    syncMonsters((room, token) => putMonsters(room, token, missing));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- syncMonsters legge solo stanza e token GM correnti
  }, [library.entries, player.role, floatingView]);

  // La scheda attiva deve restare tra quelle visibili. Di default: l'ultima aperta, altrimenti la prima in ordine
  // alfabetico che il giocatore può modificare, altrimenti la prima in ordine alfabetico.
  useEffect(() => {
    if (sortedCharacters.some((sheet) => sheet.id === activeId)) return;
    const lastId = raised?.activeId ?? storage.lastSheet.get();
    const editable = (id: string) => library.entries.some((entry) => entry.sheet.id === id && canEditCloudSheet(entry, player));
    const next = sortedCharacters.find((sheet) => sheet.id === lastId) ?? sortedCharacters.find((sheet) => editable(sheet.id)) ?? sortedCharacters[0];
    setActiveId(next?.id ?? null);
  }, [sortedCharacters, activeId, library.entries, player, raised]);
  useEffect(() => { if (activeId && !floatingView) storage.lastSheet.set(activeId); }, [activeId, floatingView]);
  // Bestiario e permessi sono riservati al GM: chi non lo è torna alla scheda.
  const turnTokenIds = turns.entries.flatMap((entry) => entry.tokenId ? [entry.tokenId] : []).join(",");
  useEffect(() => {
    const load = () => { void getTokenImages(turnTokenIds ? turnTokenIds.split(",") : []).then(setTokenImages).catch(() => setTokenImages({})); };
    load();
    // Owlbear carica il pannello con la stanza, spesso prima della mappa: le immagini si rileggono quando è pronta.
    if (turnTokenIds && OBR.isAvailable) return OBR.scene.onReadyChange(load);
  }, [turnTokenIds]);
  // Solo la finestra principale decide il personaggio attivo del giocatore.
  useEffect(() => { if (OBR.isReady && !floatingView) void setActiveCharacter(activeId); }, [activeId, player.id, floatingView]);
  useEffect(() => { charactersRef.current = characters; }, [characters]);
  useEffect(() => {
    if (!pendingTokenSheetId) return;
    // Mostro condiviso con il giocatore: si apre nel Bestiario.
    if (library.entries.some((entry) => entry.kind === "npc" && entry.sheet.id === pendingTokenSheetId)) { setSelectedMonsterId(pendingTokenSheetId); setTab("compendium"); setTokenNotice(""); setPendingTokenSheetId(null); return; }
    if (!characters.some((sheet) => sheet.id === pendingTokenSheetId)) return;
    setActiveId(pendingTokenSheetId); setTab("sheet"); setTokenNotice(""); setPendingTokenSheetId(null);
  }, [characters, library.entries, pendingTokenSheetId]);
  useEffect(() => { const sync = (event: StorageEvent) => { if (event.key?.includes("/messages/")) setMessages(storage.messages.get()); if (event.key?.includes("/messages-seen/")) setMessagesSeenAt(storage.messagesSeen.get()); if (event.key?.includes("/monsters/")) setMonsters(storage.monsters.get()); }; window.addEventListener("storage", sync); return () => window.removeEventListener("storage", sync); }, []);

  async function publish(message: ChatMessage) {
    message.authorId = player.id;
    message.playerName = player.name;
    message.avatar = chatAvatar(message.avatar ?? characters.find((sheet) => sheet.id === message.characterId)?.avatar);
    if (!message.avatar) delete message.avatar;
    await broadcastMessage(message);
    setMessages((current) => { const next = [...current.filter((item) => item.id !== message.id), message].slice(-200); storage.messages.set(next); return next; });
    const room = chatRoom();
    // Il messaggio è già in chat: chi aspetta publish (iniziativa, dadi vita) non aspetta anche il cloud.
    if (room) void postCloudMessage(room, message).catch(() => setSyncNotice("Messaggio non salvato nel cloud: chi è sull'altra app non lo vede"));
  }

  // Con `attack` il messaggio include anche il danno: critico se il d20 naturale è nella gamma, nessun danno con un 1 naturale.
  // Restituisce il risultato (null se il tiro fallisce) per chi deve usarlo, es. la cura del dado vita.
  // as: tiro di un mostro, a nome del mostro e solo al GM, invece che del personaggio attivo.
  async function executeRoll(name: string, formula: string, mode: RollMode, attack?: AttackRoll, as?: RollAs): Promise<RollResult | null> {
    try {
      const result = roll(formula, mode);
      const { card, title, body } = buildRollCard(name, formula, result, mode, attack);
      await publish(makeMessage({ kind: "roll", author: as?.author ?? active?.name ?? player.name, avatar: as?.avatar, characterId: as ? undefined : active?.id, title, body, card: as ? { ...card, monster: true } : card, formula: result.formula, total: result.total, dice: result.dice, visibility: as?.visibility ?? visibility }));
      // La scritta sulla mappa non ferma chi usa il risultato.
      if (!as && active && visibility === "everyone") void showRollOnMap(active.id, title, result.total).catch((error) => OBR.notification.show(error instanceof Error ? error.message : "Tiro non mostrato sulla mappa", "ERROR"));
      return result;
    } catch (error) {
      if (OBR.isAvailable) await OBR.notification.show(error instanceof Error ? error.message : "Tiro non valido", "ERROR");
      return null;
    }
  }

  // mode: modo preimpostato dalle opzioni della scheda (es. iniziativa con vantaggio); altrimenti quello scelto nella scheda.
  // I mostri (as) usano il loro modo, non quello della scheda attiva.
  // Il menu Normale/Vantaggio/Svantaggio vale per i PG; si combina con le altre fonti (scheda, condizioni).
  // Iniziativa dalla scheda: oltre al tiro, i token del PG entrano nei turni col risultato o lo prendono se ci sono già (anche senza permesso sui turni).
  async function rollInitiative(sheet: CharacterSheet, title: string, formula: string, mode: RollMode[]) {
    const result = await executeRoll(title, lucky(sheet, formula), combineModes(rollMode, mode));
    if (!result || !activeEditable) return;
    try { await setCharacterTokensInitiative(sheet.id, sheet.name, result.total + initiativeRoll(sheet).tiebreaker, effectiveSheet(sheet).combat.initiative); }
    catch (error) { if (OBR.isAvailable) await OBR.notification.show(error instanceof Error ? error.message : "Ordine dei turni non salvato", "ERROR"); }
  }

  function performRoll(title: string, formula: string, attack?: AttackRoll, mode?: RollMode | RollMode[], as?: RollAs) { void executeRoll(title, formula, as ? combineModes(mode) : combineModes(rollMode, mode), attack, as); }

  // `card` arriva dalle liste della scheda con attacco, danno e TS già calcolati; senza, solo nome e descrizione.
  async function shareEntry(entry: ActionEntry | SpellEntry, card?: RollCard, as?: RollAs) {
    try {
      await publish(makeMessage({ kind: "share", author: as?.author ?? active?.name ?? player.name, avatar: as?.avatar, characterId: as ? undefined : active?.id, title: entry.name, body: entry.description || [entry.damage && `Danno ${entry.damage}`, entry.saveDc && `CD ${entry.saveDc}`].filter(Boolean).join(" · ") || "Nessuna descrizione", card: { ...card ?? { name: entry.name, subtitle: reachLabel(entry), rolls: [], description: entry.description?.slice(0, DESCRIPTION_LIMIT) || "Nessuna descrizione." }, ...as && { monster: true } }, visibility: as?.visibility ?? visibility }));
    } catch (error) { if (OBR.isAvailable) await OBR.notification.show(error instanceof Error ? error.message : "Condivisione fallita", "ERROR"); }
  }

  async function importFile(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as Roll20Export | CharacterSheet | TavernPack | null;
      if (parsed && "format" in parsed && parsed.format === "tavernpack") {
        const pack = parseTavernPack(parsed);
        if (!window.confirm("Importare questo TavernPack sostituendo i dati locali correnti?")) return;
        const skipped = player.role === "GM" ? await addToLibrary(pack.data.characters) : pack.data.characters.length;
        if (skipped) setSyncNotice(`${skipped} schede del TavernPack non importate: già presenti nella libreria o riservate al GM.`);
        storeMonsters(pack.data.monsters);
        if (stashEditable) await changeInventories([STASH_ID], ([holder]) => { holder.inventory = fromShared(pack.data.sharedInventory, (id) => pack.data.characters.find((sheet) => sheet.id === id)?.name); holder.currency = pack.data.sharedCurrency ?? holder.currency; });
        if (pack.data.session) { saveMessages(pack.data.session.messages); await changeTurns(pack.data.session.turnState); }
        setActiveId(pack.data.characters[0]?.id ?? null); setTab("library"); return;
      }
      if (!parsed || typeof parsed !== "object") throw new Error("JSON non valido: attesa una scheda o un TavernPack");
      const sheet = "schemaVersion" in parsed ? parseCharacterSheet(parsed) : (await roll20Importer()).importRoll20(parsed as Roll20Export);
      if (!sheet.ruleset) sheet.ruleset = { id: DEFAULT_RULESET.id, version: DEFAULT_RULESET.version };
      if (player.role !== "GM") throw new Error("Solo il GM può importare schede nella libreria");
      const existing = characters.find((item) => isSameCharacter(item, sheet));
      if (existing) {
        if (!window.confirm(`${existing.name} è già nella libreria. Aggiornarla con questo file? Permessi, PF attuali, slot usati, effetti e contatori restano invariati.`)) return;
        updateSheet(existing.id, (current) => mergeReimport(current, sheet));
        setActiveId(existing.id); setTab("sheet"); if (sheet.importWarnings.length) setImportNotes({ name: sheet.name, warnings: sheet.importWarnings }); return;
      }
      if (await addToLibrary([sheet])) throw new Error(`${sheet.name} esiste già nella libreria`);
      setActiveId(sheet.id); setTab("sheet");
      if (sheet.importWarnings.length) setImportNotes({ name: sheet.name, warnings: sheet.importWarnings });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Importazione fallita";
      if (OBR.isAvailable) await OBR.notification.show(message, "ERROR"); else window.alert(message);
    }
  }

  // Carica nuove schede PG visibili solo al GM; ritorna quante erano già presenti.
  async function addToLibrary(sheets: CharacterSheet[]): Promise<number> {
    const cloud = libraryRef.current;
    if (!cloud) throw new Error("Apri TavernExplorer dentro Owlbear Rodeo per usare la libreria");
    let existing = 0;
    for (const sheet of sheets) {
      try { await cloud.add({ kind: "pc", sheet, acl: { view: [], edit: [] }, rev: 0, updatedAt: 0, updatedBy: player.name }); }
      catch (error) { if (error instanceof SheetExistsError) existing += 1; else throw error; }
    }
    return existing;
  }

  // Scheda nuova senza import: chi la crea può modificarla (il GM sempre), gli altri non la vedono.
  async function createCharacter(sheet: CharacterSheet) {
    await runAction(async () => {
      if (!libraryRef.current) throw new Error("Apri TavernExplorer dentro Owlbear Rodeo per usare la libreria");
      await libraryRef.current.add({ kind: "pc", sheet, acl: { view: [], edit: player.role === "GM" ? [] : [player.name] }, rev: 0, updatedAt: 0, updatedBy: player.name });
      // Scheda vuota: si completa nella tab Modifica; quella guidata è pronta da giocare.
      setActiveId(sheet.id); setSheetTab(sheet.classes?.length ? "main" : "options"); setTab("sheet");
    });
  }

  async function addMonsterToTurns(monster: MonsterSheet) {
    if (player.role !== "GM" && !permissions.playersManageTurns) return;
    const initiative = Math.floor((monster.abilities.dex - 10) / 2);
    try { await addSelectedTokenToTurns(monster.id, monster.name, roll(`1d20${signed(initiative)}`, "normal").total, initiative); } catch (error) { if (OBR.isAvailable) await OBR.notification.show(error instanceof Error ? error.message : "Token non collegato", "ERROR"); }
  }

  // Cartelle del Bestiario: voci "folder" della libreria (come il Journal), così le vedono anche gli altri browser e i giocatori.
  // Un mostro (o una cartella) va in folderId; undefined = radice. Il mostro condiviso si aggiorna anche nella sua voce "npc".
  function moveInBestiary(id: string, folderId: string | undefined) {
    if (bestiaryFolders.some((folder) => folder.id === id)) {
      if (canMoveFolder(bestiaryFolders, id, folderId)) libraryRef.current?.update(id, (entry) => entry.kind === "folder" ? { ...entry, sheet: { ...entry.sheet, parentId: folderId } } : entry);
      return;
    }
    const moved = storage.monsters.get().find((monster) => monster.id === id);
    if (moved) saveMonster({ ...moved, folderId });
  }
  // Mostro nuovo o modificato dal GM: bestiario locale e cloud, più la sua copia condivisa con i giocatori.
  function saveMonster(monster: MonsterSheet) {
    const saved = { ...monster, updatedAt: Date.now() };
    const current = storage.monsters.get();
    const next = current.some((item) => item.id === saved.id) ? current.map((item) => item.id === saved.id ? saved : item) : [...current, saved];
    storeMonsters(next);
    syncMonsters((room, token) => putMonsters(room, token, [saved]));
    if (library.entries.some((entry) => entry.kind === "npc" && entry.sheet.id === saved.id)) libraryRef.current?.update(saved.id, (entry) => entry.kind === "npc" ? { ...entry, sheet: saved } : entry);
  }
  async function saveBestiaryFolder(draft: FolderDraft) {
    const parentId = draft.parentId || undefined;
    if (!libraryRef.current) throw new Error("Apri TavernExplorer dentro Owlbear Rodeo per usare le cartelle");
    if (!draft.id) await libraryRef.current.add({ kind: "folder", sheet: { schemaVersion: 1, id: crypto.randomUUID(), name: draft.name.trim(), parentId, area: "bestiary" }, acl: { view: [], edit: [] }, rev: 0, updatedAt: 0, updatedBy: player.name });
    else if (canMoveFolder(bestiaryFolders, draft.id, parentId)) libraryRef.current.update(draft.id, (entry) => entry.kind === "folder" ? { ...entry, sheet: { ...entry.sheet, name: draft.name.trim(), parentId } } : entry);
  }
  // Come nel Journal: eliminando una cartella il suo contenuto sale di un livello.
  async function deleteBestiaryFolder(id: string) {
    const parentId = bestiaryFolders.find((folder) => folder.id === id)?.parentId;
    for (const folder of bestiaryFolders.filter((item) => item.parentId === id)) moveInBestiary(folder.id, parentId);
    for (const monster of storage.monsters.get().filter((item) => item.folderId === id)) moveInBestiary(monster.id, parentId);
    await libraryRef.current?.remove(id);
  }

  // Permessi di un mostro: stanno nella sua voce "npc" della libreria cloud (stesso id), creata alla prima condivisione.
  function setMonsterAcl(monster: MonsterSheet, acl: CloudSheet["acl"]) {
    void runAction(async () => {
      if (!libraryRef.current) throw new Error("Apri TavernExplorer dentro Owlbear Rodeo per condividere i mostri");
      if (library.entries.some((entry) => entry.kind === "npc" && entry.sheet.id === monster.id)) libraryRef.current.update(monster.id, (entry) => ({ ...entry, acl }));
      else await libraryRef.current.add({ kind: "npc", sheet: monster, acl, rev: 0, updatedAt: 0, updatedBy: player.name });
    });
  }

  async function import5eToolsFile(file: File) {
    try {
      const parsed = JSON.parse(await file.text()) as Record<string, unknown>;
      if (Array.isArray(parsed.monster)) {
        if (player.role !== "GM") throw new Error("Il bestiario è riservato al GM");
        setPendingMonsters(await (await fivetools()).importMonsters(parsed)); setSelectedMonsterId(null); setTab("compendium");
      } else throw new Error("JSON 5e.tools non riconosciuto: atteso `monster`");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Importazione 5e.tools fallita";
      if (OBR.isAvailable) await OBR.notification.show(message, "ERROR"); else window.alert(message);
    }
  }

  function exportCharacter() {
    if (!active) return;
    const blob = new Blob([JSON.stringify(active, null, 2)], { type: "application/json" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `${active.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.tavernexplorer.json`; link.click(); URL.revokeObjectURL(link.href);
  }

  function exportPack() {
    const pack = createTavernPack({ characters, monsters, sharedInventory: toShared(stash?.inventory ?? []), sharedCurrency: stash?.currency, session: { messages, turnState: turns } });
    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `tavernexplorer-${new Date().toISOString().slice(0, 10)}.tavernpack.json`; link.click(); URL.revokeObjectURL(link.href);
  }

  // Inventario comune e spostamenti: si vedono subito. I messaggi partono solo a salvataggio riuscito e li vedono tutti.
  async function changeInventories(ids: string[], apply: (holders: Holder[]) => void, card?: RollCard): Promise<boolean> {
    try {
      if (!libraryRef.current) throw new Error("Apri TavernExplorer dentro Owlbear Rodeo per usare l'inventario comune");
      if (ids.includes(STASH_ID) && !stashEditable) throw new Error("Non puoi modificare l'inventario comune");
      await libraryRef.current.change(ids, (entries) => { apply(entries.map((entry) => entry.sheet as Holder)); return entries; });
    } catch (error) { const message = error instanceof Error ? error.message : "Inventario non salvato"; if (OBR.isAvailable) void OBR.notification.show(message, "ERROR"); else setSyncNotice(message); return false; }
    if (card) await shareInventory(card, "everyone");
    return true;
  }
  // Il GM parla a suo nome, un giocatore con il personaggio scelto in chat.
  const shareInventory = (card: RollCard, target: Visibility) => runAction(() => publish(makeMessage({ kind: "share", author: player.role === "GM" ? player.name : speaker?.name ?? player.name, characterId: player.role === "GM" ? undefined : speaker?.id, title: card.name, body: [card.subtitle, ...card.stats?.map((stat) => `${stat.label}: ${stat.value}`) ?? []].filter(Boolean).join(" · "), card, visibility: target })));
  const inventoryTargets = [...stashEditable ? [{ id: STASH_ID, name: stash.name }] : [], ...library.offline ? [] : speakers.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, "it"))];
  const holderName = (id: string) => inventoryTargets.find((target) => target.id === id)?.name ?? "";
  const inventoryMoves: InventoryMoves = {
    targets: inventoryTargets,
    onMoveItem: (fromId, item, count, toId) => { const id = crypto.randomUUID(); void changeInventories([fromId, toId], ([from, to]) => moveItem(from, to, item.id, count, id), { name: item.name, subtitle: "Oggetto spostato", rolls: [], stats: [{ label: "Quantità", value: String(count) }, { label: "Da", value: holderName(fromId) }, { label: "A", value: holderName(toId) }] }); },
    onMoveCoins: (fromId, amount, toId) => { void changeInventories([fromId, toId], ([from, to]) => moveCoins(from, to, amount), { name: "Monete spostate", rolls: [], stats: [{ label: "Monete", value: coinsText(amount) }, { label: "Da", value: holderName(fromId) }, { label: "A", value: holderName(toId) }] }); },
  };
  const addToStash = (item: InventoryEntry) => { void changeInventories([STASH_ID], ([holder]) => { holder.inventory.push(item); }, { name: item.name, subtitle: "Aggiunto all'inventario comune", rolls: [], stats: item.count == null ? [] : [{ label: "Quantità", value: String(item.count) }] }); };

  async function sendText() {
    const body = draft.trim();
    if (!body) return;
    // Il box si svuota subito, senza aspettare l'invio.
    setDraft("");
    const formula = chatRollFormula(body);
    try {
      if (formula) {
        const result = roll(formula);
        const rolled = buildRollCard("Tiro", formula, result, "normal");
        await publish(makeMessage({ kind: "roll", author: speaker?.name ?? player.name, characterId: speaker?.id, title: rolled.title, body: rolled.body, card: rolled.card, formula: result.formula, total: result.total, dice: result.dice, visibility }));
      } else await publish(makeMessage({ author: speaker?.name ?? player.name, characterId: speaker?.id, body, visibility }));
    }
    catch (error) { setDraft((current) => current || body); if (OBR.isAvailable) await OBR.notification.show(error instanceof Error ? error.message : "Messaggio non inviato", "ERROR"); }
  }

  // false se l'azione è fallita (l'avviso è già mostrato).
  async function runAction(action: () => Promise<void>): Promise<boolean> {
    try { await action(); return true; }
    catch (error) {
      const message = error instanceof Error ? error.message : "Operazione fallita";
      if (OBR.isAvailable) await OBR.notification.show(message, "ERROR"); else window.alert(message);
      return false;
    }
  }

  function syncMonsters(write: (room: string, token: string) => Promise<void>) {
    const room = chatRoom();
    if (room && gmToken) void write(room, gmToken).catch((error) => setSyncNotice(error instanceof Error ? error.message : "Bestiario non salvato nel cloud"));
  }
  // Memoria del browser piena: il bestiario resta in pagina (e nel cloud, col token GM) e l'errore non blocca il salvataggio nel cloud.
  function storeMonsters(next: MonsterSheet[]) {
    setMonsters(next);
    try { storage.monsters.set(next); }
    catch { setSyncNotice(`Memoria del browser piena: il bestiario non è salvato su questo browser. ${gmToken ? "Resta nel cloud e torna al prossimo aggiornamento." : "Collega il token GM in Permessi per tenerlo nel cloud."}`); }
  }

  // effectsOnly: solo effetti di mostri e NPC e auree, che chi può modificare la scheda cambia anche senza permesso sui turni.
  async function changeTurns(next: TurnState, effectsOnly = false): Promise<boolean> {
    if (!effectsOnly && player.role !== "GM" && !permissions.playersManageTurns) return false;
    // Si aggiorna subito: la rete rallenterebbe i turni e i campi numerici dei PF.
    setTurns(next);
    turnWrites.current++;
    const change = ++turnChanges.current;
    try { if (phone) { await putRoomState(phone.room, "turns", next); savedTurns.current = next; } else await setTurnState(next); return true; }
    catch (error) { if (phone && change === turnChanges.current) setTurns(savedTurns.current); const message = error instanceof Error ? error.message : "Turno non salvato"; if (OBR.isAvailable) await OBR.notification.show(message, "ERROR"); else setSyncNotice(message); return false; }
    // Finite le scritture vale ciò che c'è in Owlbear: comprende le modifiche altrui ignorate e annulla quelle non salvate.
    finally { if (!--turnWrites.current && !phone && OBR.isAvailable) void getTurnState().then((state) => { if (!turnWrites.current) setTurns(state); }); }
  }
  // Avanti di un turno: se tocca a un PG, sulla sua scheda si applica la Rigenerazione e scendono le durate degli effetti.
  async function nextTurn() {
    const next = stepTurn(turns, 1);
    const saving = changeTurns(next);
    const id = next.entries[next.activeIndex]?.characterId;
    const regenerates = turns.entries[next.activeIndex]?.lastTurnRound !== next.round;
    const startTurn = (sheet: CharacterSheet) => { const healed = regenerates ? regenerateSheet(sheet) : sheet; return tickSheetEffects(healed, next.round) ?? healed; };
    const entry = library.entries.find((item) => item.kind === "pc" && item.sheet.id === id);
    if (entry?.kind !== "pc") return;
    const started = startTurn(entry.sheet);
    if (started === entry.sheet) return;
    // Anche la scheda cambia subito; se il turno non si salva si annullano cura e durate, non le altre modifiche.
    updateSheet(entry.sheet.id, startTurn);
    if (!await saving) updateSheet(entry.sheet.id, (sheet) => undoTurnStart(sheet, entry.sheet, started));
  }

  const visibleMessages = useMemo(() => messages.filter((message) => canViewMessage(message, player.id, player.role)), [messages, player.id, player.role]);
  const unreadMessages = tab === "messages" ? 0 : visibleMessages.filter((message) => message.createdAt > messagesSeenAt).length;
  useEffect(() => { if (tab !== "messages") return; const latest = Math.max(messagesSeenAt, ...visibleMessages.map((message) => message.createdAt)); if (latest > messagesSeenAt) { setMessagesSeenAt(latest); storage.messagesSeen.set(latest); } }, [tab, visibleMessages, messagesSeenAt]);

  // Doppio clic su un "Mostra in chat", in qualunque sezione: parte un messaggio solo. Si guarda il pulsante e non il testo, perché due avvisi uguali possono essere veri.
  const lastShare = useRef<{ button: Element; at: number } | null>(null);
  // Il primo clic ha chiuso un popup: il secondo cadrebbe su ciò che c'era sotto.
  const clickedInDialog = useRef(false);
  const skipDoubleClick = (event: ReactMouseEvent) => {
    const target = event.target as Element;
    const inDialog = !!target.closest(".ui-dialog-backdrop");
    if (event.detail > 1 && clickedInDialog.current && !inDialog) { event.preventDefault(); event.stopPropagation(); return; }
    clickedInDialog.current = inDialog;
    const button = target.closest("button");
    if (!button || (button.title !== "Mostra in chat" && button.textContent?.trim() !== "Mostra in chat")) return;
    const at = Date.now();
    // preventDefault: dentro un <summary> il clic aprirebbe la voce.
    if (lastShare.current?.button === button && at - lastShare.current.at < 1_000) { event.preventDefault(); event.stopPropagation(); return; }
    lastShare.current = { button, at };
  };

  return <div className="app" onClickCapture={skipDoubleClick}>
    {floatingView && !section && <FloatingHandle view={floatingView} onRaise={(token, size) => { void runAction(async () => {
      if (libraryRef.current && !await libraryRef.current.saveNow()) throw new Error("Modifiche non ancora salvate: riprova tra poco");
      await raiseFloatingPanel(floatingView, token, size, { tab, activeId, sheetTab, selectedMonsterId, draft });
    }); }}/>}
    {OBR.isAvailable && !section && (floatingView ? <ResizeHandle panel={floatingView}/> : !new URLSearchParams(window.location.search).has("token") && <ResizeHandle/>)}
    {!floatingView && <>
    <header className="topbar">
      <div className="brand"><img src={import.meta.env.DEV ? "/dev/icon-dev.svg" : "/icon.svg"} alt=""/><div><strong>TavernExplorer{import.meta.env.DEV && <span className="dev-badge">DEV</span>}</strong><small>{DEFAULT_RULESET.label}</small></div></div>
      <select value={activeId ?? ""} onChange={(event) => { setActiveId(event.target.value || null); if (event.target.value) setTab("sheet"); }}>
        <option value="">Nessuna scheda</option>{sortedCharacters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}
      </select>
    </header>
    </>}

    <div className={`app-body${tabsOnTop || narrow ? " tabs-top" : ""}`}>
    {!floatingView && <nav className="app-tabs">
      {([
        ["sheet", null], ["turns", turns.entries.length || null], ["messages", unreadMessages || null], ["notes", null], ["shared", null], ["library", null], ["compendium", null],
        // Impostazioni in fondo, dopo un separatore: il tema per tutti, i permessi solo per il GM.
        ["gm-separator", null], ["settings", null],
      ] as const).map(([id, count]) => id === "gm-separator" ? <span key={id} className="tab-separator" role="separator"/> : <button key={id} className={tab === id ? "active" : ""} aria-label={TAB_LABELS[id]} title={TAB_LABELS[id]} onClick={() => setTab(id)}>
        <span className="tab-icon-wrap"><span className="tab-icon" aria-hidden="true" style={{ WebkitMaskImage: `url(/tab-icons/${id}.png)`, maskImage: `url(/tab-icons/${id}.png)` }}/>
        {id === "messages" ? count != null && <span className="tab-badge unread" aria-label={`${count} non letti`}>{count}</span> : count != null && <span className="tab-badge">{count}</span>}</span>
      </button>)}
    </nav>}

    <main>
      {phone && <div className="popout-row">{!narrow && <Button variant="ghost" onClick={() => { storage.phoneTabsOnTop.set(!tabsOnTop); setTabsOnTop(!tabsOnTop); }}>{tabsOnTop ? "Barra di lato" : "Barra in alto"}</Button>}<Button variant="ghost" onClick={onPhoneExit}>Cambia giocatore ({phone.name})</Button></div>}
      {!floatingView && OBR.isAvailable && <div className="popout-row"><Button variant="ghost" onClick={() => void openFloatingPanel(tab)}>Apri {TAB_LABELS[tab].toLowerCase()} in finestra ↗</Button></div>}
      {floatingView === "sheet" && !section && <select className="floating-select" aria-label="Scheda" value={activeId ?? ""} onChange={(event) => setActiveId(event.target.value || null)}><option value="">Nessuna scheda</option>{sortedCharacters.map((character) => <option key={character.id} value={character.id}>{character.name}</option>)}</select>}
      {tokenNotice && <Alert tone="danger">{tokenNotice}</Alert>}
      {syncNotice && <Alert tone="danger">{syncNotice}</Alert>}
      {library.offline && <Alert tone="danger">Server non raggiungibile: le schede sono in sola lettura.</Alert>}
      {library.conflict && <Alert tone="danger"><p>{library.conflict}</p><Button variant="outline" onClick={() => libraryRef.current?.clearConflict()}>OK</Button></Alert>}
      {!OBR.isAvailable && !phone && !import.meta.env.DEV && tab === "sheet" && <Alert tone="danger">Le schede sono salvate nel cloud della stanza: apri TavernExplorer dentro Owlbear Rodeo.</Alert>}
      {tab === "sheet" && (active ? <SheetView sheet={active} inventoryMoves={inventoryMoves} editable={activeEditable} section={section} onRollValue={(name, formula, extras, mode) => executeRoll(name, lucky(active, formula), combineModes(mode), extras)} sheetTab={sheetTab} setSheetTab={setSheetTab} rollMode={rollMode} setRollMode={setRollMode} visibility={visibility} setVisibility={setVisibility} onRoll={(title, formula, attack, mode) => performRoll(title, lucky(active, formula), attack, mode)} onInitiative={(title, formula, mode) => void rollInitiative(active, title, formula, mode)} onShare={shareEntry} onUpdate={updateActive} onRest={(summary) => { void runAction(() => publish(makeMessage({ kind: "share", author: active.name, characterId: active.id, title: "Riposo", body: summary, visibility }))); }} onResourceUsed={(title, body) => { void runAction(() => publish(makeMessage({ kind: "share", author: active.name, characterId: active.id, title, body, visibility }))); }} onNotice={(title, alert) => { void runAction(() => publish(makeMessage({ kind: "share", author: active.name, characterId: active.id, title, body: alert, card: { name: title, rolls: [], alert }, visibility: "everyone" }))); }}/> : library.loading ? <Skeleton rows={6}/> : <Empty onImport={() => fileRef.current?.click()}/>)}
      {tab === "turns" && turnsLoading && <Skeleton rows={5}/>}
      {tab === "turns" && !turnsLoading && <div className="stack">{player.role === "GM" && <div className="library-actions"><PartyXp characters={characters} onGive={(ids, each) => ids.forEach((id) => updateSheet(id, (next) => { next.identity.experience = String(parseXp(next.identity.experience) + each); return next; }))}/></div>}<TurnOrder state={turns} showStats={player.role === "GM"} showMonsterEffects={player.role === "GM"} canSeeMonster={(id) => library.entries.some((entry) => entry.kind === "npc" && entry.sheet.id === id && canViewCloudSheet(entry, player))} pcStats={pcStats} onPcHp={(id, value) => updateSheet(id, (next) => { next.combat = setHitPointTotal(next.combat, value, effectiveSheet(next).combat.hp.max); return next; })} onOpenForPlayers={OBR.isAvailable && player.role === "GM" ? () => { void runAction(async () => { await openPanelForPlayers("turns"); await OBR.notification.show("Turn order aperto ai giocatori", "SUCCESS"); }); } : undefined} images={Object.fromEntries(turns.entries.flatMap((entry) => { const image = (entry.tokenId && tokenImages[entry.tokenId]) || characters.find((sheet) => sheet.id === entry.characterId)?.avatar || visibleMonsters.find((monster) => monster.id === entry.characterId)?.image; return image ? [[entry.id, image]] : []; }))} canManage={player.role === "GM" || permissions.playersManageTurns} onChange={(next) => void changeTurns(next)} onNext={() => void nextTurn()} pcEffects={Object.fromEntries(characters.map((sheet) => [sheet.id, sheet.effects ?? []]))} onPcEffects={(id, update) => updateSheet(id, (next) => { next.effects = update(next.effects ?? []); return next; })} onMonsterEffects={(next) => void changeTurns(next, true)} canEditSheet={(id) => library.entries.some((entry) => entry.sheet.id === id && canEditCloudSheet(entry, player))} onShareEffect={(entry, item, card) => { if (characters.some((sheet) => sheet.id === entry.characterId)) void runAction(() => publish(makeMessage({ kind: "share", author: entry.name, characterId: entry.characterId, title: item.name, body: item.description || "Nessuna descrizione", card, visibility }))); else void shareEntry(item, card, { author: entry.name, visibility }); }} onPrevious={() => void changeTurns(stepTurn(turns, -1))} onFocusToken={OBR.isAvailable ? (tokenId) => { void runAction(() => highlightToken(tokenId)); } : undefined} active={active} onAttach={phone ? undefined : async () => { if (!active || (player.role !== "GM" && !permissions.playersManageTurns)) return; try { const bonus = effectiveSheet(active).combat.initiative; await addSelectedTokenToTurns(active.id, active.name, roll(`1d20${signed(bonus)}`, "normal").total, bonus); } catch (error) { if (OBR.isAvailable) await OBR.notification.show(error instanceof Error ? error.message : "Token non collegato", "ERROR"); } }}/>{player.role === "GM" && !floatingView && !phone && (assignableSheets.length > 0 || monsters.length > 0) && <AssignmentPanel sheets={assignableSheets} monsters={monsters} members={partyMembers}/>}</div>}
      {tab === "messages" && <Messages messages={visibleMessages} speakers={speakers} speakAs={speaker?.id ?? ""} setSpeakAs={setSpeakAs} playerName={player.name} draft={draft} setDraft={setDraft} visibility={visibility} setVisibility={setVisibility} onSend={sendText}/>}
      {tab === "notes" && <Journal loading={library.loading} entries={library.entries} members={partyMembers} player={player} onAdd={(entry) => runAction(async () => { if (!libraryRef.current) throw new Error("Apri TavernExplorer dentro Owlbear Rodeo per usare il Journal"); await libraryRef.current.add(entry); })} onUpdate={(id, update) => { try { libraryRef.current?.update(id, update); } catch (error) { setSyncNotice(error instanceof Error ? error.message : "Modifica non salvata"); } }} onRemove={(id) => runAction(async () => { await libraryRef.current?.remove(id); })} onShare={(title, body) => { void runAction(() => publish(makeMessage({ kind: "share", author: player.name, title, body: body.slice(0, 6000) || "Nessun testo.", visibility }))); }}/>}
      {tab === "library" && <LibraryPanel loading={library.loading} entries={library.entries} activeId={activeId} members={partyMembers} player={player} onSelect={(id) => { setActiveId(id); setTab("sheet"); }} onImport={() => fileRef.current?.click()} onCreate={(sheet) => { void createCharacter(sheet); }} onExport={exportCharacter} onExportPack={exportPack} onAclChange={(id, acl) => { try { libraryRef.current?.update(id, (entry) => ({ ...entry, acl })); } catch (error) { setSyncNotice(error instanceof Error ? error.message : "Permessi non salvati"); } }} onDelete={(id) => { void runAction(async () => { await libraryRef.current?.remove(id); }); }}/>}
      {tab === "library" && <p className="icon-credits">Icone da <a href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a> di lorc, delapouite, skoll, sbed, caro-asercion, carl-olsen, cathelineau, willdabeast, darkzaitzev, faithtoken, lucasms, kier-heyl, zeromancer, sparker, lord-berandas, seregacthtuf, pierre-leducq, zajkonur; licenza <a href="https://creativecommons.org/licenses/by/3.0/" target="_blank" rel="noreferrer">CC BY 3.0</a>, ricolorate e incorniciate. Nomi di incantesimi e oggetti dal System Reference Document 5.1 e 5.2 di Wizards of the Coast LLC, licenza <a href="https://creativecommons.org/licenses/by/4.0/legalcode" target="_blank" rel="noreferrer">CC BY 4.0</a>.</p>}
      {tab === "compendium" && section && selectedMonster && <><div className="popout-row"><Button variant="ghost" onClick={() => void openFloatingPanel("compendium", undefined, new URLSearchParams(window.location.search).get("token") ?? undefined).then(() => OBR.popover.close(TOKEN_ACTIONS_ID))}>Apri scheda completa ↗</Button></div><h2>{TOKEN_SHEET_SECTIONS[section]} · {selectedMonster.name}</h2><MonsterStatblock section={section} readOnly={!canRollMonster(selectedMonster.id)} monster={selectedMonster} effects={tokenEffects(selectedMonster.id)} onRoll={performRoll} onShare={shareEntry} roll={monsterRoll} onRollChange={setMonsterRoll}/></>}
      {tab === "compendium" && player.role !== "GM" && !section && <Bestiary effectsOf={tokenEffects} monsterRoll={monsterRoll} onMonsterRollChange={setMonsterRoll} folders={visibleFolders(bestiaryFolders, sharedMonsters, false)} onMove={() => undefined} onSaveMonster={() => undefined} onSaveFolder={async () => true} onDeleteFolder={async () => undefined} canManage={false} canManageTurns={!phone && permissions.playersManageTurns} canRoll={canRollMonster} monsters={sharedMonsters} pending={[]} onPending={() => undefined} selectedId={selectedMonsterId} onSelect={setSelectedMonsterId} onImport={() => undefined} onImported={() => undefined} onDelete={() => undefined} onRoll={performRoll} onShare={shareEntry} onShareContent={(title, body, target) => { void runAction(() => publish(makeMessage({ kind: "share", author: player.name, title, body, visibility: target }))); }} onAddTurn={(monster) => void addMonsterToTurns(monster)} aclOf={() => ({ view: [], edit: [] })} aclCandidates={[]} onAclChange={() => undefined}/>}
      {tab === "compendium" && player.role === "GM" && !section && <Bestiary effectsOf={tokenEffects} monsterRoll={monsterRoll} onMonsterRollChange={setMonsterRoll} folders={bestiaryFolders} onMove={moveInBestiary} onSaveMonster={saveMonster} onSaveFolder={(draft) => runAction(() => saveBestiaryFolder(draft))} onDeleteFolder={(id) => runAction(() => deleteBestiaryFolder(id))} canManage={player.role === "GM"} canManageTurns={!phone && (player.role === "GM" || permissions.playersManageTurns)} monsters={monsters} pending={pendingMonsters} onPending={setPendingMonsters} selectedId={selectedMonsterId} onSelect={setSelectedMonsterId} onImport={() => contentRef.current?.click()} onImported={(next) => { const added = next.filter((item) => !monsters.includes(item)); storeMonsters(next); syncMonsters((room, token) => putMonsters(room, token, added)); }} onDelete={(id) => void runAction(async () => {
        // Prima la voce condivisa: finché esiste, il mostro tornerebbe nel bestiario (vedi la migrazione degli NPC).
        if (library.entries.some((entry) => entry.kind === "npc" && entry.sheet.id === id)) await libraryRef.current?.remove(id);
        const next = storage.monsters.get().filter((item) => item.id !== id); storeMonsters(next); setSelectedMonsterId(null); syncMonsters((room, token) => deleteCloudMonster(room, token, id));
      })} onRoll={performRoll} onShare={shareEntry} onShareContent={(title, body, target) => { void publish(makeMessage({ kind: "share", author: player.name, title, body, visibility: target })).catch((error) => { if (OBR.isAvailable) void OBR.notification.show(error instanceof Error ? error.message : "Condivisione fallita", "ERROR"); }); }} onAddTurn={(monster) => void addMonsterToTurns(monster)} aclOf={(id) => library.entries.find((entry) => entry.kind === "npc" && entry.sheet.id === id)?.acl ?? { view: [], edit: [] }} aclCandidates={aclCandidates(library.entries, partyMembers)} onAclChange={setMonsterAcl}/>}
      {tab === "shared" && (stash ? <>{!stashEditable && !library.offline && <Alert>Il GM ha impostato questo inventario in sola lettura.</Alert>}<InventoryPanel shared sheet={{ ...createBlankSheet(stash.name), ...stash }} moves={inventoryMoves} editable={stashEditable} onAdd={addToStash}
        onUpdate={(update) => changeInventories([STASH_ID], ([holder]) => { const { inventory, currency } = update({ ...createBlankSheet(holder.name), ...holder }); Object.assign(holder, { inventory, currency }); })}
        onShare={(entry, card) => void shareInventory(card ?? { name: entry.name, rolls: [], note: entry.description }, visibility)} onCreateAction={() => undefined} onOpenResource={() => undefined}/></> : library.loading ? <Skeleton rows={4}/> : <Alert tone="danger">Inventario comune non disponibile: apri TavernExplorer dentro Owlbear Rodeo.</Alert>)}
      {tab === "settings" && <div className="stack"><ThemePicker/>{player.role === "GM" && OBR.isAvailable && <Card><h2>Accesso senza Owlbear</h2><p>Da telefono o da PC si entra nell'app con la password dei giocatori o con quella del GM. Questa è la stanza a cui dà accesso.</p><Input readOnly aria-label="ID stanza" value={OBR.room.id}/><GmChatLink room={OBR.room.id} linked={!!gmToken} onLink={(token) => { storage.gmToken.set(token); setGmToken(token); }}/></Card>}
      {player.role === "GM" && <Permissions value={permissions} onChange={async (next) => { await runAction(async () => { await (phone ? putRoomState(phone.room, "permissions", next) : setPermissions(next)); setPermissionState(next); }); }}/>}</div>}
    </main>
    </div>
    <input ref={fileRef} hidden type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) importFile(file); event.target.value = ""; }}/>
    <input ref={contentRef} hidden type="file" accept="application/json,.json" onChange={(event) => { const file = event.target.files?.[0]; if (file) import5eToolsFile(file); event.target.value = ""; }}/>
    <Dialog open={importNotes !== null} title={`Note d’importazione · ${importNotes?.name ?? ""}`} description="Dati da ricontrollare. Le note restano nella tab Modifica della scheda." onClose={() => setImportNotes(null)}><div className="import-notes"><ul>{importNotes?.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul><div className="action-form-buttons"><Button onClick={() => setImportNotes(null)}>OK</Button></div></div></Dialog>
  </div>;
}

function FloatingHandle({ view, onRaise }: { view: AppTab; onRaise: (token: string | undefined, size: PanelSize) => void }) {
  const token = new URLSearchParams(window.location.search).get("token") ?? undefined;
  // Coordinate schermo: il popover si muove sotto il puntatore, quelle client restano ferme.
  const drag = useRef<{ x: number; y: number; left: number; top: number; scale: number; screen: ReturnType<typeof getScreenSize>; moved?: boolean } | null>(null); const frame = useRef(0);
  useEffect(trackScreenScale, []);
  // Sotto i 4 px è un clic, non un trascinamento: riaprire la finestra annullerebbe il doppio clic che la riduce.
  const position = (event: ReactPointerEvent) => {
    // Tasto già rilasciato fuori dalla finestra: senza questo resterebbe incollata al mouse.
    if (event.type === "pointermove" && !event.buttons) drag.current = null;
    const start = drag.current; if (!start) return null;
    const dx = event.screenX - start.x; const dy = event.screenY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 4) return null;
    start.moved = true;
    return { left: Math.max(0, Math.round(start.left + dx / start.scale)), top: Math.max(0, Math.round(start.top + dy / start.scale)) };
  };
  // Spostando si tengono le dimensioni attuali, così una finestra ridotta resta ridotta.
  const current = () => ({ width: window.innerWidth, height: window.innerHeight });
  // Doppio clic sul nome: riduce la finestra alla sola barra o la riporta alle dimensioni salvate.
  // Riaprendola, non solo ridimensionandola: una barra ridotta in fondo allo schermo, espansa, deve risalire.
  const toggleCollapsed = (bar: HTMLElement) => void openFloatingPanel(view, undefined, token, window.innerHeight > bar.offsetHeight + 4 ? { width: window.innerWidth, height: bar.offsetHeight } : getFloatingPanelSize(view));
  return <div className="floating-handle" title="Doppio clic per ridurre o espandere" onDoubleClick={(event) => { if (!(event.target as HTMLElement).closest("button")) toggleCollapsed(event.currentTarget); }} onPointerDown={(event) => { if ((event.target as HTMLElement).closest("button")) return; drag.current = { x: event.screenX, y: event.screenY, ...getFloatingPanelPosition(view), scale: screenScale(), screen: getScreenSize() }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event) => { const next = position(event); if (!next) return; const screen = drag.current!.screen; cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(() => void openFloatingPanel(view, next, token, current(), screen)); }} onPointerUp={(event) => { const next = position(event); drag.current = null; if (!next) return; event.currentTarget.releasePointerCapture(event.pointerId); cancelAnimationFrame(frame.current); void openFloatingPanel(view, next, token, current()); }}><span>⠿ {TAB_LABELS[view]}{import.meta.env.DEV && <span className="dev-badge">DEV</span>}</span><Button variant="ghost" aria-label="Porta davanti" title="Porta davanti" onClick={() => onRaise(token, current())}><BringFrontIcon/></Button><Button variant="ghost" aria-label="Chiudi pannello" onClick={() => void OBR.popover.close(`it.tavernexplorer/${view}-panel`)}>×</Button></div>;
}

const ACTION_SIZE_KEY = "it.tavernexplorer/action-size";

// Senza `panel` ridimensiona il popover dell'azione (dimensioni fisse nel manifest), altrimenti il pannello flottante.
function ResizeHandle({ panel }: { panel?: AppTab }) {
  const drag = useRef<{ x: number; y: number; width: number; height: number; scale: number } | null>(null); const frame = useRef(0);
  const apply = (next: PanelSize, persist = false) => { if (panel) { void resizeFloatingPanel(panel, next, persist); return; } void OBR.action.setWidth(next.width); void OBR.action.setHeight(next.height); if (persist) try { localStorage.setItem(ACTION_SIZE_KEY, JSON.stringify(next)); } catch { /* storage non disponibile */ } };
  useEffect(() => { if (panel) return; try { const saved = JSON.parse(localStorage.getItem(ACTION_SIZE_KEY) ?? "null") as PanelSize | null; if (saved) { void OBR.action.setWidth(saved.width); void OBR.action.setHeight(saved.height); } } catch { /* dimensioni di default */ } }, [panel]);
  const min = panel ? { width: 260, height: 200 } : { width: 360, height: 400 };
  const size = (event: ReactPointerEvent) => drag.current ? { width: Math.max(min.width, Math.round(drag.current.width + (event.screenX - drag.current.x) / drag.current.scale)), height: Math.max(min.height, Math.round(drag.current.height + (event.screenY - drag.current.y) / drag.current.scale)) } : null;
  return <div className="resize-handle" title="Trascina per ridimensionare" aria-label="Ridimensiona finestra" onPointerDown={(event) => { drag.current = { x: event.screenX, y: event.screenY, width: window.innerWidth, height: window.innerHeight, scale: screenScale() }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={(event) => { const next = size(event); if (!next) return; cancelAnimationFrame(frame.current); frame.current = requestAnimationFrame(() => apply(next)); }} onPointerUp={(event) => { const next = size(event); if (!next) return; event.currentTarget.releasePointerCapture(event.pointerId); drag.current = null; cancelAnimationFrame(frame.current); apply(next, true); }}/>;
}

function SheetView({ sheet, inventoryMoves, editable, section, onRollValue, sheetTab, setSheetTab, rollMode, setRollMode, visibility, setVisibility, onRoll, onInitiative, onShare, onUpdate, onRest, onResourceUsed, onNotice }: { sheet: CharacterSheet; inventoryMoves: InventoryMoves; editable: boolean; section?: TokenSheetSection; sheetTab: SheetTab; setSheetTab: (tab: SheetTab) => void; rollMode: RollMode; setRollMode: (mode: RollMode) => void; visibility: Visibility; setVisibility: (value: Visibility) => void; onRoll: (title: string, formula: string, attack?: AttackRoll, mode?: RollMode | RollMode[]) => void; onInitiative: InitiativeHandler; onShare: (entry: ActionEntry | SpellEntry, card?: RollCard) => void; onUpdate: (update: (sheet: CharacterSheet) => CharacterSheet) => void; onRest: (summary: string) => void; onResourceUsed: (title: string, body: string) => void; onNotice: (title: string, alert: string) => void; onRollValue: (name: string, formula: string, extras?: AttackRoll, mode?: RollMode[]) => Promise<RollResult | null> }) {
  const ruleset = getRuleset(sheet.ruleset.id);
  const view = effectiveSheet(sheet);
  const [editingAction, setEditingAction] = useState<ActionEntry | "new" | null>(null);
  const importNotes = sheet.importWarnings.length > 0 && <Card className="import-notes"><h2>Note d’importazione</h2><ul>{sheet.importWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></Card>;
  // Nuova anche quando arriva precompilata (es. "Crea azione" dallo zaino) e non è ancora nella scheda.
  const isNewAction = editingAction === "new" || (editingAction !== null && !sheet.actions.some((item) => item.id === editingAction.id));
  const saveAction = (entry: ActionEntry) => {
    onUpdate((next) => { const index = next.actions.findIndex((item) => item.id === entry.id); if (index >= 0) next.actions[index] = entry; else next.actions.push(entry); return next; });
    setEditingAction(null);
  };
  const [reordering, setReordering] = useState(false);
  const [editingTrait, setEditingTrait] = useState<TraitEntry | "new" | null>(null);
  const [reorderingTraits, setReorderingTraits] = useState(false);
  const moveTrait = (index: number, offset: number) => onUpdate((next) => { const [item] = next.traits.splice(index, 1); next.traits.splice(index + offset, 0, item); return next; });
  const saveTrait = (trait: TraitEntry) => { onUpdate((next) => { const index = next.traits.findIndex((item) => item.id === trait.id); if (index >= 0) next.traits[index] = trait; else next.traits.push(trait); return next; }); setEditingTrait(null); };
  const deleteTrait = (id: string) => { onUpdate((next) => { unlinkCounters(next, "traitId", id); next.defenses = next.defenses?.filter((entry) => entry.traitId !== id); next.traits = next.traits.filter((item) => item.id !== id); return next; }); setEditingTrait(null); };
  // "Crea risorsa" da zaino o tratti: bozza precompilata, entra nella scheda solo al salvataggio.
  const [editingResource, setEditingResource] = useState<ResourceCounter | null>(null);
  const moveAction = (index: number, offset: number) => onUpdate((next) => { const [item] = next.actions.splice(index, 1); next.actions.splice(index + offset, 0, item); return next; });
  const deleteAction = (id: string) => { onUpdate((next) => { next.actions = next.actions.filter((item) => item.id !== id); return next; }); setEditingAction(null); };
  return <>
    {section ? <><div className="popout-row"><Button variant="ghost" onClick={() => void openFloatingPanel("sheet", undefined, new URLSearchParams(window.location.search).get("token") ?? undefined).then(() => OBR.popover.close(TOKEN_ACTIONS_ID))}>Apri scheda completa ↗</Button></div><h2>{TOKEN_SHEET_SECTIONS[section]} · {sheet.name}</h2></> : <section className="hero">
      {sheet.avatar && <img src={sheet.avatar} alt="" referrerPolicy="no-referrer"/>}
      <div><h1>{sheet.name}</h1><p>{sheet.identity.classDisplay || `${sheet.identity.subclass} ${sheet.identity.className} ${sheet.identity.level}`} · {sheet.identity.race}</p><small>{ruleset.label} · schema {sheet.schemaVersion}</small><XpControl sheet={sheet} editable={editable} onUpdate={onUpdate} onNotice={onNotice}/></div>
    </section>}
    {!section && <div className="roll-controls">
      <select value={rollMode} onChange={(event) => setRollMode(event.target.value as RollMode)}><option value="normal">Normale</option><option value="advantage">Vantaggio</option><option value="disadvantage">Svantaggio</option></select>
      <select value={visibility} onChange={(event) => setVisibility(event.target.value as Visibility)}><option value="everyone">Tutti</option><option value="self">Solo io</option><option value="gm">Solo GM</option></select>
    </div>}
    {!section && <nav className="sheet-tabs">{(["main", "actions", "spells", "inventory", "traits", "bio", ...editable ? ["options"] : []] as SheetTab[]).map((item) => <button key={item} className={sheetTab === item ? "active" : ""} onClick={() => setSheetTab(item)}>{SHEET_TAB_LABELS[item]}</button>)}</nav>}
    {!editable && <p className="party-owner">Sola lettura</p>}
    <div className={editable ? undefined : "readonly-sheet"}>
    {sheetTab === "main" && section === "resources" && <ResourcePanel compact sheet={sheet} onUpdate={onUpdate} onRest={onRest} onUse={onResourceUsed}/>}
    {sheetTab === "main" && (section === "abilities" || section === "skills") && <MainSheet only={section} sheet={view} base={sheet} onRoll={onRoll} onRollValue={onRollValue} onUpdate={onUpdate} editable={editable}/>}
    {sheetTab === "main" && !section && <div className="stack"><MainSheet sheet={view} base={sheet} onRoll={onRoll} onInitiative={onInitiative} onRollValue={onRollValue} onUpdate={onUpdate} editable={editable} onNotice={onNotice}/><div className="sheet-columns"><ResourcePanel sheet={sheet} onUpdate={onUpdate} onRest={onRest} onUse={onResourceUsed}/><ProficiencyPanel sheet={view} onUpdate={onUpdate} onRoll={onRoll} onShare={onShare} editable={editable}/><DefensesPanel sheet={sheet} onUpdate={onUpdate} onShare={onShare} editable={editable}/></div></div>}
    {sheetTab === "actions" && <div className="stack">{editable && !section && <div className="library-actions">{!reordering && <Button onClick={() => setEditingAction("new")}>+ Nuova azione</Button>}{sheet.actions.length > 1 && <Button variant={reordering ? "default" : "outline"} onClick={() => setReordering(!reordering)}>{reordering ? "Fine" : "Modifica ordine"}</Button>}</div>}{editable && reordering ? <ol className="order-list">{sheet.actions.map((entry, index) => <li key={entry.id}><span>{entry.name}</span><Button variant="outline" aria-label={`Sposta su ${entry.name}`} disabled={index === 0} onClick={() => moveAction(index, -1)}>↑</Button><Button variant="outline" aria-label={`Sposta giù ${entry.name}`} disabled={index === sheet.actions.length - 1} onClick={() => moveAction(index, 1)}>↓</Button></li>)}</ol> : <EntryList entries={sheet.actions} sheet={view} onRoll={onRoll} onShare={onShare} onEdit={editable ? setEditingAction : undefined} onSpendResource={editable ? (id) => onUpdate((next) => spendCounter(next, id)) : undefined} attackModifier={modifierTotal(sheet, "attack")} damageModifier={modifierTotal(sheet, "damage")} valuesTitle={sourcesNote(sheet, [["attack", "Tiri per colpire"], ["damage", "Danni"]])}/>}</div>}
    {sheetTab === "spells" && <Spells compact={!!section} sheet={view} base={sheet} editable={editable} onNotice={onNotice} onRoll={onRoll} onShare={onShare} onUpdate={onUpdate} onConcentrate={editable ? (spell) => onUpdate((next) => { next.effects = startConcentration(next.effects ?? [], spell.name); return next; }) : undefined} attackModifier={modifierTotal(sheet, "spellAttack")} damageModifier={modifierTotal(sheet, "damage")}/>}
    {sheetTab === "inventory" && <InventoryPanel sheet={view} onUpdate={onUpdate} onShare={onShare} onCreateAction={setEditingAction} onOpenResource={setEditingResource} moves={inventoryMoves} editable={editable}/>}
    {sheetTab === "traits" && <div className="stack">{editable && !!sheet.levelUpNotes?.length && <LevelUpNotes notes={sheet.levelUpNotes} onClose={() => onUpdate((next) => { delete next.levelUpNotes; return next; })}/>}{editable && <div className="library-actions">{!reorderingTraits && <Button onClick={() => setEditingTrait("new")}>+ Nuovo tratto</Button>}{sheet.traits.length > 1 && <Button variant={reorderingTraits ? "default" : "outline"} onClick={() => setReorderingTraits(!reorderingTraits)}>{reorderingTraits ? "Fine" : "Modifica ordine"}</Button>}</div>}{editable && reorderingTraits ? <ol className="order-list">{sheet.traits.map((entry, index) => <li key={entry.id}><span>{entry.name}</span><Button variant="outline" aria-label={`Sposta su ${entry.name}`} disabled={index === 0} onClick={() => moveTrait(index, -1)}>↑</Button><Button variant="outline" aria-label={`Sposta giù ${entry.name}`} disabled={index === sheet.traits.length - 1} onClick={() => moveTrait(index, 1)}>↓</Button></li>)}</ol> : <EntryList entries={sheet.traits} onRoll={onRoll} onShare={onShare} onCreateAction={editable ? (entry) => setEditingAction({ id: crypto.randomUUID(), name: entry.name, description: entry.description }) : undefined} onOpenResource={editable ? (entry, counter) => setEditingResource(counter ?? counterFromTrait(entry)) : undefined} resourceOf={(entry) => counterForTrait(sheet, entry)} onEdit={editable ? (entry) => setEditingTrait(sheet.traits.find((trait) => trait.id === entry.id) ?? null) : undefined}/>}</div>}
    {sheetTab === "bio" && <section className="paper"><h2>Biografia</h2><p className="prose">{readableBiography(sheet.biography) || "Nessuna biografia."}</p></section>}
    {sheetTab === "options" && editable && <div className="stack">{importNotes}<CharacterEditor sheet={sheet} onUpdate={onUpdate} classesManaged={!!sheet.options?.autoLevel && !!sheet.classes?.length}/><SheetOptionsPanel sheet={sheet} onUpdate={onUpdate}/><EffectsEditor sheet={sheet} onUpdate={onUpdate} onShare={onShare}/></div>}
    </div>
    <ResourceDialog sheet={sheet} counter={editable ? editingResource : null} onUpdate={onUpdate} onClose={() => setEditingResource(null)}/>
    <Dialog open={editable && editingAction !== null} title={isNewAction ? "Nuova azione" : "Modifica azione"} onClose={() => setEditingAction(null)}>{editingAction !== null && <ActionForm action={editingAction === "new" ? null : editingAction} sheet={view} onSave={saveAction} onCancel={() => setEditingAction(null)} onDelete={editingAction === "new" || isNewAction ? undefined : () => deleteAction(editingAction.id)}/>}</Dialog>
    <Dialog open={editable && editingTrait !== null} title={editingTrait === "new" ? "Nuovo tratto" : "Modifica tratto"} onClose={() => setEditingTrait(null)}>{editingTrait !== null && <TraitForm trait={editingTrait === "new" ? null : editingTrait} onSave={saveTrait} onCancel={() => setEditingTrait(null)} onDelete={editingTrait === "new" ? undefined : () => deleteTrait(editingTrait.id)}/>}</Dialog>
  </>;
}

// Bio salvata ancora codificata da import precedenti alla correzione di decodeLegacy (es. "%3Cp%3Eio%20sono…").
const readableBiography = (bio: string) => /%[0-9a-f]{2}/i.test(bio) && !/\s/.test(bio) ? decodeLegacy(bio) : bio;

// Identità, combattimento e biografia della tab Modifica. I punteggi stanno nel box Caratteristiche delle opzioni.
// classesManaged: le classi gestiscono livello e dadi vita (calcolo automatico).
function CharacterEditor({ sheet, onUpdate, classesManaged = false }: { sheet: CharacterSheet; onUpdate: (update: (sheet: CharacterSheet) => CharacterSheet) => void; classesManaged?: boolean }) {
  const field = (label: string, value: string | number, apply: (next: CharacterSheet, value: string) => void, type = "text") => <label><span>{label}</span><Input type={type} value={value} onChange={(event) => onUpdate((next) => { apply(next, event.target.value); return next; })}/></label>;
  return <div className="stack"><Card><h2>Identità</h2><div className="avatar-picker">{sheet.avatar && <img src={sheet.avatar} alt="" referrerPolicy="no-referrer"/>}<Button variant="outline" onClick={() => { void pickOwlbearImage(sheet.name).then((url) => { if (url) onUpdate((next) => { next.avatar = url; return next; }); }).catch((error: unknown) => { const message = error instanceof Error ? error.message : "Immagine non scelta"; if (OBR.isAvailable) void OBR.notification.show(message, "ERROR"); else window.alert(message); }); }}>{sheet.avatar ? "Cambia immagine token" : "Scegli immagine token"}</Button>{sheet.avatar && <Button variant="ghost" onClick={() => onUpdate((next) => { delete next.avatar; return next; })}>Rimuovi immagine</Button>}</div><div className="editor-grid">{field("Nome", sheet.name, (next, value) => { next.name = value; })}{field("Razza", sheet.identity.race, (next, value) => { next.identity.race = value; })}{!classesManaged && <>{field("Classe", sheet.identity.className, (next, value) => { next.identity.className = value; })}{field("Sottoclasse", sheet.identity.subclass, (next, value) => { next.identity.subclass = value; })}{field("Descrizione classe", sheet.identity.classDisplay, (next, value) => { next.identity.classDisplay = value; })}{field("Livello", sheet.identity.level, (next, value) => { fixProficiencyChoice(next); next.identity.level = Math.max(1, Number(value) || 1); }, "number")}</>}{field("Background", sheet.identity.background, (next, value) => { next.identity.background = value; })}{field("Allineamento", sheet.identity.alignment, (next, value) => { next.identity.alignment = value; })}</div></Card><Card><h2>Combattimento</h2><div className="editor-grid">{field("PF massimi", sheet.combat.hp.max, (next, value) => { next.combat.hp.max = Number(value) || 0; }, "number")}{!classesManaged && <><label><span>Dado vita</span><Select value={`d${/^d?(\d+)$/i.exec(sheet.combat.hitDice.die.trim())?.[1] ?? ""}`} onChange={(event) => onUpdate((next) => { next.combat.hitDice.die = event.target.value; return next; })}>{["d6", "d8", "d10", "d12"].map((die) => <option key={die} value={die}>{die}</option>)}</Select></label>{field("Dadi vita totali", sheet.combat.hitDice.max, (next, value) => { const max = Math.max(0, Math.trunc(Number(value)) || 0); next.combat.hitDice.max = max; next.combat.hitDice.current = Math.min(next.combat.hitDice.current, max); }, "number")}</>}{field("Iniziativa", sheet.combat.initiative, (next, value) => { next.combat.initiative = Number(value) || 0; }, "number")}{field("Velocità base (m)", speedMeters(sheet.combat.speed) ?? "", (next, value) => { next.combat.speed = value === "" ? "" : metersText(Number(value)); }, "number")}{field("Velocità base (quadretti)", (() => { const meters = speedMeters(sheet.combat.speed); return meters == null ? "" : speedSquares(meters); })(), (next, value) => { next.combat.speed = value === "" ? "" : metersText(Number(value) * SQUARE_METERS); }, "number")}{field("CD incantesimi", sheet.spellcasting.saveDc, (next, value) => { next.spellcasting.saveDc = Number(value) || 0; }, "number")}{field("Attacco incantesimi", sheet.spellcasting.attackBonus, (next, value) => { next.spellcasting.attackBonus = Number(value) || 0; }, "number")}<label><span>Recupero slot incantesimo</span><Select aria-label="Recupero slot incantesimo" value={sheet.spellcasting.slotRecovery ?? "long"} onChange={(event) => onUpdate((next) => { next.spellcasting.slotRecovery = event.target.value === "short" ? "short" : "long"; return next; })}><option value="long">Riposo lungo</option><option value="short">Riposo breve (es. Magia del Patto)</option></Select></label></div></Card><Card><h2>Monete</h2><div className="editor-grid">{COINS.map((key) => <label key={key}><span>{COIN_LABELS[key]}</span><Input type="number" min="0" aria-label={`Monete ${COIN_LABELS[key]}`} value={sheet.currency[key] ?? 0} onChange={(event) => onUpdate((next) => { next.currency = { ...next.currency, [key]: Math.max(0, Math.trunc(Number(event.target.value)) || 0) }; return next; })}/></label>)}</div></Card><Card><h2>Biografia</h2><textarea className="ui-textarea" value={sheet.biography} onChange={(event) => onUpdate((next) => { next.biography = event.target.value; return next; })}/></Card></div>;
}

// Pagina "Core" in stile Roll20, in una colonna per il pannello di Owlbear: ogni valore si tira con un clic.
function MainSheet({ sheet, base, onRoll, onInitiative = (title, formula, mode) => onRoll(title, formula, undefined, mode), onRollValue, onUpdate, editable, only, onNotice = () => undefined }: { only?: Extract<TokenSheetSection, "abilities" | "skills">; onNotice?: (title: string, alert: string) => void; sheet: CharacterSheet; base: CharacterSheet; onRoll: (title: string, formula: string, attack?: AttackRoll, mode?: RollMode | RollMode[]) => void; onInitiative?: InitiativeHandler; onRollValue: (name: string, formula: string, extras?: AttackRoll, mode?: RollMode[]) => Promise<RollResult | null>; onUpdate: (update: (sheet: CharacterSheet) => CharacterSheet) => void; editable: boolean }) {
  const prof = sheet.combat.proficiencyBonus;
  const tag = (ability: string) => ABILITY_TAGS[ability] ?? "";
  const concentration = (sheet.effects ?? []).find((effect) => effect.active && isConcentration(effect.name));
  const d20 = (kind: D20Roll, title: string, formula: string, mode?: RollMode) => { const checked = conditionRoll(rollSources(sheet), kind, title, formula, mode); onRoll(checked.title, checked.formula, undefined, checked.mode); };
  return <div className="stack">
    {!only && <><section className="core-stats">
      <ArmorClassControl sheet={base} dexMod={sheet.abilities.dexterity?.mod ?? 0} editable={editable} onUpdate={onUpdate}/><Metric label="Iniziativa" value={signed(sheet.combat.initiative)} title={explainCheck(base, sheet, "initiative", "Iniziativa", sheet.combat.initiative)} onClick={() => { const checked = conditionRoll(rollSources(sheet), "initiative", "Iniziativa", `1d20${labeledBonus([[sheet.abilities.dexterity?.mod ?? 0, "DEX"]], sheet.combat.initiative)}`, sheet.options?.initiativeMode); onInitiative(checked.title, checked.formula, checked.mode); }}/><SpeedMetric sheet={base} view={sheet}/><Metric label="Competenza" value={signed(prof)}/><button className={`metric inspiration${sheet.combat.inspiration ? " on" : ""}`} aria-pressed={sheet.combat.inspiration} disabled={!editable} title={sheet.combat.inspiration ? "Hai ispirazione" : "Nessuna ispirazione"} onClick={() => onUpdate((next) => { next.combat.inspiration = !next.combat.inspiration; return next; })}><strong>{sheet.combat.inspiration ? "★" : "☆"}</strong><small>Ispirazione</small></button>
    </section>
    <div className="core-vitals"><HitPointControl sheet={sheet} editable={editable} onUpdate={onUpdate} maxTitle={explainValue(base, sheet, "hpMax", "PF massimi", sheet.combat.hp.max, false)}/><HitDiceControl sheet={sheet} editable={editable} onUpdate={onUpdate} onRollValue={onRollValue}/><DeathSaveControl sheet={sheet} editable={editable} onUpdate={onUpdate} onRollValue={onRollValue} onNotice={onNotice}/></div></>}
    {(!only || only === "abilities") && <section className="paper"><h2>Caratteristiche</h2><div className="core-abilities">{Object.entries(sheet.abilities).map(([key, stat]) => <button key={key} aria-label={`Prova di ${ABILITY_LABELS[key] ?? key}`} className={explainValue(base, sheet, `ability:${key}`, "", 0) ? "value-explained" : undefined} title={explainValue(base, sheet, `ability:${key}`, ABILITY_LABELS[key] ?? key, stat.score, false)} onClick={() => d20(`check:${key}`, ABILITY_LABELS[key] ?? key, `1d20${labeledBonus([[stat.mod, tag(key)]], stat.mod)}`)}><small>{ABILITY_SHORT[key] ?? key}</small><strong>{stat.score}</strong><span>{signed(stat.mod)}</span></button>)}</div></section>}
    {(!only || only === "abilities") && <section className="paper"><h2>Tiri salvezza</h2><div className="core-list saves">{Object.entries(sheet.abilities).map(([key, stat]) => <button key={key} className={[stat.saveProficient && "proficient", explainValue(base, sheet, `save:${key}`, "", 0) && "value-explained"].filter(Boolean).join(" ") || undefined} title={explainCheck(base, sheet, `save:${key}`, `TS ${ABILITY_LABELS[key] ?? key}`, stat.save)} onClick={() => d20(`save:${key}`, `TS ${ABILITY_LABELS[key] ?? key}`, `1d20${labeledBonus([[stat.mod, tag(key)], [stat.saveProficient ? prof : 0, "PROF"]], stat.save)}`)}><span className={stat.saveProficient ? "dot filled" : "dot"} aria-label={stat.saveProficient ? "Competente" : undefined}/><strong>{signed(stat.save)}</strong><span>{ABILITY_LABELS[key] ?? key}</span></button>)}{concentration && sheet.abilities.constitution && <button className={sheet.abilities.constitution.saveProficient ? "proficient" : undefined} title={`TS di concentrazione (${concentration.name}): CD 10 o metà dei danni subiti, massimo 30`} onClick={() => { const stat = sheet.abilities.constitution; d20("save:concentration", "TS concentrazione", `1d20${labeledBonus([[stat.mod, tag("constitution")], [stat.saveProficient ? prof : 0, "PROF"]], stat.save)}`); }}><span className={sheet.abilities.constitution.saveProficient ? "dot filled" : "dot"}/><strong>{signed(sheet.abilities.constitution.save)}</strong><span>Concentrazione</span></button>}</div></section>}
    {(!only || only === "skills") && <section className="paper"><h2>Abilità</h2><div className="core-list">{Object.entries(sheet.skills).map(([key, skill]) => <button key={key} className={[skill.proficient && "proficient", explainValue(base, sheet, `skill:${key}`, "", 0) && "value-explained"].filter(Boolean).join(" ") || undefined} title={explainCheck(base, sheet, `skill:${key}`, SKILL_LABELS[key] ?? key, skill.bonus)} onClick={() => d20(`check:${SKILL_ABILITIES[key]}:${key}`, SKILL_LABELS[key] ?? key, `${reliableDie(sheet, skill.proficient)}${labeledBonus([[sheet.abilities[SKILL_ABILITIES[key]]?.mod ?? 0, tag(SKILL_ABILITIES[key])], [skill.proficient ? prof : 0, "PROF"]], skill.bonus)}`)}><span className={skill.proficient ? "dot filled" : "dot"} aria-label={skill.proficient ? "Competente" : undefined}/><strong>{signed(skill.bonus)}</strong><span>{SKILL_LABELS[key] ?? key} <small>({ABILITY_SHORT[SKILL_ABILITIES[key]] ?? "—"})</small></span></button>)}</div><p className="core-passive"><span>Percezione passiva</span><strong className={explainValue(base, sheet, "passivePerception", "", 0) ? "value-explained" : undefined} title={explainCheck(base, sheet, "passivePerception", "Percezione passiva", sheet.combat.passivePerception)}>{sheet.combat.passivePerception}</strong></p></section>}
    {!only && <ExhaustionControl sheet={sheet} editable={editable} onUpdate={onUpdate}/>}
  </div>;
}

// Velocità in metri e in quadretti, con il calcolo (base più oggetti ed effetti) nel tooltip come la CA.
// Testo non leggibile (es. scritto a mano) mostrato così com'è.
function SpeedMetric({ sheet, view }: { sheet: CharacterSheet; view: CharacterSheet }) {
  const meters = speedMeters(view.combat.speed);
  if (meters == null) return <Metric label="Velocità" value={view.combat.speed}/>;
  const show = (value: number) => `${metersText(value).replace(".", ",")} · ${speedSquares(value)} q`;
  const sources = modifierSources(sheet, "speed");
  const title = [`Velocità ${show(meters)}`, `Base ${show(speedMeters(sheet.combat.speed) ?? meters)}`, ...sources.map((source) => `${source.name} ${source.amount >= 0 ? "+" : ""}${String(source.amount).replace(".", ",")} m`), `1 quadretto = ${String(SQUARE_METERS).replace(".", ",")} m`].join("\n");
  return <Metric label="Velocità" value={show(meters)} title={title}/>;
}
function Metric({ label, value, onClick, title }: { label: string; value: string | number; onClick?: () => void; title?: string }) { const content = <><strong>{value}</strong><small>{label}</small></>; const className = title ? "metric metric-explained" : "metric"; return onClick ? <button className={className} title={title} onClick={onClick}>{content}</button> : <div className={className} title={title}>{content}</div>; }
// Halfling luck: nei tiri della scheda un 1 naturale sul d20 si ritira una volta ("1d20ro1").
const lucky = (sheet: CharacterSheet, formula: string) => sheet.options?.halflingLuck ? formula.replace(/^(\s*1?d20)(?!\d)/i, "$1ro1") : formula;
// Reliable talent: nelle prove con competenza il d20 vale almeno 10.
const reliableDie = (sheet: CharacterSheet, proficient: boolean) => sheet.options?.reliableTalent && proficient ? "1d20min10" : "1d20";
// Tooltip del valore più l'eventuale nota (es. "Competente"), su righe separate.
const tooltip = (...lines: Array<string | undefined>) => lines.filter(Boolean).join("\n") || undefined;
// Tooltip dei valori delle righe (attacco e danno): ogni effetto/oggetto che li cambia.
const sourcesNote = (sheet: CharacterSheet, targets: Array<[string, string]>) => tooltip(...targets.flatMap(([target, label]) => modifierSources(sheet, target).map((source) => `${label}: ${source.name} ${signed(source.amount)}`)));


// Con `sheet` le azioni sono calcolate dalla scheda (form attacchi); senza, si usano i valori fissi (mostri, tratti).
function EntryList({ entries, sheet, onRoll, onShare, onEdit, onCast, onConcentrate, onTogglePrepared, onCreateAction, onOpenResource, resourceOf, onSpendResource, attackModifier = 0, damageModifier = 0, valuesTitle }: { valuesTitle?: string; onCreateAction?: (entry: ActionEntry) => void; onOpenResource?: (entry: ActionEntry, counter?: ResourceCounter) => void; resourceOf?: (entry: ActionEntry) => ResourceCounter | undefined; onSpendResource?: (counterId: string) => void; entries: ActionEntry[]; sheet?: CharacterSheet; onRoll: (title: string, formula: string, attack?: AttackRoll, mode?: RollMode | RollMode[]) => void; onShare: (entry: ActionEntry, card?: RollCard) => void; onEdit?: (entry: ActionEntry) => void; onCast?: (spell: SpellEntry, run: (castLevel: number | null) => void) => void; onConcentrate?: (spell: SpellEntry) => void; onTogglePrepared?: (spell: SpellEntry) => void; attackModifier?: number; damageModifier?: number }) {
  if (!entries.length) return <Empty/>;
  const extra = damageModifier === 0 ? "" : signed(damageModifier);
  const tagged = (value: number) => value === 0 ? "" : `${signed(value)}[EFFECTS]`;
  return <section className="entry-list">{entries.map((entry) => {
    const resolved: ResolvedAction = sheet ? resolveAction(sheet, entry) : { attackBonus: entry.attackBonus, damage: entry.damage, damageType: entry.damageType, saveDc: entry.saveDc, critRange: 20 };
    const attack = resolved.attackBonus == null ? null : resolved.attackBonus + attackModifier;
    const save = resolved.saveDc == null ? undefined : { ability: resolved.saveAbility ? ABILITY_LABELS[resolved.saveAbility] ?? resolved.saveAbility : undefined, dc: resolved.saveDc, effect: resolved.saveEffect };
    const spell = "level" in entry ? entry as SpellEntry : null;
    const reach = reachLabel(entry);
    const resource = entry.resourceId ? sheet?.counters?.find((counter) => counter.id === entry.resourceId) : undefined;
    const left = resource && sheet ? counterCurrent(sheet, resource) : 0;
    const subtitle = [spell && [spell.level === 0 ? "Trucchetto" : `Livello ${spell.level}`, spell.school, spell.concentration && "concentrazione", spell.ritual && "rituale", spell.alwaysPrepared && "sempre preparato", spell.innate && `innato ${spell.innate}`].filter(Boolean).join(" · "), reach].filter(Boolean).join(" · ") || undefined;
    // Gli incantesimi del form includono la descrizione nei tiri solo se richiesto, come in Roll20.
    const extras = { critRange: resolved.critRange, damageType: resolved.damageType, subtitle, save, description: spell?.includeDescription === false ? undefined : entry.description };
    const higher = spell?.higherLevel && `${spell.higherLevel.die ? `+${spell.higherLevel.count}${spell.higherLevel.die}` : ""}${spell.higherLevel.bonus ? signed(spell.higherLevel.bonus) : ""} per livello di slot superiore`;
    const components = spell?.components && [spell.components.verbal && "V", spell.components.somatic && "S", spell.components.material && `M${spell.components.materials ? ` (${spell.components.materials})` : ""}`].filter(Boolean).join(", ");
    const spellStats = [["Tempo di lancio", spell?.castingTime], ["Bersaglio", spell?.target], ["Componenti", components], ["Durata", spell?.duration], ["Cura", resolved.healing], ["Livelli superiori", higher], ["Classe", spell?.spellClass]]
      .flatMap(([label, value]) => value ? [{ label: label!, value }] : []);
    const stats = [
      ...attack != null ? [{ label: "Colpire", value: signed(attack), type: resolved.critRange < 20 ? `critico ${resolved.critRange}-20` : undefined }] : [],
      ...resolved.damage ? [{ label: "Danno", value: `${resolved.damage}${extra}`, type: resolved.damageType }] : [],
    ];
    const shareCard: RollCard = { name: entry.name, subtitle, rolls: [], stats: [...spellStats, ...stats], save, mastery: resolved.mastery, description: [entry.description, spell?.higherLevelText && `Ai livelli superiori. ${spell.higherLevelText}`].filter(Boolean).join("\n\n").slice(0, DESCRIPTION_LIMIT) || undefined };
    const details = [
      reach,
      resolved.damageType,
      resolved.saveDc != null && `TS ${resolved.saveAbility ? ABILITY_LABELS[resolved.saveAbility] ?? resolved.saveAbility : ""} CD ${resolved.saveDc}${resolved.saveEffect ? ` (${resolved.saveEffect})` : ""}`.replace("TS  CD", "CD"),
      attack != null && resolved.critRange < 20 && `Critico ${resolved.critRange}-20`,
      resolved.mastery && `Maestria ${resolved.mastery.name}`,
      resource && `${resource.name} ${left}/${resource.max}`,
    ].filter(Boolean).join(" · ");
    // Il nome usa l'azione (attacco con danno, oppure solo danno); le icone condividono e modificano. preventDefault evita di aprire il dettaglio.
    // castLevel: livello dello slot usato (null = senza slot); aggiunge il danno dei livelli superiori (alla cura se manca il danno).
    const run = (castLevel: number | null) => {
      if (spell?.concentration) onConcentrate?.(spell);
      const up = spell ? higherLevelBonus(spell, castLevel) : { damage: "", crit: "" };
      // La risorsa consumata compare nella card in chat.
      const cardSubtitle = [subtitle, castLevel && `slot di livello ${castLevel}`, resource && left > 0 && `${resource.name} −1 (${left - 1}/${resource.max})`].filter(Boolean).join(" · ") || undefined;
      // L'azione collegata scala la risorsa; a 0 si tira lo stesso, con l'avviso.
      if (resource && left > 0) onSpendResource?.(resource.id);
      const alert = [spell && spell.level > 0 && !spell.innate && !spell.prepared && "Incantesimo non preparato", spell && spell.level > 0 && !spell.innate && castLevel == null && `Lanciato senza slot${spell.ritual ? " (rituale)" : ""}`, resource && left <= 0 && `${resource.name}: esaurite`].filter(Boolean).join(" · ") || undefined;
      const rollExtras = { ...extras, subtitle: cardSubtitle, alert, mastery: resolved.mastery };
      // Più danni: il primo (con modificatori e livelli superiori) è il danno principale, gli altri righe a parte con il loro tipo.
      const [first, ...others] = resolved.damageParts ?? [];
      const damage = { damage: first?.damage ?? resolved.damageFormula ?? resolved.damage, critDamage: first?.critDamage ?? resolved.critDamageFormula ?? resolved.critDamage, ...first && { damageType: first.type, extraDamage: others } };
      if (spell?.output === "spellcard") onShare(entry, { ...shareCard, subtitle: cardSubtitle, alert });
      else if (attack != null) { const attackRoll = conditionRoll(rollSources(sheet), "attack", entry.name, `${resolved.attackFormula ?? `1d20${signed(resolved.attackBonus ?? 0)}`}${tagged(attackModifier)}`); onRoll(attackRoll.title, attackRoll.formula, { ...rollExtras, ...damage, damage: damage.damage && `${damage.damage}${tagged(damageModifier)}${up.damage}`, critDamage: damage.critDamage && `${damage.critDamage}${tagged(damageModifier)}${up.crit}` }, attackRoll.mode); }
      else if (resolved.damage) onRoll(entry.name, `${damage.damage}${tagged(damageModifier)}${up.damage}`, { ...rollExtras, ...damage });
      else if (resolved.healing) onRoll(entry.name, `${resolved.healingFormula ?? resolved.healing}${up.damage}`, { ...rollExtras, damageType: undefined, label: "Cura" });
      else onShare(entry, { ...shareCard, subtitle: cardSubtitle, alert });
    };
    // Un incantesimo si lancia sempre (anche senza tiri: card in chat e slot); le altre voci solo se hanno qualcosa da tirare.
    const usable = !!spell || attack != null || !!resolved.damage || !!resolved.healing || !!save || !!resource;
    // Gli incantesimi di livello (non innati) passano dalla scelta dello slot.
    const use = !usable ? null : spell && spell.level > 0 && !spell.innate && onCast ? () => onCast(spell, run) : () => run(null);
    const useTitle = spell && (spell.output === "spellcard" || (attack == null && !resolved.damage && !resolved.healing)) ? "Lancia" : attack != null ? "Tira attacco e danno" : resolved.damage ? "Tira danno" : resolved.healing ? "Tira cura" : "Mostra la CD in chat";
    const stop = (action: () => void) => (event: ReactMouseEvent) => { event.preventDefault(); action(); };
    // Trucchetti e innati non si preparano: l'interruttore vale dal 1° livello.
    const preparable = spell && spell.level > 0 && !spell.innate ? spell : null;
    const spellTags = spell ? [spell.innate && `Innato: ${spell.innate}`, spell.concentration && "Concentrazione", spell.ritual && "Rituale", spell.alwaysPrepared && "Sempre preparato"].filter(Boolean) : [];
    return <details key={entry.id} className={`entry${preparable && !preparable.prepared ? " unprepared" : ""}`}><summary><span className={spell ? "entry-with-icon" : undefined}>{spell && <EntryIcon name={entry.name}/>}<span><span className="entry-name">{use ? <button className="entry-use" title={useTitle} onClick={stop(use)}>{entry.name}</button> : <strong>{entry.name}</strong>}{spellTags.length > 0 && <small className="inventory-mods">{spellTags.map((tag) => <span key={tag as string}>{tag}</span>)}</small>}</span><small>{[entry.source, reach].filter(Boolean).join(" · ")}</small>{"modifiers" in entry && modifierTags(entry.modifiers as StatModifier[] ?? []).length > 0 && <small className="inventory-mods">{modifierTags(entry.modifiers as StatModifier[]).map((tag) => <span key={tag}>{tag}</span>)}</small>}</span></span><span className={valuesTitle ? "entry-values value-explained" : "entry-values"} title={valuesTitle}>{attack != null && signed(attack)} {resolved.damage}{resolved.damage && extra}</span><span className="entry-icons">{preparable && <button className={`prepared-toggle${preparable.prepared ? " on" : ""}${preparable.alwaysPrepared ? " always" : ""}`} aria-label={`${preparable.alwaysPrepared ? "Sempre preparato" : "Preparato"} ${entry.name}`} aria-pressed={preparable.prepared} title={preparable.alwaysPrepared ? "Sempre preparato" : preparable.prepared ? "Preparato" : "Non preparato"} disabled={!onTogglePrepared || preparable.alwaysPrepared} onClick={stop(() => onTogglePrepared?.(preparable))}><span className="dot"/></button>}<button aria-label={`Mostra in chat ${entry.name}`} title="Mostra in chat" onClick={stop(() => onShare(entry, shareCard))}><ChatIcon/></button>{onEdit && <button aria-label={`Modifica ${entry.name}`} title="Modifica" onClick={stop(() => onEdit(entry))}><EditIcon/></button>}</span></summary>{details && <p className="entry-meta">{details}</p>}<p>{entry.description || "Nessuna descrizione."}</p>{onCreateAction && <div className="entry-actions"><Button variant="outline" onClick={() => onCreateAction(entry)}>Crea azione</Button>{onOpenResource && <CreateResource counter={resourceOf?.(entry)} onOpen={(counter) => onOpenResource(entry, counter)}/>}</div>}</details>;
  })}</section>;
}

// compact: finestra del menu del token, senza importa, aggiungi e riordina.
function Spells({ sheet, base, editable, compact, onNotice, onRoll, onShare, onUpdate, onConcentrate, attackModifier = 0, damageModifier = 0 }: { onConcentrate?: (spell: SpellEntry) => void; compact?: boolean; sheet: CharacterSheet; base: CharacterSheet; editable: boolean; onNotice: (title: string, alert: string) => void; onRoll: (title: string, formula: string, attack?: AttackRoll, mode?: RollMode | RollMode[]) => void; onShare: (entry: ActionEntry | SpellEntry) => void; onUpdate: (update: (sheet: CharacterSheet) => CharacterSheet) => void; attackModifier?: number; damageModifier?: number }) {
  // Gli slot stanno sotto il titolo del loro livello (chiavi "level_N"), anche se a quel livello non ci sono magie.
  const slotKeys = new Map(Object.keys(sheet.spellcasting.slots).map((key) => [Number(key.replace(/\D/g, "")), key]));
  // Chi modifica vede sempre i trucchetti, per poterne aggiungere.
  const levels = [...new Set([...editable && !compact ? [0] : [], ...sheet.spells.map((spell) => spell.level), ...slotKeys.keys()])].sort((a, b) => a - b);
  const [editing, setEditing] = useState<{ spell: SpellEntry | null; level: number } | null>(null);
  const [casting, setCasting] = useState<{ spell: SpellEntry; run: (castLevel: number | null) => void } | null>(null);
  const castLevels = (spell: SpellEntry) => [...slotKeys.entries()].filter(([level, key]) => level >= spell.level && sheet.spellcasting.slots[key].total > 0).sort(([a], [b]) => a - b);
  // Senza slot utilizzabili (es. scheda senza slot) si lancia subito.
  const cast = (spell: SpellEntry, run: (castLevel: number | null) => void) => { if (castLevels(spell).length) setCasting({ spell, run }); else run(null); };
  const castWith = (level: number | null) => {
    if (!casting) return;
    const key = level == null ? null : slotKeys.get(level);
    if (key) onUpdate((next) => { next.spellcasting.slots[key].used = Math.min(next.spellcasting.slots[key].total, next.spellcasting.slots[key].used + 1); return next; });
    casting.run(level);
    setCasting(null);
  };
  const saveSpell = (spell: SpellEntry) => { onUpdate((next) => { const index = next.spells.findIndex((item) => item.id === spell.id); if (index >= 0) next.spells[index] = spell; else next.spells.push(spell); return next; }); setEditing(null); };
  // Preparare un incantesimo avvisa tutto il tavolo; togliere la preparazione no.
  const togglePrepared = (spell: SpellEntry) => {
    onUpdate((next) => { const found = next.spells.find((item) => item.id === spell.id); if (found) found.prepared = !spell.prepared; return next; });
    if (!spell.prepared) onNotice("Incantesimo preparato", `${spell.name} (livello ${spell.level}) preparato`);
  };
  const counted = preparedCount(sheet.spells);
  const maxPrepared = preparedMax(sheet);
  const [reorderingLevel, setReorderingLevel] = useState<number | null>(null);
  // Sposta un incantesimo tra quelli dello stesso livello, scambiando le posizioni nell'elenco unico della scheda.
  const moveSpell = (level: number, index: number, offset: number) => onUpdate((next) => {
    const positions = next.spells.flatMap((spell, position) => spell.level === level ? [position] : []);
    const [from, to] = [positions[index], positions[index + offset]];
    [next.spells[from], next.spells[to]] = [next.spells[to], next.spells[from]];
    return next;
  });
  const [importing, setImporting] = useState(false);
  const [spellCatalog, setSpellCatalog] = useState<SpellOption[] | string | null>(null);
  const openSpellCatalog = () => { setImporting(true); if (!Array.isArray(spellCatalog)) { setSpellCatalog(null); fivetools().then((api) => api.loadSpells()).then(setSpellCatalog, (error: unknown) => setSpellCatalog(error instanceof Error ? error.message : "Catalogo non disponibile")); } };
  // Niente doppioni: gli incantesimi già nella scheda restano nel catalogo, ma importarli mostra un avviso.
  const inSheet = (name: string) => sheet.spells.some((spell) => spell.name.toLowerCase() === name.toLowerCase());
  const importSpell = (name: string) => {
    if (inSheet(name)) { void OBR.notification.show(`${name} è già nella scheda`, "WARNING"); return; }
    const found = Array.isArray(spellCatalog) ? spellCatalog.find((option) => option.name === name) : undefined;
    if (found) onUpdate((next) => { next.spells.push({ ...found.spell, id: crypto.randomUUID() }); return next; });
    setImporting(false);
  };
  const catalog = Array.isArray(spellCatalog) ? spellCatalog : [];
  const deleteSpell = (id: string) => { onUpdate((next) => { next.spells = next.spells.filter((item) => item.id !== id); return next; }); setEditing(null); };
  const [closed, setClosed] = useState(() => new Set(storage.closedSpellLevels.get()));
  const toggleLevel = (key: string, open: boolean) => {
    if (open !== closed.has(key)) return;
    const next = new Set(closed);
    if (open) next.delete(key); else next.add(key);
    setClosed(next);
    storage.closedSpellLevels.set([...next]);
  };
  // Gli slot stanno nel titolo del livello, sempre visibili: preventDefault evita di aprire o chiudere il riquadro.
  const slotRow = (key: string) => { const slot = sheet.spellcasting.slots[key]; return <div className="slot" onClick={(event) => event.preventDefault()}><span>Slot</span><button disabled={!editable} aria-label={`Usa slot ${key}`} onClick={() => onUpdate((next) => { next.spellcasting.slots[key].used = Math.min(slot.total, next.spellcasting.slots[key].used + 1); return next; })}>−</button><strong>{Math.max(0, slot.total - slot.used)} / {slot.total}</strong><button aria-label={`Recupera slot ${key}`} disabled={!editable || slot.used === 0} onClick={() => { onUpdate((next) => { next.spellcasting.slots[key].used = Math.max(0, next.spellcasting.slots[key].used - 1); return next; }); onNotice("Slot incantesimo", `Slot di livello ${key.replace(/\D/g, "")} recuperato a mano: ${Math.min(slot.total, slot.total - slot.used + 1)}/${slot.total}`); }}>+</button></div>; };
  return <div className="stack"><section className="paper spell-head"><div className={explainValue(base, sheet, "spellSaveDc", "", 0) ? "value-explained" : undefined} title={explainValue(base, sheet, "spellSaveDc", "CD incantesimi", sheet.spellcasting.saveDc, false)}><strong>CD {sheet.spellcasting.saveDc}</strong><small>Salvezza</small></div><div className={explainValue(base, sheet, "spellAttack", "", 0) ? "value-explained" : undefined} title={explainValue(base, sheet, "spellAttack", "Attacco incantesimi", sheet.spellcasting.attackBonus)}><strong>{signed(sheet.spellcasting.attackBonus)}</strong><small>Attacco</small></div>{(maxPrepared !== undefined || sheet.spells.some((spell) => spell.level > 0)) && <div className={maxPrepared !== undefined && counted.prepared > maxPrepared ? "over" : undefined} title="Incantesimi preparati, senza trucchetti, innati e sempre preparati"><strong>{counted.prepared}{maxPrepared !== undefined && ` / ${maxPrepared}`}</strong><small>Preparati{counted.always > 0 && ` (+${counted.always} sempre)`}</small></div>}</section>{editable && !compact && <div className="library-actions"><Button variant="outline" onClick={openSpellCatalog}>Importa da 5e.tools</Button></div>}{levels.map((level) => { const spells = sheet.spells.filter((spell) => spell.level === level); const reordering = reorderingLevel === level; return <details key={level} className="paper spell-level" open={!closed.has(`${sheet.id}:${level}`)} onToggle={(event) => toggleLevel(`${sheet.id}:${level}`, event.currentTarget.open)}><summary><h2>{level === 0 ? "Trucchetti" : `Livello ${level}`}</h2>{slotKeys.has(level) && slotRow(slotKeys.get(level)!)}</summary>{editable && !compact && <div className="library-actions">{!reordering && <Button className="spell-add" onClick={() => setEditing({ spell: null, level })}>+ Aggiungi {level === 0 ? "trucchetto" : "incantesimo"}</Button>}{spells.length > 1 && <Button variant={reordering ? "default" : "outline"} onClick={() => setReorderingLevel(reordering ? null : level)}>{reordering ? "Fine" : "Modifica ordine"}</Button>}</div>}{reordering ? <ol className="order-list">{spells.map((spell, index) => <li key={spell.id}><span>{spell.name}</span><Button variant="outline" aria-label={`Sposta su ${spell.name}`} disabled={index === 0} onClick={() => moveSpell(level, index, -1)}>↑</Button><Button variant="outline" aria-label={`Sposta giù ${spell.name}`} disabled={index === spells.length - 1} onClick={() => moveSpell(level, index, 1)}>↓</Button></li>)}</ol> : spells.length > 0 && <EntryList entries={spells} sheet={sheet} valuesTitle={sourcesNote(base, [["spellAttack", "Attacco incantesimi"], ["damage", "Danni"]])} onRoll={onRoll} onShare={onShare} onEdit={editable ? (entry) => setEditing({ spell: entry as SpellEntry, level }) : undefined} onCast={editable ? cast : undefined} onConcentrate={onConcentrate} onTogglePrepared={editable ? togglePrepared : undefined} attackModifier={attackModifier} damageModifier={damageModifier}/>}</details>; })}
    <CatalogDialog open={importing} loading={spellCatalog === null} title="Importa da 5e.tools" description={spellCatalog === null ? "Caricamento da 5e.tools…" : typeof spellCatalog === "string" ? spellCatalog : `${catalog.length} incantesimi · edizione 2024`} items={catalog.map((option) => ({ id: option.name, label: option.name, detail: `${option.level === 0 ? "Trucchetto" : `Livello ${option.level}`} · ${option.spell.school} · ${option.classes.join(", ")}${option.source ? ` · ${option.source}` : ""}${inSheet(option.name) ? " · già nella scheda" : ""}` }))} selectedId="" onSelect={importSpell} onClose={() => setImporting(false)}/>
    <Dialog open={casting !== null} title={`Lancia ${casting?.spell.name ?? ""}`} description="Scegli lo slot: ai livelli superiori si aggiunge il danno extra." onClose={() => setCasting(null)}>{casting && <div className="cast-choice">{castLevels(casting.spell).map(([level, key]) => { const slot = sheet.spellcasting.slots[key]; const left = Math.max(0, slot.total - slot.used); return <Button key={level} variant={level === casting.spell.level ? "default" : "secondary"} disabled={left === 0} onClick={() => castWith(level)}>Livello {level} ({left}/{slot.total})</Button>; })}<Button variant="outline" onClick={() => castWith(null)}>Senza slot</Button></div>}</Dialog>
    <Dialog open={editable && editing !== null} title={editing?.spell ? "Modifica incantesimo" : `Nuovo ${editing?.level === 0 ? "trucchetto" : `incantesimo di livello ${editing?.level}`}`} onClose={() => setEditing(null)}>{editing && <SpellForm spell={editing.spell} level={editing.level} onSave={saveSpell} onCancel={() => setEditing(null)} onDelete={editing.spell ? () => deleteSpell(editing.spell!.id) : undefined}/>}</Dialog>
  </div>;
}

function Messages({ messages, speakers, speakAs, setSpeakAs, playerName, draft, setDraft, visibility, setVisibility, onSend }: { messages: ChatMessage[]; speakers: CharacterSheet[]; speakAs: string; setSpeakAs: (id: string) => void; playerName: string; draft: string; setDraft: (value: string) => void; visibility: Visibility; setVisibility: (value: Visibility) => void; onSend: () => void }) {
  const [filter, setFilter] = useState<"all" | Visibility>("all");
  const listRef = useRef<HTMLElement>(null);
  const fresh = useFreshMessages(messages);
  // Solo gli ultimi 100 della vista scelta: i più vecchi restano salvati ma non si vedono.
  const shown = (filter === "all" ? messages : messages.filter((message) => message.visibility === filter)).slice(-100);
  const lastId = messages.at(-1)?.id;
  // Resta agganciata al fondo finché l'utente non scorre in su; le card crescono dopo il render (icone), quindi serve il ResizeObserver.
  const stickRef = useRef(true);
  const [atBottom, setAtBottom] = useState(true);
  const toBottom = () => { if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight; };
  const jumpToBottom = () => { stickRef.current = true; setAtBottom(true); toBottom(); };
  useEffect(jumpToBottom, [filter]);
  // Chi invia vede il proprio messaggio anche se stava leggendo più in alto: l'effetto su lastId scorre quando arriva.
  const send = () => { jumpToBottom(); onSend(); };
  // Layout effect: deve scorrere prima dell'evento scroll che il browser lancia quando il messaggio più vecchio esce dalla lista
  // (limite di 100), altrimenti quell'evento la trova lontana dal fondo e la sgancia.
  useLayoutEffect(() => { if (stickRef.current) toBottom(); }, [lastId]);
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => { if (stickRef.current) toBottom(); });
    observer.observe(list);
    for (const child of list.children) observer.observe(child);
    return () => observer.disconnect();
  }, [shown]);
  const onScroll = () => { const list = listRef.current!; stickRef.current = list.scrollHeight - list.scrollTop - list.clientHeight < 40; setAtBottom(stickRef.current); };
  return <div className="messages">
    <nav className="message-filters" aria-label="Filtra messaggi">{([ ["all", "Tutti"], ["everyone", "Pubblici"], ["gm", "GM"], ["self", "Personali"] ] as const).map(([id, label]) => <button key={id} className={filter === id ? "active" : ""} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}</nav>
    <section className="message-list" ref={listRef} onScroll={onScroll} aria-live="polite">{shown.length === 0 && <div className="message-empty">Nessun messaggio in questa vista.</div>}{shown.map((message) => <article key={message.id} className={`message ${message.kind}${fresh.includes(message.id) ? " fresh" : ""}`}><header><strong className="message-author">{message.avatar && <img className="message-avatar" src={message.avatar} alt="" loading="lazy" referrerPolicy="no-referrer"/>}<span>{message.author}{message.playerName && message.playerName !== message.author && <span className="message-player"> ({message.playerName})</span>}</span></strong><small>{messageTime(message.createdAt)} · {message.visibility === "everyone" ? "tutti" : message.visibility === "gm" ? "GM" : "solo io"}</small></header>{message.card ? <RollCardView card={message.card}/> : <>{message.title && <h3>{message.title}</h3>}<p>{message.body}</p>{message.kind === "roll" && <div className="roll-result"><span>{message.dice?.join(" + ")}</span><strong>{message.total}</strong></div>}</>}</article>)}{!atBottom && <button className="message-jump" aria-label="Vai all'ultimo messaggio" title="Vai all'ultimo messaggio" onClick={jumpToBottom}>↓</button>}</section>
    <section className="composer"><textarea aria-label="Nuovo messaggio" value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); if (draft.trim()) send(); } }} placeholder="Scrivi un messaggio… (/roll 1d20+5 per tirare)"/><div><select aria-label="Parla come" value={speakAs} onChange={(event) => setSpeakAs(event.target.value)}><option value="">{playerName}</option>{speakers.map((sheet) => <option key={sheet.id} value={sheet.id}>{sheet.name}</option>)}</select><select aria-label="Destinatari" value={visibility} onChange={(event) => setVisibility(event.target.value as Visibility)}><option value="everyone">Tutti</option><option value="self">Solo io</option><option value="gm">Solo GM</option></select><button className="primary" disabled={!draft.trim()} onClick={send}>Invia</button></div>{visibility === "gm" && <small className="composer-note">Il GM deve avere l'estensione aperta almeno una volta per ricevere messaggi cifrati.</small>}</section>
  </div>;
}

const MODE_LABELS: Record<RollMode, string> = { normal: "", advantage: " (vantaggio)", disadvantage: " (svantaggio)" };

// Card ispirata ai template "D&D 5e by Roll20": ogni numero ha un'etichetta, i dadi sono nel tooltip.
function RollCardView({ card }: { card: RollCard }) {
  const d20 = card.d20;
  return <div className={card.monster ? "r20-card monster" : "r20-card"}>
    <header><div><strong>{card.name}</strong>{card.subtitle && <small>{card.subtitle}</small>}</div><EntryIcon name={card.name}/></header>
    {card.alert && <p className="r20-alert" role="note">⚠ {card.alert}</p>}
    {d20 && <div className="r20-row"><span className="r20-label">{d20.label}{MODE_LABELS[d20.mode]}</span><span className="r20-values">{d20.dice.map((die, index) => <span key={index} title={d20.formula ? describeRoll(d20.formula, [die]) : undefined} className={["r20-roll", die >= d20.critRange && "crit", die === 1 && "fumble", d20.dice.length > 1 && index !== d20.kept && "dropped"].filter(Boolean).join(" ")}>{die + d20.modifier}</span>)}</span></div>}
    {card.rolls.map((row, index) => <div className="r20-row" key={index}><span className="r20-label">{row.label}</span><span className="r20-values"><span title={describeRoll(row.formula, row.dice)} className={`r20-roll${row.critical ? " crit" : ""}`}>{row.total}</span>{row.type && <em>{row.type}</em>}</span></div>)}
    {card.stats?.map((stat) => <div className="r20-row" key={stat.label}><span className="r20-label">{stat.label}</span><span className="r20-values"><strong>{stat.value}</strong>{stat.type && <em>{stat.type}</em>}</span></div>)}
    {card.save && <div className="r20-row"><span className="r20-label">Tiro salvezza</span><span className="r20-values"><strong>CD {card.save.dc}</strong>{card.save.ability && <em>{card.save.ability}</em>}</span>{card.save.effect && <small className="r20-effect">{card.save.effect}</small>}</div>}
    {card.mastery && <div className="r20-row"><span className="r20-label">Maestria</span><span className="r20-values"><strong title={card.mastery.rule}>{card.mastery.name}</strong></span><small className="r20-effect">{card.mastery.effect}</small></div>}
    {card.note && <p className="r20-note">{card.note}</p>}
    {card.description && (d20 || card.rolls.length ? <details className="r20-description"><summary>Descrizione</summary><p>{card.description}</p></details> : <p className="r20-description">{card.description}</p>)}
  </div>;
}

function Bestiary({ effectsOf, monsterRoll, onMonsterRollChange, folders, onMove, onSaveMonster, onSaveFolder, onDeleteFolder, monsters, pending, onPending, selectedId, canManage, canManageTurns, onSelect, onImport, onImported, onDelete, onRoll, onShare, onShareContent, onAddTurn, canRoll = () => true, aclOf, aclCandidates: candidates, onAclChange }: { folders: JournalFolder[]; onMove: (id: string, folderId: string | undefined) => void; onSaveMonster: (monster: MonsterSheet) => void; onSaveFolder: (draft: FolderDraft) => Promise<boolean>; onDeleteFolder: (id: string) => Promise<unknown>; canRoll?: (id: string) => boolean; aclOf: (id: string) => CloudSheet["acl"]; aclCandidates: string[]; onAclChange: (monster: MonsterSheet, acl: CloudSheet["acl"]) => void; monsters: MonsterSheet[]; pending: MonsterSheet[]; onPending: (items: MonsterSheet[]) => void; selectedId: string | null; canManage: boolean; canManageTurns: boolean; onSelect: (id: string | null) => void; onImport: () => void; onImported: (items: MonsterSheet[]) => void; onDelete: (id: string) => void; onRoll: PerformRoll; onShare: (entry: ActionEntry) => void; monsterRoll: MonsterRoll; onMonsterRollChange: (roll: MonsterRoll) => void; onShareContent: (title: string, body: string, target: Visibility) => void; onAddTurn: (monster: MonsterSheet) => void; effectsOf: (monsterId: string) => CharacterEffect[] | undefined }) {
  const removeSelected = () => { const selected = monsters.find((monster) => monster.id === selectedId); if (selected && canManage && window.confirm(`Eliminare ${selected.name}?`)) onDelete(selected.id); };
  const [searching, setSearching] = useState(false);
  const [folderDraft, setFolderDraft] = useState<FolderDraft | null>(null);
  // Mostro nel popup: nuovo, copia o modifica (solo il GM).
  const [monsterDraft, setMonsterDraft] = useState<{ monster: MonsterSheet; title: string } | null>(null);
  // Tratto o azione nel popup.
  const [entryDraft, setEntryDraft] = useState<{ section: MonsterSection; entry: ActionEntry; isNew: boolean } | null>(null);
  const saveEntries = (section: MonsterSection, update: (entries: ActionEntry[]) => ActionEntry[]) => { const current = monsters.find((monster) => monster.id === selectedId); if (current) onSaveMonster({ ...current, [section]: update(current[section] ?? []) }); setEntryDraft(null); };
  const entryDialog = <Dialog open={!!entryDraft} title={entryDraft ? `${entryDraft.isNew ? MONSTER_SECTIONS.find(([key]) => key === entryDraft.section)![2] : "Modifica"}` : ""} onClose={() => setEntryDraft(null)}>{entryDraft && <MonsterEntryForm key={entryDraft.entry.id} entry={entryDraft.entry} section={entryDraft.section} onCancel={() => setEntryDraft(null)}
    onSave={(entry) => saveEntries(entryDraft.section, (entries) => entryDraft.isNew ? [...entries, entry] : entries.map((item) => item.id === entry.id ? entry : item))}
    onDelete={entryDraft.isNew ? undefined : () => { if (window.confirm(`Eliminare ${entryDraft.entry.name}?`)) saveEntries(entryDraft.section, (entries) => entries.filter((item) => item.id !== entryDraft.entry.id)); }}/>}</Dialog>;
  const monsterDialog = <Dialog open={!!monsterDraft} title={monsterDraft?.title ?? ""} onClose={() => setMonsterDraft(null)}>{monsterDraft && <MonsterForm key={monsterDraft.monster.id} monster={monsterDraft.monster} onCancel={() => setMonsterDraft(null)} onSave={(monster) => { onSaveMonster(monster); onSelect(monster.id); setMonsterDraft(null); }}/>}</Dialog>;
  const [sources, setSources] = useState<FiveToolsSource[]>([]); const [sourceId, setSourceId] = useState(""); const [pickerOpen, setPickerOpen] = useState(false); const [loading, setLoading] = useState(false); const [error, setError] = useState("");
  useEffect(() => { if (!canManage) return; fivetools().then((api) => api.listBestiarySources()).then((rows) => { setSources(rows); setSourceId(rows.find((row) => row.id === "XMM")?.id ?? rows[0]?.id ?? ""); }).catch((reason) => setError(reason instanceof Error ? reason.message : "Catalogo non disponibile")); }, [canManage]);
  async function remoteImport() { const source = sources.find((row) => row.id === sourceId); if (!source) return; setLoading(true); setError(""); try { onPending(await (await fivetools()).loadBestiarySource(source)); } catch (reason) { setError(reason instanceof Error ? reason.message : "Importazione fallita"); } finally { setLoading(false); } }
  async function importSelected(selected: MonsterSheet[]) {
    if (!canManage || !selected.length) return;
    const next = mergeMonsters(monsters, selected);
    onImported(next); onPending([]); onSelect(next.find((item) => item.name === selected[0].name && item.source === selected[0].source)?.id ?? null);
    if (OBR.isAvailable) {
      try { const count = await uploadMonsterTokens(selected); await OBR.notification.show(`${count} token caricati`, "SUCCESS"); }
      catch (reason) { if (OBR.isAvailable) await OBR.notification.show(reason instanceof Error ? reason.message : "Schede importate, caricamento token fallito", "ERROR"); }
    }
  }
  const selected = monsters.find((monster) => monster.id === selectedId);
  // Ricerca come per i manuali: il risultato scelto apre il mostro.
  const grid = <>{monsters.length > 0 && <div className="library-actions"><Button variant="outline" className="picker-button" onClick={() => setSearching(true)}><span>Cerca nel bestiario</span><span>⌕</span></Button>{canManage && <Button variant="outline" onClick={() => setFolderDraft({ id: null, name: "", parentId: "" })}>Nuova cartella</Button>}</div>}
    <CatalogDialog open={searching} title="Cerca nel bestiario" description="Cerca per nome, tipo, GS o manuale" items={monsters.map((monster) => ({ id: monster.id, label: monster.name, detail: `${monster.creatureType} · GS ${monster.challengeRating} · ${monster.source}` }))} selectedId={selectedId ?? ""} onSelect={(id) => { setSearching(false); onSelect(id); }} onClose={() => setSearching(false)}/>
    {canManage && monsters.length > 0 && <p className="library-hint">Trascina mostri e cartelle per spostarli; rilasciali qui sotto per portarli fuori da ogni cartella.</p>}
    <FolderTree folders={folders} items={monsters} canOrganize={canManage} onMove={onMove} onEditFolder={(folder) => setFolderDraft({ id: folder.id, name: folder.name, parentId: folder.parentId ?? "" })}
      renderItem={(monster) => <><button className="journal-open" onClick={() => onSelect(monster.id)}>{monster.name}</button>{canManage && <SharedTag acl={aclOf(monster.id)}/>}<small>{monster.creatureType} · GS {monster.challengeRating} · CA {monster.ac} · PF {monster.hp.average}</small></>}
      empty={<Empty/>}/>
    <FolderDialog draft={folderDraft} folders={folders} onChange={setFolderDraft} onSave={(draft) => { setFolderDraft(null); void onSaveFolder(draft).then((saved) => { if (!saved) setFolderDraft((current) => current ?? draft); }); }} onDelete={(id) => void onDeleteFolder(id).then(() => setFolderDraft(null))} onClose={() => setFolderDraft(null)}/></>;
  // Giocatore: solo i mostri che il GM gli ha condiviso.
  if (!selected && !canManage) return <div className="stack">{monsters.length === 0 ? <p className="assign-empty">Il GM non ti ha ancora condiviso nessun mostro.</p> : grid}</div>;
  if (selected) return <div className="stack"><div className="library-actions"><Button variant="ghost" onClick={() => onSelect(null)}>← Bestiario</Button><Button variant="outline" onClick={() => onShareContent(selected.name, `${selected.creatureType} · GS ${selected.challengeRating} · CA ${selected.ac} · PF ${selected.hp.average} · ${selected.speed}`, monsterRoll.visibility)}><ChatIcon/> Mostra in chat</Button>{canManage && <Button variant="outline" onClick={() => setMonsterDraft({ monster: selected, title: "Modifica mostro" })}><EditIcon/> Modifica</Button>}{canManage && <Button variant="outline" onClick={() => setMonsterDraft({ monster: { ...structuredClone(selected), id: crypto.randomUUID(), name: `${selected.name} (copia)` }, title: "Duplica mostro" })}>Duplica</Button>}{canManage && <Button variant="destructive" onClick={removeSelected}>Elimina mostro</Button>}</div>{canManage && <Card className="action-form"><FolderPick label="Cartella" value={selected.folderId ?? ""} targets={folderTargets(folders)} onChange={(folderId) => onMove(selected.id, folderId || undefined)}/><div className="acl-row"><AclPicker title="Può vedere" names={aclOf(selected.id).view} candidates={candidates} onChange={(view) => onAclChange(selected, { ...aclOf(selected.id), view })}/><AclPicker title="Può modificare" names={aclOf(selected.id).edit} candidates={candidates} onChange={(edit) => onAclChange(selected, { ...aclOf(selected.id), edit })}/></div></Card>}{canManage && selected.importWarnings.length > 0 && <Alert><strong>Note d’importazione</strong><ul>{selected.importWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul></Alert>}<MonsterStatblock monster={selected} effects={effectsOf(selected.id)} roll={monsterRoll} onRollChange={onMonsterRollChange} readOnly={!canRoll(selected.id)} onUpdate={canManage ? onSaveMonster : undefined} onEditEntry={canManage ? (section, entry) => setEntryDraft({ section, entry: entry ?? { id: crypto.randomUUID(), name: "", description: "" }, isNew: !entry }) : undefined} onRoll={onRoll} onShare={onShare}><button className="primary" disabled={!canManageTurns} onClick={() => onAddTurn(selected)}>Collega al token e aggiungi ai turni</button></MonsterStatblock>{monsterDialog}{entryDialog}</div>;
  return <div className="stack"><Card className="remote-import"><h2>Catalogo 5e.tools</h2><p>Scegli un manuale, poi seleziona i mostri da importare come schede e token.</p><Button variant="outline" className="picker-button" onClick={() => setPickerOpen(true)}><span>{sources.find((source) => source.id === sourceId)?.label ?? "Scegli una sorgente"}</span><span>⌕</span></Button><Button onClick={remoteImport} disabled={loading || !sourceId}>{loading && <Spinner/>}{loading ? "Caricamento…" : "Scegli mostri"}</Button>{error && <Alert tone="danger">{error}</Alert>}</Card><CatalogDialog open={pickerOpen} title="Scegli un manuale" description="Cerca per nome (in inglese) o sigla" items={sources.map((source) => ({ id: source.id, label: source.id, detail: source.label }))} selectedId={sourceId} onSelect={(id) => { setSourceId(id); setPickerOpen(false); }} onClose={() => setPickerOpen(false)}/>{pending.length > 0 && <MonsterImportDialog key={pending[0].id} monsters={pending} onImport={(items) => void importSelected(items)} onClose={() => onPending([])}/>}<section className="library-actions"><Button onClick={() => setMonsterDraft({ monster: blankMonster(), title: "Nuovo mostro" })}>Nuovo mostro</Button><Button variant="outline" onClick={onImport}>Importa file 5e.tools</Button><Button variant="outline" onClick={() => { const link = document.createElement("a"); link.href = "/monster-template.json"; link.download = "monster-template.json"; link.click(); }}>Scarica template mostro</Button></section>{grid}{monsterDialog}</div>;
}

// Etichetta (come quelle degli oggetti nello zaino) per i mostri condivisi: chi li modifica, oppure chi li vede.
function SharedTag({ acl }: { acl: CloudSheet["acl"] }) {
  if (!acl.view.length && !acl.edit.length) return null;
  const names = (list: string[]) => list.map((name) => name === EVERYONE ? "Tutti" : name).join(", ");
  const title = [acl.view.length > 0 && `Può vedere: ${names(acl.view)}`, acl.edit.length > 0 && `Può modificare: ${names(acl.edit)}`].filter(Boolean).join("\n");
  return <small className="inventory-mods" title={title}><span>{acl.edit.length ? "Modificabile" : "Visibile"}</span></small>;
}

function MonsterImportDialog({ monsters, onImport, onClose }: { monsters: MonsterSheet[]; onImport: (items: MonsterSheet[]) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const visible = monsters.filter((monster) => `${monster.name} ${monster.source} ${monster.creatureType}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
  const selectedSet = new Set(selected);
  const visibleIds = visible.map((monster) => monster.id);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedSet.has(id));
  return <Dialog open title="Importa mostri e token" description={`${monsters.length} mostri disponibili · ${selected.length} selezionati`} onClose={onClose}>
    <div className="catalog-search"><Input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cerca un mostro…" aria-label="Cerca mostri"/></div>
    <div className="monster-import-actions"><Button variant="outline" disabled={!visible.length} onClick={() => setSelected(allVisibleSelected ? selected.filter((id) => !visibleIds.includes(id)) : [...new Set([...selected, ...visibleIds])])}>{allVisibleSelected ? "Deseleziona risultati" : "Seleziona risultati"}</Button><Button variant="ghost" disabled={!selected.length} onClick={() => setSelected([])}>Azzera</Button></div>
    <div className="catalog-list monster-import-list">{visible.map((monster) => <label className="monster-import-row" key={monster.id}><input type="checkbox" checked={selectedSet.has(monster.id)} onChange={(event) => setSelected(event.target.checked ? [...selected, monster.id] : selected.filter((id) => id !== monster.id))}/><span><strong>{monster.name}</strong><small>{monster.source} · {monster.creatureType} · GS {monster.challengeRating}</small></span></label>)}{visible.length === 0 && <div className="catalog-empty">Nessun risultato</div>}</div>
    <div className="monster-import-actions"><Button variant="secondary" onClick={onClose}>Annulla</Button><Button disabled={!selected.length} onClick={() => onImport(monsters.filter((monster) => selectedSet.has(monster.id)))}>Importa {selected.length} {selected.length === 1 ? "mostro" : "mostri"}</Button></div>
  </Dialog>;
}


function Permissions({ value, onChange }: { value: PermissionSettings; onChange: (value: PermissionSettings) => Promise<void> }) {
  const options: Array<{ key: keyof PermissionSettings; title: string; description: string }> = [
    { key: "playersEditInventory", title: "Modificare inventario comune", description: "Aggiungere, spostare, modificare ed eliminare oggetti e monete." },
    { key: "playersManageTurns", title: "Gestire ordine dei turni", description: "Cambiare iniziativa, avanzare e rimuovere partecipanti." },
  ];
  return <div className="stack"><Card><h2>Autorizzazioni stanza</h2><p>Queste impostazioni sono condivise tramite i metadata Owlbear e possono essere cambiate solo dal GM.</p></Card><Card>{options.map((option) => <label className="permission-row" key={option.key}><span><strong>{option.title}</strong><small>{option.description}</small></span><input type="checkbox" checked={value[option.key]} onChange={(event) => void onChange({ ...value, [option.key]: event.target.checked })}/></label>)}</Card></div>;
}

// Statblock in sola lettura, usato dal Bestiario e dagli NPC della Libreria. children va tra i valori e le azioni.
type RollAs = { author: string; visibility: Visibility; avatar?: string };
type MonsterRoll = { mode: RollMode; visibility: Visibility };
type ShareAs = (entry: ActionEntry, card?: RollCard, as?: RollAs) => void;
type InitiativeHandler = (title: string, formula: string, mode: RollMode[]) => void;
type PerformRoll = (title: string, formula: string, attack?: AttackRoll, mode?: RollMode | RollMode[], as?: RollAs) => void;

// I tiri dei mostri vanno sempre e solo al GM (e a chi tira), a nome del mostro.
// actionsOnly: finestra "Azioni" del menu del token, senza intestazione, valori e tratti.
// readOnly: giocatore che può solo vedere il mostro, niente tiri.
// onEditEntry: il GM aggiunge o modifica tratti e azioni (null = nuova voce).
function MonsterStatblock({ monster, effects, section, readOnly, onEditEntry, onUpdate, onRoll: performRoll, onShare: shareAs, roll, onRollChange, children }: { roll: MonsterRoll; onRollChange: (roll: MonsterRoll) => void; effects?: CharacterEffect[]; section?: TokenSheetSection; readOnly?: boolean; onEditEntry?: (section: MonsterSection, entry: ActionEntry | null) => void; onUpdate?: (monster: MonsterSheet) => void; monster: MonsterSheet; onRoll: PerformRoll; onShare: ShareAs; children?: ReactNode }) {
  const as = { author: monster.name, visibility: roll.visibility, avatar: monster.image };
  const onRoll = (title: string, formula: string, attack?: AttackRoll, mode?: RollMode | RollMode[]) => { if (!readOnly) performRoll(title, formula, attack, [roll.mode, ...[mode ?? []].flat()], as); };
  const onShare = (entry: ActionEntry, card?: RollCard) => shareAs(entry, card, as);
  const cast = monster.spellcasting;
  // Scheda PG ricavata dal mostro, con gli effetti del token da cui è aperto: i tiri e i valori li comprendono come per i PG.
  const caster = { ...monsterCasterSheet(monster, cast), effects };
  const view = effectiveSheet(caster);
  // Bonus di prova e TS: quello dello statblock, altrimenti il modificatore della caratteristica (come su 5e.tools).
  const ability = (key: string) => view.abilities[MONSTER_ABILITIES.find(([short]) => short === key)?.[1] ?? "strength"];
  const mod = (key: string) => ability(key)?.mod ?? 0;
  const skillBonus = (key: string) => view.skills[key.replace(/ /g, "_")]?.bonus ?? 0;
  const ac = monster.ac + effectsTotal(effects, "ac");
  const skill = (key: string) => <button key={key} className={`statblock-roll${monster.skills[key] != null ? " proficient" : ""}`} onClick={() => { const check = conditionRoll(effects, `check:${SKILL_ABILITIES[key.replace(/ /g, "_")]}:${key.replace(/ /g, "_")}`, monsterSkillLabel(key), `1d20${signed(skillBonus(key))}`); onRoll(check.title, check.formula, undefined, check.mode); }}>{monsterSkillLabel(key)} {signed(skillBonus(key))}</button>;
  const trained = MONSTER_SKILLS.filter((key) => monster.skills[key] != null);
  // Riquadri chiusi (tratti, azioni, …): valgono per tutti i mostri e restano chiusi tra una sessione e l'altra.
  const [closed, setClosed] = useState(() => new Set(storage.closedMonsterSections.get()));
  const box = (key: string) => ({ open: !closed.has(key), onToggle: (event: SyntheticEvent<HTMLDetailsElement>) => {
    const open = event.currentTarget.open;
    if (open !== closed.has(key)) return;
    const next = new Set(closed);
    if (open) next.delete(key); else next.add(key);
    setClosed(next);
    storage.closedMonsterSections.set([...next]);
  } });
  const controls = !readOnly && <div className="roll-controls">
      <select aria-label="Modo tiri del mostro" value={roll.mode} onChange={(event) => onRollChange({ ...roll, mode: event.target.value as RollMode })}><option value="normal">Normale</option><option value="advantage">Vantaggio</option><option value="disadvantage">Svantaggio</option></select>
      <select aria-label="Visibilità tiri del mostro" value={roll.visibility} onChange={(event) => onRollChange({ ...roll, visibility: event.target.value as Visibility })}><option value="gm">Solo GM</option><option value="self">Solo io</option><option value="everyone">Tutti</option></select>
    </div>;
  const abilities = <div className="statblock-abilities">{MONSTER_ABILITIES.map(([key, long]) => <div key={key}><small>{ABILITY_SHORT[long]}</small><strong>{ability(key)?.score ?? 10}</strong>
      <button className="statblock-roll" aria-label={`Prova di ${ABILITY_LABELS[long]}`} title={`Prova di ${ABILITY_LABELS[long]}`} onClick={() => { const check = conditionRoll(effects, `check:${long}`, ABILITY_LABELS[long], `1d20${signed(mod(key))}`); onRoll(check.title, check.formula, undefined, check.mode); }}>{signed(mod(key))}</button>
      <button className={`statblock-roll${monster.saves[key] != null ? " proficient" : ""}`} aria-label={`TS ${ABILITY_LABELS[long]}`} title={`Tiro salvezza su ${ABILITY_LABELS[long]}`} onClick={() => { const save = conditionRoll(effects, `save:${long}`, `TS ${ABILITY_LABELS[long]}`, `1d20${signed(ability(key)?.save ?? 0)}`); onRoll(save.title, save.formula, undefined, save.mode); }}>TS {signed(ability(key)?.save ?? 0)}</button></div>)}</div>;
  const spells = cast && <Spells compact={!!section} sheet={view} base={caster} attackModifier={modifierTotal(caster, "spellAttack")} damageModifier={modifierTotal(caster, "damage")} editable={!!onUpdate} onNotice={() => undefined} onRoll={onRoll} onShare={onShare}
      onUpdate={(update) => { const next = update(structuredClone(caster)); onUpdate?.({ ...monster, spellcasting: { ...cast, slots: next.spellcasting.slots }, spells: next.spells }); }}/>;
  const wrapper = readOnly ? "stack monster-readonly" : "stack";
  // Finestre del menu del token: prove, TS e abilità come le schede PG, dalla scheda PG ricavata dal mostro.
  if (section === "abilities" || section === "skills") return <div className={wrapper}>{controls}<MainSheet only={section} sheet={view} base={caster} onRoll={onRoll} onRollValue={async () => null} onUpdate={() => undefined} editable={false}/></div>;
  // Dettagli veloci per il GM: quello che serve al tavolo senza aprire lo statblock.
  if (section === "details") return <dl className="quick-details">{[["CA", String(ac)], ["PF", `${monster.hp.average}${monster.hp.formula ? ` (${monster.hp.formula})` : ""}`], ["Velocità", view.combat.speed], ["GS", `${monster.challengeRating} (BC ${signed(monsterProficiency(monster))})`],
    ["Sensi", [monster.senses, `Percezione passiva ${view.combat.passivePerception}`].filter(Boolean).join(", ")], ...MONSTER_DETAILS.filter(([key]) => key !== "senses").map(([key, label]) => [label, monster[key]])]
    .filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
  if (section === "spells") return <div className={wrapper}>{controls}{spells}</div>;
  return <div className={wrapper}>{controls}{!section && <section className="statblock">
    <header className="statblock-head">{monster.image && <img src={monster.image} alt=""/>}<div><h1>{monster.name}</h1><p>{[`${monster.size} ${monster.creatureType}`.trim(), monster.alignment].filter(Boolean).join(", ")}</p><small>{monster.source} · {getRuleset(monster.ruleset.id).label}</small></div></header>
    <p className="statblock-line"><span><b>CA</b> {ac}</span><span><b>PF</b> {monster.hp.average}{monster.hp.formula && ` (${monster.hp.formula})`}</span><span><b>Velocità</b> {view.combat.speed}</span><span><b>GS</b> {monster.challengeRating} (PE {monsterXp(monster).toLocaleString("it-IT")}; BC {signed(monsterProficiency(monster))})</span><span><b>Percezione passiva</b> {view.combat.passivePerception}</span></p>
    {abilities}
    {trained.length > 0 && <p className="statblock-line"><b>Abilità</b> {trained.map(skill)}</p>}
    <details className="statblock-more"><summary>{trained.length ? "Altre abilità" : "Abilità"}</summary><p className="statblock-line">{MONSTER_SKILLS.filter((key) => monster.skills[key] == null).map(skill)}</p></details>
    {MONSTER_DETAILS.some(([key]) => monster[key]) && <p className="statblock-details">{MONSTER_DETAILS.map(([key, label]) => monster[key] && <span key={key}><b>{label}</b> {monster[key]}</span>)}</p>}
  </section>}
    {children}{MONSTER_SECTIONS.filter(([key]) => !section || key !== "traits").map(([key, title, add]) => [key, title, add, monster[key] ?? [], monsterSectionNote(monster, key)] as const).map(([key, title, add, entries, note]) => (key === "reactions" ? monsterReactionUses(monster) > 0 : key === "bonusActions" ? monsterHasBonusActions(monster) : key === "legendaryActions" ? monsterLegendaryUses(monster) > 0 : key === "actions" || entries.length > 0 || onEditEntry) && <details key={key} className="paper statblock-section" {...box(key)}><summary><h2>{title}</h2>{onEditEntry && <Button variant="outline" aria-label={add} title={add} onClick={(event) => { event.preventDefault(); onEditEntry(key, null); }}>+</Button>}</summary>{note && <p className="form-note">{note}</p>}{(key === "actions" || entries.length > 0) && <EntryList entries={entries} sheet={view} attackModifier={modifierTotal(caster, "attack")} damageModifier={modifierTotal(caster, "damage")} onRoll={onRoll} onShare={onShare} onEdit={onEditEntry ? (entry) => onEditEntry(key, entry) : undefined}/>}</details>)}
    {cast && !section && <details className="paper statblock-section" {...box("spells")}><summary><h2>Incantesimi</h2></summary>{spells}</details>}</div>;
}

function Empty({ onImport }: { onImport?: () => void }) { return <section className="empty"><img src="/icon.svg" alt=""/><h2>Niente da mostrare</h2><p>{onImport ? "Importa una scheda JSON per iniziare." : "Qui non ci sono ancora contenuti."}</p>{onImport && <button className="primary" onClick={onImport}>Importa JSON</button>}</section>; }
