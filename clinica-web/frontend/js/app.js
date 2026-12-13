const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = n => (Math.round(n * 100) / 100).toLocaleString('es-CL');
const FREC = [['Cada 6 horas (4 tomas/día)', 4], ['Cada 8 horas (3 tomas/día)', 3], ['Cada 12 horas (2 tomas/día)', 2], ['Cada 24 horas (1 toma/día)', 1], ['5 tomas al día', 5]];
const FREC_TXT = { 1: 'CADA 24 HORAS', 2: 'CADA 12 HORAS', 3: 'CADA 8 HORAS', 4: 'CADA 6 HORAS', 5: '5 VECES AL DÍA' };
const datos = {}; let receta = [];
const opciones = (sel, items) => { $(sel).innerHTML = items.map(([v, t]) => `<option value="${esc(v)}">${esc(t ?? v)}</option>`).join(''); };

// ---------------- Sesión y pestañas ----------------
// El fondo de la app arranca justo debajo del header (mide su alto real).
const cabecera = $('header');
const ajustarCabecera = () => document.documentElement.style.setProperty('--cab', cabecera.offsetHeight + 'px');
ajustarCabecera();
addEventListener('resize', ajustarCabecera, { passive: true });

$('#salir').onclick = async () => { try { await api('/api/auth/logout', { method: 'POST' }); } catch {} sessionStorage.clear(); location.href = 'index.html'; };
$('#tabs').onclick = e => {
  const t = e.target.dataset.t; if (!t) return;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b === e.target));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === 't-' + t));
  $('#rcard').hidden = !['adultos', 'pediatrico'].includes(t);
  if (t === 'imprimir') { pintarRx(); rxAutoGrow(); } // fecha automática y alto de las posologías
};

// ---------------- Signos vitales (reglas de la hoja REGISTRO_PACIENTES) ----------------
const REGLAS = [ // [id, etiqueta, unidad, criterio "no indicada", criterio "precaución", fila guía]
  ['pas', 'PAS', 'mmHg', v => v >= 180 || v < 90, v => v >= 140 || v < 100, 'Presion'], ['pad', 'PAD', 'mmHg', v => v >= 120 || v < 60, v => v >= 90 || v < 65, 'Presion'],
  ['fc', 'FC', 'lpm', v => v < 50 || v > 120, v => v <= 59 || v > 100, 'Frecuencia Cardiaca'],
  ['fr', 'FR', 'rpm', v => v < 10 || v >= 25, v => v >= 21, 'Frecuencia Respiratoria'],
  ['spo2', 'SpO₂', '%', v => v < 92, v => v <= 94, 'Saturacion'],
  ['temp', 'Temp.', '°C', v => v >= 38 || v < 35.5, v => v >= 37.3, 'Temperatura'],
  ['hgt', 'HGT', 'mg/dL', v => v < 70 || v > 240, v => v > 180, 'Glicemia'], ['inr', 'INR', '', v => v >= 4, v => v > 3, 'Coagulacion']];
const filaGuia = (pref, sec) => datos.gu.find(g => g.seccion.startsWith(sec) && String(g.fila[0]).startsWith(pref));
let textoSignos = ''; // texto plano listo para pegar en la ficha clínica

// Alerta de crisis hipotensiva (parámetros de las guías clínicas de presión arterial).
// Hipotensión: PAS < 90 mmHg y/o PAD < 60 mmHg (o caída > 40 mmHg respecto a la basal).
// Crisis hipotensiva / hipoperfusión: hipotensión + PAM < 65 mmHg o síntomas de hipoperfusión.
function alertaHipotension() {
  const pasRaw = $('#s-pas').value, padRaw = $('#s-pad').value;
  if (pasRaw === '' && padRaw === '') return null;
  const pas = pasRaw === '' ? null : Number(pasRaw), pad = padRaw === '' ? null : Number(padRaw);
  if (!((pas !== null && pas < 90) || (pad !== null && pad < 60))) return null;
  const pam = pas !== null && pad !== null ? Math.round((pas + 2 * pad) / 3) : null;
  const hipoperfusion = $('#s-sint').value === 'Si' || (pam !== null && pam < 65);
  const params = [pas !== null ? `PAS ${pas} mmHg` : null, pad !== null ? `PAD ${pad} mmHg` : null, pam !== null ? `PAM ${pam} mmHg` : null].filter(Boolean).join(' · ');
  const titulo = hipoperfusion ? 'CRISIS HIPOTENSIVA — HIPOPERFUSIÓN' : 'HIPOTENSIÓN ARTERIAL';
  const criterios = 'hipotensión: PAS < 90, PAD < 60 o caída > 40 mmHg respecto a la basal; PAM < 65 mmHg';
  const acciones = '• Suspender el procedimiento\n• Decúbito supino con piernas elevadas 30–45°\n• Monitorizar PA, FC y SpO₂; O₂ si SpO₂ < 94%\n• Reevaluar respuesta en 1–2 min' +
    (hipoperfusion ? '\n• Sin respuesta o compromiso de conciencia: activar SAMU 131 y derivar' : '\n• Si persiste o aparecen síntomas de hipoperfusión: derivar');
  return { titulo, params, criterios, acciones, crit: hipoperfusion, ids: ['pas', 'pad'] };
}

