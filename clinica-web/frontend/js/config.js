// URL del backend. En local apunta al Express (puerto 3000);
// en producción (Vercel) la API vive en el mismo dominio, bajo /api.
window.API_URL = ['localhost', '127.0.0.1'].includes(location.hostname) ? 'http://localhost:3000' : '';
