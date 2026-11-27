# Plugin Paseo: consumo di Google Colab

## Scopo
Vedere in **Usage** di Paseo il saldo delle unità di calcolo Colab, il consumo orario e le
macchine attive, per accorgersi subito di una macchina lasciata accesa. Il plugin deve poter
essere usato anche da altri (repository pubblico, in seguito e solo con il consenso dell'autore).

## Obiettivi e non obiettivi
- Mostra: saldo, consumo orario, macchine attive, ore rimaste stimate quando il consumo è > 0.
- Legge soltanto: non crea, ferma o modifica macchine.
- Non gestisce token: l'accesso è quello di `google-colab-cli`.
- Nessun dato personale o percorso del singolo utente nel repository.

## Approcci considerati
1. **Eseguire `colab usage` e leggerne il testo** (scelto): strumento ufficiale, nessun token
   gestito dal plugin. Il formato del testo può cambiare tra versioni.
2. Chiamare direttamente l'indirizzo interno di Google: richiede di gestire i token.
3. Leggere la pagina web di Colab: fragile.

## Vincoli
- Paseo 0.11 o successivo (fonti usage per plugin). Verificato qui con 0.18.0.
- `google-colab-cli` 0.8.0: Linux e macOS. Su Windows si passa da WSL (non dichiarato da Google).
- Nessuna scheda se lo strumento non è installato.
- Il comando non deve restare in attesa di input (stdin chiuso) e deve finire entro 15 secondi
  (Paseo concede 20 secondi a ogni lettura).
- Su WSL non c'è un portachiavi: l'utente ha scelto il salvataggio del token in un file in chiaro
  (`keyrings.alt`). Il README deve dirlo, con il rischio e come revocare l'accesso.

## Decisioni lasciate a chi sviluppa
- Variabili d'ambiente per scegliere distribuzione WSL e percorso del comando.
- Testi mostrati in caso di errore.

## Verifica da fare nella prova reale
- Il formato di `colab usage` (letto nel codice 0.8.0, non ancora osservato dal vivo).
- Che un file di token salvato dopo l'accesso venga riletto senza richiedere di nuovo il login.
