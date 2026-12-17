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

### API delle schede (Upstash)

`api/sheets.ts` è una Vercel Function che salva le schede in Upstash Redis
(integrazione del Marketplace Vercel, regione `fra1`). Richiede le variabili
`KV_REST_API_URL` e `KV_REST_API_TOKEN` (o `UPSTASH_REDIS_REST_URL` e
`UPSTASH_REDIS_REST_TOKEN`), che restano solo lato server.

`pnpm dev` serve solo il frontend. Per provare l'API in locale:

```bash
vercel link
vercel env pull .env.local
vercel dev
```

## Dati e sincronizzazione

- Schede dei personaggi e NPC: libreria cloud della stanza (Upstash, tramite
  `api/sheets`), con chiave l'id della stanza Owlbear. Il browser ne tiene solo
  una cache di lettura: se il server non risponde le schede restano visibili in
  sola lettura. All'apertura le schede salvate localmente dalle versioni
  precedenti vengono caricate nel cloud una volta sola e poi rimosse dal browser.
- Bestiario: storage locale del browser. Ultimi 200 messaggi: storage
  locale e cloud della stanza (i messaggi “Solo io” restano locali).
- Owlbear documenta **200 MB di spazio cloud nel piano gratuito** per i dati
  dell'account ([piani e cloud storage](https://docs.owlbear.rodeo/docs/migration/migrate-from-1-to-2/#cloud-storage)).
  È distinto dai metadata della stanza usati qui per sincronizzare
  inventario e turni. L'[API room](https://docs.owlbear.rodeo/extensions/apis/room/#setmetadata)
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
  Dal tasto **Effetti** di un partecipante si aggiungono anche le auree: cerchi
  colorati intorno al token, con il raggio in ft misurato dal bordo del token.
  Le gestisce chi può modificarne la scheda e le vedono tutti, tranne quelle dei
  token nascosti. La spunta accanto al nome le accende e le spegne. Togliendo il token dal turn order le sue auree spariscono.
- Inventario comune: metadata della stanza Owlbear, con copia locale di sicurezza.
- Note (Journal, come su Roll20): note e cartelle salvate nella libreria cloud
  della stanza. Solo il GM crea note e cartelle e le organizza, anche
  trascinandole; per ogni nota sceglie chi può vederla e chi modificarla. Una
  nota nuova la vede solo il GM. I giocatori vedono solo le note concesse e le
  cartelle che le contengono. Eliminando una cartella il suo contenuto sale di
  un livello. Ogni nota si può mostrare in chat.
- Libreria: due sezioni, **Party** (schede dei personaggi) e **NPC** (statblock
  aggiunti dal Bestiario con «Aggiungi agli NPC»). Solo il GM importa schede
  (export Roll20 o TavernPack) e crea NPC; reimportare lo stesso personaggio
  Roll20 aggiorna la scheda esistente mantenendo permessi e stato di gioco.
  Per ogni scheda il GM sceglie **Può vedere** e **Può modificare** per nome
  Owlbear o **Tutti**; di base solo il GM vede e modifica. Chi può modificare
  può anche vedere. Le modifiche si salvano dopo un secondo e mezzo; gli altri
  client ricevono un avviso via broadcast Owlbear e rileggono la libreria, con
  un controllo di riserva ogni 90 secondi a pannello visibile. Due modifiche
  concorrenti alla stessa scheda non si sovrascrivono: la seconda riceve la
  versione del server e un avviso.
- Turn order e messaggi possono essere aperti come pannelli flottanti sulla mappa.
  Doppio clic sul titolo: riduce il pannello alla sola barra o lo riapre. "Porta davanti", accanto alla ×, lo mette
  sopra gli altri: Owlbear li impila in ordine di apertura, quindi il pannello viene chiuso e riaperto dov'era.
- Buff, debuff e proprietà numeriche degli oggetti equipaggiati modificano CA,
  iniziativa, PF massimi, caratteristiche, tiri salvezza, abilità, CD, attacchi
  e danni senza riscrivere i valori di base. Gli oggetti nello zaino e gli
  effetti disattivati non si applicano. La durata degli effetti sulla scheda
  si aggiorna manualmente; le condizioni del tracker scadono per round.