// Alerta de crisis hipertensiva (parámetros de las guías clínicas de presión arterial).
// Crisis hipertensiva: PAS ≥ 180 mmHg y/o PAD ≥ 120 mmHg.
// Emergencia hipertensiva: crisis + síntomas de daño de órgano blanco.
function alertaHipertension() {
  const pasRaw = $('#s-pas').value, padRaw = $('#s-pad').value;
  if (pasRaw === '' && padRaw === '') return null;
  const pas = pasRaw === '' ? null : Number(pasRaw), pad = padRaw === '' ? null : Number(padRaw);
  if (!((pas !== null && pas >= 180) || (pad !== null && pad >= 120))) return null;
  const pam = pas !== null && pad !== null ? Math.round((pas + 2 * pad) / 3) : null;
  const emergencia = $('#s-sint').value === 'Si';
  const params = [pas !== null ? `PAS ${pas} mmHg` : null, pad !== null ? `PAD ${pad} mmHg` : null, pam !== null ? `PAM ${pam} mmHg` : null].filter(Boolean).join(' · ');
  const titulo = emergencia ? 'EMERGENCIA HIPERTENSIVA — DAÑO DE ÓRGANO BLANCO' : 'CRISIS HIPERTENSIVA';
  const criterios = 'crisis hipertensiva: PAS ≥ 180 y/o PAD ≥ 120 mmHg';
  const acciones = '• Suspender todo procedimiento electivo/invasivo\n• Reposo y reevaluar tras 5 min en decúbito semisentado 45°\n• No usar nifedipino sublingual\n• Controlar ansiedad y dolor; monitorizar PA y FC' +
    (emergencia ? '\n• Signos de daño de órgano blanco: activar SAMU 131 y derivar de urgencia' : '\n• Si persiste la crisis o hay daño de órgano blanco: derivar');
  return { titulo, params, criterios, acciones, crit: emergencia, ids: ['pas', 'pad'] };
}

// Precauciones prácticas cuando la presión arterial está en rango de precaución
// (140-159/90-99 o 160-179/100-109 mmHg): todavía se puede atender con resguardos.
function alertaPresionPrecaucion() {
  const pasRaw = $('#s-pas').value, padRaw = $('#s-pad').value;
  if (pasRaw === '' && padRaw === '') return null;
  const pas = pasRaw === '' ? null : Number(pasRaw), pad = padRaw === '' ? null : Number(padRaw);
  const alta = (pas !== null && pas >= 140 && pas < 180) || (pad !== null && pad >= 90 && pad < 120);
  if (!alta) return null;
  const params = [pas !== null ? `PAS ${pas} mmHg` : null, pad !== null ? `PAD ${pad} mmHg` : null].filter(Boolean).join(' · ');
  const criterios = 'presión elevada: PAS 140–179 y/o PAD 90–109 mmHg';
  const g = filaGuia('Presion', 'B.'); // conducta clínica resumida y límite de anestesia según el rango
  const conducta = g ? `Conducta clínica y límite de anestesia:\n${g.fila[2]}` : '';
  const practicas = 'Precauciones prácticas:\n• Confirmar la toma: repetir la medición si el paciente acaba de llegar apurado, tiene dolor o ansiedad ("efecto bata blanca") antes de tomar decisiones definitivas.\n• Control del dolor y la ansiedad: el dolor no tratado y el estrés pueden elevar aún más la presión arterial durante el procedimiento.';
  const acciones = [conducta, practicas].filter(Boolean).join('\n\n');
  return { titulo: 'PRECAUCIONES PRÁCTICAS — PRESIÓN ARTERIAL ELEVADA', params, criterios, acciones, prec: true, ids: ['pas', 'pad'] };
}

// Alerta de hipoglicemia (parámetros de las guías clínicas de glicemia capilar).
// Hipoglicemia: HGT < 70 mg/dL (clínicamente significativa < 54 mg/dL). Manejo: Regla 15-15.
function alertaHipoglicemia() {
  const raw = $('#s-hgt').value; if (raw === '') return null;
  const v = Number(raw); if (!(v < 70)) return null;
  const alterado = $('#s-sint').value === 'Si';
  const significativa = v < 54;
  const crit = alterado || significativa;
  const params = `HGT ${v} mg/dL`;
  const titulo = crit ? 'HIPOGLICEMIA CLÍNICAMENTE SIGNIFICATIVA' : 'HIPOGLICEMIA';
  const criterios = 'hipoglicemia: HGT < 70 mg/dL (significativa < 54 mg/dL)';
  const acciones = '• Suspender el procedimiento\n• Regla 15-15: 15 g de carbohidrato oral rápido; recontrolar HGT a los 15 min y repetir si sigue < 70 mg/dL\n• Reposo, monitorizar y registrar el evento' +
    (crit ? '\n• Inconsciente, no coopera o alteración de conciencia: no dar nada por boca; glucagón IM 1 mg y activar SAMU 131' : '\n• Si no recupera tras 2 ciclos de la Regla 15-15: derivar');
  return { titulo, params, criterios, acciones, crit, ids: ['hgt'] };
}

