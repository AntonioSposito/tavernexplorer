export type RollMode = "normal" | "advantage" | "disadvantage";
export type Visibility = "everyone" | "self" | "gm";
export type AppTab = "sheet" | "turns" | "messages" | "notes" | "library" | "compendium" | "shared" | "settings";
export type SheetTab = "main" | "actions" | "spells" | "inventory" | "traits" | "bio" | "options";
export interface PermissionSettings { playersEditInventory: boolean; playersImportContent: boolean; playersManageTurns: boolean }

export interface AbilityStat {
  score: number;
  mod: number;
  save: number;
  saveProficient: boolean;
}

export interface SkillStat {
  ability: string;
  bonus: number;
  proficient: boolean;
}

// Caratteristica usata da attacco o danno: "spell" = caratteristica da incantatore, "none" = nessuna.
export type ActionAbility = "strength" | "dexterity" | "constitution" | "intelligence" | "wisdom" | "charisma" | "spell" | "none";
// Weapon Mastery (regole 2024): proprietà dell'arma usata dall'azione.
export type WeaponMastery = "cleave" | "graze" | "nick" | "push" | "sap" | "slow" | "topple" | "vex";

export interface ActionDamage {
  dice: string;
  ability: ActionAbility;
  bonus: number;
  type: string;
  critDice: string;
}

export type AttackType = "melee" | "ranged" | "both";

export interface ActionEntry {
  id: string;
  name: string;
  attackBonus?: number;
  damage?: string;
  damageType?: string;
  saveDc?: number;
  description?: string;
  source?: string;
  // Campi del form attacchi (come Roll20): se presenti, attacco, danno e CD si calcolano dalla scheda
  // e prevalgono sui valori fissi sopra, che restano per le azioni importate.
  attack?: { ability: ActionAbility; bonus: number; proficient: boolean };
  // Tipo scelto a mano; se manca si ricava (attackReach).
  attackType?: AttackType;
  range?: string;
  magicBonus?: number;
  critRange?: number;
  damages?: ActionDamage[];
  save?: { ability: Exclude<ActionAbility, "spell" | "none">; dc: "spell" | number; effect: string };
  // Risorsa (sheet.counters) che l'azione consuma, una per uso: es. Frecce per l'arco lungo.
  resourceId?: string;
  // Tipo d'arma (chiave di MASTERY_WEAPONS): dà la maestria dell'arma, solo se il personaggio la conosce (Weapon Mastery).
  weapon?: string;
}

export interface SpellEntry extends ActionEntry {
  level: number;
  prepared: boolean;
  // Incantesimo di dominio, giuramento, talento…: sempre preparato (prepared è true) e fuori dal conteggio.
  alwaysPrepared?: true;
  ritual: boolean;
  concentration: boolean;
  school?: string;
  // Campi del form incantesimi (come Roll20). Attacco, danni e TS stanno nei campi di ActionEntry.
  castingTime?: string;
  target?: string;
  components?: { verbal: boolean; somatic: boolean; material: boolean; materials?: string };
  duration?: string;
  // Caratteristica da incantatore: "spell" = quella della scheda (NONE in Roll20).
  castingAbility?: ActionAbility;
  innate?: string;
  output?: "attack" | "spellcard";
  spellAttack?: "melee" | "ranged";
  healing?: string;
  addAbilityMod?: boolean;
  // Danno extra per ogni livello di slot sopra quello dell'incantesimo: count + die + bonus.
  higherLevel?: { count: number; die: string; bonus: number };
  includeDescription?: boolean;
  higherLevelText?: string;
  spellClass?: string;
  spellType?: string;
}

export interface InventoryEntry {
  id: string;
  name: string;
  count: number | null;
  equipped: boolean;
  description?: string;
  // Campi del form oggetto di Roll20, come testo: non sono applicati alla scheda.
  weight?: number | null;
  properties?: string;
  modifiersText?: string;
  modifiers?: StatModifier[];
}

export type ModifierCondition = "armor" | "noArmor" | "noHeavyArmor" | "noArmorNoShield";

