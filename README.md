# TavernExplorer

Estensione per Owlbear Rodeo con schede personaggio versionate, import Roll20,
turn order condiviso, tiri e messaggi. Il primo profilo disponibile è **D&D 5.5
(regole 2024)**.

## Avvio locale

```bash
corepack enable
pnpm install
pnpm dev
```

Su Windows `corepack enable` richiede i permessi di amministratore; in
alternativa usare `corepack pnpm install` e `corepack pnpm dev`.

Nel profilo Owlbear Rodeo aggiungere l'estensione usando:

```text
http://localhost:5173/manifest.json
```

Poi abilitarla nella stanza. Il browser potrebbe richiedere il permesso di
caricare contenuti locali.

## Produzione

```bash
pnpm build
```

Pubblicare l'intera cartella `dist` su un host HTTPS e usare l'URL pubblico di
`manifest.json` come link d'installazione.

### Deploy su Vercel

Il repository include `vercel.json`. Collegare il repository a Vercel e lasciare
le impostazioni rilevate dal progetto; il deploy esegue `pnpm install
--frozen-lockfile`, `pnpm build` e pubblica `dist`.

Il link da aggiungere al profilo Owlbear sarà:

```text
https://NOME-PROGETTO.vercel.app/manifest.json
```

Ogni deploy di produzione aggiorna automaticamente l'estensione. Prima di
modifiche incompatibili è necessario aumentare `version` in `package.json` e in
`public/manifest.json`.

### API (Upstash)

Le Vercel Function in `api/` salvano i dati in Upstash Redis (integrazione del
Marketplace Vercel, regione `fra1`):

| Endpoint | Dati |
|---|---|
| `/api/sheets` | Schede, mostri condivisi, note e cartelle |
| `/api/messages` | Messaggi “Tutti” e “Solo GM” |
| `/api/bestiary` | Bestiario del GM, solo con il token GM |
| `/api/room-state` | Copia di turni e permessi per chi è fuori da Owlbear |
| `/api/join` | Accesso con password da fuori Owlbear |

Richiedono le variabili `KV_REST_API_URL` e `KV_REST_API_TOKEN` (o
`UPSTASH_REDIS_REST_URL` e `UPSTASH_REDIS_REST_TOKEN`), che restano solo lato
server.

`pnpm dev` serve solo il frontend. Per provare l'API in locale:

```bash
vercel link
vercel env pull .env.local
vercel dev
```

### Accesso senza Owlbear

Aprendo l'URL pubblico da telefono o da PC si entra con una password. Servono
queste variabili d'ambiente:

- `PHONE_ROOM`: ID della stanza, che il GM legge in **Impostazioni → Accesso
  senza Owlbear**.
- `PHONE_PASSWORD`: password dei giocatori. Dopo averla inserita si sceglie il
  proprio nome tra quelli già usati nei permessi della libreria.
- `PHONE_GM_PASSWORD` (facoltativa): password del GM. Dà il token GM, che serve
  per leggere i messaggi “Solo GM” dal cloud e per salvarvi il bestiario. Il GM la
  inserisce anche in **Impostazioni** dentro Owlbear, una volta per browser.

Un deploy dà accesso a una sola stanza. Dopo 10 tentativi sbagliati bisogna
aspettare 15 minuti. Turni e permessi passano dal telefono a Owlbear, e
viceversa, solo quando il GM ha la stanza aperta in Owlbear.

## Dati e sincronizzazione

- Schede dei personaggi e mostri condivisi: libreria cloud della stanza (Upstash, tramite
  `api/sheets`), con chiave l'id della stanza Owlbear. Il browser ne tiene solo
  una cache di lettura: se il server non risponde le schede restano visibili in
  sola lettura. All'apertura le schede salvate localmente dalle versioni
  precedenti vengono caricate nel cloud una volta sola e poi rimosse dal browser.
- Bestiario: storage locale del browser del GM. Se il browser è collegato con la
  password GM, anche cloud della stanza, così il GM lo ritrova in ogni browser. I
  mostri condivisi con i giocatori e le cartelle stanno nella libreria cloud.
- Ultimi 200 messaggi: storage locale e cloud della stanza (i messaggi “Solo io”
  restano locali).
- Owlbear documenta **200 MB di spazio cloud nel piano gratuito** per i dati
  dell'account ([piani e cloud storage](https://docs.owlbear.rodeo/docs/migration/migrate-from-1-to-2/#cloud-storage)).
  È distinto dai metadata della stanza usati qui per sincronizzare
  turni e permessi. L'[API room](https://docs.owlbear.rodeo/extensions/apis/room/#setmetadata)
  documenta per quei metadata un limite totale inferiore a **16 kB**.
