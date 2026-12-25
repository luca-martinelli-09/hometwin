# Fase 4: ritorno al modello

Ciò che si cambia nell'app torna nei dati del generatore, che ricalcola luce e ombre. È l'ultima parte del giro descritto nel [progetto](design.md) («Quando il modello 3D cambia»).

## Il giro

1. Nell'app **Esporta**: il file `.house` di sempre, che ora porta anche l'elenco delle modifiche.
2. Sul portatile `bash generator/page/build.sh casa.house`: corregge i dati della casa, poi rifà geometria, luce e `model/model.house` in circa 6 minuti.
3. Nell'app **Importa** `model/model.house`: dice quante modifiche sono state ricalcolate, e nell'editor non aspetta più niente.

## Pezzi

| Cosa                       | Dove                                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Elenco delle modifiche     | `server/modelChanges.ts`; `exportTo` lo scrive nella tabella `model_file` come `changes.json`                      |
| Correzione dei dati        | `generator/from_app.py`, prove in `generator/test_from_app.py`                                                     |
| Oggetti senza ombra        | `absent` in un elemento di `rooms/*.json`, in `bake.py`, nel pacchetto e nella tabella `element` (migrazione 0009) |
| Che cosa aspetta           | `Arrangement.relight`, `waiting` in `shared/edits.ts`                                                              |
| Risposta dell'importazione | `Imported.settled`                                                                                                 |

`changes.json`:

```json
{
  "format": 1,
  "model": "versione del modello nell'app",
  "moved": [
    { "id": "study/desk", "placement": { "kind": "wall", "wall": "study/window", "s": 40, "z": 0, "offset": 2 } }
  ],
  "absent": { "living-room/plant-01": "hidden", "study/chair": "removed" },
  "plates": [
    {
      "id": "study/added-plate-01",
      "space": "study",
      "name": "Presa",
      "size": [11.5, 1.6, 8],
      "placement": {},
      "modules": []
    }
  ]
}
```

## Decisioni

- **Un file solo.** Nessun pulsante nuovo: chi esporta la casa ha già tutto. Il generatore legge `changes.json` e non le tabelle del database, che cambiano da una versione all'altra.
- **Torna solo ciò che cambia il disegno**: posizioni, placche aggiunte o cambiate, oggetti tolti o nascosti. Nomi, note, schede, tasti e collegamenti restano nell'app, che li conserva a ogni importazione. Una placca aggiunta o cambiata porta con sé anche tasti e luci, perché senza non sta in piedi.
- **Tolti e nascosti restano nel modello, senza ombra.** Così si possono sempre rimettere, come promesso: tornano visibili subito e l'ombra al ricalcolo successivo. Fino ad allora contano fra ciò che aspetta. Vale anche per ciò che è nascosto insieme al mobile su cui sta.
- **Una placca nuova usa i modelli del catalogo** (`wall-plate-1-key`, `socket-1`, `blank-plate`…) con le sue misure e i suoi moduli, e tiene il codice che ha nell'app: così ritrova collegamenti e accessi rapidi.
- **Chi l'ha messo lì ha ragione.** Gli oggetti spostati hanno fonte `owner`: se escono dalla stanza o dalla parete il generatore avvisa e prosegue, come fa l'app.
- **Prima si controlla, poi si scrive.** La casa corretta si prova in una cartella a parte; se non regge non cambia niente. I file di prima restano in `generator/backups/`.
- **Ciò che non si può riportare** (un oggetto o una parete che nei dati non ci sono più) viene detto e resta com'è nell'app.
- **Gli spostamenti assorbiti non si annullano più**: la posizione di prima non esiste da nessuna parte. Si può sempre spostare di nuovo a mano.
- **`casa.html` e `gemello.html`** si rifanno con le posizioni nuove, ma mostrano ancora ciò che nell'app è tolto o nascosto.

## Fatta bene quando

Su una copia dei dati veri: un mobile spostato con ciò che ha sopra, uno tolto, uno nascosto, una placca aggiunta e una cambiata tornano nei dati; l'ombra è sotto il mobile nel posto nuovo e non più in quello vecchio; dopo l'importazione non aspetta più niente e collegamenti, accessi rapidi, schede e nascosti sono gli stessi; un secondo giro senza modifiche non cambia nessun file.