// Alerta de hiperglicemia (parámetros de las guías clínicas de glicemia capilar).
// Hiperglicemia severa: HGT > 240-250 mg/dL (riesgo de cetoacidosis/descompensación).
function alertaHiperglicemia() {
  const raw = $('#s-hgt').value; if (raw === '') return null;
  const v = Number(raw); if (!(v > 240)) return null;
  const alterado = $('#s-sint').value === 'Si';
  const crit = alterado || v > 300;
  const params = `HGT ${v} mg/dL`;
  const titulo = crit ? 'HIPERGLICEMIA SEVERA — RIESGO DE CETOACIDOSIS/EHH' : 'HIPERGLICEMIA';
  const criterios = 'hiperglicemia severa: HGT > 240–250 mg/dL (crisis > 300 mg/dL)';
  const acciones = '• Diferir todo procedimiento electivo/invasivo\n• Hidratación oral si tolera; no administrar insulina sin indicación médica\n• Reevaluar HGT y buscar signos de descompensación (poliuria, polidipsia, náuseas, respiración de Kussmaul)' +
    (crit ? '\n• Signos de descompensación o alteración de conciencia: activar SAMU 131 y derivar de urgencia' : '\n• Si persiste o se agregan síntomas: derivar');
  return { titulo, params, criterios, acciones, crit, ids: ['hgt'] };
}

// Rango normal por edad de la tabla "A. SIGNOS VITALES" ("100-160", "36,5-37,5", "< 120").
function rangoEdad(texto) {
  const t = String(texto ?? '').replace(/,/g, '.'); let m;
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)/))) return { min: +m[1], max: +m[2] };
  if ((m = t.match(/<\s*(\d+(?:\.\d+)?)/))) return { max: +m[1] };
  if ((m = t.match(/>\s*(\d+(?:\.\d+)?)/))) return { min: +m[1] };
  return null;
}
// Parámetros con rango propio por edad en la tabla pediátrica.
const PED_TABLA = [['fc', 'Frecuencia Cardiaca', 'lpm'], ['fr', 'Frecuencia Respiratoria', 'rpm'], ['temp', 'Temperatura Axilar', '°C'], ['pas', 'Presion Arterial Sistolica', 'mmHg'], ['pad', 'Presion Arterial Diastolica', 'mmHg']];
const PED_EXTRA = ['spo2', 'hgt', 'inr']; // la tabla no los define por edad: se evalúan con el criterio general
const rangosRef = (grupo, col) => `<p class="nota">Rangos normales de referencia — ${esc(grupo.value)}:</p><table><tr><th>Parámetro</th><th>${esc(grupo.value)}</th></tr>` +
  datos.gu.filter(g => g.seccion.startsWith('A. SIGNOS VITALES')).map(g => `<tr><td>${esc(g.fila[0])}</td><td>${esc(g.fila[col])}</td></tr>`).join('') + '</table>';

// Lactantes y niños: veredicto según los rangos normales por edad de la tabla.
function evaluarPediatrico(grupo) {
  const col = grupo.selectedIndex + 1, tabla = datos.gu.filter(g => g.seccion.startsWith('A. SIGNOS VITALES'));
  let global = $('#s-sint').value === 'Si' ? 'NO' : 'OK', chips = '', notas = '', detalle = '';
  if (global === 'NO') notas += 'Síntomas de alarma sistémica: no indicada la atención, derivar.\n';
  for (const [id, et, un] of PED_TABLA) {
    const raw = $('#s-' + id).value; if (raw === '') continue;
    const v = Number(raw), f = tabla.find(g => String(g.fila[0]).startsWith(et)), r = f ? rangoEdad(f.fila[col]) : null;
    const est = !r || ((r.min === undefined || v >= r.min) && (r.max === undefined || v <= r.max)) ? 'OK' : 'NO';
    const estTxt = est === 'OK' ? 'Seguro' : 'Fuera de rango';
    chips += `<span class="chip ${est}">${et}: ${v} ${un} · ${estTxt}</span>`;
    detalle += `${et}: ${v} ${un} (${estTxt})\n`;
    if (est === 'NO') { notas += `• ${et}: ${v} ${un}, fuera del rango normal para la edad (${f.fila[col]}).\n`; global = 'NO'; }
  }
  for (const id of PED_EXTRA) { // SpO₂, HGT e INR: mismos criterios generales que en adultos
    const raw = $('#s-' + id).value; if (raw === '') continue;
    const [, et, un, no, pre] = REGLAS.find(r => r[0] === id), v = Number(raw);
    const est = no(v) ? 'NO' : pre(v) ? 'PREC' : 'OK';
    const estTxt = est === 'OK' ? 'Seguro' : est === 'PREC' ? 'Precaución' : 'Derivar';
    chips += `<span class="chip ${est}">${et}: ${v} ${un} · ${estTxt}</span>`;
    detalle += `${et}: ${v} ${un} (${estTxt})\n`;
    if (est !== 'OK') notas += `• ${et}: ${estTxt.toLowerCase()} (criterio general, la tabla no fija rangos por edad).\n`;
    if (est === 'NO' || (est === 'PREC' && global === 'OK')) global = est;
  }
  if (!chips) { textoSignos = ''; return $('#s-out').innerHTML = `<p class="nota">Ingrese los signos vitales para evaluar. La referencia de este grupo es:</p>` + rangosRef(grupo, col); }
  const txt = { OK: 'SEGURO', PREC: 'CON PRECAUCIONES', NO: 'NO INDICADA — DERIVAR' }[global];
  textoSignos = `Signos vitales:\n${detalle}\nVeredicto de la atención: ${txt}\n`;
  $('#s-out').innerHTML = `<div class="chips">${chips}</div><div class="veredicto ${global}">${txt}</div><div class="nota">${esc(notas)}</div>` + rangosRef(grupo, col);
}

