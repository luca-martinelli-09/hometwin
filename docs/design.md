# HomeTwin: progetto della nuova app

Data: 24 dicembre 2026. Stato: approvato da Luca il 24 dicembre 2026.

## Perché

Oggi la casa vive in due pagine HTML e in file JSON sparsi. Serve un'app vera: un posto solo dove vedere la casa, comandare i dispositivi reali con Home Assistant e tenere in ordine prese, interruttori, mobili e i loro dati.

## Cosa fa

1. **Casa**: la vista 3D di oggi (`gemello.html`): piani, stanze, luci accese, ora, stagione e meteo veri.
2. **Modifica**: un editor minimo.
   - Nome, note e scheda di ogni oggetto (marca, modello, numero di serie, data di acquisto, link, campi liberi).
   - Prese e interruttori: spostarli lungo la parete, aggiungerli, toglierli, scegliere tipo e numero di tasti, dire quali luci comanda ogni tasto.
   - Mobili: spostarli e ruotarli sul pavimento. Ciò che ci sta sopra (TV, lampada, stampante) li segue.
   - Collegare un oggetto a una o più entità di Home Assistant cercandole per nome o stanza: chi lo comanda, i suoi sensori (consumo, temperatura, luminosità), le prese di una ciabatta.
   - Annulla e cronologia delle modifiche.
3. **Home Assistant**: stato in tempo reale e comandi.

## Cosa non fa

- Non modifica muri, stanze, porte, finestre, tetto e giardino, e non crea nuovi modelli 3D: quelle modifiche le fa Claude con il generatore Blender.
- Non gestisce utenti e password: si entra con l'account di Home Assistant.
- Non sostituisce le automazioni di Home Assistant.
- Nella prima versione non ha la visita "da dentro", le misure, le porte che si aprono, i mobili di prova e la scelta della specie delle piante. Restano in `casa.html`, che continua a funzionare com'è, senza ricevere le modifiche fatte nell'app. La specie resta visibile, ma non si cambia.

## Strade valutate

| Strada                                 | Esito                                                                            |
| -------------------------------------- | -------------------------------------------------------------------------------- |
| App nostra, con IFC come vocabolario   | **Scelta.** L'editor è piccolo e il valore sta nell'impianto e in Home Assistant |
| Sopra Pascal, editor open source (MIT) | Scartata: il suo punto forte sono muri e tetti, che qui non si modificano        |
| File IFC come archivio                 | Scartata: scomodo da modificare dal vivo                                         |

## Standard

| Cosa                                   | Standard                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------- |
| Classi degli oggetti                   | IFC 4.3 (`IfcSpace`, `IfcFurniture`, `IfcLightFixture`, `IfcOutlet`, `IfcSwitchingDevice`…) |
| Identificativi                         | GUID IFC di 22 caratteri, più il codice leggibile di oggi (`study/switch-03`)               |
| Modelli 3D dei pezzi che si aggiungono | glTF 2.0                                                                                    |
| Dispositivi, aree, piani e capacità    | Registri e attributi di Home Assistant                                                      |
| Aspetto                                | Material 3 Expressive                                                                       |
| Codice, tabelle e API                  | Nomi in inglese; interfaccia in italiano                                                    |

Corrispondenze principali (assegnate a ogni modello del catalogo, perché un tipo di oggi può contenere cose diverse):

| Oggi                                     | IFC                                                               |
| ---------------------------------------- | ----------------------------------------------------------------- |
| presa; presa TV; presa telefono          | `IfcOutlet` `POWEROUTLET`; `AUDIOVISUALOUTLET`; `TELEPHONEOUTLET` |
| tasto interruttore; tasto pulsante       | `IfcSwitchingDevice` `TOGGLESWITCH`; `MOMENTARYSWITCH`            |
| lampada                                  | `IfcLightFixture`                                                 |
| mobile, sedia, tavolo, letto, armadio…   | `IfcFurniture` con il tipo più vicino                             |
| porta; finestra; scala; ringhiera        | `IfcDoor`; `IfcWindow`; `IfcStairFlight`; `IfcRailing`            |
| cancello                                 | `IfcDoor` con tipo `GATE`                                         |
| sanitario; termosifone; elettrodomestico | `IfcSanitaryTerminal`; `IfcSpaceHeater`; `IfcElectricAppliance`   |
| router, PC, stampante                    | `IfcCommunicationsAppliance`                                      |
| pianta                                   | `IfcGeographicElement` `VEGETATION`                               |
| tutto ciò che non ha una classe adatta   | `IfcBuildingElementProxy`, elencato dall'importazione             |