- I metadata condivisi della stanza sono controllati prima di ogni scrittura:
  TavernExplorer applica una propria soglia prudenziale di 14.000 byte, lasciando
  margine sotto il limite documentato. Se lo spazio finisce, la modifica non viene pubblicata e
  l'estensione mostra l'errore. Esportare un TavernPack e ridurre i dati condivisi.
- Turn order: metadata della stanza Owlbear, sincronizzati con i partecipanti.
  Il GM puo' avanzare o tornare al turno precedente, ritirare l'iniziativa e
  annotare condizioni con durata in round. Le condizioni scadono all'inizio
  del turno del combattente dopo il numero di round indicato.
  L'effetto **Rigenerazione** (modificatore «PF a inizio turno») cura da solo a ogni
  turno PG, mostri e NPC, fino al massimo; a 0 PF non cura.
  Le voci dei token nascosti sulla mappa le vede solo il GM; quando il GM mostra il
  token, la voce compare anche ai giocatori. La matita accanto al nome lo cambia
  solo nel turn order.
  Dal tasto **Effetti** di un partecipante si aggiungono anche le auree: cerchi
  colorati intorno al token, con il raggio in ft misurato dal bordo del token.
  Le gestisce chi può modificarne la scheda e le vedono tutti, tranne quelle dei
  token nascosti. La spunta accanto al nome le accende e le spegne. Togliendo il token dal turn order le sue auree spariscono.
- Inventario comune: una voce della libreria cloud della stanza, con oggetti completi
  (peso, proprietà, modificatori, import da 5e.tools) e monete. Alla prima modifica
  parte dagli oggetti che stavano nei metadata della stanza, che restano lì come copia.
  Dallo zaino e dall'inventario comune si spostano oggetti e monete verso l'inventario
  comune e le schede che si possono modificare: le due voci si salvano insieme, o
  nessuna delle due. Aggiunte e spostamenti compaiono in chat per tutti.
- Note (Journal, come su Roll20): note e cartelle salvate nella libreria cloud
  della stanza. Solo il GM crea note e cartelle e le organizza, anche
  trascinandole; per ogni nota sceglie chi può vederla e chi modificarla. Una
  nota nuova la vede solo il GM. I giocatori vedono solo le note concesse e le
  cartelle che le contengono. Eliminando una cartella il suo contenuto sale di
  un livello. Ogni nota si può mostrare in chat. Il GM vede su ogni nota
  un'etichetta con chi può vederla (occhio) e chi modificarla (matita).
- Libreria: le schede dei personaggi. Tutti possono creare un personaggio, vuoto o
  con la creazione guidata di livello 1 (PHB 2024); chi lo crea può modificarlo.
  Solo il GM importa schede (export Roll20 o TavernPack); reimportare lo stesso
  personaggio Roll20 aggiorna la scheda esistente mantenendo permessi e stato di
  gioco. Per ogni scheda il GM sceglie **Può vedere** e **Può modificare** per nome
  Owlbear o **Tutti**; di base le schede importate le vede e modifica solo il GM.
  Chi può modificare può anche vedere. Le modifiche si salvano dopo un secondo e mezzo; gli altri
  client ricevono un avviso via broadcast Owlbear e rileggono la libreria, con
  un controllo di riserva ogni 90 secondi a pannello visibile. Due modifiche
  concorrenti alla stessa scheda non si sovrascrivono: la seconda riceve la
  versione del server e un avviso.
- Bestiario: mostri e NPC insieme, organizzati in cartelle. Il GM li importa, li
  crea, li duplica e li modifica. Per ogni mostro sceglie **Può vedere** e **Può
  modificare**: i giocatori vedono solo i mostri condivisi con loro. Chi può
  modificare un mostro ne tira le azioni, ne cambia i PF dal menu del token e gli
  effetti dal turn order; lo
  statblock e l'immagine token li modifica solo il GM, dal popup **Modifica**.
- I popup che salvano qualcosa, se chiusi con ×, Esc o un clic fuori dopo una
  modifica, chiedono se salvarla, perderla o continuare. **Annulla** chiude subito.
  La riga con **Annulla** e **Salva** resta fissa in fondo mentre il form scorre.
- Salita di livello: dalla scheda un popup applica le regole comuni a tutte le
  classi (classe, PF, sottoclasse, aumento di caratteristica o talento). I
  privilegi arrivano da 5e.tools come testo; ciò che resta da fare a mano è
  elencato come promemoria nella tab Tratti.
