# HomeTwin

Gemello digitale della casa: piani, stanze e luci in 3D, con ora, sole, stagione e meteo veri.
Mostra e comanda i dispositivi di Home Assistant collegati agli oggetti della casa.
Progetto completo: [docs/design.md](docs/design.md). Fatte le fasi 1, 2, [2b](docs/phase-2b-plan.md), [3](docs/phase-3-plan.md), l'editor, e [5](docs/phase-5-plan.md), le persone.

## Avviare

```bash
docker compose up -d --build
```

Poi apri http://127.0.0.1:8080. La prima volta l'app è vuota: premi **Importa** e scegli `model/model.house`, oppure una copia esportata.

L'app si chiama HomeTwin: per un altro nome, nel browser e sotto l'icona del telefono, scrivilo in `APP_NAME` nel file `.env`. Se l'app è già installata, il telefono può metterci qualche giorno a cambiarlo: per averlo subito reinstallala.

La porta risponde solo dal computer su cui gira: da fuori si passa da Cloudflare, che mette l'https. Collegata a Home Assistant, l'app chiede a tutti di accedere; prima di allora si apre solo da quel computer.

L'immagine Docker e il repository contengono solo il programma. La pianta della casa sta nei file `.house`, in `model/` e in `generator/`, che su git non vanno: esistono solo su questo computer, quindi fanne una copia a parte. Su un altro computer copia `model.house` a mano, oppure usa una copia esportata. Serve anche per `npm run test:e2e`.

## Home Assistant

Copia `.env.example` in `.env`, scrivi `HA_URL` e `HA_TOKEN` e riavvia:

```bash
docker compose up -d
```

- `HA_URL` è l'indirizzo completo, meglio con l'IP: per esempio `http://192.168.1.10:8123`. Usa la porta che vedi nel browser quando apri Home Assistant. Se l'app gira su un server fuori casa, serve un indirizzo che quel server possa raggiungere.
- `HA_TOKEN` è un token di lunga durata. Crea in Home Assistant un utente apposta, non amministratore; entra con quell'utente, apri il suo profilo, scheda Sicurezza, e crealo lì.
- Se Home Assistant ha un certificato fatto in casa, in `compose.yaml` vanno aggiunti il file dell'autorità che lo ha firmato, come volume, e `NODE_EXTRA_CA_CERTS` con il suo percorso.

Gli stati arrivano in tempo reale: è Home Assistant ad avvisare a ogni cambiamento, senza polling. Ogni 30 secondi l'app controlla che la linea sia viva; se cade si ricollega da sola e rilegge tutto.

Poi nella pagina: matita in alto, entra in una stanza, **Collega**. Compaiono solo i comandi che il dispositivo dice di avere. Se il token è sbagliato l'app smette di provare, perché Home Assistant potrebbe bloccarla: correggilo e riavvia.

Un oggetto può avere più collegamenti. **Aggiungi un sensore** gli affianca consumo, energia, luminosità o altre letture, anche di un altro dispositivo: il valore è in tempo reale e, premendolo, si apre il grafico del giorno, della settimana o del mese. I grafici arrivano dallo storico di Home Assistant: quanto indietro si va dipende da quanto ne conserva. **Aggiungi (tripla o ciabatta)** mette più dispositivi sulla stessa presa, ognuno con la sua riga.

**Chiedi conferma**, nel riquadro del collegamento, decide per ogni dispositivo se l'app deve chiedere prima di comandarlo. Se non scegli, chiede sempre per i relè collegati a citofono e porte, prima di aprire i portoni, prima di accendere il forno e prima di spegnere computer e router.

Una telecamera collegata mostra una foto ogni pochi secondi; toccandola si apre grande con il video. Se non dà foto, si parte direttamente dal video. Il video passa dal server dell'app, quindi funziona anche da fuori e non serve l'indirizzo della telecamera.

## Accesso e persone

Si entra con il proprio account di Home Assistant. La password si scrive solo nella pagina di Home Assistant, l'app non la vede; poi quel browser resta dentro.

