# Fase 2: Home Assistant

Realizza la parte "Home Assistant" di [design.md](design.md). Nomi in inglese, testi a schermo in italiano.

## Pezzi

| File                                         | Cosa fa                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `shared/devices.ts`                          | tipi scambiati con la pagina: `Control`, `DeviceState`, `Device`, `Live`, `Command`, `Link`, `EntityMatch`                                             |
| `server/ha/client.ts`                        | connessione, stati, registri, comandi e foto della telecamera. Unico file che conosce il token                                                         |
| `server/ha/deviceState.ts`                   | funzione pura: stato di un'entità → testo e controlli che dichiara; comando → servizio di Home Assistant                                               |
| `server/ha/links.ts`                         | collegamenti nel database, abbinamento di piani e stanze, ricerca                                                                                      |
| `server/ha/live.ts`                          | stato di tutti gli oggetti collegati e avviso a chi ascolta                                                                                            |
| `server/ha/routes.ts`                        | `GET /api/events` (SSE), `POST /api/command`, `GET /api/camera`, `GET /api/links`, `GET /api/entities`, `POST` e `DELETE /api/links`, `PUT /api/areas` |
| `web/lib/live.ts`, `web/useLive.ts`          | un solo ascolto per pagina, comandi, valori provvisori mentre si trascina                                                                              |
| `web/lib/lamps.ts`                           | una lampada come si vede: simulata nella pagina o vera                                                                                                 |
| `web/DeviceRow.tsx`, `web/CameraPicture.tsx` | controlli dichiarati dal dispositivo, foto della telecamera                                                                                            |
| `web/EditPanel.tsx`, `web/EntityPicker.tsx`  | primo pezzo di "Modifica": abbinare la stanza, cercare e collegare                                                                                     |
| `server/transfer.ts`, `server/dataRoutes.ts` | tutta la casa in un file `.house`: `GET /api/export`, `POST /api/import`                                                                               |
| `web/HouseFile.tsx`                          | importa, esporta e schermata iniziale quando la casa non c'è ancora                                                                                    |
| `tests/fakeHome.ts`, `tests/demoHome.ts`     | Home Assistant finto, usato dalle prove e avviabile a mano                                                                                             |

Database: tabella `ha_link`; colonne `level.ha_floor_id` e `space.ha_area_id`, che l'importazione del modello non tocca.

## Decisioni

- **Telecamera: sì, con una foto ogni 5 secondi** finché la scheda è aperta e visibile. Funziona con ogni telecamera e ogni browser, passa dal tunnel e il token resta sul server. Le foto non si salvano. Il video continuo (HLS) si può aggiungere quando si conosce il modello della telecamera; WebRTC no, perché il browser dovrebbe raggiungere casa direttamente.
- **I controlli li decide il server** da ciò che l'entità dichiara. Il browser manda "oggetto, azione, valore", mai un servizio di Home Assistant.
- **Conferma** per aprire: serrature, coperture di tipo garage, cancello o porta, e qualunque comando su un oggetto che è una porta o un cancello, anche se dietro c'è un relè. Chiede anche il forno prima di accendersi, e computer e router prima di spegnersi. Se la stessa entità è collegata a più oggetti, o sta in un gruppo, vale la regola più severa. La pretende anche il server.
- **Cursori**: il comando parte al rilascio; mentre si trascina cambia solo la pagina. Sul telefono uno scorrimento verticale fa scorrere l'elenco e non cambia niente.
- **Richieste solo dalla pagina**: ogni chiamata a `/api` e `/model` deve avere `Sec-Fetch-Site: same-origin`. Copre anche la lettura (pianta, telecamera) da siti ostili e non richiede di configurare il nome del sito. Fuori da `localhost` serve quindi https, che con Cloudflare c'è.
- **Il ruolo lo decide il tipo di entità**: `sensor` e `binary_sensor` sono letture, quante servono; le altre comandano, una per oggetto o per presa.
- **Token rifiutato**: il server smette di provare, altrimenti Home Assistant può bloccare l'indirizzo. Si corregge `.env` e si riavvia.
- **Senza `HA_URL`** le luci restano simulate come nella fase 1, senza la scritta "simulata".

- **App separata dalla casa**: l'immagine Docker non contiene più il modello. All'inizio l'app è vuota e chiede il file `.house` (formato in [design.md](design.md)). Una copia completa sostituisce i dati solo dopo una conferma, chiesta anche dal server.
- **Il token resta fuori dal database**: così non finisce nelle copie né nei file esportati, che si spostano da un computer all'altro.
- **Linea muta**: la libreria di Home Assistant aspetta all'infinito un server che risponde e poi tace. Il server dell'app si dà 20 secondi, poi ricomincia da capo.

## Fatta bene quando

Con il finto: luce solo accesa/spenta, con intensità, tonalità, colore; relè; tapparella e portone; termostato; serratura; sensori; telecamera; entità non raggiungibile, rinominata, sparita; token sbagliato; linea caduta e ripresa. Da telefono e da tastiera.

## Fuori da questa fase

Schede, tasti, posizioni, annulla (fase 3). Codice delle serrature: se Home Assistant lo chiede, il comando va dato da lì.
