# Regole UI di TavernExplorer

Preferenze decise con l'utente. Valgono per ogni modifica futura.

## Generali

- **I box non si devono toccare.** Tra due box c'è sempre uno spazio: mai bordi attaccati o sovrapposti.
- **Spunte e radio sempre a sinistra del testo, sulla stessa riga.** Si scrivono come `<label className="action-form-check"><input type="checkbox"/> Testo</label>`, la classe usata in tutta l'app. Dentro `.action-form` le label normali sono in colonna (`display:grid`): una spunta senza `action-form-check` finisce sopra il testo. Dopo ogni popup nuovo, controllare che nessuna spunta stia sopra il suo testo.

## Schede personaggio

- **Creare e modificare sempre in un popup.** Ogni sezione di ogni scheda (azioni, magie, risorse, competenze, buff/debuff, …) apre un `Dialog` per creare o modificare una voce. Niente form o campi di modifica aperti direttamente nella pagina. "Elimina" sta dentro il popup di modifica, non sulla riga.
- **Niente modifiche perse chiudendo un popup.** Ogni `Dialog` che salva qualcosa ha `confirmClose`: dopo una modifica ×, Esc e clic fuori chiedono se continuare, chiudere senza salvare o salvare e chiudere. "Annulla" chiude subito. Il pulsante "Salva" del popup ha `data-save`: è quello che "Salva e chiudi" preme. I popup che fanno un'azione (Sposta, Dai PE, Conferma livello) non ce l'hanno.
- **Salva e Annulla sempre visibili.** Nei popup la riga `.action-form-buttons` è l'ultima del form e resta fissa in fondo. Gli errori di salvataggio vanno dentro quella riga, altrimenti restano fuori vista.
- **Stessi tasti per tutte le sezioni.** Sulla riga di ogni voce, a destra, i pulsanti di `.entry-icons` con le icone di `src/icons.tsx`, come in Azioni e Magia:
  - `ChatIcon`, `aria-label="Mostra in chat <nome>"`, `title="Mostra in chat"`.
  - `EditIcon`, `aria-label="Modifica <nome>"`, `title="Modifica"`, visibile solo a chi può modificare la scheda.
- **Tutto si può mandare in chat**, con lo stesso tasto delle magie (anche competenze e linguaggi).
- **Ciò che ha un tiro si tira cliccando il nome** (classe `entry-use`), come azioni, magie e strumenti.
- **Form ispirati a Roll20.** Esempio, strumenti: Nome, Bonus competenza (Competente / Maestria / Factotum), Caratteristica (le sei oppure "Chiedi al tiro", cioè QUERY ATTRIBUTE: al clic si sceglie la caratteristica), Mod. Il tiro è `1d20 + caratteristica + competenza + mod` con le etichette.

## Barra delle tab principali

- Solo icone (`public/tab-icons/<tab>.png`), colorate con `mask` e `currentColor`. Il nome della tab va in `aria-label` e `title`.
- Prima le tab di gioco; poi, dopo una linea separatrice, Impostazioni. Impostazioni la vedono tutti: il tema per ognuno, accesso e permessi solo per il GM. Il Bestiario lo vedono tutti: i giocatori solo i mostri condivisi con loro.
- **Colori solo dai token del tema** (`hsl(var(--primary))`, `--foreground`, `--border`…), mai esadecimali fissi: i due temi (Scuro e Chiaro, grigi e viola come Roll20) cambiano solo i token. Fissi solo i colori con un significato (critico verde, 1 naturale rosso, mostri blu).
- I contatori sono badge sovrapposti all'icona, in alto a destra, e spariscono quando valgono 0.
- La tab Messaggi mostra i non letti, contando tutto ciò che compare in chat. Il contatore non sale se la chat è già aperta, anche in una finestra separata.
- La barra non deve mai avere scroll orizzontale.

## Card dei tiri

- **Critico e 1 naturale solo col colore del numero** (verde e rosso), senza scritte accanto.

## Prestazioni

Valgono per ogni funzione nuova e per il codice che si sta già modificando.

- **Mai una richiesta per elemento.** Niente chiamate a `/api`, Redis o Owlbear dentro un ciclo: una sola lettura e una sola scrittura per tutto il gruppo. Se il gruppo è grande, blocchi (come il bestiario, 20 per volta).
- **Ogni clic si vede subito.** L'interfaccia cambia prima della risposta della rete. Se il salvataggio fallisce, torna allo stato di prima e mostra un avviso. Il ritorno indietro non deve cancellare modifiche fatte da altri nel frattempo. Ogni azione nuova ha un test del salvataggio fallito.
- **In cache ciò che cambia raramente.** I dati 5e.tools passano da `request` in `src/fivetoolsApi.ts` (Cache API, 7 giorni), i file statici da `Cache-Control` in `vercel.json`. Mai `localStorage` per dati grandi. Schede, turni e chat non si tengono in cache come dati statici: la fonte di verità è il server o la stanza.
- **Immagini in liste e sotto la piega con `loading="lazy"`** e dimensioni fisse, così la pagina non salta. Non sulle immagini visibili subito, come l'avatar in testa alla scheda.

## Modo di lavorare

- Il lavoro grande va diviso in fasi, con una verifica dopo ogni fase.
