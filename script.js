/* ═══════════════════════════════════════════════════════════════════════
   DCK Intelligence · script.js
   Motor de análisis competitivo para herramientas eléctricas e industriales
   ═══════════════════════════════════════════════════════════════════════ */

'use strict';

// ── STATE ──────────────────────────────────────────────────────────────
const state = {
  rawData: [],
  dckProducts: [],
  competitorProducts: [],
  comparisons: [],
  filteredComparisons: [],
  charts: {},
  currentPage: 1,
  pageSize: 20,
  sortKey: '',
  sortDir: 'asc',
  filters: { search: '', brand: '', category: '', position: '', similarity: '' }
};

// ── BRAND COLORS ───────────────────────────────────────────────────────
const BRAND_COLORS = {
  'truper':    '#e74c3c',
  'einhell':   '#e67e22',
  'total':     '#f39c12',
  'stanley':   '#27ae60',
  'dongcheng': '#16a085',
  'bosch':     '#2980b9',
  'makita':    '#8e44ad',
  'dewalt':    '#d4ac0d',
  'milwaukee': '#c0392b',
  'default':   '#7f8c8d'
};

function getBrandColor(brand) {
  return BRAND_COLORS[(brand || '').toLowerCase()] || BRAND_COLORS.default;
}

// ── NORMALIZACIÓN DE TEXTO ─────────────────────────────────────────────
function normalizeText(text) {
  if (!text) return '';
  return String(text)
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractNumber(text, unit) {
  if (!text) return null;
  const patterns = {
    nm: /(\d+(?:[.,]\d+)?)\s*(?:nm|newton)/i,
    v:  /(\d+(?:[.,]\d+)?)\s*v\b/i,
    ah: /(\d+(?:[.,]\d+)?)\s*(?:ah|a\.h)/i,
    rpm: /(\d[\d.,]*)\s*(?:rpm|r\.p\.m)/i,
    w:  /(\d+(?:[.,]\d+)?)\s*w\b/i,
    db: /(\d+(?:[.,]\d+)?)\s*db/i,
    kg: /(\d+(?:[.,]\d+)?)\s*kg/i,
    mm: /(\d+(?:[.,]\d+)?)\s*mm/i,
    inch: /(\d+(?:[.,]\d+)?)\s*(?:"|pulgadas?|inch)/i
  };
  const pattern = patterns[unit.toLowerCase()];
  if (!pattern) return null;
  const match = String(text).match(pattern);
  if (!match) return null;
  return parseFloat(match[1].replace(',', '.'));
}

function extractTechSpecs(text) {
  const t = String(text || '');
  return {
    nm:       extractNumber(t, 'nm'),
    voltage:  extractNumber(t, 'v'),
    ah:       extractNumber(t, 'ah'),
    rpm:      extractNumber(t, 'rpm'),
    watts:    extractNumber(t, 'w'),
    kg:       extractNumber(t, 'kg'),
    brushless: /brushless|sin escobillas/i.test(t),
    corded:   /\b(?:corded|con cable|enchufable|110v|220v|120v)\b/i.test(t),
    battery:  /\b(?:bateria|battery|inalambr|cordless)\b/i.test(t),
    half:     /1\/2/i.test(t),
    quarter:  /1\/4/i.test(t),
    threeEighths: /3\/8/i.test(t),
    impact:   /impacto|impact/i.test(t),
    drill:    /taladro|drill|rotomartillo|roto/i.test(t),
    grinder:  /amoladora|grinder|angular/i.test(t),
    saw:      /sierra|saw|circular|inglete|miter/i.test(t),
    welder:   /soldad|welder|welding|inversor/i.test(t),
    compressor: /compressor|compresor/i.test(t),
  };
}

function categorize(text) {
  const t = normalizeText(text);
  if (/impacto|impact/.test(t)) return 'Atornilladores de Impacto';
  if (/taladro|drill|rotomartillo|roto martillo/.test(t)) return 'Taladros';
  if (/amoladora|grinder|angular/.test(t)) return 'Amoladoras';
  if (/sierra|circular|inglete|miter|caladora|jigsaw|sable/.test(t)) return 'Sierras';
  if (/soldad|welder|welding|inversor|mig|tig/.test(t)) return 'Soldadura';
  if (/compresor|compressor/.test(t)) return 'Compresores';
  if (/lijadora|sander/.test(t)) return 'Lijadoras';
  if (/pistola|nail gun|clavadora|grapadora/.test(t)) return 'Clavadoras/Grapas';
  if (/cortadora|cutter|plasma/.test(t)) return 'Corte';
  if (/generador|generator/.test(t)) return 'Generadores';
  if (/bateria|battery|cargador|charger/.test(t)) return 'Baterías y Cargadores';
  return 'Otras Herramientas';
}

// ── MOTOR DE SIMILITUD ─────────────────────────────────────────────────
function calculateSimilarity(productA, productB) {
  const specA = productA._specs || extractTechSpecs((productA.descripcion || '') + ' ' + (productA.caracteristicas || ''));
  const specB = productB._specs || extractTechSpecs((productB.descripcion || '') + ' ' + (productB.caracteristicas || ''));
  const catA = productA._category || categorize(productA.descripcion || '');
  const catB = productB._category || categorize(productB.descripcion || '');

  let score = 0;
  let maxScore = 0;
  const diffs = [];

  // Category match (high weight)
  maxScore += 30;
  if (catA === catB) score += 30;
  else {
    const diff = `Categorías distintas: ${catA} vs ${catB}`;
    diffs.push(diff);
  }

  // Boolean specs (brushless, cordless, battery type)
  const boolSpecs = [
    { key: 'brushless', label: 'Motor Brushless', weight: 15 },
    { key: 'battery',   label: 'Inalámbrico',     weight: 8 },
    { key: 'corded',    label: 'Con cable',        weight: 8 },
    { key: 'impact',    label: 'Tipo impacto',     weight: 10 },
    { key: 'half',      label: 'Mandril 1/2"',     weight: 8 },
    { key: 'quarter',   label: 'Mandril 1/4"',     weight: 8 },
  ];
  for (const bs of boolSpecs) {
    if (specA[bs.key] !== undefined && specB[bs.key] !== undefined) {
      maxScore += bs.weight;
      if (specA[bs.key] === specB[bs.key]) score += bs.weight;
      else diffs.push(`${bs.label}: ${specA[bs.key] ? 'Sí' : 'No'} vs ${specB[bs.key] ? 'Sí' : 'No'}`);
    }
  }

  // Numeric specs with tolerance
  const numSpecs = [
    { key: 'nm',      label: 'Torque',    weight: 20, tol: 0.15 },
    { key: 'voltage', label: 'Voltaje',   weight: 18, tol: 0.05 },
    { key: 'ah',      label: 'Amperaje',  weight: 12, tol: 0.20 },
    { key: 'watts',   label: 'Potencia',  weight: 15, tol: 0.15 },
    { key: 'rpm',     label: 'Velocidad', weight: 8,  tol: 0.25 },
  ];
  for (const ns of numSpecs) {
    const a = specA[ns.key], b = specB[ns.key];
    if (a !== null && b !== null) {
      maxScore += ns.weight;
      const ratio = Math.abs(a - b) / Math.max(a, b, 1);
      if (ratio <= ns.tol) {
        score += ns.weight * (1 - ratio / ns.tol);
      } else {
        const unit = ns.key === 'nm' ? 'Nm' : ns.key === 'voltage' ? 'V' : ns.key === 'ah' ? 'Ah' : ns.key === 'watts' ? 'W' : 'RPM';
        diffs.push(`${ns.label}: ${a}${unit} vs ${b}${unit}`);
      }
    }
  }

  // Fuse.js text similarity bonus
  const textA = normalizeText((productA.descripcion || '') + ' ' + (productA.caracteristicas || ''));
  const textB = normalizeText((productB.descripcion || '') + ' ' + (productB.caracteristicas || ''));
  const words = textA.split(' ').filter(w => w.length > 3);
  const wordsB = new Set(textB.split(' '));
  const overlap = words.filter(w => wordsB.has(w)).length;
  const textBonus = Math.min(10, Math.round((overlap / Math.max(words.length, 1)) * 15));
  score += textBonus;
  maxScore += 10;

  const pct = maxScore > 0 ? Math.min(100, Math.round((score / maxScore) * 100)) : 0;
  return { similarity: pct, differences: diffs };
}

// ── PROCESSING PIPELINE ────────────────────────────────────────────────
function parsePrice(val) {
  if (val === null || val === undefined) return 0;
  const s = String(val).replace(/[$\s]/g, '').replace(/\./g, '').replace(',', '.');
  const n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}

function mapColumns(row) {
  const keys = Object.keys(row);
  const find = (candidates) => {
    for (const c of candidates) {
      const k = keys.find(k => normalizeText(k).includes(normalizeText(c)));
      if (k) return row[k];
    }
    return '';
  };
  return {
    marca:       String(find(['marca','brand','fabricante']) || '').trim(),
    referencia:  String(find(['referencia','ref','sku','codigo','code']) || '').trim(),
    descripcion: String(find(['descripcion','description','nombre','name','titulo','title','producto']) || '').trim(),
    precio:      parsePrice(find(['precio','price','costo','cost','valor','value'])),
    url:         String(find(['url','link','enlace','href']) || '').trim(),
    categoria:   String(find(['categoria','category','tipo','type']) || '').trim(),
    caracteristicas: String(find(['caracteristicas','característica','specs','especificaciones','features','atributos']) || '').trim(),
  };
}

function processData(rows) {
  const products = rows.map(r => {
    const p = mapColumns(r);
    const descPlusChars = (p.descripcion + ' ' + p.caracteristicas).toLowerCase();
    p._specs = extractTechSpecs(descPlusChars);
    p._category = p.categoria && p.categoria.length > 2 ? p.categoria : categorize(p.descripcion);
    p._brandNorm = normalizeText(p.marca);
    return p;
  }).filter(p => p.descripcion || p.referencia);

  // Separate DCK from competitors
  state.dckProducts = products.filter(p => p._brandNorm === 'dck' || /^dck/i.test(p.referencia));
  state.competitorProducts = products.filter(p => p._brandNorm !== 'dck' && !/^dck/i.test(p.referencia));

  // If no DCK found, treat first brand as DCK
  if (state.dckProducts.length === 0 && products.length > 0) {
    const firstBrand = products[0]._brandNorm;
    state.dckProducts = products.filter(p => p._brandNorm === firstBrand);
    state.competitorProducts = products.filter(p => p._brandNorm !== firstBrand);
  }

  setLoadingStatus('Calculando similitudes técnicas...', 60);
  return buildComparisons();
}

function buildComparisons() {
  const comparisons = [];

  for (const dck of state.dckProducts) {
    const matches = [];

    for (const comp of state.competitorProducts) {
      if (!comp.precio) continue;
      const { similarity, differences } = calculateSimilarity(dck, comp);
      if (similarity >= 30) {
        matches.push({ ...comp, _similarity: similarity, _differences: differences });
      }
    }

    matches.sort((a, b) => b._similarity - a._similarity);

    let cheapest = null, cheapestPrice = Infinity, highestPrice = 0, priceSum = 0;
    for (const m of matches) {
      if (m.precio > 0) {
        priceSum += m.precio;
        if (m.precio < cheapestPrice) { cheapestPrice = m.precio; cheapest = m; }
        if (m.precio > highestPrice) highestPrice = m.precio;
      }
    }

    const avgPrice = matches.length > 0 ? priceSum / matches.filter(m => m.precio > 0).length : 0;
    const diffPesos = dck.precio && cheapest ? dck.precio - cheapest.precio : 0;
    const diffPct = cheapest && cheapest.precio > 0 ? ((dck.precio - cheapest.precio) / cheapest.precio) * 100 : 0;

    comparisons.push({
      dck,
      matches,
      cheapest,
      cheapestPrice: cheapestPrice === Infinity ? 0 : cheapestPrice,
      highestPrice,
      avgPrice,
      diffPesos,
      diffPct,
      avgSimilarity: matches.length > 0 ? Math.round(matches.reduce((s, m) => s + m._similarity, 0) / matches.length) : 0,
      topSimilarity: matches.length > 0 ? matches[0]._similarity : 0,
    });
  }

  state.comparisons = comparisons;
  state.filteredComparisons = [...comparisons];
  return comparisons;
}

// ── DEMO DATA ──────────────────────────────────────────────────────────
function loadDemoData() {
  const demo = [
    // DCK Products
    { marca:'DCK', referencia:'DCK-ATI-208', descripcion:'Atornillador De Impacto DCK 208 Nm Brushless + 2 Baterías 4 Ah 18V', precio:589000, url:'', categoria:'Atornilladores de Impacto', caracteristicas:'Torque 208 Nm, Motor Brushless, 18V, 2 baterías 4Ah, 3200 RPM' },
    { marca:'DCK', referencia:'DCK-TAL-13', descripcion:'Taladro Percutor DCK 13mm 750W Con Cable 3000 RPM', precio:280000, url:'', categoria:'Taladros', caracteristicas:'750W, 13mm, 3000 RPM, Con cable 110/220V' },
    { marca:'DCK', referencia:'DCK-AMO-115', descripcion:'Amoladora Angular DCK 115mm 850W 11000 RPM', precio:195000, url:'', categoria:'Amoladoras', caracteristicas:'850W, 115mm, 11000 RPM, Con cable' },
    { marca:'DCK', referencia:'DCK-TAL-BL18', descripcion:'Taladro Inalámbrico Brushless DCK 18V 2 Baterías 2Ah', precio:420000, url:'', categoria:'Taladros', caracteristicas:'18V Brushless, 2 baterías 2Ah, 1800 RPM, 55 Nm' },
    { marca:'DCK', referencia:'DCK-SIE-185', descripcion:'Sierra Circular DCK 185mm 1400W Con Cable 5500 RPM', precio:345000, url:'', categoria:'Sierras', caracteristicas:'1400W, 185mm, 5500 RPM, 65mm profundidad corte' },
    { marca:'DCK', referencia:'DCK-SOL-160', descripcion:'Soldador Inversor DCK 160A MMA IGBT', precio:490000, url:'', categoria:'Soldadura', caracteristicas:'160A, IGBT, Entrada 220V, MMA, Electrodo 4mm' },
    { marca:'DCK', referencia:'DCK-COM-25L', descripcion:'Compresor DCK 25 Litros 2HP 8 Bar', precio:620000, url:'', categoria:'Compresores', caracteristicas:'25L, 2HP, 8 Bar, 220V, 1680W' },
    { marca:'DCK', referencia:'DCK-ATI-400', descripcion:'Llave de Impacto DCK 1/2 400 Nm Brushless 18V + Batería 5Ah', precio:750000, url:'', categoria:'Atornilladores de Impacto', caracteristicas:'Llave impacto 1/2, 400 Nm, Brushless, 18V, batería 5Ah, 2800 RPM' },
    { marca:'DCK', referencia:'DCK-LIJ-125', descripcion:'Lijadora Orbital DCK 125mm 300W 12000 OPM', precio:175000, url:'', categoria:'Lijadoras', caracteristicas:'300W, 125mm, 12000 OPM, 2mm órbita, Con cable' },
    { marca:'DCK', referencia:'DCK-TAL-800W', descripcion:'Taladro Percutor DCK 800W 13mm Con Cable Variable', precio:210000, url:'', categoria:'Taladros', caracteristicas:'800W, 13mm, velocidad variable 0-3000 RPM, percutor' },

    // Einhell
    { marca:'Einhell', referencia:'TE-CI-18LI-BL', descripcion:'Atornillador Impacto 1/4 Brushless 18V 180 Nm + Batería 4.0 Ah', precio:520000, url:'https://www.homecenter.com.co/homecenter-co/product/361234', categoria:'Atornilladores de Impacto', caracteristicas:'180 Nm, Brushless, 18V, 1 batería 4Ah, 3200 RPM' },
    { marca:'Einhell', referencia:'TE-CD-18LI-BL', descripcion:'Taladro Inalámbrico Brushless 18V 2 Baterías 3Ah 60Nm', precio:390000, url:'https://www.homecenter.com.co/homecenter-co/product/361235', categoria:'Taladros', caracteristicas:'18V Brushless, 2 baterías 3Ah, 1800 RPM, 60 Nm' },
    { marca:'Einhell', referencia:'TE-AG-115', descripcion:'Amoladora Angular 115mm 850W 11000 RPM Einhell', precio:170000, url:'https://www.homecenter.com.co/homecenter-co/product/361236', categoria:'Amoladoras', caracteristicas:'850W, 115mm, 11000 RPM, Con cable 220V' },
    { marca:'Einhell', referencia:'TE-INW-18LI', descripcion:'Llave de Impacto Einhell 1/2 390Nm Brushless 18V', precio:690000, url:'', categoria:'Atornilladores de Impacto', caracteristicas:'Llave 1/2, 390 Nm, Brushless, 18V, 2800 RPM' },
    { marca:'Einhell', referencia:'TE-CS-190', descripcion:'Sierra Circular Einhell 190mm 1400W 5000 RPM', precio:320000, url:'', categoria:'Sierras', caracteristicas:'1400W, 190mm, 5000 RPM, 70mm profundidad' },

    // Total Tools
    { marca:'Total', referencia:'TIWLI20031', descripcion:'Atornillador De Impacto Inalámbrico 1/4 Brushless 18V 200 Nm', precio:480000, url:'https://www.exito.com/product/totaltools-impacto', categoria:'Atornilladores de Impacto', caracteristicas:'200 Nm, Brushless, 18V, 1 batería 2Ah, 2800 RPM' },
    { marca:'Total', referencia:'TD10810606', descripcion:'Taladro Percutor Total 13mm 800W Con Cable 2800 RPM', precio:195000, url:'https://www.exito.com/product/totaltools-taladro', categoria:'Taladros', caracteristicas:'800W, 13mm, 2800 RPM, Con cable 220V' },
    { marca:'Total', referencia:'TAB115', descripcion:'Amoladora Angular Total 115mm 800W 11000 RPM', precio:145000, url:'https://www.exito.com/product/totaltools-amoladora', categoria:'Amoladoras', caracteristicas:'800W, 115mm, 11000 RPM' },
    { marca:'Total', referencia:'TWLI1552', descripcion:'Llave Impacto Total 1/2 420Nm 18V Inalámbrica', precio:580000, url:'', categoria:'Atornilladores de Impacto', caracteristicas:'Llave 1/2, 420 Nm, 18V, 2 baterías 2Ah' },
    { marca:'Total', referencia:'TCS18565', descripcion:'Sierra Circular Total 185mm 1200W 5400 RPM', precio:290000, url:'', categoria:'Sierras', caracteristicas:'1200W, 185mm, 5400 RPM' },
    { marca:'Total', referencia:'TXWI160', descripcion:'Soldador Inversor Total 160A MMA 220V IGBT', precio:420000, url:'', categoria:'Soldadura', caracteristicas:'160A, IGBT, 220V, MMA, electrodo 3.2mm' },

    // Truper
    { marca:'Truper', referencia:'TALI-34502', descripcion:'Atornillador de Impacto Truper 1/4 18V 180Nm Inalámbrico', precio:380000, url:'https://www.falabella.com.co/product/truper-impacto', categoria:'Atornilladores de Impacto', caracteristicas:'180 Nm, 18V, 1 batería 1.5Ah, 2500 RPM' },
    { marca:'Truper', referencia:'TAL-800V', descripcion:'Taladro Percutor Truper 800W 13mm Variable 3000 RPM', precio:155000, url:'https://www.falabella.com.co/product/truper-taladro', categoria:'Taladros', caracteristicas:'800W, 13mm, variable, percutor, 220V' },
    { marca:'Truper', referencia:'AMO-115T', descripcion:'Amoladora Angular Truper 115mm 780W 11000 RPM', precio:130000, url:'', categoria:'Amoladoras', caracteristicas:'780W, 115mm, 11000 RPM, disco abrasivo' },
    { marca:'Truper', referencia:'SC-185T', descripcion:'Sierra Circular Truper 185mm 1400W 5800 RPM', precio:275000, url:'', categoria:'Sierras', caracteristicas:'1400W, 185mm, 5800 RPM, con guía paralela' },
    { marca:'Truper', referencia:'SOLD-130T', descripcion:'Soldador Truper 130A Arco MMA 220V', precio:330000, url:'', categoria:'Soldadura', caracteristicas:'130A, 220V, MMA, electrodo 3.2mm' },
    { marca:'Truper', referencia:'COM-25T', descripcion:'Compresor Truper 25 Litros 2HP 8 Bar 220V', precio:580000, url:'', categoria:'Compresores', caracteristicas:'25L, 2HP, 8 Bar, 220V' },

    // Stanley
    { marca:'Stanley', referencia:'SCI20S2', descripcion:'Atornillador Impacto Stanley 1/4 20V 190 Nm Brushless', precio:550000, url:'', categoria:'Atornilladores de Impacto', caracteristicas:'190 Nm, Brushless, 20V (18V), 2 baterías 1.5Ah, 3250 RPM' },
    { marca:'Stanley', referencia:'SDH800K', descripcion:'Taladro Percutor Stanley 800W 13mm 2800 RPM', precio:230000, url:'', categoria:'Taladros', caracteristicas:'800W, 13mm, 2800 RPM, con cable' },
    { marca:'Stanley', referencia:'SG8115K', descripcion:'Amoladora Stanley 115mm 900W 11000 RPM', precio:190000, url:'', categoria:'Amoladoras', caracteristicas:'900W, 115mm, 11000 RPM' },

    // Bosch
    { marca:'Bosch', referencia:'GDX18V-210C', descripcion:'Atornillador Impacto Bosch GDX 210 Nm Brushless 18V Professional', precio:850000, url:'', categoria:'Atornilladores de Impacto', caracteristicas:'210 Nm, Brushless, 18V, 1 batería 2Ah, 3400 RPM, GDX' },
    { marca:'Bosch', referencia:'GSB18V-55', descripcion:'Taladro Inalámbrico Bosch Brushless 18V 55Nm 2 Baterías 2Ah', precio:720000, url:'', categoria:'Taladros', caracteristicas:'18V Brushless, 2 baterías 2Ah, 1900 RPM, 55 Nm' },
    { marca:'Bosch', referencia:'GWS900-100', descripcion:'Amoladora Bosch 100mm 900W 11000 RPM Professional', precio:310000, url:'', categoria:'Amoladoras', caracteristicas:'900W, 100mm, 11000 RPM, con cable 220V' },
    { marca:'Bosch', referencia:'GKS185-66', descripcion:'Sierra Circular Bosch 185mm 1400W 5500 RPM Professional', precio:620000, url:'', categoria:'Sierras', caracteristicas:'1400W, 185mm, 5500 RPM, 66mm profundidad' },

    // Makita
    { marca:'Makita', referencia:'DTD172RTJ', descripcion:'Atornillador Impacto Makita 18V 180 Nm Brushless XPT 2 Baterías', precio:980000, url:'', categoria:'Atornilladores de Impacto', caracteristicas:'180 Nm, Brushless XPT, 18V, 2 baterías 5Ah, 3500 RPM' },
    { marca:'Makita', referencia:'DHP482RTJ', descripcion:'Taladro Inalámbrico Makita Brushless 18V 2 Baterías 5Ah 62Nm', precio:890000, url:'', categoria:'Taladros', caracteristicas:'18V Brushless, 2 baterías 5Ah, 2000 RPM, 62 Nm' },
    { marca:'Makita', referencia:'GA4530', descripcion:'Amoladora Makita 115mm 720W 11000 RPM', precio:380000, url:'', categoria:'Amoladoras', caracteristicas:'720W, 115mm, 11000 RPM, con cable' },

    // DeWalt
    { marca:'DeWalt', referencia:'DCF887B', descripcion:'Atornillador Impacto DeWalt 20V Brushless 205Nm 3 Velocidades', precio:780000, url:'', categoria:'Atornilladores de Impacto', caracteristicas:'205 Nm, Brushless, 20V (18V), 3 velocidades, 3250 RPM' },
    { marca:'DeWalt', referencia:'DCD996B', descripcion:'Taladro Percutor DeWalt 20V Brushless 95Nm Tres Velocidades', precio:920000, url:'', categoria:'Taladros', caracteristicas:'20V Brushless, 3 velocidades, 2000 RPM, 95 Nm' },
    { marca:'DeWalt', referencia:'DCS391B', descripcion:'Sierra Circular DeWalt 20V 165mm 5250 RPM Brushless', precio:680000, url:'', categoria:'Sierras', caracteristicas:'20V Brushless, 165mm, 5250 RPM, 57mm profundidad' },

    // Milwaukee
    { marca:'Milwaukee', referencia:'2953-20', descripcion:'Atornillador Impacto Milwaukee 18V FUEL Brushless 1/4 220Nm', precio:890000, url:'', categoria:'Atornilladores de Impacto', caracteristicas:'220 Nm, FUEL Brushless, 18V M18, 3600 RPM' },
    { marca:'Milwaukee', referencia:'2803-20', descripcion:'Taladro Milwaukee 18V FUEL Brushless 73Nm Compacto', precio:850000, url:'', categoria:'Taladros', caracteristicas:'18V FUEL Brushless, 2000 RPM, 73 Nm, compacto' },

    // Dongcheng
    { marca:'Dongcheng', referencia:'DCJZ10-10', descripcion:'Taladro Percutor Dongcheng 10mm 500W Con Cable 2800 RPM', precio:120000, url:'', categoria:'Taladros', caracteristicas:'500W, 10mm, 2800 RPM, con cable' },
    { marca:'Dongcheng', referencia:'DSS23-185', descripcion:'Sierra Circular Dongcheng 185mm 1400W Con Cable', precio:240000, url:'', categoria:'Sierras', caracteristicas:'1400W, 185mm, 5400 RPM, con cable' },
    { marca:'Dongcheng', referencia:'DCAG100', descripcion:'Amoladora Dongcheng 100mm 710W Con Cable', precio:110000, url:'', categoria:'Amoladoras', caracteristicas:'710W, 100mm, 10000 RPM' },
  ];

  state.rawData = demo;
  return demo;
}

// ── UI HELPERS ─────────────────────────────────────────────────────────
function showSection(id) {
  ['uploadSection','loadingSection','dashboardSection'].forEach(s => {
    document.getElementById(s)?.classList.toggle('hidden', s !== id);
  });
}

function setLoadingStatus(msg, pct) {
  const el = document.getElementById('loadingStatus');
  const bar = document.getElementById('progressBar');
  if (el) el.textContent = msg;
  if (bar) bar.style.width = (pct || 0) + '%';
}

function formatCOP(n) {
  if (!n) return '$0';
  return '$' + Math.round(n).toLocaleString('es-CO');
}

function formatPct(n) {
  const sign = n > 0 ? '+' : '';
  return sign + n.toFixed(1) + '%';
}

function showToast(msg, type = 'info', duration = 3500) {
  const tc = document.getElementById('toastContainer');
  const t = document.createElement('div');
  t.className = `toast ${type}`;
  t.textContent = msg;
  tc.appendChild(t);
  setTimeout(() => t.remove(), duration);
}

function getPositionClass(diffPct) {
  if (diffPct < -5) return { cls: 'diff-positive', label: 'DCK Más Económico', badge: 'pos-cheaper' };
  if (diffPct > 10) return { cls: 'diff-negative', label: 'DCK Más Costoso', badge: 'pos-expensive' };
  return { cls: 'diff-neutral', label: 'Precio Similar', badge: 'pos-similar' };
}

// ── RENDER KPIs ────────────────────────────────────────────────────────
function renderKPIs() {
  const c = state.comparisons;
  const total = c.length;
  const withMatches = c.filter(x => x.matches.length > 0).length;
  const cheaper = c.filter(x => x.diffPct < -5).length;
  const expensive = c.filter(x => x.diffPct > 10).length;
  const avgDiff = total > 0 ? c.reduce((s, x) => s + x.diffPct, 0) / total : 0;
  const brands = new Set(state.competitorProducts.map(p => p.marca)).size;
  const totalComps = state.competitorProducts.length;

  const kpis = [
    { label: 'Productos DCK', value: total, sub: `${withMatches} con competidores`, color: 'var(--accent-primary)', icon: '📦' },
    { label: 'Competidores', value: totalComps, sub: `${brands} marcas analizadas`, color: 'var(--accent-secondary)', icon: '🏭' },
    { label: 'DCK Más Económico', value: cheaper, sub: `${total > 0 ? ((cheaper/total)*100).toFixed(0) : 0}% del catálogo`, color: 'var(--accent-success)', icon: '✅' },
    { label: 'DCK Más Costoso', value: expensive, sub: `Oportunidad de ajuste`, color: 'var(--accent-danger)', icon: '⚠️' },
    { label: 'Diferencia Promedio', value: formatPct(avgDiff), sub: `vs. precio más bajo`, color: avgDiff > 0 ? 'var(--accent-warning)' : 'var(--accent-success)', icon: '📊' },
    { label: 'Marcas Competidoras', value: brands, sub: `fuentes de datos`, color: '#9b59b6', icon: '🔖' },
  ];

  const grid = document.getElementById('kpiGrid');
  grid.innerHTML = kpis.map(k => `
    <div class="kpi-card" style="--kpi-accent: ${k.color}">
      <div class="kpi-label">${k.label}</div>
      <div class="kpi-value">${k.value}</div>
      <div class="kpi-sub">${k.sub}</div>
      <div class="kpi-icon">${k.icon}</div>
    </div>
  `).join('');
}

// ── RENDER TABLE ───────────────────────────────────────────────────────
function renderTable() {
  applyFilters();
  const data = state.filteredComparisons;
  const start = (state.currentPage - 1) * state.pageSize;
  const page = data.slice(start, start + state.pageSize);
  const tbody = document.getElementById('comparisonBody');

  tbody.innerHTML = page.map(comp => {
    const { dck, cheapest, diffPesos, diffPct, topSimilarity, matches } = comp;
    const pos = getPositionClass(diffPct);
    const simClass = topSimilarity >= 75 ? 'high' : topSimilarity >= 50 ? 'mid' : 'low';

    return `
      <tr>
        <td class="td-ref">${dck.referencia || '—'}</td>
        <td class="td-desc" title="${dck.descripcion}">${dck.descripcion || '—'}</td>
        <td class="td-price">${formatCOP(dck.precio)}</td>
        <td class="td-cheapest">
          ${cheapest ? `<div class="brand-pill">${cheapest.marca}</div><div style="font-size:11px;color:var(--text-secondary);margin-top:2px">${cheapest.descripcion?.substring(0,50) || ''}…</div>` : '<span style="color:var(--text-muted);font-size:11px">Sin coincidencias</span>'}
        </td>
        <td class="td-price ${cheapest ? 'text-success' : ''}">${cheapest ? formatCOP(cheapest.precio) : '—'}</td>
        <td class="td-diff">
          ${cheapest ? `<span class="${pos.cls}">${formatCOP(Math.abs(diffPesos))}</span><br><span class="position-badge ${pos.badge}" style="margin-top:4px">${pos.label}</span>` : '—'}
        </td>
        <td class="td-diff">
          ${cheapest ? `<span class="${pos.cls}">${formatPct(diffPct)}</span>` : '—'}
        </td>
        <td>
          <div class="similarity-bar">
            <div class="sim-track"><div class="sim-fill ${simClass}" style="width:${topSimilarity}%"></div></div>
            <span class="sim-pct">${topSimilarity}%</span>
          </div>
        </td>
        <td><span class="badge-count">${matches.length}</span></td>
        <td>
          <div class="td-actions">
            <button class="btn-action btn-detail" onclick="openDetail('${dck.referencia?.replace(/'/g,"\\'")}')">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
              Detalle
            </button>
            ${cheapest?.url ? `<a class="btn-action btn-offer" href="${cheapest.url}" target="_blank" rel="noopener">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
              Ver oferta más económica
            </a>` : `<button class="btn-action btn-offer" disabled>Sin URL</button>`}
          </div>
        </td>
      </tr>
    `;
  }).join('');

  document.getElementById('tableInfo').textContent = `${data.length} productos · página ${state.currentPage} de ${Math.max(1, Math.ceil(data.length / state.pageSize))}`;
  renderPagination(data.length);
}

function renderPagination(total) {
  const pages = Math.ceil(total / state.pageSize);
  const pg = document.getElementById('pagination');
  if (pages <= 1) { pg.innerHTML = ''; return; }

  let html = '';
  for (let i = 1; i <= pages; i++) {
    html += `<button class="page-btn ${i === state.currentPage ? 'active' : ''}" onclick="goToPage(${i})">${i}</button>`;
  }
  pg.innerHTML = html;
}

window.goToPage = function(n) {
  state.currentPage = n;
  renderTable();
};

// ── FILTERS ────────────────────────────────────────────────────────────
function applyFilters() {
  const f = state.filters;
  let data = [...state.comparisons];

  if (f.search) {
    const q = normalizeText(f.search);
    data = data.filter(c =>
      normalizeText(c.dck.descripcion).includes(q) ||
      normalizeText(c.dck.referencia).includes(q) ||
      c.matches.some(m => normalizeText(m.marca).includes(q))
    );
  }
  if (f.brand) {
    data = data.filter(c => c.matches.some(m => normalizeText(m.marca).includes(normalizeText(f.brand))));
  }
  if (f.category) {
    data = data.filter(c => normalizeText(c.dck._category).includes(normalizeText(f.category)));
  }
  if (f.position === 'cheaper') data = data.filter(c => c.diffPct < -5);
  if (f.position === 'expensive') data = data.filter(c => c.diffPct > 10);
  if (f.position === 'competitive') data = data.filter(c => Math.abs(c.diffPct) <= 10);
  if (f.similarity) {
    const min = parseFloat(f.similarity);
    data = data.filter(c => c.topSimilarity >= min);
  }

  if (state.sortKey) {
    data.sort((a, b) => {
      let va, vb;
      if (state.sortKey === 'ref') { va = a.dck.referencia; vb = b.dck.referencia; }
      else if (state.sortKey === 'desc') { va = a.dck.descripcion; vb = b.dck.descripcion; }
      else if (state.sortKey === 'price') { va = a.dck.precio; vb = b.dck.precio; }
      else if (state.sortKey === 'cheapestPrice') { va = a.cheapestPrice; vb = b.cheapestPrice; }
      else if (state.sortKey === 'cheapest') { va = a.cheapest?.marca || ''; vb = b.cheapest?.marca || ''; }
      else if (state.sortKey === 'diff') { va = Math.abs(a.diffPesos); vb = Math.abs(b.diffPesos); }
      else if (state.sortKey === 'diffPct') { va = a.diffPct; vb = b.diffPct; }
      else if (state.sortKey === 'similarity') { va = a.topSimilarity; vb = b.topSimilarity; }
      else { va = 0; vb = 0; }
      if (va < vb) return state.sortDir === 'asc' ? -1 : 1;
      if (va > vb) return state.sortDir === 'asc' ? 1 : -1;
      return 0;
    });
  }

  state.filteredComparisons = data;
}

function populateFilters() {
  const brands = [...new Set(state.competitorProducts.map(p => p.marca))].sort();
  const cats = [...new Set(state.comparisons.map(c => c.dck._category))].sort();

  const brandSel = document.getElementById('filterBrand');
  brandSel.innerHTML = '<option value="">Todas las marcas</option>' +
    brands.map(b => `<option value="${b}">${b}</option>`).join('');

  const catSel = document.getElementById('filterCategory');
  catSel.innerHTML = '<option value="">Todas las categorías</option>' +
    cats.map(c => `<option value="${c}">${c}</option>`).join('');
}

// ── MODAL DETAIL ───────────────────────────────────────────────────────
window.openDetail = function(ref) {
  const comp = state.comparisons.find(c => c.dck.referencia === ref);
  if (!comp) return;

  const { dck, matches, cheapest, diffPesos, diffPct, avgPrice } = comp;
  const pos = getPositionClass(diffPct);

  const matchesHTML = matches.length === 0 ? '<p style="color:var(--text-muted);font-size:13px">No se encontraron competidores equivalentes.</p>' :
    matches.map(m => {
      const isLowest = cheapest && m.referencia === cheapest.referencia && m.marca === cheapest.marca;
      const mDiff = dck.precio && m.precio ? dck.precio - m.precio : 0;
      const mDiffPct = m.precio > 0 && dck.precio ? ((dck.precio - m.precio) / m.precio * 100) : 0;
      const sc = m._similarity >= 75 ? 'high' : m._similarity >= 50 ? 'mid' : 'low';
      return `
        <div class="competitor-row">
          <div class="competitor-row-top">
            <span class="competitor-brand">${m.marca} ${isLowest ? '<span style="background:rgba(0,230,118,0.15);color:var(--accent-success);padding:1px 6px;border-radius:3px;font-size:10px">Más económico</span>' : ''}</span>
            <span class="competitor-price ${isLowest ? 'lowest' : ''}">${formatCOP(m.precio)}</span>
          </div>
          <div class="competitor-desc">${m.descripcion}</div>
          <div class="competitor-row-bottom">
            <div class="competitor-sim">
              <div class="sim-track" style="width:80px"><div class="sim-fill ${sc}" style="width:${m._similarity}%"></div></div>
              <span class="sim-pct">${m._similarity}% similitud</span>
            </div>
            <span class="competitor-diff ${mDiff > 0 ? 'text-danger' : 'text-success'}">${formatCOP(Math.abs(mDiff))} (${formatPct(mDiffPct)})</span>
            ${m.url ? `<a class="competitor-link" href="${m.url}" target="_blank" rel="noopener">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
              Ver publicación
            </a>` : ''}
          </div>
          ${m._differences?.length > 0 ? `
            <ul class="tech-diff-list" style="margin-top:8px">
              ${m._differences.map(d => `<li>${d}</li>`).join('')}
            </ul>` : ''}
        </div>
      `;
    }).join('');

  document.getElementById('modalContent').innerHTML = `
    <div class="modal-product-header">
      <div class="modal-product-ref">${dck.referencia}</div>
      <div class="modal-product-title">${dck.descripcion}</div>
      <div style="display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin-top:8px">
        <span class="modal-product-price">${formatCOP(dck.precio)}</span>
        <span class="position-badge ${pos.badge}">${pos.label}</span>
        <span style="font-size:12px;color:var(--text-muted)">Categoría: ${dck._category}</span>
      </div>
    </div>

    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-bottom:4px">
      <div style="background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:12px;text-align:center">
        <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px">Precio más bajo</div>
        <div style="font-family:var(--font-mono);font-size:15px;font-weight:700;color:var(--accent-success)">${formatCOP(comp.cheapestPrice) || '—'}</div>
      </div>
      <div style="background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:12px;text-align:center">
        <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px">Precio promedio</div>
        <div style="font-family:var(--font-mono);font-size:15px;font-weight:700;color:var(--text-primary)">${formatCOP(avgPrice) || '—'}</div>
      </div>
      <div style="background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:12px;text-align:center">
        <div style="font-size:10px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.5px;margin-bottom:4px">Competidores</div>
        <div style="font-family:var(--font-mono);font-size:15px;font-weight:700;color:var(--text-primary)">${matches.length}</div>
      </div>
    </div>

    <div class="modal-section-title">Competidores Equivalentes · Ordenados por Similitud</div>
    ${matchesHTML}

    ${dck.caracteristicas ? `
      <div class="modal-section-title">Especificaciones DCK</div>
      <div style="background:var(--bg-elevated);border:1px solid var(--border-subtle);border-radius:var(--radius-sm);padding:12px;font-size:12px;color:var(--text-secondary);line-height:1.7">
        ${dck.caracteristicas}
      </div>` : ''}
  `;

  document.getElementById('modalOverlay').classList.remove('hidden');
};

// ── CHARTS ─────────────────────────────────────────────────────────────
const CHART_DEFAULTS = {
  color: '#e8edf5',
  gridColor: 'rgba(255,255,255,0.05)',
  fontFamily: "'DM Sans', sans-serif",
};

function getChartDefaults() {
  const isDark = document.body.dataset.theme !== 'light';
  return {
    color: isDark ? '#e8edf5' : '#1a1a2e',
    gridColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)',
  };
}

function destroyChart(key) {
  if (state.charts[key]) { state.charts[key].destroy(); delete state.charts[key]; }
}

function renderCharts() {
  const d = getChartDefaults();
  Chart.defaults.color = d.color;
  Chart.defaults.font.family = CHART_DEFAULTS.fontFamily;

  renderPriceComparisonChart(d);
  renderPositionChart(d);
  renderDistributionChart(d);
  renderBrandAnalysisChart(d);
  renderTopDeviationChart(d);
  renderSimilarityCategoryChart(d);
}

function renderPriceComparisonChart(d) {
  destroyChart('priceComparison');
  const data = state.comparisons.filter(c => c.cheapest).slice(0, 15);
  if (!data.length) return;

  const labels = data.map(c => c.dck.referencia || c.dck.descripcion?.substring(0, 18) + '…');
  state.charts.priceComparison = new Chart(document.getElementById('chartPriceComparison'), {
    type: 'bar',
    data: {
      labels,
      datasets: [
        { label: 'Precio DCK', data: data.map(c => c.dck.precio), backgroundColor: 'rgba(0,212,255,0.7)', borderColor: '#00d4ff', borderWidth: 1, borderRadius: 3 },
        { label: 'Precio más bajo competidor', data: data.map(c => c.cheapestPrice), backgroundColor: 'rgba(0,230,118,0.6)', borderColor: '#00e676', borderWidth: 1, borderRadius: 3 },
        { label: 'Precio promedio mercado', data: data.map(c => c.avgPrice), backgroundColor: 'rgba(255,179,0,0.4)', borderColor: '#ffb300', borderWidth: 1, borderRadius: 3, type: 'line', pointRadius: 3, fill: false }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom' }, tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCOP(ctx.raw)}` } } },
      scales: {
        x: { grid: { color: d.gridColor }, ticks: { maxRotation: 40, font: { size: 10 } } },
        y: { grid: { color: d.gridColor }, ticks: { callback: v => '$' + (v/1000).toFixed(0) + 'K' } }
      }
    }
  });
}

function renderPositionChart(d) {
  destroyChart('position');
  const cheaper = state.comparisons.filter(c => c.diffPct < -5).length;
  const expensive = state.comparisons.filter(c => c.diffPct > 10).length;
  const similar = state.comparisons.filter(c => Math.abs(c.diffPct) <= 10 && c.cheapest).length;
  const noComp = state.comparisons.filter(c => !c.cheapest).length;

  state.charts.position = new Chart(document.getElementById('chartPosition'), {
    type: 'doughnut',
    data: {
      labels: ['DCK más económico', 'DCK más costoso', 'Precio similar', 'Sin competidores'],
      datasets: [{ data: [cheaper, expensive, similar, noComp], backgroundColor: ['rgba(0,230,118,0.8)', 'rgba(255,68,68,0.8)', 'rgba(255,179,0,0.8)', 'rgba(74,85,104,0.6)'], borderWidth: 2, borderColor: 'var(--bg-surface)' }]
    },
    options: {
      responsive: true, maintainAspectRatio: false, cutout: '65%',
      plugins: { legend: { position: 'bottom', labels: { padding: 12, font: { size: 11 } } } }
    }
  });
}

function renderDistributionChart(d) {
  destroyChart('distribution');
  const bins = [-50, -30, -20, -10, -5, 0, 5, 10, 20, 30, 50];
  const labels = bins.slice(0, -1).map((b, i) => `${b}% a ${bins[i+1]}%`);
  const counts = bins.slice(0, -1).map((b, i) => state.comparisons.filter(c => c.cheapest && c.diffPct >= b && c.diffPct < bins[i+1]).length);
  const colors = bins.slice(0, -1).map(b => b < 0 ? 'rgba(0,230,118,0.7)' : 'rgba(255,68,68,0.7)');

  state.charts.distribution = new Chart(document.getElementById('chartDistribution'), {
    type: 'bar',
    data: { labels, datasets: [{ label: 'Productos', data: counts, backgroundColor: colors, borderRadius: 3 }] },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { color: d.gridColor }, ticks: { font: { size: 9 }, maxRotation: 45 } },
        y: { grid: { color: d.gridColor }, ticks: { precision: 0 } }
      }
    }
  });
}