- La scheda include contatori personalizzati con recupero a riposo breve,
  lungo o mai. Il riposo breve può spendere dadi vita e recupera i contatori
  assegnati; il riposo lungo ripristina PF, slot e dadi vita, azzera i PF temporanei
  e toglie un livello di Indebolimento secondo il profilo di regole. Per la Magia del Patto si può scegliere il
  recupero degli slot al riposo breve. Ogni riposo richiede conferma e viene
  registrato nei messaggi con la visibilità selezionata.
- Collegamento token/scheda: metadata del token. Nella tab **Turni** il GM vede
  tutti i token dello strato Personaggi della scena, inclusi quelli senza
  scheda. Può cercare un token e collegarlo a una scheda del party.
  Le liste si aggiornano quando cambia la scena. Il menu contestuale del token
  apre la scheda collegata; non assegna automaticamente la scheda attiva ai
  token scollegati. Collegando un token, il proprietario Owlbear del token viene
  assegnato al primo giocatore connesso che può modificare la scheda. Il GM può anche
  scegliere un proprietario diverso per un singolo token. Il controllo esclusivo
  richiede il permesso Owlbear "Owner Only" per lo strato Personaggi
  ([documentazione](https://docs.owlbear.rodeo/docs/permissions/)).
- Dal menu contestuale si possono aggiungere o rimuovere più token dal tracker.
  Per ogni token collegato a una scheda disponibile viene tirata l'iniziativa
  usando il suo bonus; per gli altri viene chiesto un valore. Cliccando un nome
  nel tracker, il token viene evidenziato da un cerchio locale che svanisce.
  Un giocatore senza il permesso "Gestire ordine dei turni" puo' aggiungere o
  rimuovere solo i token dei PG e dei mostri condivisi che puo' modificare.
- Dalla scheda aperta dal token si applicano danni, cure e PF
  temporanei indicando una quantità. L'anteprima mostra i PF risultanti;
  i danni consumano prima i PF temporanei, le cure si fermano al massimo
  effettivo e azzerano i salvataggi morte quando restituiscono PF. I PF
  temporanei non si sommano. I casi speciali dei danni a 0 PF restano manuali.
- Sulla scena, etichette temporanee mostrano PF ridotti, PF temporanei e
  condizioni con durata dei token collegati. Le etichette sono generate in
  locale per ciascun partecipante tramite [scene.local](https://docs.owlbear.rodeo/extensions/apis/scene/local/):
  non occupano i metadata della stanza né diventano oggetti permanenti della
  scena. I token nascosti non producono etichette per i giocatori.
- Import bestiario: dopo aver caricato un manuale o un file JSON, si scelgono
  uno o piu' mostri. Solo quelli selezionati vengono salvati e caricati come
  token `CHARACTER` con il nome del mostro. Quando il mirror non espone
  l'immagine viene generato un token di riserva con le iniziali del mostro.
- Nuovi messaggi e risultati: broadcast effimero Owlbear e `/api/messages`
  (Redis), riletto ogni 15 secondi da telefono e Owlbear.

**Privacy:** il bestiario resta nel browser che lo ha importato; non è
sincronizzato con gli altri partecipanti. I messaggi “Solo io” restano
locali. I messaggi “Tutti” nel cloud sono leggibili da chi conosce l'ID stanza,
come le schede. I messaggi “Solo GM” stanno su Redis **in chiaro** e il server li
restituisce solo con il token ottenuto da `PHONE_GM_PASSWORD`. Sono cifrati solo
nel broadcast Owlbear. Il GM deve aver aperto l'estensione per pubblicare la sua chiave
pubblica. La chiave privata resta nel browser del GM; se quel browser viene
azzerato, i nuovi messaggi useranno una nuova chiave. Le vecchie copie locali
dei messaggi inviati con versioni precedenti non vengono cifrate retroattivamente.
I riepiloghi dei mostri partono da “Privato”:
l'invio di una copia al party o al GM richiede una scelta per ogni elemento.

I contenuti 5e.tools vengono richiesti dal mirror sorgente pubblico del progetto
solo quando si sceglie una sorgente nella dialog ricercabile. L’accesso diretto
a `5e.tools/data` non viene usato perché la protezione Cloudflare blocca il fetch
cross-origin degli iframe. TavernExplorer non include i dataset nel bundle.
Le schede e gli NPC della libreria sono salvati sul server TavernExplorer
(Upstash). Chi conosce l'id della stanza può leggerli e modificarli tramite
l'API: i permessi della libreria sono applicati solo dall'estensione. È
consigliato esportare backup regolari con **Esporta tutto**.

## Profili di regole

Il modello salva `ruleset.id` e `ruleset.version`. I calcoli specifici sono in
`src/rulesets.ts`; nuovi profili possono essere aggiunti senza cambiare il
formato generale della scheda.

## Permessi

Il GM trova una sezione **Permessi** nell’estensione. Le impostazioni vengono
salvate nei metadata della stanza e controllano modifica dell’inventario comune
e ordine dei turni per i giocatori. Il Bestiario è visibile solo al GM.

**I permessi sono un patto d'onore, non una protezione.** Chi può vedere e chi
può modificare schede, note, NPC e cartelle lo decide solo l'estensione. Il server `/api/sheets` restituisce
tutta la libreria della stanza a chiunque ne conosca l'ID, e ogni giocatore in
Owlbear lo conosce. Un giocatore che apre gli strumenti del browser può quindi
leggere le note riservate al GM, gli NPC non condivisi e le schede degli altri, e
anche modificarli. I nomi dei giocatori li sceglie ognuno, quindi il server non
potrebbe comunque verificarli.

Sono protetti davvero solo il bestiario del GM e i messaggi “Solo GM”, che il
server restituisce solo con il token GM (vedi **Privacy** in “Dati e sincronizzazione”).

Al tavolo vale la regola di sempre: niente sbirciate. Chi non vuole spoiler non
apre gli strumenti del browser e non chiama le API a mano; il GM tiene i segreti
davvero importanti fuori dalla libreria (per esempio nel Bestiario, che il server
dà solo con il token GM).

## Backup TavernPack

Da **Libreria → Esporta tutto** si scarica un file versionato conforme a
`public/tavernpack.schema.json`: personaggi, mostri, inventario
comune, messaggi e stato dei turni. Le note del Journal restano nella libreria
cloud e non sono incluse nel file. Lo stesso pulsante d'importazione accetta
sia export Roll20 sia TavernPack.

## Tiri di dado

Ogni formula `d20` con modificatore apre una scelta Normale / Vantaggio /
Svantaggio prima del tiro; le altre formule (danni compresi) tirano subito con la
modalita' selezionata nella scheda. Il risultato viene scritto nel log dei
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
request. Il progetto Vercel collegato a GitHub pubblica automaticamente i push
su `main`.

## Limiti della versione 0.67.3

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
  vale solo dopo aver riaperto l'estensione. Senza rete o fuori da Owlbear non
  ci sono schede modificabili.
- Il permesso «Può modificare» sugli NPC non ha ancora effetto: manca un
  editor degli statblock.
- I permessi delle note del Journal, come quelli delle schede, sono applicati
  dall'interfaccia: chi conosce la stanza può leggerle via API.
- I permessi di modifica sono applicati dall'interfaccia. I metadata della stanza
  sono scrivibili dai client che usano l'estensione; l'[API room documentata](https://docs.owlbear.rodeo/extensions/apis/room/)
  non descrive ACL per singola chiave. Questi controlli proteggono dalle
  modifiche accidentali, non da un client ostile.
- Inventario e turni restano nei metadata della stanza: l'API room
  documenta `getMetadata` e `setMetadata`, senza un'operazione di confronto e
  scrittura atomica. Schede e note usano invece la libreria cloud, che scrive solo
  se la revisione attesa coincide. ACL applicate dal server richiedono
  un'identità verificabile dei giocatori (TE-20).
- L'[API viewport](https://docs.owlbear.rodeo/extensions/apis/viewport/) consente
  il centraggio del token per il solo giocatore che preme il pulsante. La
  posizione dei token resta gestita dalla scena Owlbear.
- Lo storico non viene recuperato da chi entra nella stanza dopo l'invio.
- I riposi aggiornano PF, dadi vita, slot e contatori; esaurimento, riduzioni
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
