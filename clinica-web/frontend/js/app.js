const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => (Math.round(n * 100) / 100).toLocaleString('es-CL');
const FREC = [['Cada 6 horas (4 tomas/día)', 4], ['Cada 8 horas (3 tomas/día)', 3], ['Cada 12 horas (2 tomas/día)', 2], ['Cada 24 horas (1 toma/día)', 1], ['5 tomas al día', 5]];
const FREC_TXT = { 1: 'CADA 24 HORAS', 2: 'CADA 12 HORAS', 3: 'CADA 8 HORAS', 4: 'CADA 6 HORAS', 5: '5 VECES AL DÍA' };
const datos = {}; let receta = [];
const opciones = (sel, items) => { $(sel).innerHTML = items.map(([v, t]) => `<option value="${esc(v)}">${esc(t ?? v)}</option>`).join(''); };

// ---------------- Sesión y pestañas ----------------
$('#salir').onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} sessionStorage.clear(); location.href = 'index.html'; };
$('#tabs').onclick = e => {
  const t = e.target.dataset.t; if (!t) return;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b === e.target));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === 't-' + t));
  $('#rcard').hidden = !['adultos', 'pediatrico'].includes(t);
};

// ---------------- Signos vitales (reglas de la hoja REGISTRO_PACIENTES) ----------------
const REGLAS = [ // [id, etiqueta, unidad, criterio "no indicada", criterio "precaución", fila guía]
  ['pas', 'PAS', 'mmHg', v => v >= 180, v => v >= 140, 'Presion'], ['pad', 'PAD', 'mmHg', v => v >= 120, v => v >= 90, 'Presion'],
  ['fc', 'FC', 'lpm', v => v < 50 || v > 120, v => v <= 59 || v > 100, 'Frecuencia Cardiaca'],
  ['fr', 'FR', 'rpm', v => v < 10 || v >= 25, v => v >= 21, 'Frecuencia Respiratoria'],
  ['spo2', 'SpO₂', '%', v => v < 92, v => v <= 94, 'Saturacion'],
  ['temp', 'Temp.', '°C', v => v >= 38 || v < 35.5, v => v >= 37.3, 'Temperatura'],
  ['hgt', 'HGT', 'mg/dL', v => v < 70 || v > 240, v => v > 180, 'Glicemia'], ['inr', 'INR', '', v => v >= 4, v => v > 3, 'Coagulacion']];
const filaGuia = (pref, sec) => datos.gu.find(g => g.seccion.startsWith(sec) && String(g.fila[0]).startsWith(pref));

function evaluarSignos() {
  const grupo = $('#s-grupo'); let h = '';
  if (grupo.selectedIndex < 3) { // la guía automática está definida para adolescente/adulto
    const col = grupo.selectedIndex + 1;
    h = `<p class="nota">La evaluación automática SEGURO / PRECAUCIÓN / DERIVAR de la guía aplica a adolescentes y adultos. Para este grupo compare con los rangos normales de referencia:</p><table><tr><th>Parámetro</th><th>${esc(grupo.value)}</th></tr>` +
      datos.gu.filter(g => g.seccion.startsWith('A.')).map(g => `<tr><td>${esc(g.fila[0])}</td><td>${esc(g.fila[col])}</td></tr>`).join('') + '</table>';
    return $('#s-out').innerHTML = h;
  }
  let global = $('#s-sint').value === 'Si' ? 'NO' : 'OK', chips = '', notas = '';
  if (global === 'NO') notas += 'Síntomas de alarma sistémica: no indicada la atención, derivar.\n';
  for (const [id, et, un, no, pre, pref] of REGLAS) {
    const raw = $('#s-' + id).value; if (raw === '') continue;
    const v = Number(raw), est = no(v) ? 'NO' : pre(v) ? 'PREC' : 'OK';
    chips += `<span class="chip ${est}">${et}: ${v} ${un} · ${est === 'OK' ? 'Seguro' : est === 'PREC' ? 'Precaución' : 'Derivar'}</span>`;
    if (est !== 'OK') { const f = filaGuia(pref, 'B.'); if (f) notas += `• ${et}: ${f.fila[est === 'NO' ? 3 : 2]}\n`; }
    if (est === 'NO' || (est === 'PREC' && global === 'OK')) global = est;
  }
  if (!chips) return $('#s-out').innerHTML = '<p class="muted">Ingrese los signos vitales para evaluar.</p>';
  const txt = { OK: 'SEGURO', PREC: 'CON PRECAUCIONES', NO: 'NO INDICADA — DERIVAR' }[global];
  $('#s-out').innerHTML = `<div class="chips">${chips}</div><div class="veredicto ${global}">${txt}</div><div class="nota">${esc(notas)}</div>`;
}
document.querySelectorAll('#t-signos .card:first-child input, #t-signos .card:first-child select').forEach(e => e.addEventListener('input', evaluarSignos));

