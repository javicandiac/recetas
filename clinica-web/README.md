# Guía Clínica Odontológica — Frontend + Backend + Supabase

```
clinica-web/
├── database/schema.sql      Tablas de Supabase (usuarios + datos de los Excel)
├── backend/                 API Node.js/Express (única que habla con Supabase)
│   ├── server.js            login, sesiones, rutas protegidas
│   ├── scripts/crear-usuario.js   agrega usuarios (correo + contraseña)
│   ├── scripts/cargar-datos.js    sube los datos de los Excel a Supabase
│   ├── scripts/excel_a_json.py    convierte los Excel → backend/data/*.json
│   └── data/                JSON generados desde tus 3 Excel
└── frontend/                HTML/CSS/JS estático (index = login, app = panel)
```

## Puesta en marcha
1. **Supabase**: crea un proyecto → *SQL Editor* → pega y ejecuta `database/schema.sql`.
2. **Backend**:
   ```bash
   cd backend && npm install
   cp .env.example .env      # completa SUPABASE_URL y SUPABASE_SERVICE_KEY (service_role)
   npm run cargar-datos      # sube catálogos, anestésicos y guías
   npm run crear-usuario -- tucorreo@dominio.cl "TuContraseña123"
   npm start                 # http://localhost:3000
   ```
3. **Frontend** (otra terminal): `npx serve frontend -l 5500` → abre http://localhost:5500
   (si cambias el puerto o el dominio, actualiza `FRONTEND_URL` en `.env` y `API_URL` en `frontend/js/config.js`).

## Usuarios
- Agregar / cambiar contraseña: `npm run crear-usuario -- correo@x.cl "clave"` (mín. 8 caracteres; se guarda con bcrypt).
- Bloquear acceso: `npm run crear-usuario -- correo@x.cl --desactivar` · Ver lista: `npm run crear-usuario -- --listar`.

## Seguridad
- Sin sesión no se ve nada: `app.html` redirige al login y **todas** las rutas `/api/*` (menos el login) exigen una clave de sesión vigente (tabla `sesiones`, solo se guarda su hash) y usuario activo en la tabla `usuarios`; no hay JWT ni secretos propios.
- Las tablas tienen RLS sin políticas: la clave pública de Supabase no puede leerlas. La `service_role` key vive solo en `backend/.env` (nunca en el frontend ni en Git).
- Login con límite de 10 intentos / 15 min; sesión de 8 h (el botón Salir la elimina). En producción usa HTTPS.

## Qué incluye el panel
Evaluación de signos vitales/HGT/INR (misma lógica del Excel), dosis máxima de anestésicos, calculadoras con receta para adultos y pediátrico (peso real o estimado), y consulta/búsqueda de guías y esquemas. Si actualizas los Excel: `npm run convertir-excel -- <carpeta>` y luego `npm run cargar-datos`.

> Herramienta de apoyo: la prescripción final es responsabilidad del profesional.