- Ogni tab può essere aperta come pannello flottante sulla mappa.
  Doppio clic sul titolo: riduce il pannello alla sola barra o lo riapre. "Porta davanti", accanto alla ×, lo mette
  sopra gli altri: Owlbear li impila in ordine di apertura, quindi il pannello viene chiuso e riaperto dov'era.
- Buff, debuff e proprietà numeriche degli oggetti equipaggiati modificano CA,
  iniziativa, PF massimi, caratteristiche, tiri salvezza, abilità, CD, attacchi
  e danni senza riscrivere i valori di base. Gli oggetti nello zaino e gli
  effetti disattivati non si applicano. La durata in round scende da sola quando
  nel turn order tocca al personaggio: un effetto scaduto resta sulla scheda,
  spento. Fuori dai turni si aggiorna a mano.
- La scheda include contatori personalizzati con recupero a riposo breve,
  lungo o mai, oppure un uso al breve e tutti al lungo. Il riposo breve può
  spendere dadi vita e recupera i contatori assegnati; il riposo lungo ripristina PF, slot e dadi vita, azzera i PF temporanei
  e toglie un livello di Indebolimento secondo il profilo di regole. Per la Magia del Patto si può scegliere il
  recupero degli slot al riposo breve. Ogni riposo richiede conferma e viene
  registrato nei messaggi con la visibilità selezionata.
- Accanto al nome di un incantesimo i tag Innato (con gli usi scritti nel campo, es. `a volontà`), Concentrazione,
  Rituale e Sempre preparato. Un incantesimo innato si lancia senza slot e non si prepara; gli usi non si contano da soli.
