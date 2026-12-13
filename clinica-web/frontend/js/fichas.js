// Fichas por principio activo; las asociaciones reúnen las advertencias de sus componentes.
const fichaFarmaco = (() => {
  const fichas = new Map();
  function registrar(nombres, familia, precaucion, pediatria = '') {
    for (const nombre of nombres.split('|')) fichas.set(nombre, { familia, precaucion, pediatria });
  }
  const alergia = 'Comprobar antecedentes de alergia a betalactámicos y el tipo de reacción.';
  const pen = 'Antibiótico · penicilina';
  registrar('Penicilina G Benzatina / Sódica', pen, `${alergia} Verificar la sal: la presentación benzatina es exclusivamente intramuscular; nunca intravenosa.`);
  registrar('Amoxicilina|Ampicilina', pen, `${alergia} Revisar función renal si existe insuficiencia renal.`);
  registrar('Amoxicilina / Ácido Clavulánico|Amoxicilina / Ác. Clavulánico', 'Penicilina + inhibidor de betalactamasas', `${alergia} Evitar si hubo ictericia o lesión hepática con esta asociación.`, 'Comprobar la proporción de ambos componentes: las suspensiones no son intercambiables volumen por volumen.');
  registrar('Cloxacilina|Flucloxacilina', pen, `${alergia} Revisar antecedentes de lesión hepática asociada al fármaco.`);
  registrar('Cefadroxilo|Cefazolina|Cefadroxilo / Cefalexina', 'Antibiótico · cefalosporina', `${alergia} Valorar reacciones inmediatas graves antes de seleccionar una cefalosporina.`);
  registrar('Ceftriaxona', 'Antibiótico · cefalosporina', `${alergia} No mezclar con soluciones intravenosas que contengan calcio.`);
  const qt = 'Revisar QT prolongado, alteraciones de potasio o magnesio y otros medicamentos que prolonguen el QT.';
  registrar('Azitromicina', 'Antibiótico · macrólido', qt);
  registrar('Claritromicina|Eritromicina', 'Antibiótico · macrólido', `${qt} Revisar interacciones, especialmente con simvastatina o lovastatina.`);
  registrar('Clindamicina|Lincomicina', 'Antibiótico · lincosamida', 'Riesgo de colitis por C. difficile. Evaluar diarrea intensa o persistente durante o después del tratamiento.');
  registrar('Metronidazol', 'Antimicrobiano · nitroimidazol', 'Evitar alcohol durante el tratamiento y el intervalo posterior indicado en el prospecto. Puede potenciar anticoagulantes como warfarina.');
  registrar('Tetraciclina', 'Antibiótico · tetraciclina', 'Evitar en embarazo y menores de 8 años. Hierro, calcio y antiácidos reducen su absorción.');
  registrar('Clorhexidina 0,12%|Clorhexidina 0,05%', 'Antiséptico · bisbiguanida', 'No ingerir el colutorio. Evitar si hay alergia a clorhexidina; puede alterar el gusto y teñir los dientes.');
  registrar('Miconazol 2% Gel Oral', 'Antifúngico · imidazol', 'El gel oral puede potenciar marcadamente la warfarina y provocar sangrado; revisar la interacción antes de indicar.');
  registrar('Nistatina Tópica / Suspensión', 'Antifúngico · polieno', 'Verificar que la presentación sea de uso oral; las formulaciones cutáneas no son intercambiables con la suspensión oral.');
  registrar('Aciclovir', 'Antiviral · análogo de nucleósido', 'Valorar hidratación, función renal y otros fármacos nefrotóxicos; la insuficiencia renal puede requerir ajuste.');
  registrar('Paracetamol', 'Analgésico y antipirético', 'Sumar el paracetamol de todos los productos para evitar sobredosis y daño hepático. Revisar hepatopatía.', 'Confirmar la concentración y la unidad indicada (gotas o mL).');
  const aine = 'Con hipertensión arterial (HTA), revisar el control de la presión: puede elevarla. Valorar función renal, insuficiencia cardíaca, úlcera o sangrado digestivo, anticoagulantes y alergia a AINE. No combinar con otro AINE.';
  const deshidratacion = 'Evitar en caso de deshidratación por el riesgo de lesión renal; verificar edad y presentación autorizadas.';
  registrar('Ibuprofeno|Ibuprofeno 400 mg|Diclofenaco|Diclofenaco Sódico / Potásico', 'AINE', aine, deshidratacion);
  registrar('Dexketoprofeno|Dexketoprofeno Trometamol|Ketoprofeno|Naproxeno Sódico|Clonixinato de Lisina|Ácido Mefenámico|Meloxicam|Glucametacina', 'AINE', aine);
  registrar('Ketorolaco Trometamol|Piroxicam', 'AINE', `${aine} Especial atención al riesgo gastrointestinal y a los límites de uso de la ficha técnica.`);
  registrar('Celecoxib|Etoricoxib', 'AINE selectivo de COX-2', `${aine} Revisar especialmente el riesgo cardiovascular y las contraindicaciones del producto.`);
  registrar('Nimesulida', 'AINE', `${aine} Riesgo de hepatotoxicidad: verificar antecedentes hepáticos y restricciones locales.`);
  registrar('Metamizol Sódico', 'Analgésico · pirazolona', 'Riesgo de agranulocitosis: ante fiebre, dolor de garganta o úlceras de mucosas, suspender y solicitar evaluación urgente.');
  const opioide = 'Riesgo de sedación y depresión respiratoria. Evitar alcohol y revisar el uso de benzodiacepinas u otros sedantes.';
  registrar('Codeína', 'Opioide', opioide);
  registrar('Tramadol', 'Opioide', `${opioide} Revisar antecedentes de convulsiones y fármacos serotoninérgicos.`);
  registrar('Ciclobenzaprina', 'Relajante muscular', 'Puede producir somnolencia. Revisar arritmias, uso de IMAO y otros fármacos serotoninérgicos.');
  registrar('Clormezanona', 'Relajante muscular', 'Verificar autorización local y alternativas por el riesgo de reacciones cutáneas graves.');
  registrar('Clorzoxazona', 'Relajante muscular', 'Puede causar sedación y lesión hepática. Evitar alcohol y revisar antecedentes hepáticos.');
  registrar('Omeprazol|Esomeprazol', 'Inhibidor de la bomba de protones', 'Revisar la interacción con clopidogrel y la necesidad de continuar si el uso es prolongado.');

  return (farmaco, pediatrico = false) => {
    const nombre = String(farmaco || '').split(' (')[0];
    const partes = nombre.split(' + ').map(n => fichas.get(n));
    if (partes.some(p => !p)) return { familia: 'Sin clasificar', precauciones: ['Ficha pendiente. Consultar el folleto profesional de esta presentación.'] };
    const precauciones = partes.flatMap(p => [p.precaucion, pediatrico && p.pediatria]).filter(Boolean);
    if (pediatrico) precauciones.push('Verificar peso actual, edad autorizada y concentración de esta presentación.');
    return { familia: [...new Set(partes.map(p => p.familia))].join(' + '), precauciones: [...new Set(precauciones)] };
  };
})();
