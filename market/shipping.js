'use strict';
/* Shipping calculator: USPS retail (Post Office counter) prices.
   Prices: USPS Notice 123 in effect Oct 4, 2026 through Jan 17, 2027 (Ground Advantage, Priority Mail,
   Flat Rate) and July 12, 2026 (Media Mail). USPS raises Ground Advantage and Priority prices on Jan 17, 2027.
   Zones are estimated from the distance between the two ZIP areas, the way USPS zones are set. */
const SHIP = (() => {
  const PRICES_GOOD_UNTIL = '2027-01-17';
  // rows: weight limit in oz, then zones 1..9
  const GA = [
    [8, 8.40, 8.55, 8.65, 8.80, 9.35, 9.50, 9.70, 10.20, 10.20],
    [16, 10.05, 10.45, 10.70, 11.10, 11.70, 12.10, 12.70, 13.65, 13.65],
    [32, 11.30, 12.00, 12.70, 13.50, 14.85, 15.85, 17.20, 19.80, 19.80],
    [48, 11.80, 12.50, 13.15, 14.20, 15.70, 17.20, 19.70, 23.15, 23.15],
    [64, 13.05, 13.55, 14.45, 15.65, 17.80, 19.70, 22.30, 25.65, 25.65],
    [80, 13.75, 14.35, 15.35, 16.60, 18.85, 21.00, 23.80, 27.45, 27.45],
    [96, 14.30, 14.70, 15.65, 17.15, 19.80, 22.45, 25.75, 29.75, 29.75],
    [112, 14.80, 15.20, 16.20, 17.90, 20.85, 23.95, 27.65, 32.00, 32.00],
    [128, 15.40, 15.65, 16.60, 18.45, 21.80, 25.50, 29.85, 34.55, 34.55],
    [144, 15.90, 16.20, 17.05, 19.10, 22.80, 26.95, 32.15, 37.10, 37.10],
    [160, 16.75, 17.10, 18.05, 20.20, 24.25, 28.90, 34.70, 40.85, 40.85],
    [176, 18.00, 18.55, 19.40, 21.65, 26.95, 32.20, 38.70, 46.05, 46.05],
    [192, 18.70, 19.10, 19.90, 22.55, 28.15, 34.00, 41.40, 49.25, 49.25],
    [208, 19.45, 19.75, 20.40, 23.00, 29.15, 35.85, 44.45, 53.75, 53.75],
    [224, 20.20, 20.30, 20.90, 23.80, 30.55, 38.00, 47.55, 57.65, 57.65],
    [240, 20.90, 21.00, 21.65, 24.45, 31.70, 39.50, 49.40, 60.10, 60.10]];
  const PM = [
    [16, 11.50, 12.00, 12.15, 12.40, 14.05, 15.50, 16.60, 17.95, 35.25],
    [32, 12.45, 13.15, 13.95, 14.85, 17.85, 19.15, 20.45, 22.55, 43.40],
    [48, 12.95, 13.80, 14.50, 15.65, 19.05, 21.95, 24.85, 28.10, 54.45],
    [64, 14.25, 14.85, 15.85, 17.15, 22.85, 27.45, 30.50, 33.95, 65.05],
    [80, 15.10, 15.75, 16.85, 18.30, 24.20, 29.10, 34.80, 39.00, 75.10],
    [96, 15.70, 16.15, 17.25, 19.00, 25.35, 31.75, 39.10, 43.95, 85.05],
    [112, 16.35, 16.85, 17.90, 19.85, 27.20, 34.40, 43.25, 48.85, 94.75],
    [128, 17.05, 17.30, 18.40, 20.50, 28.50, 37.20, 47.45, 53.80, 104.60],
    [144, 17.65, 17.95, 18.90, 21.65, 29.55, 39.80, 51.55, 58.55, 114.05],
    [160, 18.60, 19.05, 20.00, 22.55, 30.75, 42.70, 55.65, 63.40, 123.65],
    [176, 19.95, 20.55, 21.55, 24.15, 34.25, 47.95, 62.15, 70.55, 135.65],
    [192, 20.75, 21.25, 22.15, 25.05, 35.40, 50.85, 66.50, 75.60, 145.60],
    [208, 21.60, 22.00, 22.75, 25.65, 36.80, 53.70, 70.95, 80.85, 156.05],
    [224, 22.45, 22.65, 23.35, 26.60, 38.30, 56.80, 75.55, 86.10, 166.40],
    [240, 23.25, 23.45, 24.20, 27.50, 39.95, 59.35, 79.10, 90.25, 174.65]];
  const MEDIA = [4.39, 5.13, 5.86, 6.60, 7.34, 8.08, 8.81, 9.55, 10.29, 11.02, 11.76, 12.50, 13.23, 13.97, 14.71]; // 1..15 lb
  // USPS Flat Rate packaging: price, inside size in inches (sorted largest to smallest side)
  const FLAT = [
    {name: 'Priority Mail Padded Flat Rate Envelope', price: 15.00, inside: [12.5, 9.5, 1], soft: true, tip: 'Good for folded clothes, soft toys and a few books.'},
    {name: 'Priority Mail Small Flat Rate Box', price: 14.65, inside: [8.625, 5.375, 1.625], tip: 'Small and heavy things.'},
    {name: 'Priority Mail Medium Flat Rate Box', price: 25.80, inside: [11, 8.5, 5.5], tip: 'Heavy toys or a stack of books, up to 70 lb.'},
    {name: 'Priority Mail Large Flat Rate Box', price: 36.10, inside: [12, 12, 5.5], tip: 'Bigger heavy items, up to 70 lb.'}];
  const ZONE_MILES = [50, 150, 300, 600, 1000, 1400, 1800];   // zone 1..7 upper limits; beyond is zone 8
  const TERRITORY = new Set(['969', '966', '962', '963', '964', '965']); // Guam, military Pacific, etc.: zone 9

  const zip3 = z => String(z || '').replace(/\D/g, '').slice(0, 3);
  function miles(a, b){
    const R = 3958.8, r = x => x * Math.PI / 180;
    const dLa = r(b[0] - a[0]), dLo = r(b[1] - a[1]);
    const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLo / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  function zoneFor(fromZip, toZip){
    const f = zip3(fromZip), t = zip3(toZip);
    if(f.length < 3 || t.length < 3 || !ZIP3[f] || !ZIP3[t]) return null;
    if(TERRITORY.has(t) || TERRITORY.has(f)) return {zone: 9, miles: null};
    const d = miles(ZIP3[f], ZIP3[t]);
    let z = ZONE_MILES.findIndex(m => d <= m) + 1;
    if(z === 0) z = 8;
    return {zone: f === t ? 1 : z, miles: Math.round(d)};
  }
  const pick = (table, oz, zone) => { const row = table.find(r => oz <= r[0]); return row ? row[zone] : null; };
  const fits = (box, dims) => {
    if(!dims) return true;
    const d = [...dims].sort((a, b) => b - a), b = box.inside;
    return box.soft ? (d[0] <= b[0] && d[1] <= b[1] && d[2] <= 2) : d.every((x, i) => x <= b[i]);
  };
  // billable weight: USPS charges by size for boxes over 1 cubic foot (L x W x H / 166 = pounds)
  function billableOz(oz, dims){
    if(!dims) return {oz, dim: false};
    const cu = dims[0] * dims[1] * dims[2];
    if(cu <= 1728) return {oz, dim: false};
    const dimOz = Math.ceil(cu / 166) * 16;
    return dimOz > oz ? {oz: dimOz, dim: true} : {oz, dim: false};
  }
  function quote({oz, dims, fromZip, toZip, kind}){
    oz = Math.max(1, Math.ceil(oz));
    const z = toZip ? zoneFor(fromZip, toZip) : null;
    const zones = z ? [z.zone] : [2, 5, 8];   // no buyer ZIP: near, middle, far
    const bill = billableOz(oz, dims);
    const out = [];
    const row = (service, prices, note, extra = {}) => out.push(Object.assign({service, prices, note}, extra));
    if(kind === 'book'){
      const lb = Math.ceil(oz / 16);
      if(lb <= MEDIA.length) row('USPS Media Mail', zones.map(() => MEDIA[lb - 1]), 'Books only, no toys or ads inside. Slower (about 2 to 8 days) but the cheapest for books. Same price anywhere in the U.S.', {media: true});
    }
    const ga = zones.map(zn => pick(GA, bill.oz, zn));
    if(ga.every(p => p != null)) row('USPS Ground Advantage', ga, '2 to 5 days, tracking included. Usually the best choice for kids\u2019 things.');
    const pm = zones.map(zn => pick(PM, bill.oz, zn));
    if(pm.every(p => p != null)) row('USPS Priority Mail', pm, '1 to 3 days, tracking included.');
    FLAT.forEach(f => { if(fits(f, dims)) row(f.name, zones.map(() => f.price), 'Any weight up to 70 lb, anywhere in the U.S. Free boxes at the Post Office. ' + f.tip, {flat: true}); });
    out.forEach(o => o.high = Math.max(...o.prices));
    out.sort((a, b) => a.high - b.high);
    return {zone: z, zones, oz, billOz: bill.oz, dimWeight: bill.dim, tooHeavy: bill.oz > 240, options: out,
            outdated: new Date().toISOString().slice(0, 10) >= PRICES_GOOD_UNTIL};
  }
  return {quote, zoneFor, PRICES_GOOD_UNTIL};
})();

/* Calculator panel used on the Sell form and on shipping.html. opts: {kind, onUse(price)} */
function shipCalcHtml(id){
  return `<div class="shipcalc" id="${id}">
    <div class="row"><div><label for="${id}-lb">Package weight</label><div style="display:flex;gap:8px;align-items:center"><input id="${id}-lb" class="field" inputmode="numeric" placeholder="0" style="width:5.5em"> lb <input id="${id}-oz" class="field" inputmode="numeric" placeholder="0" style="width:5.5em"> oz</div></div>
      <div><label for="${id}-from">Ship from ZIP</label><input id="${id}-from" class="field" inputmode="numeric" maxlength="5" placeholder="Your ZIP"></div>
      <div><label for="${id}-to">Buyer's ZIP (if you know it)</label><input id="${id}-to" class="field" inputmode="numeric" maxlength="5" placeholder="Optional"></div></div>
    <details style="margin-top:6px"><summary class="sub" style="cursor:pointer">Box size (optional, for big boxes and Flat Rate fit)</summary>
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:6px"><input id="${id}-l" class="field" inputmode="decimal" placeholder="Length" style="width:6.5em"> × <input id="${id}-w" class="field" inputmode="decimal" placeholder="Width" style="width:6.5em"> × <input id="${id}-h" class="field" inputmode="decimal" placeholder="Height" style="width:6.5em"> inches</div></details>
    <p class="sub" style="margin:6px 0">Weigh it packed, in its box or mailer. A kitchen or bathroom scale works: weigh yourself holding it, then without it.</p>
    <div id="${id}-out"></div></div>`;
}
function bindShipCalc(id, opts){
  const $ = s => document.getElementById(id + '-' + s);
  const num = s => parseFloat(String($(s).value).replace(/[^\d.]/g, '')) || 0;
  const money = n => '$' + n.toFixed(2);
  try { const z = localStorage.getItem('chd-ship-from'); if(z && !$('from').value) $('from').value = z; } catch(e){}
  const draw = () => {
    const oz = num('lb') * 16 + num('oz');
    const from = $('from').value.replace(/\D/g, ''), to = $('to').value.replace(/\D/g, '');
    try { if(from.length === 5) localStorage.setItem('chd-ship-from', from); } catch(e){}
    const out = $('out');
    if(!oz){ out.innerHTML = ''; return; }
    if(from.length < 3){ out.innerHTML = '<p class="sub">Type your ZIP code to see prices.</p>'; return; }
    const L = num('l'), W = num('w'), H = num('h');
    const kind = typeof opts.kind === 'function' ? opts.kind() : opts.kind;
    const q = SHIP.quote({oz, dims: L && W && H ? [L, W, H] : null, fromZip: from, toZip: to.length >= 3 ? to : '', kind});
    if(to.length >= 3 && !q.zone){ out.innerHTML = '<p class="sub">Check the ZIP codes. One of them wasn\u2019t found.</p>'; return; }
    const near = !q.zone;
    const head = near ? `<tr><th>Service</th><th>Near<br><span class="sub">zone 2</span></th><th>Middle<br><span class="sub">zone 5</span></th><th>Far<br><span class="sub">zone 8</span></th><th></th></tr>`
      : `<tr><th>Service</th><th>To ${to.slice(0,5)}<br><span class="sub">zone ${q.zone.zone}${q.zone.miles != null ? ', about ' + q.zone.miles + ' mi' : ''}</span></th><th></th></tr>`;
    const rows = q.options.map((o, i) => `<tr class="${i === 0 ? 'best' : ''}"><td><b>${o.service}</b>${i === 0 ? ' <span class="badge">Cheapest</span>' : ''}<div class="sub">${o.note}</div></td>
      ${o.prices.map(p => `<td class="p">${money(p)}</td>`).join('')}
      <td>${opts.onUse ? `<button type="button" class="small ghost use" data-p="${o.high.toFixed(2)}" title="Charge enough to ship anywhere">Use ${money(o.high)}</button>` : ''}</td></tr>`).join('');
    out.innerHTML = `${q.tooHeavy ? '<div class="note warn">Over 15 lb: only Flat Rate boxes are shown. For other services, check the <a href="https://postcalc.usps.com/" target="_blank" rel="noopener">USPS price calculator</a>.</div>' : ''}
      ${q.dimWeight ? `<div class="note">This box is large, so USPS charges it as ${Math.ceil(q.billOz / 16)} lb (by size) instead of its real weight.</div>` : ''}
      <div style="overflow-x:auto"><table class="shiptable">${head}${rows}</table></div>
      ${near && opts.onUse ? '<p class="sub">Don\u2019t know where the buyer lives yet? <b>Use</b> sets the shipping price to the far (zone 8) price, so you\u2019re covered anywhere in the U.S.</p>' : ''}
      <p class="sub">These are Post Office counter prices. Printing the label online (USPS.com Click-N-Ship or Pirate Ship) is usually 10 to 40% cheaper. ${q.outdated ? '<b>USPS prices went up on Jan 17, 2027, so these may be a little low.</b> ' : 'USPS prices go up on Jan 17, 2027 (about 6% for Ground Advantage and Priority Mail). '}Zones are estimated from distance; <a href="https://postcalc.usps.com/" target="_blank" rel="noopener">check the exact price at USPS</a>.</p>`;
    out.querySelectorAll('.use').forEach(b => b.onclick = () => opts.onUse(b.dataset.p));
  };
  ['lb', 'oz', 'from', 'to', 'l', 'w', 'h'].forEach(s => $(s).addEventListener('input', draw));
  draw();
  return draw;
}