function calcAnestesico() {
  const a = datos.an[$('#a-sel').selectedIndex], peso = Number($('#a-peso').value);
  if (!a || !peso) return $('#a-out').textContent = 'Ingrese el peso del paciente.';
  const mg = Math.min(a.dosis_max_mg_kg * peso, a.dosis_max_abs_mg);
  $('#a-out').textContent = `Dosis máxima: ${fmt(mg)} mg  (${a.dosis_max_mg_kg} mg/kg, tope absoluto ${a.dosis_max_abs_mg} mg)\nEquivale a ${fmt(mg / a.mg_por_tubo)} tubos de 1,8 mL (${a.mg_por_tubo} mg/tubo)\n${a.observacion || ''}`;
}

// ---------------- Adultos ----------------
let adActual;
function calcAdultos() {
  const f = adActual = datos.ad.find(x => x['Clave Selección'] === $('#ad-f').value);
  const dosis = Number($('#ad-dosis').value), tomas = Number($('#ad-frec').value), dias = Number($('#ad-dias').value);
  if (!f || !dosis || !dias) return $('#ad-out').textContent = 'Complete dosis y días.';
  const conc = f['Conc. por Unidad'] || 1, porToma = dosis / conc, total = Math.ceil(dosis * tomas * dias / conc - 1e-9);
  const max = f['Dosis Máx. Día'], excede = max > 0 && dosis * tomas > max;
  const unidad = porToma === 1 ? f['Unidad Singular'] : f['Unidad Plural'];
  const frec = tomas === 1 && dias === 1 ? 'EN DOSIS ÚNICA' : FREC_TXT[tomas] + ` POR ${dias} ${dias === 1 ? 'DÍA' : 'DÍAS'}`;
  const linea = `Rp/ ${f['Encabezado Receta']} — ${f['Verbo Receta']} ${fmt(porToma)} ${unidad} ${frec}. (Total: ${fmt(total)} ${f['Unidad Dispensada']}).`;
  adActual.linea = linea;
  $('#ad-out').innerHTML = `${esc(linea)}\n${excede ? `<strong class="error">⚠ EXCEDE dosis máxima diaria (${fmt(dosis * tomas)} > ${fmt(max)})</strong>` : max > 0 ? `✓ Dentro de la dosis máxima diaria (${fmt(max)})` : '✓ Uso tópico / sin dosis máxima definida'}\n${esc(f['Indicación Habitual'] || '')}`;
}
function selAdulto() { const f = datos.ad.find(x => x['Clave Selección'] === $('#ad-f').value); $('#ad-dosis').value = f['Dosis Sugerida']; $('#ad-dias').value = f['Días Sugeridos']; calcAdultos(); }

// ---------------- Pediátrico ----------------
let peActual;
function selPediatrico() {
  const f = datos.pe.find(x => x['Clave Selección'] === $('#pe-f').value);
  $('#pe-dosis').value = f['Dosis Sugerida']; $('#pe-lbl').firstChild.textContent = `Dosis (${f['Modo Dosis']}) — ref. ${f['Rango Referencia']} `; calcPediatrico();
}
function calcPediatrico() {
  const f = peActual = datos.pe.find(x => x['Clave Selección'] === $('#pe-f').value);
  const peso = Number($('#pe-peso').value), dk = Number($('#pe-dosis').value), tomas = Number($('#pe-frec').value), dias = Number($('#pe-dias').value);
  if (!f || !peso || !dk || !dias) return $('#pe-out').textContent = 'Ingrese peso, dosis y días.';
  const mgDia = f['Modo Dosis'] === 'mg/kg/día' ? peso * dk : peso * dk * tomas, mgToma = mgDia / tomas;
  const cant = mgToma / f['Conc. (mg)'] * f['Unidad Base'], excede = mgDia > f['Dosis Máx. Día (mg)'];
  const linea = `Rp/ ${f['Fármaco']} — ${f['Presentación']}\n    Administrar ${fmt(cant)} ${f['Unidad']} ${FREC_TXT[tomas]} POR ${dias} ${dias === 1 ? 'DÍA' : 'DÍAS'}.`;
  peActual.linea = linea;
  $('#pe-out').innerHTML = `${esc(linea)}\nDosis: ${fmt(mgToma)} mg/toma · ${fmt(mgDia)} mg/día\n${excede ? `<strong class="error">⚠ EXCEDE máx. diaria (${fmt(f['Dosis Máx. Día (mg)'])} mg/día)</strong>` : `✓ Dentro de la dosis máxima (${fmt(f['Dosis Máx. Día (mg)'])} mg/día)`}\n${esc(f['Indicación Habitual'] || '')}`;
}

