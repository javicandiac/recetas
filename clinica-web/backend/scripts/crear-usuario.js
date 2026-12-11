// Uso:
//   npm run crear-usuario -- correo@dominio.cl "MiClaveSegura123"     (crea el usuario o cambia su contraseña)
//   npm run crear-usuario -- correo@dominio.cl --desactivar           (bloquea el acceso)
//   npm run crear-usuario -- --listar
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { createClient } = require('@supabase/supabase-js');
const db = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const [a, b] = process.argv.slice(2);

(async () => {
  if (a === '--listar') {
    const { data, error } = await db.from('usuarios').select('email,activo,creado_en').order('creado_en');
    if (error) throw error;
    return console.table(data);
  }
  if (!a || !a.includes('@')) return console.log('Uso: npm run crear-usuario -- correo "contraseña" | correo --desactivar | --listar');
  const email = a.trim().toLowerCase();
  if (b === '--desactivar') {
    const { error } = await db.from('usuarios').update({ activo: false }).eq('email', email);
    if (error) throw error;
    return console.log('Usuario desactivado:', email);
  }
  if (!b || b.length < 8) return console.log('La contraseña debe tener al menos 8 caracteres.');
  const password_hash = await bcrypt.hash(b, 12);
  const { error } = await db.from('usuarios').upsert({ email, password_hash, activo: true }, { onConflict: 'email' });
  if (error) throw error;
  console.log('Usuario creado/actualizado:', email);
})().catch(e => { console.error('Error:', e.message || e); process.exit(1); });