function evaluarSignos() {
  const grupo = $('#s-grupo');
  if (grupo.selectedIndex < 3) return evaluarPediatrico(grupo); // lactante y niños: rango normal por edad
  let global = $('#s-sint').value === 'Si' ? 'NO' : 'OK', chips = '', notas = '', detalle = '';
  if (global === 'NO') notas += 'Síntomas de alarma sistémica: no indicada la atención, derivar.\n';
  const alertas = [alertaHipertension(), alertaHipotension(), alertaHiperglicemia(), alertaHipoglicemia(), alertaPresionPrecaucion()].filter(Boolean);
  for (const [id, et, un, no, pre, pref] of REGLAS) {
    const raw = $('#s-' + id).value; if (raw === '') continue;
    const v = Number(raw), est = no(v) ? 'NO' : pre(v) ? 'PREC' : 'OK';
    const estTxt = est === 'OK' ? 'Seguro' : est === 'PREC' ? 'Precaución' : 'Derivar';
    chips += `<span class="chip ${est}">${et}: ${v} ${un} · ${estTxt}</span>`;
    detalle += `${et}: ${v} ${un} (${estTxt})\n`;
    const alertado = alertas.some(a => a.ids.includes(id)); // en los rangos con alerta dedicada no se repite la nota
    if (est !== 'OK' && !alertado) { const f = filaGuia(pref, 'B.'); if (f) notas += `• ${et}: ${f.fila[est === 'NO' ? 3 : 2]}\n`; }
    if (est === 'NO' || (est === 'PREC' && global === 'OK')) global = est;
  }
  if (!chips) { textoSignos = ''; return $('#s-out').innerHTML = '<p class="muted">Ingrese los signos vitales para evaluar.</p>'; }
  const txt = { OK: 'SEGURO', PREC: 'CON PRECAUCIONES', NO: 'NO INDICADA — DERIVAR' }[global];
  const alertaEl = alertas.map(a => `<div class="alerta-crit${a.crit ? ' crit' : a.prec ? ' prec' : ''}"><strong>⚠ ${a.titulo}</strong><div class="nota">Parámetros: ${esc(a.params)}\n(${esc(a.criterios)})\n\nRecomendaciones:\n${esc(a.acciones)}</div></div>`).join('');
  textoSignos = `Signos vitales:\n${detalle}\nVeredicto de la atención: ${txt}\n`;
  $('#s-out').innerHTML = `${alertaEl}<div class="chips">${chips}</div><div class="veredicto ${global}">${txt}</div><div class="nota">${esc(notas)}</div>`;
}
document.querySelectorAll('#t-signos .card:first-child input, #t-signos .card:first-child select').forEach(e => e.addEventListener('input', evaluarSignos));
$('#s-copy').onclick = async () => {
  if (!textoSignos) return;
  await navigator.clipboard.writeText(textoSignos);
  $('#s-copy').textContent = '¡Copiado!';
  setTimeout(() => $('#s-copy').textContent = 'Copiar signos y veredicto', 1500);
};

function calcAnestesico() {
  const a = datos.an[$('#a-sel').selectedIndex], peso = Number($('#a-peso').value);
  if (!a || !peso) return $('#a-out').textContent = 'Ingrese el peso del paciente.';
  const mg = Math.min(a.dosis_max_mg_kg * peso, a.dosis_max_abs_mg);
  $('#a-out').textContent = `Dosis máxima: ${fmt(mg)} mg  (${a.dosis_max_mg_kg} mg/kg, tope absoluto ${a.dosis_max_abs_mg} mg)\nEquivale a ${fmt(mg / a.mg_por_tubo)} tubos de 1,8 mL (${a.mg_por_tubo} mg/tubo)\n${a.observacion || ''}`;
}

