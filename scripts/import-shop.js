/**
 * Crea (o aggiorna) un negozio a partire da un file JSON in shops/.
 * Di solito non serve lanciarlo: all'avvio il server applica da solo i file
 * con "version" nuova (vedi src/services/shopFiles.js). Utile in locale o
 * per forzare un aggiornamento.
 *
 * Uso:
 *   node scripts/import-shop.js shops/im-hair-studio.json
 *   node scripts/import-shop.js shops/im-hair-studio.json --replace-services
 *
 * - Negozio nuovo: viene creato con il suo titolare. Se nel file non c'e'
 *   "ownerPassword", ne viene generata una e stampata UNA sola volta.
 * - Negozio esistente: aggiorna dati, orari e regole. I servizi vengono
 *   sostituiti solo con --replace-services (le prenotazioni gia' fatte
 *   conservano nome, durata e prezzo originali).
 * - Se il file ha "demo.enabled", aggiunge gli appuntamenti di esempio.
 */
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');
const { connectDb } = require('../src/db');
const { importShop, refreshShopDemo } = require('../src/services/shopFiles');

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('Uso: node scripts/import-shop.js shops/<negozio>.json [--replace-services]');
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  await connectDb();
  const { created, servicesReplaced } = await importShop(data, { replace: process.argv.includes('--replace-services') });
  const demo = await refreshShopDemo(data);

  console.log(created ? `Negozio "${data.slug}" creato.` : `Negozio "${data.slug}" aggiornato.`);
  if (servicesReplaced) console.log(`Servizi caricati: ${data.services.length}.`);
  if (demo) console.log(`Appuntamenti di esempio aggiunti: ${demo}.`);
  if (created) {
    console.log(`Accesso al pannello: utente "${created.owner.username}"` +
      (data.ownerPassword ? ' (password indicata nel file)' : `, password "${created.owner.password}" (annotala ora)`));
  }
  await mongoose.connection.close();
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('Errore:', err.message);
    await mongoose.connection.close().catch(() => {});
    process.exit(1);
  });
}

// Compatibilita' con i test e gli script che lo importavano da qui
module.exports = { importShop };