- Collegamento token/scheda: metadata del token. Nella tab **Turni** il GM vede
  tutti i token dello strato Personaggi della scena, inclusi quelli senza
  scheda. Può cercare un token e collegarlo a una scheda del party o a un mostro
  del Bestiario. Un token con lo stesso nome di una scheda si collega da solo,
  salvo quelli che il GM ha scollegato a mano.
  Le liste si aggiornano quando cambia la scena. Il menu contestuale del token
  apre la scheda collegata, intera o una sola parte (azioni, magia, risorse, prove,
  abilità); non assegna automaticamente la scheda attiva ai token scollegati.
  Collegando un token, il proprietario Owlbear del token viene
  assegnato al primo giocatore connesso che può modificare la scheda. Il GM può anche
  scegliere un proprietario diverso per un singolo token. Il controllo esclusivo
  richiede il permesso Owlbear "Owner Only" per lo strato Personaggi
  ([documentazione](https://docs.owlbear.rodeo/docs/permissions/)).
- Dal menu contestuale si tira l'iniziativa di uno o più token, che entrano nel
  turn order; chi c'è già prende il nuovo valore. Per ogni token collegato a una
  scheda disponibile si usa il suo bonus; per gli altri il GM sceglie una scheda,
  un valore o un bonus da sommare a 1d20 (tiro in chat solo al GM). I token si tolgono dal turn order, non dal menu. Cliccando un nome
  nel tracker, il token viene evidenziato da un cerchio locale che svanisce.
  Un giocatore senza il permesso "Gestire ordine dei turni" puo' tirare
  l'iniziativa solo per i token dei PG e dei mostri condivisi che puo' modificare.
- PF: sulla scheda PF attuali e temporanei sono due campi separati, con frecce o
  numero scritto a mano. Dalla voce **Punti ferita** del menu del token si scrive il
  totale oppure `-7` per un danno e `+5` per una cura; nel turn order il GM scrive il
  totale. In questi due casi i danni ai PG consumano prima i PF temporanei. Le cure
  di un PG si fermano al massimo effettivo e azzerano i salvataggi morte quando
  restituiscono PF. I casi speciali dei danni a 0 PF restano manuali.
- Sulla scena, i token collegati mostrano barra dei PF, CA, icone degli effetti con
  la durata, tiri salvezza contro la morte e sangue quando i PF scendono a metà
  o meno. PF e CA dei PG li vedono tutti; quelli dei mostri il GM e chi può vederli, e
  i PF solo se il mostro è nel turn order.
  Il sangue lo vedono tutti. Il GM può nascondere barre, CA e sangue dalle opzioni
  del turn order. Questi elementi sono generati in
  locale per ciascun partecipante tramite [scene.local](https://docs.owlbear.rodeo/extensions/apis/scene/local/):
  non occupano i metadata della stanza né diventano oggetti permanenti della
  scena. I token nascosti non mostrano nulla ai giocatori.
- Import bestiario: il manuale si cerca per nome (in inglese) o sigla. Dopo aver
  caricato un manuale o un file JSON, si scelgono
  uno o piu' mostri. Solo quelli selezionati vengono salvati e caricati come
  token `CHARACTER` con il nome del mostro. Quando il mirror non espone
  l'immagine viene generato un token di riserva con le iniziali del mostro.
  **Scarica template mostro** dà un file di esempio in formato 5e.tools
  (`public/monster-template.json`) da compilare per i mostri personalizzati.
- Nuovi messaggi e risultati: broadcast effimero Owlbear e `/api/messages`
  (Redis), riletto ogni 15 secondi da telefono e Owlbear.

**Privacy:** il bestiario resta nel browser del GM e, se collegato con la password
GM, su Redis, dove il server lo restituisce solo con il token GM. I mostri
condivisi stanno invece nella libreria, leggibile da chi conosce l'ID stanza, e ci
restano anche dopo aver tolto i permessi. I messaggi “Solo io” restano
locali. I messaggi “Tutti” nel cloud sono leggibili da chi conosce l'ID stanza,
come le schede. I messaggi “Solo GM” stanno su Redis **in chiaro** e il server li
restituisce solo con il token ottenuto da `PHONE_GM_PASSWORD`. Sono cifrati solo
nel broadcast Owlbear. Il GM deve aver aperto l'estensione per pubblicare la sua chiave
pubblica. La chiave privata resta nel browser del GM; se quel browser viene
azzerato, i nuovi messaggi useranno una nuova chiave. Le vecchie copie locali
dei messaggi inviati con versioni precedenti non vengono cifrate retroattivamente.
I tiri e i riepiloghi dei mostri partono da “Solo GM”: per mostrarli al party si
cambia la visibilità nella scheda del mostro.

I contenuti 5e.tools vengono richiesti dal mirror sorgente pubblico del progetto
solo quando servono: elenco dei manuali nel Bestiario del GM, import dei mostri,
cataloghi di magie e oggetti, creazione guidata e salita di livello. Restano nella
cache del browser per 7 giorni. L’accesso diretto
a `5e.tools/data` non viene usato perché la protezione Cloudflare blocca il fetch
cross-origin degli iframe. TavernExplorer non include i dataset nel bundle.
Le schede e i mostri condivisi della libreria sono salvati sul server TavernExplorer
(Upstash). Chi conosce l'id della stanza può leggerli e modificarli tramite
l'API: i permessi della libreria sono applicati solo dall'estensione. È
consigliato esportare backup regolari con **Esporta tutto**.

L'import degli oggetti comprende le varianti magiche 2024 (armi e armature +1/+2/+3,
Silvered, Flame Tongue…), create nel browser combinando `magicvariants.json` con gli
oggetti di base. "Crea azione" compila il Bonus magico; gli altri effetti, come il
dado in più, restano nella descrizione e si tirano a mano.

## Profili di regole

Il modello salva `ruleset.id` e `ruleset.version`. I calcoli specifici sono in
`src/rulesets.ts`; nuovi profili possono essere aggiunti senza cambiare il
formato generale della scheda.

## Permessi

Il GM trova i permessi nella tab **Impostazioni**. Le impostazioni vengono
salvate nei metadata della stanza e controllano modifica dell’inventario comune
e ordine dei turni per i giocatori. Nel Bestiario i giocatori vedono solo i mostri
condivisi con loro.

**I permessi sono un patto d'onore, non una protezione.** Chi può vedere e chi
può modificare schede, note, mostri condivisi e cartelle lo decide solo
l'estensione. Il server `/api/sheets` restituisce
tutta la libreria della stanza a chiunque ne conosca l'ID, e ogni giocatore in
Owlbear lo conosce. Un giocatore che apre gli strumenti del browser può quindi
leggere le note riservate al GM, i mostri condivisi con altri e le schede degli
altri, e anche modificarli. I nomi dei giocatori li sceglie ognuno, quindi il server non
potrebbe comunque verificarli.

Sono protetti davvero solo i mostri del Bestiario mai condivisi e i messaggi “Solo GM”, che il
server restituisce solo con il token GM (vedi **Privacy** in “Dati e sincronizzazione”).

Al tavolo vale la regola di sempre: niente sbirciate. Chi non vuole spoiler non
apre gli strumenti del browser e non chiama le API a mano; il GM tiene i segreti
davvero importanti fuori dalla libreria (per esempio in un mostro del Bestiario
mai condiviso, che il server dà solo con il token GM).

## Backup TavernPack

Da **Libreria → Esporta tutto** il GM scarica un file versionato conforme a
`public/tavernpack.schema.json`: personaggi, mostri, inventario
comune con le monete, messaggi e stato dei turni. Le note del Journal restano nella libreria
cloud e non sono incluse nel file. Lo stesso pulsante d'importazione accetta
sia export Roll20 sia TavernPack.

## Tiri di dado

I tiri partono subito al clic. Il menu Normale / Vantaggio / Svantaggio in alto
nella scheda vale per i tiri con un `d20` e si combina con le altre fonti (effetti,
condizioni, opzioni); le altre formule, danni compresi, lo ignorano. In chat si tira
con `/roll 1d20+5` o `/r 2d6`. Il risultato viene scritto nel log dei
messaggi, trasmesso via Owlbear quando condiviso e, quando la visibilita' e' "Tutti" e il
personaggio ha un token collegato, mostrato per qualche secondo sulla mappa
accanto al token.

L'SDK Owlbear 3.1 non espone API per il dado 3D della piattaforma: i tiri usano
il generatore crittografico del browser e le API Owlbear disponibili
(`broadcast`, `notification`, `scene.items`).

## Boardown

La roadmap vive in `.boardown/` e si gestisce con la CLI inclusa tra le
dipendenze di sviluppo:

```bash
pnpm exec boardown release list
pnpm exec boardown backlog
pnpm exec boardown task get TE-9
```

La GitHub Action esegue build, lint e test su ogni push a `main` e sulle pull
request; su un fork i workflow vanno prima abilitati nella tab Actions di GitHub. Il
progetto Vercel collegato a GitHub pubblica automaticamente i push su `main`.

## Limiti della versione 0.78.0

- L'importatore richiede il blocco `normalized` di `roll20-sheet-export`.
- Le formule ricavate dalle descrizioni vengono segnalate nelle note d'import.
- I dati dell'export Roll20 che la scheda non conserva (risorse, roleplay, aspetto,
  macro, alcuni campi di attacchi e incantesimi) sono elencati nelle note d'import.
- I tiri non sono renderizzati come dadi 3D: l'SDK non espone il dado di Owlbear.
- L'SDK non permette di creare cartelle di asset: i token del bestiario non sono
  raggruppati e si trovano cercando il nome del mostro (la descrizione è
  `beasts · <fonte> · TavernExplorer`).
- I permessi della libreria valgono per il nome Owlbear: un giocatore che si
  rinomina perde l'accesso finché il GM non aggiorna la scheda, e il nuovo nome
  vale solo dopo aver riaperto l'estensione. Senza rete le schede sono in sola
  lettura. Fuori da Owlbear si modificano solo entrando con la password.
- Lo statblock di un mostro lo modifica solo il GM, anche se un giocatore ha «Può
  modificare».
- I permessi delle note del Journal, come quelli delle schede, sono applicati
  dall'interfaccia: chi conosce la stanza può leggerle via API.
- I permessi di modifica sono applicati dall'interfaccia. I metadata della stanza
  sono scrivibili dai client che usano l'estensione; l'[API room documentata](https://docs.owlbear.rodeo/extensions/apis/room/)
  non descrive ACL per singola chiave. Questi controlli proteggono dalle
  modifiche accidentali, non da un client ostile.
- I turni restano nei metadata della stanza: l'API room
  documenta `getMetadata` e `setMetadata`, senza un'operazione di confronto e
  scrittura atomica. Schede, note e inventario comune usano invece la libreria cloud, che scrive solo
  se la revisione attesa coincide. ACL applicate dal server richiedono
  un'identità verificabile dei giocatori (TE-20).
- L'[API viewport](https://docs.owlbear.rodeo/extensions/apis/viewport/) consente
  il centraggio del token per il solo giocatore che preme il pulsante. La
  posizione dei token resta gestita dalla scena Owlbear.
- Chi entra nella stanza dopo l'invio recupera dal cloud solo gli ultimi 200
  messaggi “Tutti”; i “Solo GM” solo con il token GM.
- I riposi aggiornano PF, dadi vita, slot, contatori e Indebolimento; riduzioni
  permanenti del massimo dei PF e ripristini speciali di classe richiedono
  ancora gestione manuale nella scheda.

## Attribuzione

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1")
by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The
SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International
License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

Il materiale SRD usato è il testo delle regole Weapon Mastery
(`WEAPON_MASTERIES` in `src/constants.ts`) e delle condizioni
(`CONDITIONS` in `src/conditions.ts`).

Le icone di incantesimi e oggetti sono di game-icons.net, licenza CC BY 3.0,
ricolorate e incorniciate; i loro nomi vengono dall'SRD 5.1 e 5.2. Autori e licenze
in [`public/icons/CREDITS.md`](public/icons/CREDITS.md).