// ---------------- Adultos ----------------
// Frecuencia recomendada (tomas por día) para cada presentación.
const AD_FREC = {
  'Penicilina G Benzatina — Vial 1.200.000 UI IM': 1,
  'Amoxicilina — Comp./Cáps. 500 mg': 3,
  'Amoxicilina / Ác. Clavulánico — Comp. 875/125 mg': 2,
  'Azitromicina — Comp. recubiertos 500 mg': 1,
  'Cefadroxilo — Cáps./Comp. 500 mg': 2,
  'Claritromicina — Comp. 500 mg': 2,
  'Cloxacilina — Cápsulas 500 mg': 4,
  'Flucloxacilina — Cápsulas 500 mg': 4,
  'Clindamicina — Cápsulas 300 mg': 3,
  'Eritromicina — Comp. recubiertos 500 mg': 4,
  'Lincomicina — Cápsulas 500 mg': 3,
  'Metronidazol — Comprimidos 500 mg': 3,
  'Tetraciclina — Cápsulas 250 mg': 4,
  'Ceftriaxona — Vial 1.000 mg IM/EV': 1,
  'Profilaxis: Amoxicilina 2 g VO (Comp. 1.000 mg)': 1,
  'Profilaxis: Ampicilina 2 g IM/EV (Vial 1 g)': 1,
  'Profilaxis: Cefazolina 1 g IM/EV (Vial 1 g)': 1,
  'Profilaxis: Cefadroxilo / Cefalexina 2 g VO': 1,
  'Profilaxis: Azitromicina 500 mg VO': 1,
  'Profilaxis: Claritromicina 500 mg VO': 1,
  'Profilaxis: Clindamicina 600 mg VO (Cáps. 300 mg)': 1,
  'Profilaxis: Amoxi-Clav 1.750/250 mg VO': 1,
  'Clorhexidina 0,12% — Colutorio Tratamiento': 2,
  'Clorhexidina 0,05% — Colutorio Mantenimiento': 2,
  'Miconazol 2% — Gel Oral (Daktarin 40 g)': 4,
  'Nistatina — Suspensión Oral 100.000 UI/mL': 4,
  'Aciclovir — Comprimidos 400 mg': 3,
  'Paracetamol — Comprimidos 500 mg (Dosis 1 g)': 3,
  'Ibuprofeno — Comprimidos 400 mg': 3,
  'Ibuprofeno — Comprimidos 600 mg': 3,
  'Dexketoprofeno — Comp. recubiertos 25 mg': 3,
  'Ketoprofeno — Comprimidos 100 mg': 2,
  'Diclofenaco — Comprimidos 50 mg': 3,
  'Naproxeno Sódico — Comprimidos 550 mg': 2,
  'Ketorolaco — Comprimidos 10 mg': 4,
  'Ketorolaco Sublingual — Comp. sublingual 30 mg': 3,
  'Clonixinato de Lisina — Comp. 125 mg': 3,
  'Ácido Mefenámico — Comp./Cáps. 500 mg': 3,
  'Piroxicam — Comp. dispersables / Cáps. 20 mg': 1,
  'Meloxicam — Comprimidos 15 mg': 1,
  'Celecoxib — Cápsulas 200 mg': 2,
  'Etoricoxib — Comp. recubiertos 90 mg': 1,
  'Nimesulida — Comprimidos 100 mg': 2,
  'Metamizol Sódico (Dipirona) — 1.000 mg': 3,
  'Paracetamol + Ibuprofeno (Comp. asociados)': 4,
  'Naproxeno + Paracetamol (Febrax / Eurogesic F.)': 3,
  'Diclofenaco + Paracetamol (Lertus Forte)': 3,
  'Ketoprofeno + Paracetamol (Keto-Par)': 3,
  'Paracetamol + Codeína (Codeipar / Winadeine F)': 4,
  'Paracetamol + Tramadol (Zafin / Cronus)': 4,
  'Dexketoprofeno + Tramadol (Enantyum Plus)': 3,
  'Ciclobenzaprina — Comprimidos 10 mg': 1,
  'Clormezanona + Paracetamol + Glucametacina': 3,
  'Clorzoxazona + Paracetamol (Winasorb Flex)': 3,
  'Omeprazol — Cápsulas 20 mg': 1,
  'Esomeprazol — Comp./Cáps. 20 mg': 1,
};
function opcionesFarmacos(catalogo) {
  return catalogo.map(f => [f['Clave Selección'], `${f['Clave Selección']} · ${fichaFarmaco(f['Fármaco']).familia}`])
    .sort((a, b) => a[0].localeCompare(b[0], 'es'));
}
function mostrarFicha(f, grupo) {
  const { familia, precauciones } = fichaFarmaco(f['Fármaco'], grupo === 'pe');
  $(`#${grupo}-ficha`).innerHTML = `<strong>Familia:</strong> ${esc(familia)}\n<strong>Precauciones principales:</strong><ul>${precauciones.map(p => `<li>${esc(p)}</li>`).join('')}</ul><small>Resumen no exhaustivo. Consultar el folleto profesional vigente de la presentación.</small>`;
}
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
function selAdulto() { const f = datos.ad.find(x => x['Clave Selección'] === $('#ad-f').value); mostrarFicha(f, 'ad'); $('#ad-dosis').value = f['Dosis Sugerida']; $('#ad-dias').value = f['Días Sugeridos']; const fr = AD_FREC[f['Clave Selección']]; if (fr) $('#ad-frec').value = fr; calcAdultos(); }

