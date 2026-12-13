require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');

const { SUPABASE_URL, SUPABASE_SERVICE_KEY, FRONTEND_URL = 'http://localhost:5500', PORT = 3000 } = process.env;
if (!SUPABASE_URL || !SUPABASE_SERVICE_KEY) {
  console.error('Faltan variables en .env (SUPABASE_URL, SUPABASE_SERVICE_KEY)');
  process.exit(1);
}
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, { auth: { persistSession: false } });
const hash = t => crypto.createHash('sha256').update(t).digest('hex');
const HORAS = 8;
// Único correo con acceso al panel de administración (se puede cambiar con la variable ADMIN_EMAIL).
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'candiajavii@gmail.com').trim().toLowerCase();
const esAdmin = email => String(email || '').trim().toLowerCase() === ADMIN_EMAIL;
const HASH_FALSO = bcrypt.hashSync('no-existe', 12); // evita diferencias de tiempo si el correo no existe

const app = express();
app.use(helmet());
app.use(cors({ origin: FRONTEND_URL.split(',').map(s => s.trim()) }));
app.use(express.json({ limit: '10kb' }));

// ---------- Público: login ----------
app.post('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, max: 10, message: { error: 'Demasiados intentos. Espere 15 minutos.' } }), async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const { data: u } = await db.from('usuarios').select('id,email,password_hash,activo').eq('email', email).maybeSingle();
  const ok = await bcrypt.compare(password, u ? u.password_hash : HASH_FALSO);
  if (!u || !u.activo || !ok) return res.status(401).json({ error: 'Correo o contraseña incorrectos' });
  const token = crypto.randomBytes(32).toString('hex'); // clave de sesión; en la BD solo se guarda su hash
  await db.from('sesiones').delete().lt('expira_en', new Date().toISOString()); // limpia vencidas
  const { error } = await db.from('sesiones').insert({ token_hash: hash(token), usuario_id: u.id, expira_en: new Date(Date.now() + HORAS * 3600e3).toISOString() });
  if (error) { console.error(error); return res.status(500).json({ error: 'No se pudo iniciar sesión' }); }
  // Registro del ingreso para el apartado "Conexiones" (no bloquea el inicio de sesión si falla).
  try {
    const { error: errCx } = await db.from('conexiones').insert({
      usuario_id: u.id, email: u.email,
      ip: String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.ip || null,
      agente: String(req.headers['user-agent'] || '').slice(0, 200) || null
    });
    if (errCx) console.error('No se pudo registrar la conexión:', errCx.message);
  } catch (e) { console.error('No se pudo registrar la conexión:', e.message); }
  res.json({ token, email: u.email });
});

// ---------- Todo lo demás exige una sesión vigente de un usuario activo (tablas sesiones + usuarios) ----------
async function auth(req, res, next) {
  try {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    if (!token) throw new Error('sin clave');
    const { data: ses } = await db.from('sesiones').select('expira_en, usuarios(id,email,activo)').eq('token_hash', hash(token)).maybeSingle();
    if (!ses || !ses.usuarios || !ses.usuarios.activo || new Date(ses.expira_en) < new Date()) throw new Error('inválida');
    req.user = ses.usuarios; req.tokenHash = hash(token);
    next();
  } catch { res.status(401).json({ error: 'No autenticado' }); }
}
app.use('/api', auth);

app.get('/api/auth/me', (req, res) => res.json({ email: req.user.email, admin: esAdmin(req.user.email) }));
app.post('/api/auth/logout', async (req, res) => { await db.from('sesiones').delete().eq('token_hash', req.tokenHash); res.json({ ok: true }); });

const leer = (tabla, orden, aplanar) => async (_req, res) => {
  const { data, error } = await db.from(tabla).select('*').order(orden);
  if (error) { console.error(error); return res.status(500).json({ error: 'Error al leer datos' }); }
  res.json(aplanar ? data.map(r => r.datos) : data);
};
app.get('/api/catalogo/adultos', leer('catalogo_adultos', 'orden', true));
app.get('/api/catalogo/pediatrico', leer('catalogo_pediatrico', 'orden', true));
app.get('/api/catalogo/anestesicos', leer('anestesicos', 'orden'));
app.get('/api/guias', leer('guias', 'id'));

// ---------- Panel de administración (solo el correo administrador) ----------
function soloAdmin(req, res, next) {
  if (!esAdmin(req.user.email)) return res.status(403).json({ error: 'No autorizado' });
  next();
}
const campos = 'id,email,activo,creado_en';
const conRol = u => ({ ...u, admin: esAdmin(u.email) });

app.get('/api/admin/usuarios', soloAdmin, async (_req, res) => {
  const { data, error } = await db.from('usuarios').select(campos).order('creado_en');
  if (error) { console.error(error); return res.status(500).json({ error: 'Error al leer usuarios' }); }
  res.json({ usuarios: data.map(conRol), admin: ADMIN_EMAIL });
});