export interface StatModifier {
  id: string;
  target: string;
  amount: number;
  // Si sommano ad amount: modificatore della caratteristica e bonus di competenza della scheda.
  ability?: string;
  proficient?: boolean;
  // "rage": si somma il bonus ai danni dell'Ira, che cresce col livello da barbaro.
  // "level": amount × livello del personaggio (Tough: 2 PF per livello).
  scale?: "rage" | "level";
  // Vale solo con questo equipaggiamento (Difesa senza armatura, Movimento veloce, stile Defense…).
  when?: ModifierCondition;
  // Valore minimo dopo caratteristica e competenza (Aura of Protection: mod. Carisma, minimo +1).
  min?: number;
  // Solo "ability:": il punteggio non supera max per questo bonus (ASI 20, Primal Champion 25, Doni epici 30).
  max?: number;
}

// Effetto unico per buff, debuff e condizioni: sulla scheda dei PG, sulla voce dei turni per mostri e NPC (un token ciascuno).
export interface CharacterEffect {
  id: string;
  name: string;
  active: boolean;
  modifiers: StatModifier[];
  // Scende di 1 a ogni turno della creatura nel turn order; vuoto = senza scadenza.
  remainingRounds?: number;
  // Regola della condizione o testo libero, mostrato in chat.
  description?: string;
  // Round in cui la durata è già scesa: tornare indietro e avanti non la riduce due volte.
  lastTickRound?: number;
  // Salvato dal popup: i modificatori sono quelli scritti, anche se vuoti. Senza, una condizione usa i suoi predefiniti.
  edited?: true;
}

// "shortOne": 1 uso al riposo breve, tutti al lungo (Ira, Incanalare divinità, Forma selvatica…).
export type CounterRecovery = "none" | "short" | "shortOne" | "long";
export interface ResourceCounter {
  id: string;
  name: string;
  current: number;
  max: number;
  recovery: CounterRecovery;
  // Creata da "Crea risorsa": con itemId la quantità dell'oggetto dello zaino è il valore attuale.
  itemId?: string;
  traitId?: string;
}

export interface TraitEntry {
  id: string;
  name: string;
  // Testo mostrato sotto il nome, es. "Aasimar • Racial" (unico campo nei tratti salvati prima del form).
  source?: string;
  // Campi del form tratti di Roll20: SOURCE (uno dei sei valori) e SOURCE TYPE (testo libero).
  sourceKind?: TraitSource;
  sourceType?: string;
  description: string;
  // Sempre attivi (un tratto non si equipaggia), come gli effetti.
  modifiers?: StatModifier[];
  // Creato dal level up: id del privilegio d'origine ("Fighter:4:feat"), così lo stesso livello lo aggiorna invece di duplicarlo.
  featureId?: string;
  // Salvato dal popup: il level up non lo sovrascrive più.
  edited?: true;
}

export type TraitSource = "Racial" | "Class" | "Feat" | "Background" | "Item" | "Other";

export interface CharacterSheet {
  schemaVersion: 1;
  id: string;
  sourceId?: string;
  name: string;
  avatar?: string;
  ruleset: { id: string; version: string };
  identity: {
    race: string;
    className: string;
    subclass: string;
    classDisplay: string;
    level: number;
    background: string;
    alignment: string;
    experience: string;
  };
  combat: {
    // Manuale: ac è la CA scritta. Automatica: armatura equipaggiata + DES, oppure acBase + DES senza armatura.
    // Non scelto (schede importate): come manuale, ma con un'armatura equipaggiata vale come automatica.
    ac: number;
    acMode?: "manual" | "auto";
    acBase?: number;
    hp: { current: number; max: number; temp: number };
    speed: string;
    initiative: number;
    proficiencyBonus: number;
    passivePerception: number;
    inspiration: boolean;
    hitDice: { current: number; max: number; die: string };
    // "Track hit dice per class": un gruppo per tipo di dado; hitDice resta il totale.
    hitDicePools?: Array<{ die: string; current: number; max: number }>;
    deathSaves: { successes: number; failures: number };
  };
  abilities: Record<string, AbilityStat>;
  skills: Record<string, SkillStat>;
  spellcasting: {
    ability: string;
    saveDc: number;
    attackBonus: number;
    slotRecovery?: "short" | "long";
    slots: Record<string, { total: number; used: number }>;
  };
  actions: ActionEntry[];
  spells: SpellEntry[];
  inventory: InventoryEntry[];
  effects?: CharacterEffect[];
  counters?: ResourceCounter[];
  traits: TraitEntry[];
  // Assenti nelle schede importate prima di questo campo.
  proficiencies?: ProficiencyEntry[];
  tools?: ToolEntry[];
  defenses?: DefenseEntry[];
  // Cose da sistemare a mano dopo i level up, mostrate nei Tratti finché non si chiude l'avviso.
  levelUpNotes?: Array<{ title: string; lines: string[] }>;
  classes?: CharacterClass[];
  // Opzioni della tab Modifica, come la pagina impostazioni di Roll20. Partono da zero: i valori importati non le includono.
  options?: SheetOptions;
  // Modificatori degli oggetti equipaggiati al momento dell'import: Roll20 li ha già sommati ai valori esportati.
  importedItemModifiers?: StatModifier[];
  currency: Record<string, number>;
  biography: string;
  importWarnings: string[];
}

