async function api(ruta, opciones = {}) {
  const token = sessionStorage.getItem('token');
  const r = await fetch(window.API_URL + ruta, {
    ...opciones,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
  });
  const datos = await r.json().catch(() => ({}));
  if (r.status === 401 && !ruta.includes('/auth/login')) { sessionStorage.clear(); location.href = 'index.html'; return new Promise(() => {}); }
  if (!r.ok) throw new Error(datos.error || 'Error de servidor');
  return datos;
}
