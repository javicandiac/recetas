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

app.get('/api/auth/me', (req, res) => res.json({ email: req.user.email }));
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

app.use('/api', (_req, res) => res.status(404).json({ error: 'No encontrado' }));

// En local arranca el servidor; en Vercel se exporta la app como función serverless.
if (require.main === module) app.listen(PORT, () => console.log(`API lista en http://localhost:${PORT}`));
module.exports = app;