// Resistenze, immunità, sensi e velocità speciali del PG. meters solo per sensi e velocità.
export type DefenseType = "RESISTANCE" | "IMMUNITY" | "VULNERABILITY" | "CONDITION" | "SENSE" | "SPEED";
export interface DefenseEntry {
  id: string;
  name: string;
  type: DefenseType;
  meters?: number;
  // Creata da un tratto: sparisce col tratto. Quelle scritte a mano non ce l'hanno.
  traitId?: string;
}

export interface ProficiencyEntry {
  id: string;
  name: string;
  type: "LANGUAGE" | "WEAPON" | "ARMOR" | "OTHER";
}

// Come il form strumenti di Roll20: bonus = caratteristica + competenza + mod.
export interface ToolEntry {
  id: string;
  name: string;
  // Chiave di caratteristica ("dexterity") o "" se si sceglie al tiro (QUERY ATTRIBUTE).
  ability: string;
  proficiency: ToolProficiency;
  mods: number;
}

export type ToolProficiency = "proficient" | "expertise" | "jack";

export type ClassCaster = "full" | "half" | "third" | "pact" | "none";
// Una classe del personaggio (fino a 4 come Roll20). custom = "Use custom class" di Roll20.
export interface CharacterClass {
  name: string;
  level: number;
  subclass?: string;
  custom?: { hitDie: number; spellAbility?: string; caster: ClassCaster; saves: string[] };
}

export interface SheetOptions {
  // Bonus fissi per bersaglio di modificatore ("save:wisdom", "skill:stealth", "initiative"…), più
  // "saveAll" (Global saving throw modifier) e "deathSave" (Death save modifier).
  bonuses?: Record<string, number>;
  // Abilità con Maestria (Roll20: Expertise): competenza doppia se si è competenti.
  expertise?: string[];
  jackOfAllTrades?: boolean;
  // Prove con competenza (abilità e strumenti): il d20 vale almeno 10.
  reliableTalent?: boolean;
  initiativeMode?: RollMode;
  // Iniziativa nei turni + Destrezza/100, per gli spareggi.
  dexTiebreaker?: boolean;
  // "level" = 2 + (livello − 1) / 4 come Roll20 "By Level"; un numero = valore personalizzato.
  // Assente: per livello se coincide con il bonus importato, altrimenti il bonus importato.
  proficiency?: "level" | number;
  critRange?: number;
  // Privilegio Weapon Mastery: tipi d'arma (chiavi di MASTERY_WEAPONS) di cui si usa la maestria.
  weaponMasteries?: string[];
  carryMultiplier?: number;
  encumbrance?: "simple" | "variant" | "off";
  ignoreUnequippedWeight?: boolean;
  // Roll20 "Auto level calculations": cambiare le classi aggiorna livello, dadi vita, slot, TS e caratteristica da incantatore.
  autoLevel?: boolean;
  arcaneFighter?: boolean;
  arcaneRogue?: boolean;
  // Magic caster level forzato (0/assente = calcolato dalle classi).
  casterLevel?: number;
  // Spell slot modifiers, livelli 1–9.
  slotBonus?: number[];
  // Si somma al massimo degli incantesimi preparati calcolato dalle classi.
  preparedBonus?: number;
  trackHitDicePerClass?: boolean;
  // Un 1 naturale su un d20 si ritira una volta.
  halflingLuck?: boolean;
}