// ---------------- Pediátrico ----------------
let peActual;
function selPediatrico() {
  const f = datos.pe.find(x => x['Clave Selección'] === $('#pe-f').value);
  mostrarFicha(f, 'pe');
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
const tiposReceta = []; // 'adultos' / 'pediatrico' por cada línea agregada (define el título de la receta)
function pintarReceta() { $('#receta').textContent = receta.length ? receta.map((r, i) => `${i + 1}) ${r.replace(/^Rp\/ /, '')}`).join('\n\n') : 'Aún no hay fármacos agregados.'; rxItems(); pintarRx(); }
$('#ad-add').onclick = () => { if (adActual?.linea) { receta.push(adActual.linea); tiposReceta.push('adultos'); pintarReceta(); } };
$('#pe-add').onclick = () => { if (peActual?.linea) { receta.push(peActual.linea); tiposReceta.push('pediatrico'); pintarReceta(); } };
$('#r-clear').onclick = () => { receta = []; tiposReceta.length = 0; pintarReceta(); };
$('#r-copy').onclick = async () => { if (receta.length) { await navigator.clipboard.writeText('Rp.\n' + $('#receta').textContent); $('#r-copy').textContent = '¡Copiado!'; setTimeout(() => $('#r-copy').textContent = 'Copiar texto', 1500); } };

// ---------------- Receta imprimible ----------------
// Los datos del paciente NUNCA se guardan en la plataforma: solo viven en esta pantalla.
// Del profesional sí se recuerdan en este navegador (localStorage) para no reescribirlos.
const RX_PRO = ['rx-pro', 'rx-pro-rut', 'rx-sis'];
const rxGuardar = () => { const o = {}; RX_PRO.forEach(id => { o[id] = $('#' + id).value; }); try { localStorage.setItem('rx_pro', JSON.stringify(o)); } catch {} };
const rxCargar = () => { try { const o = JSON.parse(localStorage.getItem('rx_pro') || '{}'); RX_PRO.forEach(id => { if (o[id]) $('#' + id).value = o[id]; }); } catch {} };
const rxFirma = () => {
  const nom = $('#rx-firma-nom'), rut = $('#rx-firma-rut');
  if (nom) nom.textContent = $('#rx-pro').value.trim() || 'Cirujano Dentista';
  if (rut) rut.textContent = $('#rx-pro-rut').value.trim() || '—';
};
// Separa cada línea de la receta en medicamento (destacado) y posología.
function rxItem(linea) {
  const t = linea.replace(/^Rp\/ /, '').trim(), ls = t.split('\n').map(s => s.trim()).filter(Boolean);
  if (ls.length > 1) return { med: ls[0], pos: ls.slice(1).join(' ') };
  const i = t.lastIndexOf(' — ');
  return i < 0 ? { med: t, pos: '' } : { med: t.slice(0, i), pos: t.slice(i + 3) };
}
// Cabecera de la hoja: fecha automática y título según el tipo de receta.
function pintarRx() {
  $('#rx-fecha').textContent = 'Fecha: ' + new Date().toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const t = new Set(tiposReceta);
  const sufijo = t.size > 1 ? ' — MIXTA' : t.has('pediatrico') ? ' — PEDIÁTRICA' : t.has('adultos') ? ' — ADULTOS' : '';
  $('#rx-titulo').textContent = 'Receta médica / odontológica' + sufijo;
  rxFirma(); // asegura que la firma muestre el nombre y el RUT ya escritos en la receta
}
// Ajusta el alto de cada posología al texto que contiene.
const rxAutoGrow = () => $('#rx-items').querySelectorAll('textarea').forEach(t => { if (t.scrollHeight) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; } });
// Cada medicamento es un campo editable: permite corregir la dosis a mano (p. ej. 0,45 → 0,5).
function rxItems() {
  $('#rx-items').innerHTML = receta.length
    ? receta.map(l => { const { med, pos } = rxItem(l); return `<li><input class="rx-med" value="${esc(med)}" autocomplete="off" spellcheck="false"><textarea class="rx-pos" rows="1" spellcheck="false">${esc(pos)}</textarea></li>`; }).join('')
    : '<li class="vacio">Aún no hay fármacos agregados. Agrégalos desde las calculadoras de adultos o pediátricos.</li>';
  rxAutoGrow();
}
$('#rx-items').addEventListener('input', e => { if (e.target.tagName === 'TEXTAREA') { e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px'; } });
RX_PRO.forEach(id => ['input', 'change', 'blur'].forEach(ev => $('#' + id).addEventListener(ev, () => { rxGuardar(); rxFirma(); })));
rxCargar(); rxFirma();
$('#rx-print').onclick = () => { rxFirma(); window.print(); };
$('#rx-pdf').onclick = async () => {
  const aviso = $('#rx-aviso');
  if (typeof html2pdf !== 'function') return void (aviso.textContent = 'No se pudo cargar el generador de PDF. Usa "Imprimir" y elige "Guardar como PDF".');
  rxFirma(); // datos de la firma al día antes de generar el documento
  aviso.textContent = 'Generando PDF…';
  const paciente = ($('#rx-pac').value.trim() || 'paciente').replace(/[^\wáéíóúñÁÉÍÓÚÑ]+/gi, '_');
  document.body.classList.add('imprimiendo'); // oculta las marcas de ayuda ("(Editable)") en el PDF

  // La hoja se mueve temporalmente a un contenedor fijo, anclado arriba e invisible.
  // Así el PDF queda alineado al margen superior (sin espacio en blanco) y a ancho completo.
  const rx = document.getElementById('rx');
  const padre = rx.parentNode, ref = rx.nextSibling;
  const host = document.createElement('div');
  host.className = 'rx-pdf-host';
  document.body.appendChild(host);
  host.appendChild(rx);

  try {
    await html2pdf().set({
      margin: [12.7, 12.7, 12.7, 12.7],
      image: { type: 'jpeg', quality: 0.98 },
      html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 },
      jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' },
      pagebreak: { mode: ['css', 'legacy'] }
    }).from(rx).save(`receta_${paciente}.pdf`);
    aviso.textContent = 'PDF descargado.';
  } catch (e) {
    aviso.textContent = 'No se pudo generar el PDF: ' + e.message;
  } finally {
    padre.insertBefore(rx, ref); // devuelve la hoja a su lugar
    host.remove();
    document.body.classList.remove('imprimiendo');
  }
};

// ---------------- Sugerencias (las envía cualquier usuario; llegan al panel de administración) ----------------
$('#sg-enviar').onclick = async () => {
  const titulo = $('#sg-titulo').value.trim(), mensaje = $('#sg-mensaje').value.trim(), aviso = $('#sg-aviso');
  if (titulo.length < 3) return aviso.textContent = 'Escribe un título (mín. 3 caracteres).';
  if (mensaje.length < 5) return aviso.textContent = 'Escribe un mensaje (mín. 5 caracteres).';
  const btn = $('#sg-enviar');
  btn.disabled = true; aviso.textContent = 'Enviando…';
  try {
    await api('/api/sugerencias', { method: 'POST', body: JSON.stringify({ titulo, mensaje }) });
    $('#sg-titulo').value = ''; $('#sg-mensaje').value = '';
    aviso.textContent = '¡Gracias! Tu sugerencia fue enviada al panel de administración.';
  } catch (e) { aviso.textContent = e.message; }
  btn.disabled = false;
};

// ---------------- Administración (visible solo para el correo administrador) ----------------
const fecha = s => s ? new Date(s).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '';

async function cargarUsuarios() {
  const { usuarios } = await api('/api/admin/usuarios');
  $('#u-tabla tbody').innerHTML = usuarios.map((u, i) => {
    const estado = u.activo ? '<span class="chip OK">Activo</span>' : '<span class="chip NO">Inactivo</span>';
    const rol = u.admin ? ' <span class="chip">Admin</span>' : '';
    const botones = [`<button class="btn sec mini" data-editar="${u.id}" data-email="${esc(u.email)}"${u.admin ? ' data-admin="1"' : ''}>Editar</button>`];
    if (!u.admin) botones.push(
      `<button class="btn sec mini" data-toggle="${u.id}" data-activo="${u.activo ? '1' : ''}">${u.activo ? 'Desactivar' : 'Activar'}</button>`,
      `<button class="btn sec mini" data-eliminar="${u.id}" data-email="${esc(u.email)}">Eliminar</button>`);
    return `<tr><td>${i + 1}</td><td>${esc(u.email)}${rol}</td><td>${estado}</td><td>${fecha(u.creado_en)}</td><td class="acciones">${botones.join(' ')}</td></tr>`;
  }).join('');
}

async function cargarSugerencias() {
  const { sugerencias } = await api('/api/admin/sugerencias');
  const tb = $('#sg-tabla tbody');
  tb.innerHTML = sugerencias.length
    ? sugerencias.map(s => `<tr><td>${fecha(s.creado_en)}</td><td>${esc(s.email || '—')}</td><td><strong>${esc(s.titulo)}</strong>\n${esc(s.mensaje)}</td><td class="acciones"><button class="btn sec mini" data-del-sg="${s.id}">Eliminar</button></td></tr>`).join('')
    : '<tr><td colspan="4" class="muted">Aún no hay sugerencias.</td></tr>';
}

// Dispositivo a partir del agente del navegador (Chrome · Android, Safari · iOS, …).
const dispositivo = ag => {
  if (!ag) return '—';
  const nav = /Edg\//.test(ag) ? 'Edge' : /OPR\//.test(ag) ? 'Opera' : /Chrome\//.test(ag) ? 'Chrome' : /Firefox\//.test(ag) ? 'Firefox' : /Safari\//.test(ag) ? 'Safari' : 'Otro';
  const so = /Android/.test(ag) ? 'Android' : /iPhone|iPad|iPod/.test(ag) ? 'iOS' : /Windows/.test(ag) ? 'Windows' : /Mac OS X/.test(ag) ? 'macOS' : /Linux/.test(ag) ? 'Linux' : '—';
  return `${nav} · ${so}`;
};
const fechaHora = s => s ? new Date(s).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }) : '';