- **Chi può fare cosa.** Gli amministratori di Home Assistant modificano, importano ed esportano. Gli altri guardano la casa e la comandano.
- **Togliere l'accesso a qualcuno.** Disattiva il suo account in Home Assistant, oppure togli l'app dagli accessi nel suo profilo (scheda Sicurezza): entro dieci minuti è fuori.
- **Da fuori casa** il browser deve poter aprire la pagina di Home Assistant. Se l'indirizzo non è quello di `HA_URL`, scrivilo in `HA_PUBLIC_URL`. Se funziona solo da casa, ognuno accede una volta da lì.
- **Attenzione:** un account che in Home Assistant «può accedere solo dalla rete locale», dall'app entra anche da fuori.
- **Prima di esporre l'app** collega Home Assistant: finché manca, l'app risponde solo a chi la apre con l'indirizzo di quel computer. Davanti deve starci Cloudflare, o un altro proxy che lasci passare l'indirizzo chiesto (`Host`) e quello di chi chiede (`X-Forwarded-For`).
- **Una copia rimessa a posto** non fa entrare nessuno: ognuno accede di nuovo.

In cima ai comandi ci sono le persone di Home Assistant: in casa o fuori e, quando si sa, dove. Si vedono anche accanto al nome della stanza. La stanza la vedono gli altri solo se lo scegli tu, dal tuo account (il tondo con le iniziali).

- **In casa o fuori**: funziona da subito, con l'app di Home Assistant sul telefono.
- **La zona**, dal Wi-Fi (con un FRITZ!Box): in Home Assistant attiva il `device_tracker` del telefono, che di solito nasce disattivato; nell'app un amministratore lo aggiunge alla persona, dal proprio account; poi nella scheda di router e ripetitori scegli il loro nome nella rete Wi-Fi. Dice a quale punto è collegato il telefono, che non sempre è il più vicino.
- **La stanza**, dal Bluetooth: servono dei ricevitori (per esempio ESP32 con ESPHome) e l'integrazione Bermuda. Il telefono da aggiungere alla persona è il suo «Bermuda Tracker».

**Se Home Assistant è rotto** chi è già dentro continua a usare l'app, ma non entra nessun altro. `LOGIN=off` nel file `.env` toglie l'accesso: chiunque raggiunga l'app usa la casa. Fallo solo se davanti c'è Cloudflare Access, o se la porta si apre solo da quel computer. Lo stesso vale per una versione dell'app più vecchia di questa.

## Spostarla su un server

Compose da incollare, file della casa da importare e istruzioni sono in `../casa-server`; il programma è l'immagine pubblicata da GitHub. Restano indietro gli accessi (si rientra una volta) e le scelte di ogni browser: tema, lingua, stanza di partenza.

Davanti all'app puoi tenere anche Cloudflare Access: si passa prima da lì, poi da Home Assistant. Quando scade, l'app riporta alla sua pagina e avvisa se un comando non è partito.

Per portare altrove i dati di un'app già in uso: **Esporta** da una, **Importa** nell'altra.

## Pubblicare una versione

A ogni release su GitHub l'immagine Docker esce da sola su `ghcr.io`, per PC (`amd64`) e ARM a 64 bit (`arm64`). Prima passano i controlli, i test e una prova di avvio su tutti e due i processori: se qualcosa non va, non esce nulla. Gli stessi controlli girano a ogni modifica di `main`.

Il numero della release dà il nome all'immagine: `v1.2.3` diventa `1.2.3`, `1.2` e `latest`. Una pre-release tiene solo il suo numero. I numeri sono sempre tre, altrimenti l'immagine non esce.

```bash
gh release create v0.1.0 --generate-notes
```

Con un repository privato anche l'immagine è privata. Per scaricarla, il server deve entrare una volta con un token GitHub «classic» che ha solo il permesso `read:packages`:

```bash
docker login ghcr.io -u NOME-GITHUB
```

Tieni privato il repository: nei documenti e nelle prove ci sono i nomi delle stanze e qualche misura.

## Usare

- **Accessi rapidi** (in cima ai comandi, **Aggiungi** o **Modifica**): scegli stanze, luci, dispositivi e scene di Home Assistant, con nome, icona e forma tuoi. Sono uguali su ogni schermo.
- **Ora e meteo**: tocca l'orologio per vedere la casa in un altro momento, stagione o meteo. Cambia solo il disegno, mai i dispositivi.
- **Stufa e camino**: toccali per accendere il fuoco nel disegno. Se li colleghi a un dispositivo di Home Assistant seguono quello. Un PC collegato alla sua presa accende anche lo schermo.
  Il meteo vero arriva da Home Assistant, se ha un'entità `weather`; se manca o non risponde per due minuti, da Open-Meteo (con coordinate arrotondate a circa 10 km). La neve a terra la dice sempre Open-Meteo, perché Home Assistant non la conosce.