export interface TurnEntry {
  id: string;
  name: string;
  initiative: number;
  tokenId?: string;
  characterId?: string;
  // Token nascosto sulla mappa: i giocatori non vedono la voce. La tiene aggiornata il GM (fillTurnStats).
  hidden?: boolean;
  initiativeBonus?: number;
  conditions?: TurnCondition[];
  // Solo mostri e NPC: PF attuali e CA del token (i PG li prendono dalla scheda).
  hp?: { current: number; max: number };
  ac?: number;
  auras?: TokenAura[];
  // Ultimo round in cui è iniziato il suo turno: tornare indietro e avanti non rigenera i PF due volte.
  lastTurnRound?: number;
}

// Aura circolare intorno al token: raggio in ft dal bordo del token (Emanation 2024), colore esadecimale.
// active assente: accesa (auree salvate prima della spunta).
export interface TokenAura { id: string; name: string; radius: number; color: string; active?: boolean }

// Effetto del singolo token. Le condizioni salvate prima hanno solo nome e durata: valgono attive e senza modificatori.
export type TurnCondition = Pick<CharacterEffect, "id" | "name" | "remainingRounds" | "lastTickRound"> & Partial<CharacterEffect>;

export interface TurnState {
  round: number;
  activeIndex: number;
  entries: TurnEntry[];
  // Barre della vita e CA sui token nascoste (es. fuori dal combattimento).
  hideTokenStats?: boolean;
}

export interface ChatMessage {
  id: string;
  kind: "text" | "roll" | "share" | "system";
  author: string;
  authorId?: string;
  // Nome Owlbear di chi ha inviato: author può essere il personaggio controllato.
  playerName?: string;
  characterId?: string;
  title?: string;
  body: string;
  formula?: string;
  total?: number;
  dice?: number[];
  // Card in stile template Roll20; i messaggi senza card (vecchi o di testo) usano title/body.
  card?: RollCard;
  // Immagine di chi parla (PG o mostro), mostrata accanto al nome.
  avatar?: string;
  visibility: Visibility;
  createdAt: number;
}

export interface RollCard {
  name: string;
  subtitle?: string;
  // d20 naturali (due con vantaggio/svantaggio); il totale mostrato è dado + modifier.
  // formula: quella tirata, con etichette (assente nelle card salvate prima delle etichette).
  d20?: { label: string; formula?: string; dice: number[]; modifier: number; kept: number; mode: RollMode; critRange: number };
  rolls: Array<{ label: string; formula: string; total: number; dice: number[]; type?: string; critical?: boolean }>;
  // Valori senza tiro (card di "Mostra in chat"), es. Colpire +5, Danno 1d8+3.
  stats?: Array<{ label: string; value: string; type?: string }>;
  save?: { ability?: string; dc: number; effect?: string };
  note?: string;
  // Avviso evidenziato per il tavolo, es. incantesimo lanciato senza slot o slot recuperato a mano.
  alert?: string;
  description?: string;
  // Weapon Mastery dell'arma: nome, regola (tooltip) ed effetto calcolato per questo attacco.
  mastery?: { name: string; rule: string; effect: string };
  // Tiro o voce di un mostro: intestazione blu invece che rossa.
  monster?: boolean;
}

export interface Roll20Export {
  _meta?: { sheet?: string; version?: string };
  character?: Record<string, unknown>;
  normalized?: Record<string, unknown>;
  raw?: Record<string, unknown>;
}

// CD = 8 + competenza + modificatore + dcModifier; attacco = competenza + modificatore + attackModifier (come Roll20).
export interface MonsterSpellcasting {
  ability: string;
  attackModifier: number;
  dcModifier: number;
  // Livello da incantatore completo: dà gli slot. 0 = nessuno slot (es. solo incantesimi innati).
  casterLevel: number;
  slots: Record<string, { total: number; used: number }>;
}