L'esportazione in un file `.ifc` la fa il generatore: [`phase-6-plan.md`](phase-6-plan.md).

## Tecnologia

- **Linguaggio**: TypeScript, Node 24.
- **Server**: Fastify; Zod per convalidare ogni dato in ingresso.
- **Database**: SQLite con Drizzle.
- **Pagina**: React e Vite; three.js con il codice della vista di oggi, portato in TypeScript.
- **Interfaccia**: componenti `@m3e/react`, Tailwind solo per l'impaginazione, con i colori Material come variabili CSS. m3e è mantenuta quasi da una persona: i suoi componenti si importano da un solo file nostro, così si possono sostituire.
- **Home Assistant**: `home-assistant-js-websocket`.
- **Prove**: Vitest e Playwright.

## Come è fatta

```
browser  --HTTP-->  server Node  --WebSocket-->  Home Assistant
         <--SSE---       |
                      SQLite (volume /data)

portatile: generatore Blender  -->  file .house  -->  importato dalla pagina
```

Un solo container. Il server serve la pagina, l'API e i file 3D. Lo stato dei dispositivi arriva al browser con Server-Sent Events; i comandi sono normali richieste POST.

### Dati

| Tabella        | Contenuto                                                                                                                                                                                                         |
| -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `level`        | i tre livelli del selettore più l'esterno; piano di Home Assistant abbinato                                                                                                                                       |
| `space`        | stanza: nome, livello, quota del pavimento, altezza, contorno, provenienza della misura, area di Home Assistant abbinata                                                                                          |
| `wall`         | tratti di parete di ogni stanza, numerati: i nomi si ripetono nelle curve. Prese e interruttori si appoggiano solo ai tratti dritti                                                                               |
| `product_type` | catalogo: classe e tipo IFC, dimensioni, nome, se si può spostare                                                                                                                                                 |
| `element`      | oggetto: codice, GUID, modello, stanza (vuota all'aperto), nome, nota, provenienza, su quale oggetto poggia, dati della luce (lumen, kelvin, colore, tonalità regolabile), specie della pianta, data di rimozione |
| `placement`    | posizione dell'oggetto: una riga dal modello e, se l'hai spostato, una dall'app                                                                                                                                   |
| `property`     | scheda dell'oggetto: gruppo, nome, valore                                                                                                                                                                         |
| `plate_module` | moduli di una placca in ordine: tasto, presa, cieco, TV, telefono, altro. Per i tasti: nome, interruttore o pulsante, funzione (per esempio campanello), confermato o ipotesi                                     |
| `key_control`  | quale tasto comanda quale luce                                                                                                                                                                                    |
| `ha_link`      | oggetto, eventuale modulo della placca, entità di Home Assistant; ruolo `control` (uno per oggetto o modulo) o `reading` (quanti servono)                                                                         |
| `change`       | cronologia: quando, cosa, prima e dopo                                                                                                                                                                            |

- Una posizione è una di queste due, in centimetri: **a parete** (tratto, distanza dall'angolo sinistro al bordo sinistro dell'oggetto, altezza della base, distacco dal muro) oppure **libera** (x, y, z, rotazione). Siepi e volumi del giardino non ne hanno.
- Tenere separate la posizione del modello e quella dell'app serve a tre cose: sapere di quanto spostare la geometria, annullare, contare gli oggetti da ricalcolare.
- Una placca può avere insieme tasti e prese, e una presa doppia due prese comandate a parte: per questo i collegamenti arrivano fino al modulo.
- Ingombri, zone delle porte e coordinate del sole non si modificano: restano nel pacchetto del modello, in sola lettura.
- Lo stato acceso o spento non si salva: la verità è in Home Assistant.
- Una stessa entità può essere collegata a più oggetti: le prime due luci del garage si accendono insieme.
- Un'entità si ricorda con l'identificativo del registro di Home Assistant, quando c'è: se in Home Assistant cambia nome, il collegamento resta.
- Togliere un oggetto lo segna come rimosso, quindi si può sempre ripristinare.

### Migrazioni e backup

- Ogni modifica allo schema è un file SQL numerato, creato con Drizzle e conservato nel progetto.
- All'avvio il server copia il database in `/data/backups`, applica le migrazioni mancanti e solo dopo accetta richieste. Se una migrazione fallisce non parte e lascia intatta la copia.
- Una copia al giorno, con le ultime 14 conservate. Il backup completo è il file esportato dalla pagina, oppure la cartella `/data`.

### Chi comanda sui dati

| Dato                                             | Chi decide                                    |
| ------------------------------------------------ | --------------------------------------------- |
| Forma, muri, stanze, catalogo, luce precalcolata | generatore Blender                            |
| Nomi, note, schede, tasti, comandi, collegamenti | app                                           |
| Posizione degli oggetti che si possono spostare  | app, se l'hai cambiata; altrimenti generatore |

Il **pacchetto del modello** contiene i dati di stanze e oggetti, la geometria con la luce, i tratti di ogni oggetto per ogni livello, gli ingombri e i modelli glTF delle placche. È un file `.house`, che si importa dalla pagina: l'app non sa nulla della casa e la sua immagine Docker contiene solo il programma. Su un volume vuoto la pagina chiede di importarne una.

### Un file per tutta la casa

Un file `.house` è un database SQLite. Quello fatto dal generatore contiene solo la tabella `model_file`, con il modello 3D. Quello esportato dall'app ha accanto tutto il database: nomi, note, tasti e collegamenti. L'app li riconosce da sola:

- **dal generatore**: cambia il modello 3D e conserva nomi, note, tasti e collegamenti;
- **esportato**: sostituisce tutto, dopo una conferma. Serve come backup e per spostare la casa su un altro server.

Prima di sostituire, l'app copia i dati di adesso nella cartella `backups`. Il file si controlla per intero prima di toccare qualcosa e i dati si cambiano tutti insieme oppure per niente. Un file fatto da una versione precedente dell'app viene aggiornato; uno di una versione più nuova viene rifiutato. Indirizzo e token di Home Assistant restano nelle variabili d'ambiente proprio per non finire in un file che gira.

Quando il modello 3D cambia:

1. dall'app si esporta la casa: il file contiene anche posizioni, aggiunte, rimozioni e oggetti nascosti;
2. sul portatile il generatore lo legge e rifà geometria, luce e pacchetto, circa 6 minuti;
3. si importa il nuovo file `.house` dalla pagina: il server fa una copia del database e importa tutto in un colpo solo, oppure niente.

Dopo l'importazione ciò che il modello ha già non risulta più "da ricalcolare". Gli oggetti tolti o nascosti restano nel modello, senza ombra: così si possono sempre rimettere.

L'importazione non cancella mai nomi, note, schede e collegamenti. Se un oggetto sparisce dal modello, resta segnato come rimosso e la pagina ne dice il nome; se torna, ritrova i suoi dati. Se sparisce la parete a cui era appoggiato un oggetto spostato nell'app, l'oggetto resta dov'è e la pagina dice di controllarlo.

### Vista 3D e mobili spostati

La luce è precalcolata in ogni punto del modello. Ogni oggetto occupa un tratto separato dei dati in ogni livello in cui compare; il generatore ne scriverà inizio e lunghezza accanto al codice.

- **Spostare un mobile** muove subito il suo tratto. Il mobile porta con sé la luce che aveva, e la vecchia ombra resta sul pavimento finché non si ricalcola. Lo stesso vale per una lampada: si sposta il corpo, non l'alone. L'app mostra quanti oggetti aspettano il ricalcolo.
- **Prese e interruttori spostati** si muovono allo stesso modo; quelli aggiunti, o a cui cambi il tipo, li disegna la pagina con le stesse misure del modello e prendono la luce dalla parete attorno.
- Si spostano solo mobili, sedie, tavoli, elettronica, lampade da tavolo e da terra, prese e interruttori. Porte, finestre, scale, sanitari, termosifoni, lampade a soffitto o a parete e ciò che è incassato restano fermi.
- I controlli di oggi (il mobile tocca qualcosa, blocca una porta) restano e avvisano senza impedire.
- I modelli si scaricano un piano alla volta, da 5 a 11 MB compressi, e restano in memoria nel browser.

## Home Assistant

Variabili d'ambiente:

| Variabile  | Uso                                                                                                            |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| `HA_URL`   | indirizzo, meglio con l'IP: `http://192.168.1.10:8123`. I nomi `.local` di solito non funzionano dentro Docker |
| `HA_TOKEN` | token di lunga durata; anche come file con `HA_TOKEN_FILE`                                                     |

Senza queste variabili l'app parte lo stesso e le luci si accendono solo nella pagina, come oggi.

- **Collegamento**: il server si connette, scarica piani, aree, dispositivi ed entità e riceve gli stati. Se cade la linea riprova da solo; nel frattempo la pagina lo dice e blocca i comandi.
- **Ricerca nell'editor**: per nome, stanza o tipo. Prima compaiono le entità adatte all'oggetto e quelle dell'area abbinata alla stanza.
- **Comandi**: il browser chiede "accendi l'oggetto X"; il server accetta solo oggetti collegati e azioni previste, con valori controllati. Il token non arriva mai al browser.
- **Lampade non collegate**: restano accendibili solo nella pagina, con la scritta "simulata".

I controlli dipendono da ciò che l'entità dichiara:

| Entità                    | Controlli                                                                                                                                                                                                    |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `light`                   | acceso/spento; intensità se `supported_color_modes` contiene qualcosa di diverso da `onoff`; tonalità con `color_temp`, tra il minimo e il massimo dichiarati; colore con `hs`, `xy`, `rgb`, `rgbw`, `rgbww` |
| `switch`, `input_boolean` | acceso/spento                                                                                                                                                                                                |
| `cover`                   | apri, chiudi, ferma e posizione, solo se dichiarati                                                                                                                                                          |
| `lock`                    | chiudi e apri                                                                                                                                                                                                |
| `climate`                 | temperatura desiderata e modalità dichiarate                                                                                                                                                                 |
| `sensor`, `binary_sensor` | solo lettura                                                                                                                                                                                                 |
| `camera`                  | una foto ogni 5 secondi, finché la si guarda                                                                                                                                                                 |
| `media_player`            | acceso/spento, volume, muto, riproduci, pausa, precedente, successivo e sorgente, solo se dichiarati                                                                                                         |
| altre                     | solo lo stato                                                                                                                                                                                                |

Una lampada comandata da un relè (`switch`) mostra quindi solo acceso e spento. Garage, cancelli e serrature chiedono conferma prima di aprire, il forno prima di accendersi, computer e router prima di spegnersi. Un'entità non disponibile appare come tale e non si può comandare.

Nella vista 3D una luce segue lo stato vero: spenta, accesa, intensità, tonalità e colore. Un tasto della parete non si collega a Home Assistant: serve a sapere chi comanda cosa. I collegamenti a un modulo valgono per le prese.

A un oggetto si collegano più entità, con tre ruoli:

- **comando** (`control`): una sola, quella che l'oggetto accende o regola;
- **lettura** (`reading`): quanti sensori si vuole (consumo, energia, luminosità, indirizzo IP), anche di un altro dispositivo. Il valore arriva in tempo reale; premendolo si apre il grafico di giorno, settimana o mese (`GET /api/history`), preso dallo storico di Home Assistant. L'app non ne tiene una copia;
- **ciabatta** (`plugged`): altri dispositivi sulla stessa presa, ognuno con la sua riga.

## Sicurezza

- La porta è pubblicata solo su `127.0.0.1`, oppure resta nella rete interna di Docker con il tunnel di Cloudflare: da fuori si passa sempre da Cloudflare, che mette l'https.
- Si entra con l'account di Home Assistant, per tutto: pianta, stati, comandi. Modifica, importa ed esporta solo chi lì è amministratore ([come](phase-5-plan.md)).
- Ogni richiesta è accettata solo dalla pagina stessa (`Sec-Fetch-Site`), anche quelle in lettura.
- Token solo da variabile o file, mai nei registri né nel database.
- Il container gira senza privilegi di amministratore, con il solo volume `/data` scrivibile.
- Foto e video della casa non entrano nel progetto né nell'immagine Docker.

## Cartelle

```
casa-app/
  server/      API, database, migrazioni, Home Assistant
  web/         pagina React e vista 3D
  shared/      schemi Zod e tipi comuni
  generator/   generatore Blender e dati della casa, senza foto
  docs/
  Dockerfile  compose.yaml  .env.example
```

All'inizio della fase 1 `generator/` diventa l'unica fonte del modello e `modello/` resta fermo come archivio. Da `generator/` si può ancora rigenerare `casa.html`.

## Fasi

Ogni fase finisce con qualcosa che si apre e si usa.

1. **Base**: pacchetto del modello, importazione, API, vista Casa, Docker, migrazioni e backup.
2. **Home Assistant**: connessione, abbinamento di piani e stanze, ricerca, collegamento, comandi, telecamera. Importazione ed esportazione di tutta la casa.
   - **2b**, [aggiunte dopo la prova](phase-2b-plan.md): video, ricerca, lingue e tema, ora e meteo a scelta, accessi rapidi e scene, tablet e telefono, app installabile.
3. **Editor**: schede, prese e interruttori, tasti e comandi, mobili, annulla e cronologia.
   - Insieme all'editor, chiesti dopo: sensori con valore attuale e grafico, più dispositivi sulla stessa presa, comandi della TV, scheda che si apre premendo l'oggetto, stanza di partenza, altre icone.
4. **Ritorno al modello** ([piano](phase-4-plan.md)): scarico delle modifiche e ricalcolo con le nuove posizioni.
5. **Persone** ([piano](phase-5-plan.md)): accesso con l'account di Home Assistant e posizione delle persone in casa.
   - Accesso: Home Assistant fa da pagina di login (OAuth 2, senza registrare l'app). Il browser deve poterlo raggiungere, anche da fuori casa.
   - Insieme all'accesso, chiesti dopo: conferma scelta per ogni dispositivo, oggetti nascosti, transizioni, orologi che segnano l'ora.
   - Posizione: il telefono dice a Home Assistant solo a quale punto Wi-Fi è collegato, quindi al massimo la zona. La stanza la dà il Bluetooth: ricevitori ESP32 e l'integrazione Bermuda. L'app legge il sensore che ne esce.
6. Esportazione IFC. **Fatta.**

## Quando è fatta bene

- Una prova confronta il database con il pacchetto importato, senza perdite: oggi sono 22 stanze, 611 oggetti, 33 interruttori con 59 tasti e 67 collegamenti, 39 placche con prese e 57 lampade.
- La vista Casa mostra le stesse cose di `gemello.html` e resta intorno a 60 immagini al secondo sul portatile.
- Con un Home Assistant finto le prove coprono: luce solo accesa/spenta, con intensità, con tonalità, con colore; relè; entità non disponibile; linea caduta e ripresa.
- Un aggiornamento con una migrazione nuova conserva i dati; una migrazione che fallisce non li tocca.
- `docker compose up` con un volume vuoto chiede il file `.house` e, dopo averlo importato, mostra la casa funzionante.
- Una casa esportata e importata in un'app vuota è uguale all'originale.
- L'app si usa da telefono e da tastiera.

## Scelte mie, da correggere se non vanno

- Gli oggetti appoggiati seguono il mobile.
- Le lampade non collegate restano accendibili come simulazione.
- Cancelli, garage, serrature e ciò che è collegato al citofono chiedono conferma, se non si sceglie altro.
- La visita da dentro resta fuori dalla prima versione.
- Si parte dai nomi e dai comandi già nel modello: se nel browser hai fatto altre modifiche dopo l'ultimo file che mi hai mandato, vanno esportate prima.

## Rischi

- **m3e è giovane**: isolata in un file, sostituibile.
- **Home Assistant vero**: finché non c'è un indirizzo reale, tutto è provato solo con quello finto.
- **Server senza scheda grafica**: non è un problema per l'app; il ricalcolo della luce resta sul portatile.
