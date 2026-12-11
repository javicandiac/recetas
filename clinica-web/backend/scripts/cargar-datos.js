// Carga en Supabase los datos de los Excel (backend/data/*.json). Se puede repetir: reemplaza el contenido.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const leer = n => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', n + '.json'), 'utf8'));

async function cargar(tabla, filas, colBorrar) {
  let r = await db.from(tabla).delete().gte(colBorrar, 0);
  if (r.error) throw new Error(`${tabla}: ${r.error.message}`);
  for (let i = 0; i < filas.length; i += 200) {
    r = await db.from(tabla).insert(filas.slice(i, i + 200));
    if (r.error) throw new Error(`${tabla}: ${r.error.message}`);
  }
  console.log(`${tabla}: ${filas.length} filas`);
}
const catalogo = filas => filas.map((d, i) => ({ orden: i, clave: d['Clave Selección'], farmaco: d['Fármaco'], datos: d }));

(async () => {
  await cargar('catalogo_adultos', catalogo(leer('catalogo_adultos')), 'orden');
  await cargar('catalogo_pediatrico', catalogo(leer('catalogo_pediatrico')), 'orden');
  await cargar('anestesicos', leer('anestesicos').map((a, i) => ({ orden: i, ...a })), 'orden');
  await cargar('guias', leer('guias'), 'id');
})().catch(e => { console.error('Error:', e.message); process.exit(1); });