export interface MonsterSheet {
  schemaVersion: 1;
  id: string;
  ruleset: { id: string; version: string };
  name: string;
  source: string;
  size: string;
  creatureType: string;
  alignment: string;
  challengeRating: string;
  ac: number;
  hp: { average: number; formula: string };
  speed: string;
  abilities: Record<string, number>;
  saves: Record<string, number>;
  skills: Record<string, number>;
  passivePerception: number;
  // Campi del form NPC di Roll20, assenti nei mostri salvati prima. PE, bonus competenza e taglia token vuoti = calcolati da GS e taglia.
  vulnerabilities?: string;
  resistances?: string;
  immunities?: string;
  conditionImmunities?: string;
  senses?: string;
  languages?: string;
  xp?: number;
  proficiencyBonus?: number;
  tokenSize?: number;
  // "Spellcasting NPC" di Roll20: presente solo sui mostri incantatori.
  spellcasting?: MonsterSpellcasting;
  spells?: SpellEntry[];
  traits: TraitEntry[];
  actions: ActionEntry[];
  // Assenti nei mostri salvati prima delle azioni bonus.
  bonusActions?: ActionEntry[];
  reactions: ActionEntry[];
  legendaryActions: ActionEntry[];
  // Spunta "Ha azioni bonus"; assente = sì se ce ne sono.
  hasBonusActions?: boolean;
  // Reazioni per round e usi delle azioni leggendarie: numeri dello statblock, non contatori.
  reactionUses?: number;
  // Assenti: 1 reazione se ci sono reazioni (la regola normale, senza frase), 3 usi se ci sono azioni leggendarie.
  legendaryUses?: number;
  image?: string;
  importWarnings: string[];
  // Cartella del Bestiario (voce "folder" con area "bestiary" della libreria).
  folderId?: string;
  // Ultima modifica del GM: tra due browser vince la versione più recente.
  updatedAt?: number;
}

// Journal come su Roll20: note in cartelle, salvate nel cloud della stanza. Solo il GM crea e organizza.
export interface JournalNote { schemaVersion: 1; id: string; name: string; body: string; folderId?: string }
// area: "bestiary" per le cartelle del Bestiario; senza, cartella del Journal.
export interface JournalFolder { schemaVersion: 1; id: string; name: string; parentId?: string; area?: "bestiary" }

// Scheda condivisa nella room: visibile a tutti, scrivibile da owner, GM e delegati.
// Copia di una scheda salvata nel cloud per una stanza.
// Libreria cloud: "pc" = personaggi del party, "npc" = statblock dal bestiario, "note"/"folder" = Journal, "stash" = inventario comune (uno per stanza).
export type CloudSheet = {
  rev: number;
  updatedAt: number;
  updatedBy: string;
  deletedAt?: number;
  // Solo nella cache del browser: modifica non ancora salvata sul server.
  pending?: boolean;
  acl: { view: string[]; edit: string[] };
} & ({ kind: "pc"; sheet: CharacterSheet } | { kind: "npc"; sheet: MonsterSheet } | { kind: "note"; sheet: JournalNote } | { kind: "folder"; sheet: JournalFolder } | { kind: "stash"; sheet: SharedStash });

export interface SharedStash { schemaVersion: 1; id: string; name: string; inventory: InventoryEntry[]; currency: Record<string, number> }

// Formato dei TavernPack e del vecchio inventario comune nei metadata della stanza, che aveva solo i primi campi.
export interface SharedInventoryItem extends Partial<InventoryEntry> {
  id: string;
  name: string;
  quantity: number;
  description: string;
  assignedTo?: string;
  updatedAt: number;
}

export interface TavernPack {
  $schema: "https://tavernexplorer-eta.vercel.app/tavernpack.schema.json";
  format: "tavernpack";
  formatVersion: "1.0.0";
  exportedAt: string;
  rulesets: Array<{ id: string; version: string }>;
  data: {
    characters: CharacterSheet[];
    monsters: MonsterSheet[];
    // Avventure, tolte: i pacchetti le hanno ancora (vuote) per le versioni precedenti, che le richiedono.
    campaigns: unknown[];
    sharedInventory: SharedInventoryItem[];
    sharedCurrency?: Record<string, number>;
    session?: { messages: ChatMessage[]; turnState: TurnState };
  };
}