app.post('/api/admin/usuarios', soloAdmin, async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Correo electrónico inválido' });
  if (password.length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
  const { data: existe } = await db.from('usuarios').select('id').eq('email', email).maybeSingle();
  if (existe) return res.status(400).json({ error: 'Ya existe un usuario con ese correo' });
  const password_hash = await bcrypt.hash(password, 12);
  const { data, error } = await db.from('usuarios').insert({ email, password_hash, activo: true }).select(campos).single();
  if (error) { console.error(error); return res.status(500).json({ error: 'No se pudo crear el usuario' }); }
  res.json({ usuario: conRol(data) });
});

app.patch('/api/admin/usuarios/:id', soloAdmin, async (req, res) => {
  const { data: u } = await db.from('usuarios').select('id,email').eq('id', req.params.id).maybeSingle();
  if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
  const adminAfectado = esAdmin(u.email);
  const cambios = {};

  if ('email' in req.body) {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Correo electrónico inválido' });
    if (adminAfectado && email !== ADMIN_EMAIL) return res.status(400).json({ error: 'No se puede cambiar el correo del administrador' });
    if (email !== u.email) {
      const { data: dup } = await db.from('usuarios').select('id').eq('email', email).maybeSingle();
      if (dup) return res.status(400).json({ error: 'Ya existe un usuario con ese correo' });
      cambios.email = email;
    }
  }
  if (req.body.password) {
    const password = String(req.body.password);
    if (password.length < 8) return res.status(400).json({ error: 'La contraseña debe tener al menos 8 caracteres' });
    cambios.password_hash = await bcrypt.hash(password, 12);
  }
  if ('activo' in req.body) {
    const activo = req.body.activo === true;
    if (adminAfectado && !activo) return res.status(400).json({ error: 'No se puede desactivar al administrador' });
    cambios.activo = activo;
  }
  if (!Object.keys(cambios).length) return res.status(400).json({ error: 'No hay cambios para guardar' });

  const { data, error } = await db.from('usuarios').update(cambios).eq('id', u.id).select(campos).single();
  if (error) { console.error(error); return res.status(500).json({ error: 'No se pudo actualizar el usuario' }); }
  if (cambios.activo === false) await db.from('sesiones').delete().eq('usuario_id', u.id); // cierra sus sesiones abiertas
  res.json({ usuario: conRol(data) });
});

app.delete('/api/admin/usuarios/:id', soloAdmin, async (req, res) => {
  const { data: u } = await db.from('usuarios').select('id,email').eq('id', req.params.id).maybeSingle();
  if (!u) return res.status(404).json({ error: 'Usuario no encontrado' });
  if (esAdmin(u.email)) return res.status(400).json({ error: 'No se puede eliminar al administrador' });
  await db.from('sesiones').delete().eq('usuario_id', u.id);
  const { error } = await db.from('usuarios').delete().eq('id', u.id);
  if (error) { console.error(error); return res.status(500).json({ error: 'No se pudo eliminar el usuario' }); }
  res.json({ ok: true });
});

// ---------- Sugerencias: cualquier usuario activo puede enviarlas; las revisa el administrador ----------
app.post('/api/sugerencias', async (req, res) => {
  const titulo = String(req.body.titulo || '').trim();
  const mensaje = String(req.body.mensaje || '').trim();
  if (titulo.length < 3) return res.status(400).json({ error: 'Escribe un título (mín. 3 caracteres)' });
  if (mensaje.length < 5) return res.status(400).json({ error: 'Escribe un mensaje (mín. 5 caracteres)' });
  if (titulo.length > 120 || mensaje.length > 2000) return res.status(400).json({ error: 'El título o el mensaje superan el largo permitido' });
  const { error } = await db.from('sugerencias').insert({ usuario_id: req.user.id, email: req.user.email, titulo, mensaje });
  if (error) { console.error(error); return res.status(500).json({ error: 'No se pudo enviar la sugerencia' }); }
  res.json({ ok: true });
});

app.get('/api/admin/sugerencias', soloAdmin, async (_req, res) => {
  const { data, error } = await db.from('sugerencias').select('id,email,titulo,mensaje,creado_en').order('creado_en', { ascending: false });
  if (error) { console.error(error); return res.status(500).json({ error: 'Error al leer sugerencias' }); }
  res.json({ sugerencias: data });
});

app.delete('/api/admin/sugerencias/:id', soloAdmin, async (req, res) => {
  const { error } = await db.from('sugerencias').delete().eq('id', req.params.id);
  if (error) { console.error(error); return res.status(500).json({ error: 'No se pudo eliminar la sugerencia' }); }
  res.json({ ok: true });
});

// ---------- Conexiones: últimos ingresos; solo el administrador puede verlos ----------
// No se muestra la conexión del propio administrador (no es necesaria).
app.get('/api/admin/conexiones', soloAdmin, async (_req, res) => {
  const { data, error } = await db.from('conexiones').select('id,email,ip,agente,creado_en').neq('email', ADMIN_EMAIL).order('creado_en', { ascending: false }).limit(100);
  if (error) { console.error(error); return res.status(500).json({ error: 'Error al leer las conexiones' }); }
  res.json({ conexiones: data });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'No encontrado' }));

// En local arranca el servidor; en Vercel se exporta la app como función serverless.
if (require.main === module) app.listen(PORT, () => console.log(`API lista en http://localhost:${PORT}`));
module.exports = app;
