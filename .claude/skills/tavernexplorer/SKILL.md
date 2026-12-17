---
name: tavernexplorer
description: Procedure di lavoro di TavernExplorer. Usala quando aggiungi o cambi una funzione dell'app, quando devi provarla in Owlbear o nel browser, e prima di ogni commit o push, anche per correzioni piccole. Dice come avviare il server, come provare nella stanza vera senza rovinarla, dove vanno i dati, quali controlli fare e come alzare la versione.
---

# Lavorare su TavernExplorer

Le regole dell'interfaccia stanno in `docs/ui-rules.md` e quelle generali in `CLAUDE.md`: valgono sempre, qui non sono ripetute.

## Prima di scrivere una funzione nuova

Rispondi a queste domande. Se la risposta non si ricava dalla richiesta o dal codice, chiedi all'utente.

- Chi la vede e chi la modifica? I livelli sono tre: il GM, chi può modificare la scheda (`canEditCloudSheet`), chi gestisce i turni (`playersManageTurns`).
- Cosa vede un giocatore se il token o la voce dei turni è nascosta?
- Dove si salva il dato? Vedi la tabella sotto.
- Funziona da telefono, dove l'SDK di Owlbear non c'è?

## Dove stanno i dati

| Dato | Posto |
|---|---|
| Schede, NPC, note, inventario comune | Redis, con `/api/sheets` e `createCloudLibrary` |
| Turni, permessi | Metadata della stanza Owlbear; copia su Redis (`/api/room-state`) per il telefono |
| Bestiario | Browser del GM, con copia su Redis |
| Messaggi | Broadcast Owlbear e `/api/messages` |
| Collegamento token-scheda | Metadata del token |

- I metadata della stanza hanno un tetto di 14 kB in tutto (`src/roomMetadata.ts`): nelle voci dei turni solo dati piccoli.
- I permessi li applica solo il client. Non descriverli come una protezione (TE-20).
- Ciò che si disegna sui token è locale per ogni client: `scene.local` in `src/tokenStatus.ts`, con `syncAttached` e una firma `sig` che cambia quando il disegno va rifatto.

## Durante il lavoro

Dopo ogni modifica, solo sui file toccati:

```bash
npx vitest related <file> --run
npx tsc -b
npx eslint <file>
```

- `npx tsc --noEmit -p .` non controlla niente: il `tsconfig.json` principale ha `"files": []`.
- `tsc -b` non copre `api/`. Se la tocchi, usa anche `npx tsc --noEmit --module nodenext --moduleResolution nodenext --target es2022 --skipLibCheck --strict api/*.ts`. Gli import relativi lì vogliono `.js`.
- Nei test di `tokenStatus` azzera `scene.listeners` in `beforeEach`: altrimenti le istanze dei test precedenti ridisegnano tutto più volte.

## Provare in Owlbear

Le modifiche visibili si provano davvero, non solo con i test.

1. Avvia `npx vercel dev --listen 3000` in background. La porta è sempre 3000: l'estensione DEV carica il manifest da lì. Se è occupata, `vercel dev` passa alla 3001 senza dirlo: controlla prima.
2. Usa Brave con le tool `mcp__claude-in-chrome__*`, non il browser integrato.
3. Apri la stanza «The Solar Turn» e il pannello TavernExplorer con l'etichetta DEV.

**È la stanza vera della campagna.**

- Crea solo dati di prova tuoi e toglili alla fine. Non modificare quelli che trovi.
- Se sposti un token o cambi un valore, rimettilo com'era e controllalo con uno screenshot.
- Niente messaggi in chat senza chiederlo: li vedono tutti.

Per ogni popup nuovo guarda l'allineamento delle spunte e i due temi, Scuro e Chiaro.

## Commit e push

Solo quando l'utente lo chiede.

Guarda prima `git status`: nella cartella possono esserci modifiche di un'altra sessione o dell'utente. Aggiungi i tuoi file per nome, mai `git add -A`, e non toccare gli altri.

1. Suite completa `npx vitest run`, poi `npx eslint .` e `npm run build`.
2. Alza la versione nello stesso commit: `feat` la minor, tutto il resto la patch. I posti sono tre: `package.json`, `public/manifest.json` e il titolo «Limiti della versione» in `README.md`.
3. Aggiorna il README se cambia ciò che l'app fa, e il ticket in `.boardown/` se ce n'è uno.
4. Un commit per argomento, messaggio in inglese in stile Conventional Commits, direttamente su `main`.
5. Il push su `main` pubblica su Vercel: serve un sì esplicito. Dopo, controlla che il deploy sia riuscito.

## Nel resoconto

- In alto: cosa si compila ancora a mano e quando diventerà automatico.
- Cosa non è stato provato dal vivo, per esempio la vista di un giocatore.
