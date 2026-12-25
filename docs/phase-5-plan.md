# Fase 5: persone

Si entra nell'app con il proprio account di Home Assistant. L'app sa quali telefoni sono di chi e, per quanto si può, dove si trova ognuno in casa.

## Cosa c'è già in Home Assistant

Le persone, i loro account, i telefoni con l'app installata e chi li usa. L'app non lo chiede di nuovo: lo legge. Il FRITZ!Box dice anche a quale punto Wi-Fi è collegato ogni dispositivo (attributo `connected_to` dei suoi `device_tracker`).

## Accesso

- **Quando serve.** Con Home Assistant configurato l'accesso è obbligatorio per tutto: pianta, modello, stati, comandi. `LOGIN=off` lo toglie. Senza Home Assistant non c'è nessuno a cui chiedere chi sei: l'app risponde solo dal computer su cui gira.
- **Come.** OAuth 2 di Home Assistant con PKCE: il pulsante porta alla sua pagina di accesso, la password non passa mai dall'app. `HA_PUBLIC_URL` è l'indirizzo di Home Assistant per il browser, se è diverso da `HA_URL`.
- **`client_id`** è l'indirizzo con cui il browser vede l'app. Viene dall'intestazione `Origin` di `POST /api/login`, quindi dietro Cloudflare non va configurato niente.
- **Andata e ritorno.** `POST /api/login` risponde con l'indirizzo di Home Assistant e lascia per 10 minuti un cookie `HttpOnly`, `SameSite=Lax` con `state`, verificatore PKCE, indirizzo dell'app e stanza da riaprire. `GET /login/callback` confronta `state`, scambia il codice dal server, chiede `auth/current_user` e apre la sessione.
- **Sessione.** Un numero casuale di 32 byte in un cookie `HttpOnly`, `SameSite=Strict`, `__Host-` e `Secure` quando l'indirizzo è https. Dura 400 giorni e si rinnova a ogni apertura. Nel database c'è solo la sua impronta SHA-256. Un cookie avuto con l'https non vale senza, e viceversa.
- **Chi decide è Home Assistant.** L'app tiene il `refresh token` di ogni sessione, cifrato con una chiave ricavata dal cookie: con il solo database, o una sua copia, non si apre. Ogni 10 minuti d'uso lo ripresenta e richiede chi è: nome e ruolo si aggiornano; se l'account è stato tolto, disattivato, o l'accesso è stato revocato dal profilo di Home Assistant, la sessione finisce, compresi gli eventi già aperti. Finisce solo con un rifiuto esplicito: se Home Assistant non risponde, o risponde altro, la sessione resta e si riprova dopo un minuto.
- **Uscire** cancella la sessione, revoca il token in Home Assistant e toglie dal browser la pianta tenuta in memoria.
- **Tentativi.** Dopo 5 codici rifiutati in 10 minuti chi li manda aspetta, e solo lui. Home Assistant può bandire un indirizzo che sbaglia spesso: dopo ogni rifiuto l'app si collega un attimo con il suo token, e il conto riparte da zero.
- **Senza password no.** Gli accessi `trusted_networks` di Home Assistant sono rifiutati: per lui la rete fidata sarebbe quella dell'app, non quella di chi entra.
- **Un limite.** Un account che Home Assistant accetta «solo dalla rete locale» attraverso l'app entra da ovunque: per lui la richiesta arriva dall'app. È scritto nel README.

## Chi può fare cosa

Chi è amministratore in Home Assistant può modificare, importare ed esportare. Gli altri vedono la casa e comandano i dispositivi. Sul server vale il contrario di un elenco di divieti: c'è l'elenco di ciò che può chiamare chiunque, tutto il resto vuole un amministratore.

## Persone e telefoni

- **I telefoni** assegnati alla persona in Home Assistant compaiono da soli.
- **Altri dispositivi** li aggiunge un amministratore, dal proprio account: serve soprattutto per dire quale nome ha il telefono nella rete Wi-Fi. Un dispositivo è di una persona sola.
- **I punti Wi-Fi** sono oggetti della casa: nella scheda di router e ripetitori si sceglie il nome che hanno nella rete.
- **Dove si trova**, dal più preciso:
  1. la stanza, se un sensore dello stesso dispositivo ha come stato il nome della sua area (il «Bermuda Tracker», con ricevitori Bluetooth);
  2. il punto Wi-Fi a cui è collegato;
  3. in casa o fuori, come dice Home Assistant.
- **Riservatezza.** In casa o fuori lo vedono tutti, come in Home Assistant. Stanza e punto Wi-Fi li vedono gli altri solo se la persona lo sceglie nel suo account: nessuno lo decide per lei, nemmeno un amministratore. I telefoni li vedono solo la persona e gli amministratori. Coordinate e nomi delle altre zone non arrivano mai alla pagina.

## Dati

| Tabella          | Contenuto                                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------------------------- |
| `session`        | impronta del cookie, id e nome dell'account, amministratore, `client_id`, token cifrato, ultimo controllo. |
| `account`        | id dell'account, se mostra agli altri la stanza                                                            |
| `account_device` | id dell'account, `device_tracker` aggiunto nell'app, id nel registro di Home Assistant                     |

Queste tre tabelle parlano delle persone, non della casa: non escono con l'esportazione, e un'importazione non le tocca. Le copie di sicurezza non contengono le sessioni: chi ne rimette una fa accedere di nuovo tutti.

Il punto Wi-Fi è un campo della scheda (`Casa.AccessPoint`): annulla, cronologia, copie ed esportazione valgono già.

## File

| Dove                                                        | Cosa                                                                          |
| ----------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `server/auth/identity.ts`                                   | le domande a Home Assistant: indirizzo di accesso, scambio, controllo, revoca |
| `server/auth/sessions.ts`                                   | sessioni nel database, cifratura, controllo ogni 10 minuti                    |
| `server/auth/routes.ts`                                     | `/api/login`, `/login/callback`, `/api/logout`                                |
| `server/auth/accountRoutes.ts`                              | `/api/me`, `/api/people`, `/api/trackers`, `/api/access-points`               |
| `server/auth/guard.ts`, `cookies.ts`                        | chi può chiamare cosa, cookie                                                 |
| `server/ha/people.ts`                                       | persone, dispositivi, posizione                                               |
| `web/SignIn.tsx`, `web/AccountDialog.tsx`, `web/People.tsx` | pagina di accesso, account, persone                                           |

## Prove

- Unità e API: ogni rifiuto (senza cookie, `state` diverso, codice già usato, account tolto, non amministratore), sessione che sopravvive a Home Assistant spento, eventi chiusi dopo la revoca, esportazione senza sessioni, importazione che non fa uscire.
- Browser: accesso, uscita, ritorno alla stanza, sessione scaduta mentre si usa l'app, account non amministratore, telefono scelto, posizione che si sposta sulla casa.
- Mai con account veri: il finto Home Assistant ha una sua pagina di accesso.

## Non in questa fase

Preferenze e accessi rapidi per persona, comandi eseguiti a nome di chi li dà, avvisi quando qualcuno arriva.