- **Orologi**: quelli appesi in cucina e in taverna segnano l'ora mostrata dall'app, quella vera o quella scelta.
- **Ricerca**: la casella in alto, sempre in vista; i risultati compaiono lì sotto. Da tastiera, `/` oppure Ctrl+K.
- **Indietro** (del telefono o del browser) annulla l'ultimo passo: chiude una finestra o la ricerca, torna alla stanza o al piano di prima. Dalla schermata con cui hai aperto l'app si esce.
- **Schede**: premi un oggetto sulla casa per leggere la sua scheda, per esempio l'indirizzo IP del router. Compare solo se ha qualcosa da dire.
- **Tema, lingua e stanza di partenza**: nelle impostazioni, per ogni browser. All'inizio la lingua è quella del browser.
- **Installare**: dal menu del browser, "Installa app" o "Aggiungi a schermata Home". Da un altro dispositivo serve l'https.

## Modificare la casa

Matita in alto, entra in una stanza e tocca un oggetto, nell'elenco o sulla casa. Ogni modifica si salva da sola e si vede subito anche nelle altre pagine aperte.

- **Nome, note e scheda**: marca, modello, numero di serie, data di acquisto, link, indirizzo IP e campi tuoi.
- **Posizione**: trascina l'oggetto, oppure scrivi le misure in centimetri dall'angolo, dalla parete e da terra. Ciò che ci sta sopra lo segue, anche se ce l'hai messo tu. All'aperto un oggetto lasciato fuori dal balcone scende a terra. Se tocca qualcosa o ostacola una porta l'app avvisa, ma lascia fare. Si spostano mobili, elettronica, prese e interruttori; porte, finestre, sanitari, termosifoni, lampade fisse e mobili su misura no. Un oggetto resta nella sua stanza.
- **Placche**: aggiungi una presa o un interruttore, scegli da 1 a 7 posti, cosa c'è in ognuno e quali luci accende ogni tasto.
- **Nascondere** un oggetto temporaneo: nell'editor resta in trasparenza, fuori dall'editor non c'è, né sulla casa né nella ricerca. Si nasconde anche ciò che ci sta sopra. Collegamenti e accessi rapidi restano e tornano quando lo mostri di nuovo.
- **Nascondere una persona**, per esempio un account di sistema di Home Assistant: nella pagina di un piano, sotto **Persone**. Vale per tutti; solo gli amministratori la vedono ancora, nell'editor.
- **Togliere**: niente si cancella. In fondo alla stanza c'è ciò che hai tolto, da rimettere. Ciò che stava su un mobile tolto scende sul pavimento.
- **Se un salvataggio non riesce**, il testo resta nel campo con scritto «Non salvato» e il pulsante per riprovare.
- **Annulla e cronologia**: una modifica alla volta, dalla più recente di ogni oggetto.

Spostando, nascondendo o togliendo un oggetto la luce e l'ombra intorno restano com'erano: l'app dice quanti oggetti aspettano il [ricalcolo della casa](#ricalcolare-luce-e-ombre).

## Copie di sicurezza

**Esporta** (matita in alto, in fondo alla pagina di un piano) scarica un file `.house` con tutta la casa: modello 3D, nomi, note, schede, spostamenti, tasti, collegamenti e cronologia. Accessi, telefoni aggiunti, persone nascoste e scelte delle persone restano sul server. Importata, una copia così sostituisce tutto; prima l'app chiede conferma. **Importa** lo rimette, qui o su un altro server. I file `.casa` fatti prima si importano ancora. Il token non c'è dentro: sul server nuovo va riscritto `.env`.

Da sola l'app tiene anche delle copie dei soli dati nel volume `casa-data`, cartella `/data/backups`, le ultime 14 di ciascun tipo:

- `daily-…db`: una al giorno;
- `before-update-…db`: prima di ogni aggiornamento e di ogni importazione che sostituisce i dati.

Sono sullo stesso disco dell'app. Per portarle fuori:

```bash
docker compose cp casa:/data/backups ./copie
```