function renderBrandAnalysisChart(d) {
  destroyChart('brandAnalysis');
  const brandMap = {};
  for (const c of state.comparisons) {
    for (const m of c.matches) {
      if (!brandMap[m.marca]) brandMap[m.marca] = { count: 0, totalPrice: 0, wins: 0 };
      brandMap[m.marca].count++;
      brandMap[m.marca].totalPrice += m.precio || 0;
      if (m.precio < c.dck.precio) brandMap[m.marca].wins++;
    }
  }
  const brands = Object.keys(brandMap).sort((a, b) => brandMap[b].count - brandMap[a].count).slice(0, 10);
  const avgPrices = brands.map(b => Math.round(brandMap[b].totalPrice / brandMap[b].count));

  state.charts.brandAnalysis = new Chart(document.getElementById('chartBrandAnalysis'), {
    type: 'bar',
    data: {
      labels: brands,
      datasets: [
        { label: 'Precio promedio', data: avgPrices, backgroundColor: brands.map(b => getBrandColor(b) + 'cc'), borderRadius: 3 },
        { label: 'Precio DCK promedio', data: Array(brands.length).fill(Math.round(state.dckProducts.reduce((s, p) => s + p.precio, 0) / Math.max(1, state.dckProducts.length))), type: 'line', borderColor: '#00d4ff', borderWidth: 2, pointRadius: 0, fill: false }
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { font: { size: 11 } } }, tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCOP(ctx.raw)}` } } },
      scales: {
        x: { grid: { color: d.gridColor } },
        y: { grid: { color: d.gridColor }, ticks: { callback: v => '$' + (v/1000).toFixed(0) + 'K' } }
      }
    }
  });
}

function renderTopDeviationChart(d) {
  destroyChart('topDeviation');
  const data = state.comparisons.filter(c => c.cheapest).sort((a, b) => Math.abs(b.diffPct) - Math.abs(a.diffPct)).slice(0, 10);

  state.charts.topDeviation = new Chart(document.getElementById('chartTopDeviation'), {
    type: 'bar',
    data: {
      labels: data.map(c => c.dck.referencia || c.dck.descripcion?.substring(0, 16) + '…'),
      datasets: [{
        label: 'Diferencia %',
        data: data.map(c => parseFloat(c.diffPct.toFixed(1))),
        backgroundColor: data.map(c => c.diffPct > 0 ? 'rgba(255,68,68,0.75)' : 'rgba(0,230,118,0.75)'),
        borderRadius: 3,
      }]
    },
    options: {
      indexAxis: 'y',
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `Diferencia: ${formatPct(ctx.raw)}` } } },
      scales: {
        x: { grid: { color: d.gridColor }, ticks: { callback: v => v + '%' } },
        y: { grid: { color: d.gridColor }, ticks: { font: { size: 10 } } }
      }
    }
  });
}

function renderSimilarityCategoryChart(d) {
  destroyChart('similarityCategory');
  const catMap = {};
  for (const c of state.comparisons) {
    const cat = c.dck._category;
    if (!catMap[cat]) catMap[cat] = { sum: 0, count: 0 };
    catMap[cat].sum += c.topSimilarity;
    catMap[cat].count++;
  }
  const cats = Object.keys(catMap);
  const avgs = cats.map(c => Math.round(catMap[c].sum / catMap[c].count));

  state.charts.similarityCategory = new Chart(document.getElementById('chartSimilarityCategory'), {
    type: 'radar',
    data: {
      labels: cats,
      datasets: [{ label: 'Similitud promedio %', data: avgs, backgroundColor: 'rgba(0,212,255,0.15)', borderColor: '#00d4ff', pointBackgroundColor: '#00d4ff', pointRadius: 4 }]
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom' } },
      scales: {
        r: {
          beginAtZero: true, max: 100,
          grid: { color: d.gridColor },
          ticks: { font: { size: 9 }, backdropColor: 'transparent' },
          pointLabels: { font: { size: 10 }, color: d.color }
        }
      }
    }
  });
}

// ── INSIGHTS ───────────────────────────────────────────────────────────
function renderInsights() {
  const c = state.comparisons;
  const grid = document.getElementById('insightsGrid');

  const topCheaper = c.filter(x => x.cheapest && x.diffPct < -15)
    .sort((a, b) => a.diffPct - b.diffPct).slice(0, 5);
  const topExpensive = c.filter(x => x.cheapest && x.diffPct > 15)
    .sort((a, b) => b.diffPct - a.diffPct).slice(0, 5);
  const highSimilarity = c.filter(x => x.topSimilarity >= 80)
    .sort((a, b) => b.topSimilarity - a.topSimilarity).slice(0, 5);
  const opportunities = c.filter(x => x.cheapest && x.diffPct < -20).slice(0, 5);

  // Brand win rate
  const brandWins = {};
  for (const comp of c) {
    if (!comp.cheapest) continue;
    const brand = comp.cheapest.marca;
    if (!brandWins[brand]) brandWins[brand] = 0;
    brandWins[brand]++;
  }
  const topBrands = Object.entries(brandWins).sort((a, b) => b[1] - a[1]).slice(0, 5);

  const insights = [
    {
      icon: '🏆', color: 'rgba(0,230,118,0.2)', titleColor: 'var(--accent-success)',
      title: 'DCK con Mejor Posicionamiento',
      items: topCheaper.map(x => ({
        dot: 'var(--accent-success)',
        text: x.dck.referencia || x.dck.descripcion?.substring(0, 40),
        value: `${formatPct(x.diffPct)} vs ${x.cheapest.marca}`
      }))
    },
    {
      icon: '⚠️', color: 'rgba(255,68,68,0.15)', titleColor: 'var(--accent-danger)',
      title: 'Productos Sobrevalorados',
      items: topExpensive.map(x => ({
        dot: 'var(--accent-danger)',
        text: x.dck.referencia || x.dck.descripcion?.substring(0, 40),
        value: `+${formatPct(x.diffPct)} vs ${x.cheapest.marca}`
      }))
    },
    {
      icon: '💰', color: 'rgba(255,179,0,0.15)', titleColor: 'var(--accent-warning)',
      title: 'Oportunidades de Incremento',
      items: opportunities.map(x => ({
        dot: 'var(--accent-warning)',
        text: x.dck.referencia || x.dck.descripcion?.substring(0, 40),
        value: `Margen disponible: ${formatCOP(Math.abs(x.diffPesos))}`
      }))
    },
    {
      icon: '🔬', color: 'rgba(0,212,255,0.15)', titleColor: 'var(--accent-primary)',
      title: 'Alta Similitud Técnica',
      items: highSimilarity.map(x => ({
        dot: 'var(--accent-primary)',
        text: x.dck.referencia || x.dck.descripcion?.substring(0, 35),
        value: `${x.topSimilarity}% similitud · ${x.matches.length} competidores`
      }))
    },
    {
      icon: '🥇', color: 'rgba(155,89,182,0.15)', titleColor: '#9b59b6',
      title: 'Marcas que Lideran Precios Bajos',
      items: topBrands.map(([brand, wins]) => ({
        dot: getBrandColor(brand),
        text: brand,
        value: `${wins} referencias más económicas`
      }))
    },
    {
      icon: '📐', color: 'rgba(52,152,219,0.15)', titleColor: '#3498db',
      title: 'Categorías Más Competitivas',
      items: (() => {
        const catMap = {};
        for (const comp of c) {
          const cat = comp.dck._category;
          if (!catMap[cat]) catMap[cat] = { count: 0, expCount: 0 };
          catMap[cat].count++;
          if (comp.diffPct > 10) catMap[cat].expCount++;
        }
        return Object.entries(catMap).sort((a, b) => b[1].count - a[1].count).slice(0, 5).map(([cat, d]) => ({
          dot: '#3498db',
          text: cat,
          value: `${d.count} productos · ${d.expCount} costosos`
        }));
      })()
    }
  ];

  grid.innerHTML = insights.map(ins => `
    <div class="insight-card">
      <div class="insight-header" style="background:${ins.color}">
        <div class="insight-icon" style="background:${ins.color}">${ins.icon}</div>
        <div class="insight-title" style="color:${ins.titleColor}">${ins.title}</div>
      </div>
      <div class="insight-body">
        ${ins.items.length > 0 ? ins.items.map(item => `
          <div class="insight-item">
            <div class="insight-dot" style="background:${item.dot}"></div>
            <div>
              <div class="insight-text"><span class="insight-highlight">${item.text}</span></div>
              <div class="insight-value">${item.value}</div>
            </div>
          </div>
        `).join('') : '<div style="color:var(--text-muted);font-size:12px;padding:8px 0">Sin datos suficientes</div>'}
      </div>
    </div>
  `).join('');
}

// ── BRANDS TAB ─────────────────────────────────────────────────────────
function renderBrandsTab() {
  const brandMap = {};
  for (const c of state.comparisons) {
    for (const m of c.matches) {
      if (!brandMap[m.marca]) brandMap[m.marca] = { products: 0, totalPrice: 0, wins: 0, avgSim: 0, simCount: 0 };
      brandMap[m.marca].products++;
      brandMap[m.marca].totalPrice += m.precio || 0;
      if (c.cheapest && m.referencia === c.cheapest.referencia && m.marca === c.cheapest.marca) brandMap[m.marca].wins++;
      brandMap[m.marca].avgSim += m._similarity || 0;
      brandMap[m.marca].simCount++;
    }
  }

  const brands = Object.keys(brandMap).sort();
  const grid = document.getElementById('brandsGrid');
  grid.innerHTML = brands.map(brand => {
    const bd = brandMap[brand];
    const avgPrice = bd.products > 0 ? bd.totalPrice / bd.products : 0;
    const avgSim = bd.simCount > 0 ? Math.round(bd.avgSim / bd.simCount) : 0;
    const color = getBrandColor(brand);
    return `
      <div class="brand-card" style="border-top:3px solid ${color}">
        <div class="brand-card-header">
          <div class="brand-card-name" style="color:${color}">${brand}</div>
          <div class="brand-card-count">${bd.products} refs</div>
        </div>
        <div class="brand-stat-row">
          <span class="brand-stat-label">Precio promedio</span>
          <span class="brand-stat-value">${formatCOP(avgPrice)}</span>
        </div>
        <div class="brand-stat-row">
          <span class="brand-stat-label">Precio más bajo en categoría</span>
          <span class="brand-stat-value green">${bd.wins} veces</span>
        </div>
        <div class="brand-stat-row">
          <span class="brand-stat-label">Similitud técnica promedio</span>
          <span class="brand-stat-value">${avgSim}%</span>
        </div>
        <div class="brand-stat-row">
          <span class="brand-stat-label">Presencia en análisis</span>
          <span class="brand-stat-value">${state.comparisons.filter(c => c.matches.some(m => m.marca === brand)).length} productos DCK</span>
        </div>
      </div>
    `;
  }).join('');
}

// ── EXPORT ─────────────────────────────────────────────────────────────
function exportToExcel() {
  if (!state.comparisons.length) return;
  const rows = state.filteredComparisons.map(c => ({
    'Referencia DCK': c.dck.referencia,
    'Descripción DCK': c.dck.descripcion,
    'Precio DCK': c.dck.precio,
    'Categoría': c.dck._category,
    'Competidor Más Económico': c.cheapest?.marca || '',
    'Precio Más Bajo': c.cheapestPrice || '',
    'Descripción Competidor': c.cheapest?.descripcion || '',
    'Diferencia $': c.diffPesos ? Math.round(c.diffPesos) : '',
    'Diferencia %': c.diffPct ? parseFloat(c.diffPct.toFixed(2)) : '',
    'Posición': c.diffPct < -5 ? 'Más económico' : c.diffPct > 10 ? 'Más costoso' : 'Similar',
    'Similitud Top %': c.topSimilarity,
    'Similitud Promedio %': c.avgSimilarity,
    'Cant. Competidores': c.matches.length,
    'Precio Promedio Mercado': c.avgPrice ? Math.round(c.avgPrice) : '',
    'Precio Más Alto': c.highestPrice || '',
    'URL Oferta Más Económica': c.cheapest?.url || '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  const colWidths = [15,40,12,25,20,12,40,12,12,15,12,15,12,15,12,40];
  ws['!cols'] = colWidths.map(w => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, 'Análisis DCK');

  // Summary sheet
  const summary = [
    { Métrica: 'Total productos DCK', Valor: state.dckProducts.length },
    { Métrica: 'Total competidores', Valor: state.competitorProducts.length },
    { Métrica: 'Marcas competidoras', Valor: new Set(state.competitorProducts.map(p => p.marca)).size },
    { Métrica: 'DCK más económico', Valor: state.comparisons.filter(c => c.diffPct < -5).length },
    { Métrica: 'DCK más costoso', Valor: state.comparisons.filter(c => c.diffPct > 10).length },
    { Métrica: 'Diferencia promedio %', Valor: parseFloat((state.comparisons.reduce((s, c) => s + c.diffPct, 0) / Math.max(1, state.comparisons.length)).toFixed(2)) },
  ];
  const ws2 = XLSX.utils.json_to_sheet(summary);
  ws2['!cols'] = [{ wch: 30 }, { wch: 15 }];
  XLSX.utils.book_append_sheet(wb, ws2, 'Resumen');

  XLSX.writeFile(wb, `DCK_Inteligencia_Competitiva_${new Date().toISOString().slice(0,10)}.xlsx`);
  showToast('Archivo Excel exportado correctamente', 'success');
}

function exportToPDF() {
  try {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ format: 'a4' });
    const now = new Date().toLocaleDateString('es-CO');

    doc.setFillColor(10, 12, 15);
    doc.rect(0, 0, 210, 297, 'F');

    doc.setTextColor(0, 212, 255);
    doc.setFontSize(22);
    doc.setFont('helvetica', 'bold');
    doc.text('DCK INTELLIGENCE', 20, 24);

    doc.setTextColor(138, 150, 168);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text('Reporte de Inteligencia Competitiva · ' + now, 20, 32);

    doc.setDrawColor(0, 212, 255);
    doc.setLineWidth(0.5);
    doc.line(20, 36, 190, 36);

    const c = state.comparisons;
    const kpis = [
      ['Productos DCK', c.length],
      ['Competidores', state.competitorProducts.length],
      ['DCK más económico', c.filter(x => x.diffPct < -5).length],
      ['DCK más costoso', c.filter(x => x.diffPct > 10).length],
    ];

    doc.setFontSize(9);
    kpis.forEach(([label, val], i) => {
      const x = 20 + (i % 2) * 90;
      const y = 46 + Math.floor(i / 2) * 16;
      doc.setTextColor(138, 150, 168);
      doc.text(label, x, y);
      doc.setTextColor(232, 237, 245);
      doc.setFontSize(14);
      doc.setFont('helvetica', 'bold');
      doc.text(String(val), x, y + 7);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
    });

    doc.setTextColor(0, 212, 255);
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.text('Tabla de Comparación', 20, 84);

    const headers = ['Referencia', 'Precio DCK', 'Precio más bajo', 'Diferencia %', 'Similitud'];
    const rows = state.filteredComparisons.slice(0, 30).map(c => [
      (c.dck.referencia || c.dck.descripcion?.substring(0, 18) || '').substring(0, 18),
      formatCOP(c.dck.precio),
      c.cheapest ? formatCOP(c.cheapestPrice) : 'N/A',
      c.cheapest ? formatPct(c.diffPct) : 'N/A',
      c.topSimilarity + '%'
    ]);

    let y = 92;
    const colWidths = [45, 35, 35, 30, 25];
    const colX = [20, 65, 100, 135, 165];

    doc.setFillColor(24, 29, 36);
    doc.rect(18, y - 5, 174, 8, 'F');
    doc.setTextColor(0, 212, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    headers.forEach((h, i) => doc.text(h, colX[i], y));
    y += 8;

    doc.setFont('helvetica', 'normal');
    rows.forEach((row, ri) => {
      if (y > 270) { doc.addPage(); y = 20; doc.setFillColor(10, 12, 15); doc.rect(0, 0, 210, 297, 'F'); }
      if (ri % 2 === 0) { doc.setFillColor(20, 25, 33); doc.rect(18, y - 5, 174, 7, 'F'); }
      doc.setTextColor(200, 210, 220);
      row.forEach((cell, i) => doc.text(String(cell), colX[i], y));
      y += 7;
    });

    doc.save(`DCK_Inteligencia_Competitiva_${new Date().toISOString().slice(0,10)}.pdf`);
    showToast('Reporte PDF generado correctamente', 'success');
  } catch (e) {
    showToast('Error generando PDF: ' + e.message, 'error');
  }
}

// ── FILE PROCESSING ────────────────────────────────────────────────────
function processFile(file) {
  showSection('loadingSection');
  setLoadingStatus('Leyendo archivo...', 10);

  const reader = new FileReader();
  reader.onload = function(e) {
    try {
      setLoadingStatus('Parseando datos...', 25);
      const wb = XLSX.read(e.target.result, { type: 'binary' });
      const allRows = [];

      wb.SheetNames.forEach(sheetName => {
        const ws = wb.Sheets[sheetName];
        const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
        allRows.push(...rows);
      });

      if (!allRows.length) {
        showToast('El archivo no contiene datos', 'error');
        showSection('uploadSection');
        return;
      }

      setLoadingStatus('Normalizando productos...', 40);
      state.rawData = allRows;

      setTimeout(() => {
        setLoadingStatus('Calculando similitudes...', 55);
        setTimeout(() => {
          processData(allRows);
          setLoadingStatus('Generando dashboard...', 80);
          setTimeout(() => {
            initDashboard();
            setLoadingStatus('Listo', 100);
            setTimeout(() => showSection('dashboardSection'), 300);
          }, 200);
        }, 100);
      }, 100);

    } catch (err) {
      console.error(err);
      showToast('Error procesando archivo: ' + err.message, 'error');
      showSection('uploadSection');
    }
  };
  reader.readAsBinaryString(file);
}

function initDashboard() {
  renderKPIs();
  populateFilters();
  renderTable();
  // Charts and insights rendered on tab activation (lazy)
  document.getElementById('btnExport').disabled = false;
  document.getElementById('btnPDF').disabled = false;
  showToast(`${state.dckProducts.length} productos DCK · ${state.competitorProducts.length} competidores cargados`, 'success');
}

// ── TABS ───────────────────────────────────────────────────────────────
let chartsRendered = false;
let insightsRendered = false;
let brandsRendered = false;

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    btn.classList.add('active');
    const tab = btn.dataset.tab;
    document.getElementById(`tab-${tab}`).classList.remove('hidden');

    if (tab === 'charts' && !chartsRendered) { renderCharts(); chartsRendered = true; }
    if (tab === 'insights' && !insightsRendered) { renderInsights(); insightsRendered = true; }
    if (tab === 'brands' && !brandsRendered) { renderBrandsTab(); brandsRendered = true; }
  });
});

// ── EVENT LISTENERS ────────────────────────────────────────────────────
document.getElementById('fileInput').addEventListener('change', e => {
  if (e.target.files[0]) processFile(e.target.files[0]);
});

const dropzone = document.getElementById('dropzone');
dropzone.addEventListener('dragover', e => { e.preventDefault(); dropzone.classList.add('drag-over'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('drag-over'));
dropzone.addEventListener('drop', e => {
  e.preventDefault();
  dropzone.classList.remove('drag-over');
  if (e.dataTransfer.files[0]) processFile(e.dataTransfer.files[0]);
});

document.getElementById('btnDemo').addEventListener('click', () => {
  showSection('loadingSection');
  setLoadingStatus('Cargando datos de demostración...', 20);
  setTimeout(() => {
    const demo = loadDemoData();
    setLoadingStatus('Calculando similitudes...', 50);
    setTimeout(() => {
      processData(demo);
      setLoadingStatus('Generando dashboard...', 80);
      setTimeout(() => {
        initDashboard();
        setLoadingStatus('Listo', 100);
        setTimeout(() => showSection('dashboardSection'), 300);
      }, 200);
    }, 300);
  }, 200);
});

document.getElementById('btnTheme').addEventListener('click', () => {
  const body = document.body;
  const isDark = body.dataset.theme === 'dark';
  body.dataset.theme = isDark ? 'light' : 'dark';
  if (chartsRendered) {
    Object.keys(state.charts).forEach(k => destroyChart(k));
    chartsRendered = false;
    if (!document.getElementById('tab-charts').classList.contains('hidden')) {
      renderCharts(); chartsRendered = true;
    }
  }
  showToast(`Tema ${isDark ? 'claro' : 'oscuro'} activado`, 'info', 1500);
});

document.getElementById('btnExport').addEventListener('click', exportToExcel);
document.getElementById('btnPDF').addEventListener('click', exportToPDF);

// Filters
let searchTimeout;
document.getElementById('searchInput').addEventListener('input', e => {
  clearTimeout(searchTimeout);
  searchTimeout = setTimeout(() => {
    state.filters.search = e.target.value;
    state.currentPage = 1;
    renderTable();
  }, 250);
});

document.getElementById('filterBrand').addEventListener('change', e => {
  state.filters.brand = e.target.value;
  state.currentPage = 1;
  renderTable();
});
document.getElementById('filterCategory').addEventListener('change', e => {
  state.filters.category = e.target.value;
  state.currentPage = 1;
  renderTable();
});
document.getElementById('filterPosition').addEventListener('change', e => {
  state.filters.position = e.target.value;
  state.currentPage = 1;
  renderTable();
});
document.getElementById('filterSimilarity').addEventListener('change', e => {
  state.filters.similarity = e.target.value;
  state.currentPage = 1;
  renderTable();
});

document.getElementById('btnResetFilters').addEventListener('click', () => {
  state.filters = { search: '', brand: '', category: '', position: '', similarity: '' };
  document.getElementById('searchInput').value = '';
  document.getElementById('filterBrand').value = '';
  document.getElementById('filterCategory').value = '';
  document.getElementById('filterPosition').value = '';
  document.getElementById('filterSimilarity').value = '';
  state.currentPage = 1;
  renderTable();
});

// Sort
document.querySelectorAll('.sortable').forEach(th => {
  th.addEventListener('click', () => {
    const key = th.dataset.sort;
    if (state.sortKey === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
    else { state.sortKey = key; state.sortDir = 'asc'; }
    document.querySelectorAll('.sort-icon').forEach(s => s.textContent = '↕');
    th.querySelector('.sort-icon').textContent = state.sortDir === 'asc' ? '↑' : '↓';
    state.currentPage = 1;
    renderTable();
  });
});

// Modal close
document.getElementById('modalClose').addEventListener('click', () => document.getElementById('modalOverlay').classList.add('hidden'));
document.getElementById('modalOverlay').addEventListener('click', e => {
  if (e.target === document.getElementById('modalOverlay')) document.getElementById('modalOverlay').classList.add('hidden');
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') document.getElementById('modalOverlay').classList.add('hidden');
});

// ── INIT ───────────────────────────────────────────────────────────────
// Restore from localStorage if available
(function init() {
  try {
    const saved = localStorage.getItem('dck_intel_data');
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed.raw && parsed.raw.length > 0) {
        showToast('Datos anteriores disponibles. Carga un archivo para actualizar.', 'info', 4000);
      }
    }
  } catch (e) { /* ignore */ }
})();