// ---------------- Receta ----------------
function pintarReceta() { $('#receta').textContent = receta.length ? receta.map((r, i) => `${i + 1}) ${r.replace(/^Rp\/ /, '')}`).join('\n\n') : 'Aún no hay fármacos agregados.'; }
$('#ad-add').onclick = () => { if (adActual?.linea) { receta.push(adActual.linea); pintarReceta(); } };
$('#pe-add').onclick = () => { if (peActual?.linea) { receta.push(peActual.linea); pintarReceta(); } };
$('#r-clear').onclick = () => { receta = []; pintarReceta(); };
$('#r-copy').onclick = async () => { if (receta.length) { await navigator.clipboard.writeText('Rp.\n' + $('#receta').textContent); $('#r-copy').textContent = '¡Copiado!'; setTimeout(() => $('#r-copy').textContent = 'Copiar texto', 1500); } };

// ---------------- Guías ----------------
function pintarGuias() {
  const q = $('#g-q').value.toLowerCase(), src = $('#g-src').value, grupos = new Map();
  for (const g of datos.gu) {
    if (src && g.fuente !== src) continue;
    if (q && !g.fila.join(' ').toLowerCase().includes(q)) continue;
    const k = g.hoja + '||' + g.seccion; if (!grupos.has(k)) grupos.set(k, { g, filas: [] }); grupos.get(k).filas.push(g.fila);
  }
  $('#g-out').innerHTML = [...grupos.values()].map(({ g, filas }) => `<details ${q ? 'open' : ''}><summary>${esc(g.hoja)} — ${esc(g.seccion)}</summary><div class="scroll"><table><tr>${g.columnas.map(c => `<th>${esc(c)}</th>`).join('')}</tr>${filas.map(f => `<tr>${f.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div></details>`).join('') || '<p class="muted">Sin resultados.</p>';
}

// ---------------- Inicio ----------------
(async () => {
  try {
    $('#usuario').textContent = (await api('/api/auth/me')).email;
    const [ad, pe, an, gu] = await Promise.all([api('/api/catalogo/adultos'), api('/api/catalogo/pediatrico'), api('/api/catalogo/anestesicos'), api('/api/guias')]);
    Object.assign(datos, { ad, pe, an, gu });
    opciones('#a-sel', an.map(a => [a.nombre])); opciones('#ad-f', ad.map(f => [f['Clave Selección']])); opciones('#pe-f', pe.map(f => [f['Clave Selección']]));
    opciones('#ad-frec', FREC.map(([t, n]) => [n, t])); opciones('#pe-frec', FREC.map(([t, n]) => [n, t]));
    $('#ad-frec').value = 3; $('#pe-frec').value = 3; $('#pe-dias').value = 7;
    $('#a-sel').onchange = $('#a-peso').oninput = calcAnestesico;
    $('#ad-f').onchange = selAdulto; $('#ad-dosis').oninput = $('#ad-frec').onchange = $('#ad-dias').oninput = calcAdultos;
    $('#pe-f').onchange = selPediatrico; $('#pe-peso').oninput = $('#pe-dosis').oninput = $('#pe-frec').onchange = $('#pe-dias').oninput = calcPediatrico;
    $('#pe-est').onclick = () => { const e = Number($('#pe-edad').value); if (e >= 0 && $('#pe-edad').value !== '') { $('#pe-peso').value = e < 6 ? e * 2 + 8 : e * 3 + 3; calcPediatrico(); } };
    $('#g-q').oninput = $('#g-src').onchange = pintarGuias;
    selAdulto(); selPediatrico(); pintarGuias(); evaluarSignos(); pintarReceta(); $('#rcard').hidden = true;
  } catch (e) { $('#aviso').textContent = 'No se pudo cargar la información: ' + e.message; }
  document.body.hidden = false;
})();
