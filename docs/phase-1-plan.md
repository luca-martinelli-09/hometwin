# Fase 1: piano di costruzione

**Obiettivo:** un container che, con un volume vuoto, mostra la vista Casa con i dati presi dal database.
**Progetto di riferimento:** [design.md](design.md). Se i due documenti non concordano, vale il progetto.

## Decisioni comuni

- Un solo `package.json`. Node 24 esegue direttamente i file `.ts` del server: niente compilazione, solo controllo dei tipi (`erasableSyntaxOnly`).
- In inglese: nomi di file e cartelle, funzioni, variabili, tabelle, API, chiavi dei file, commenti. In italiano solo i testi a schermo e i documenti. I file Python che arrivano da `modello/` restano per ora come sono; quelli nuovi del generatore sono in inglese.
- SQLite con `better-sqlite3` e Drizzle. Le tabelle nascono nella fase che le usa: `ha_link` nella 2; `property` e `change` nella 3.
- Dopo la prima importazione nome, nota, tasti e comandi appartengono all'app. Il resto si aggiorna dal pacchetto.
- Un tratto di parete si riconosce da stanza e nome (`living-room/tv`; i ripetuti `living-room/pillar~2`), non dal numero d'ordine: resiste ai cambi di contorno.
- Modelli glTF delle placche e ingombri entrano nel pacchetto nella fase 3, con chi li usa.
- La luce accesa o spenta resta nel browser, come oggi, fino alla fase 2.

## Passi

| #   | Cosa                                      | File                                                         | Prova                                                                                                                                                                                 |
| --- | ----------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `generator/` come unica fonte, senza foto | `generator/`                                                 | i controlli di oggi passano dalla cartella nuova                                                                                                                                      |
| 2   | Tratti di ogni oggetto nei livelli        | `generator/bake.py` → `pieces`                               | ogni vertice appartiene a un solo tratto                                                                                                                                              |
| 3   | Pacchetto del modello                     | `generator/export_package.py`, `generator/ifc.py` → `model/` | conteggi uguali a `page_data.py`; ogni modello ha una classe IFC; gli `IfcBuildingElementProxy` sono elencati                                                                         |
| 4   | Schema del pacchetto e identificativi     | `shared/housePackage.ts`, `shared/ifcGuid.ts`                | pacchetto vero accettato, pacchetto rovinato rifiutato; GUID di 22 caratteri, stabili                                                                                                 |
| 5   | Schema, migrazioni, copie                 | `server/db/*`                                                | volume vuoto; migrazione nuova conserva i dati; migrazione che fallisce non li tocca; restano 14 copie                                                                                |
| 6   | Importazione                              | `server/importModel.ts`                                      | database uguale al pacchetto; seconda importazione senza cambi; nome cambiato a mano resta; oggetto sparito segnato come rimosso, e torna se ricompare; errore a metà = niente cambia |
| 7   | API e file                                | `server/app.ts`, `server/index.ts`                           | `/api/health`, `/api/house`, livelli compressi, intestazioni di sicurezza, 404                                                                                                        |
| 8   | Vista Casa                                | `web/`                                                       | stessa logica di oggi per nomi, conteggi, luci, ora, meteo; prova nel browser                                                                                                         |
| 9   | Docker                                    | `Dockerfile`, `compose.yaml`, `.env.example`                 | volume vuoto, riavvio, utente senza privilegi, controllo di salute                                                                                                                    |

## Casi facili da sbagliare

- Pacchetto incompleto o di formato diverso: il server non parte e dice perché; i dati restano com'erano.
- Due avvii ravvicinati o spegnimento durante l'importazione: tutto o niente.
- Browser senza WebGL o rete che cade mentre si scarica un piano: messaggio chiaro e "Riprova".
- Memoria del browser vuota, rovinata o con lampade che non esistono più.
- Meteo non raggiungibile: la casa funziona lo stesso.

## Dopo la rilettura del 24 dicembre 2026

Corretto: copie di sicurezza che un riavvio continuo poteva scacciare, pacchetto del modello incompleto accettato, piano che spariva durante lo scaricamento, geometria nella cache condivisa, avvio bloccato da una copia giornaliera fallita, pareti rimosse (ora restano, segnate), testo poco leggibile all'alba e al tramonto, meteo fermo dopo la sospensione del computer.

Da tenere presente nella fase 3 (editor):

- Un oggetto può poggiare su uno rimosso: in lettura si ignora l'appoggio.
- I codici degli oggetti aggiunti dall'app iniziano con `app/`, così non coincidono mai con quelli di un modello nuovo.
- Una lampada nuova del modello non ha tasti che la comandano: l'editor la mostra tra quelle da collegare.
- `shifted` e `unplaced` nel riepilogo dell'importazione: gli oggetti messi dall'app su una parete che si è spostata o non c'è più. L'editor li elenca.
- La vista 3D si gira solo con mouse e dita; stanze e lampade si raggiungono anche da tastiera.
