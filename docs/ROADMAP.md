# Portafoglio Pro 2.0 — Prototipo

## Regole di sicurezza
- Questo branch è sperimentale: `prototype`.
- Non pubblicare su GitHub Pages di produzione.
- Non modificare il Worker Cloudflare di produzione, le sue variabili, i secret, il KV o il cron.
- Le notifiche sono esclusivamente informative: non vengono inviati ordini al broker.
- La versione stabile resta sul branch `main` e sul branch di conservazione `stable/v1.0.0-2026-12-19`.

## Obiettivi
1. Portafoglio: quantità, PMC, controvalore, P&L, dividendi e storico.
2. Analisi tecnica: RSI, medie mobili, volatilità, supporti e resistenze.
3. Analisi fondamentale: risultati, multipli, valutazioni e rischi, con data e fonte.
4. Monitoraggio: alert configurabili, distinti chiaramente da ordini eseguiti.
5. Report: riepilogo giornaliero e notifiche, mantenendo isolato il servizio di produzione.

## Baseline iniziale delle posizioni
| Titolo | Quantità | PMC |
|---|---:|---:|
| Enel | 100 | €10,196 |
| Leonardo | 20 | €49,7425 |
| Brunello Cucinelli | 20 | €75,910 |

I valori sono il riferimento comunicato per il progetto; verificare sempre con l'utente prima di considerarli aggiornati.

## Prima fase — affidabilità
- Correggere dati di portafoglio precaricati non allineati.
- Separare gli alert dai comandi/ordini di negoziazione.
- Isolare le preferenze locali del prototipo da quelle della versione stabile.
- Rendere visibile fonte, timestamp e possibile ritardo delle quotazioni.
- Non mostrare dati storici incorporati come se fossero aggiornati in tempo reale.

## Stato
Avvio del prototipo. Le funzioni attuali sono la base di confronto; ogni nuova funzionalità dovrà essere verificata senza intervenire sull'ambiente di produzione.