async function cargarConexiones() {
  const { conexiones } = await api('/api/admin/conexiones');
  const tb = $('#cx-tabla tbody');
  tb.innerHTML = conexiones.length
    ? conexiones.map((c, i) => `<tr><td>${i + 1}</td><td>${esc(c.email || '—')}</td><td>${fechaHora(c.creado_en)}</td><td>${esc(c.ip || '—')}</td><td>${esc(dispositivo(c.agente))}</td></tr>`).join('')
    : '<tr><td colspan="5" class="muted">Aún no hay conexiones registradas.</td></tr>';
}

function iniciarAdmin() {
  $('#tab-admin').hidden = false;
  $('#tab-conexiones').hidden = false;
  const modal = $('#u-modal');
  $('#u-add').onclick = async () => {
    const email = $('#u-email').value.trim(), password = $('#u-pass').value, aviso = $('#u-aviso');
    if (!email) return aviso.textContent = 'Escribe un correo electrónico.';
    if (password.length < 8) return aviso.textContent = 'La contraseña debe tener al menos 8 caracteres.';
    aviso.textContent = 'Creando…';
    try {
      await api('/api/admin/usuarios', { method: 'POST', body: JSON.stringify({ email, password }) });
      $('#u-email').value = ''; $('#u-pass').value = '';
      aviso.textContent = `Usuario creado: ${email}`;
      await cargarUsuarios();
    } catch (e) { aviso.textContent = e.message; }
  };
  $('#u-tabla').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    try {
      if (b.dataset.editar) {
        $('#e-id').value = b.dataset.editar;
        $('#e-email').value = b.dataset.email;
        $('#e-email').disabled = !!b.dataset.admin;
        $('#e-pass').value = ''; $('#e-aviso').textContent = '';
        return modal.showModal();
      }
      if (b.dataset.toggle) {
        await api('/api/admin/usuarios/' + b.dataset.toggle, { method: 'PATCH', body: JSON.stringify({ activo: !b.dataset.activo }) });
      } else if (b.dataset.eliminar) {
        if (!confirm(`¿Eliminar definitivamente a ${b.dataset.email}?`)) return;
        await api('/api/admin/usuarios/' + b.dataset.eliminar, { method: 'DELETE' });
      } else return;
      await cargarUsuarios();
    } catch (err) { alert(err.message); }
  };
  $('#u-form').onsubmit = async ev => {
    ev.preventDefault();
    const email = $('#e-email').value.trim(), password = $('#e-pass').value, aviso = $('#e-aviso');
    if (!email) return aviso.textContent = 'Escribe un correo electrónico.';
    if (password && password.length < 8) return aviso.textContent = 'La contraseña debe tener al menos 8 caracteres.';
    aviso.textContent = 'Guardando…';
    const cuerpo = { password };
    if (!$('#e-email').disabled) cuerpo.email = email;
    try {
      await api('/api/admin/usuarios/' + $('#e-id').value, { method: 'PATCH', body: JSON.stringify(cuerpo) });
      modal.close();
      await cargarUsuarios();
    } catch (e) { aviso.textContent = e.message; }
  };
  $('#e-cancel').onclick = () => modal.close();
  $('#sg-tabla').onclick = async e => {
    const b = e.target.closest('button'); if (!b || !b.dataset.delSg) return;
    if (!confirm('¿Eliminar esta sugerencia?')) return;
    try { await api('/api/admin/sugerencias/' + b.dataset.delSg, { method: 'DELETE' }); await cargarSugerencias(); }
    catch (err) { alert(err.message); }
  };
  cargarUsuarios().catch(e => $('#u-aviso').textContent = e.message);
  cargarSugerencias().catch(e => $('#sg-admin-aviso').textContent = e.message);
  cargarConexiones().catch(e => $('#cx-aviso').textContent = e.message);
}