Anche queste si rimettono con **Importa**, se il modello 3D è quello di adesso o quello subito prima: gli altri l'app non li tiene più. Se l'app non parte più, ferma tutto e rimetti la copia a mano:

```bash
docker compose stop
docker compose run --rm --no-deps casa sh -c 'cp /data/backups/NOME-DELLA-COPIA.db /data/casa.db && rm -f /data/casa.db-wal /data/casa.db-shm'
docker compose up -d
```

Per poter tornare alla versione precedente dell'app, mettila da parte **prima** di aggiornare:

```bash
docker tag casa:local casa:previous
```

Per tornare indietro rimetti al suo posto la versione di prima, poi la copia `before-update-…` con i tre comandi qui sopra:

```bash
docker tag casa:previous casa:local
```

## Cambiare il modello 3D

`generator/` è la fonte del modello ([guida](generator/README.md)). Servono Blender, Python con numpy, Node e circa 6 minuti.

```bash
bash generator/page/build.sh
```

Rifà anche `model/model.house`: importalo dalla pagina. Cambia solo il modello: nomi, note, schede, spostamenti, tasti e collegamenti fatti nell'app restano.

### Ricalcolare luce e ombre

Quando nell'editor c'è scritto che degli oggetti aspettano il ricalcolo:

1. nell'app, **Esporta**;
2. sul portatile dai al generatore il file scaricato:

   ```bash
   bash generator/page/build.sh ~/Scaricati/house-2026-12-25.house
   ```

3. nell'app, **Importa** `model/model.house`: dice per quanti oggetti la luce è ricalcolata.

Tornano nel modello posizioni, prese e interruttori aggiunti o cambiati. Ciò che hai tolto o nascosto resta nel modello ma non fa più ombra: se lo rimetti si vede subito, e l'ombra torna al ricalcolo dopo. Nomi, note, schede, tasti e collegamenti restano nell'app.

Mentre il calcolo gira puoi continuare a usare l'app: ciò che cambi, annulli o rimetti a posto dopo l'esportazione vale più del modello nuovo, e aspetta il ricalcolo successivo.

Le posizioni assorbite dal modello non si annullano più dalla cronologia: per tornare indietro sposta di nuovo l'oggetto. I dati della casa di prima restano in `generator/backups/`: per ripartire da lì rimetti al loro posto `house.json` e `rooms/`.

### Esportare in IFC

Per aprire la casa in Revit, ArchiCAD, Bonsai (Blender) e simili, per esempio per una ristrutturazione. Serve [`uv`](https://docs.astral.sh/uv/), che scarica da solo le librerie:

```bash
uv run generator/export_ifc.py
```

Scrive `model/house.ifc`: stanze con le aree, muri separati con le loro aperture, solai, porte, finestre, arredi, impianti ed esterni. Ogni oggetto dice se la misura è rilevata, presa dal disegno o stimata, e ogni placca dice quali luci comanda. Le modifiche fatte nell'app ci arrivano dopo aver ricalcolato luce e ombre, qui sopra. Come è fatto: [`docs/phase-6-plan.md`](docs/phase-6-plan.md).

## Sviluppare

```bash
npm ci --ignore-scripts
npm run build && npm start   # http://127.0.0.1:8080, dati in ./data
npm run dev                  # pagina con aggiornamento immediato, accanto a npm start
npm run fake-home            # Home Assistant finto: stampa HA_URL e HA_TOKEN da dare a npm start
npm run check                # tipi, stile e formattazione
npm run format               # sistema da solo stile e formattazione
npm run check:generator      # lo stesso per generator/: Python con Ruff (serve uv) e JavaScript, più le prove dei dati e del ritorno dall'app
npm test                     # logica, database, importazione, API
npm run test:e2e             # compila la pagina e la prova in Chrome
npm run db:generate          # nuova migrazione, dopo aver cambiato server/db/schema.ts
```

| Cartella     | Cosa contiene                                                 |
| ------------ | ------------------------------------------------------------- |
| `shared/`    | formato del pacchetto, identificativi IFC, risposte dell'API  |
| `server/`    | API, database, migrazioni, importazione, Home Assistant       |
| `web/`       | pagina React e vista 3D                                       |
| `generator/` | dati della casa, Blender, calcolo della luce                  |
| `model/`     | `model.house` fatto dal generatore, da importare nella pagina |