// ---------------- Inicio ----------------
(async () => {
  try {
    const yo = await api('/api/auth/me');
    $('#usuario').textContent = yo.email;
    if (yo.admin) iniciarAdmin();
    const [ad, pe, an, gu] = await Promise.all([api('/api/catalogo/adultos'), api('/api/catalogo/pediatrico'), api('/api/catalogo/anestesicos'), api('/api/guias')]);
    Object.assign(datos, { ad, pe, an, gu });
    opciones('#a-sel', an.map(a => [a.nombre])); opciones('#ad-f', opcionesFarmacos(ad)); opciones('#pe-f', opcionesFarmacos(pe));
    opciones('#ad-frec', FREC.map(([t, n]) => [n, t])); opciones('#pe-frec', FREC.map(([t, n]) => [n, t]));
    $('#ad-frec').value = 3; $('#pe-frec').value = 3; $('#pe-dias').value = 7;
    $('#a-sel').onchange = $('#a-peso').oninput = calcAnestesico;
    $('#ad-f').onchange = selAdulto; $('#ad-dosis').oninput = $('#ad-frec').onchange = $('#ad-dias').oninput = calcAdultos;
    $('#pe-f').onchange = selPediatrico; $('#pe-peso').oninput = $('#pe-dosis').oninput = $('#pe-frec').onchange = $('#pe-dias').oninput = calcPediatrico;
    $('#pe-est').onclick = () => { const e = Number($('#pe-edad').value); if (e >= 0 && $('#pe-edad').value !== '') { $('#pe-peso').value = e < 6 ? e * 2 + 8 : e * 3 + 3; calcPediatrico(); } };
    selAdulto(); selPediatrico(); evaluarSignos(); pintarReceta(); $('#rcard').hidden = true;
  } catch (e) { $('#aviso').textContent = 'No se pudo cargar la información: ' + e.message; }
  const ov = $('#cargando'); if (ov) { ov.classList.add('oculto'); setTimeout(() => ov.remove(), 300); }
})();
