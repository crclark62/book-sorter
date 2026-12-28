/* Book Sorter — phone edition.
   Does everything the home server used to do, right on the phone:
   keeps the book list (in the phone's own storage), looks books up,
   finds covers, numbers the boxes, keeps a recycle bin and makes the
   spreadsheet and eBay files.  The page talks to it exactly as it
   talked to the server (fetch('api/...')), so the rest of the app is unchanged. */
(function(){
'use strict';

const PILES = {sell: 'Sell', lot: 'Lot', donate: 'Donate'};
const CONDS = {likenew: 'Like New', verygood: 'Very Good', good: 'Good', acceptable: 'Acceptable'};
const BOX_LETTER = {sell: 'S', lot: 'L', donate: 'D'};
const BOX_RE = /^[SLD][0-9]{1,4}$/;
const ID_RE = /^([0-9X]{8,14}|T)-\d{10,16}$/;
const COVER_HOSTS = ['https://covers.openlibrary.org/', 'https://books.google.com/',
  'https://images.openfoodfacts.org/', 'https://images.openproductsfacts.org/', 'https://images.openbeautyfacts.org/'];
// item kinds: what the app sorts besides books
const CATS = {book: 'Book', toy: 'Toy or game', clothing: 'Clothing', baby: 'Baby & kids gear', home: 'Household', parts: 'Parts & incomplete', other: 'Other'};
// eBay draft category per kind; blank = choose it on eBay when you open the draft
const EBAY_CAT = {book: '279', toy: '', clothing: '', baby: '', home: '', parts: '', other: ''};
const LOT_NAME = {book: "Children's Books", toy: 'Toys & Games', clothing: 'Clothing Items', baby: 'Baby & Kids Items', home: 'Household Items', parts: 'Parts & Incomplete Items', other: 'Items'};
const EBAY_ACTION = 'Action(SiteID=US|Country=US|Currency=USD|Version=1193|CC=UTF-8)';
const EBAY_CATEGORY = '279';   // Books & Magazines > Children & Young Adults

/* ---------- storage: one record in IndexedDB, with localStorage as a fallback ---------- */
const DB_NAME = 'book-sorter', STORE = 'kv', KEY = 'state';
let state = {books: {}, trash: {}, boxes: {}, lookups: {}};
let dbp = null;
function openDb(){
  if(dbp) return dbp;
  dbp = new Promise((ok, bad) => {
    try{
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => ok(r.result);
      r.onerror = () => bad(r.error);
    }catch(e){ bad(e); }
  });
  return dbp;
}
async function readState(){
  try{
    const db = await openDb();
    const v = await new Promise((ok, bad) => { const t = db.transaction(STORE).objectStore(STORE).get(KEY); t.onsuccess = () => ok(t.result); t.onerror = () => bad(t.error); });
    if(v) return v;
  }catch(e){}
  try{ const s = localStorage.getItem('book-sorter-state'); if(s) return JSON.parse(s); }catch(e){}
  return null;
}
let saving = Promise.resolve();
function writeState(){
  const copy = JSON.parse(JSON.stringify(state));
  saving = saving.then(async () => {
    try{
      const db = await openDb();
      await new Promise((ok, bad) => { const t = db.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(copy, KEY); t.oncomplete = ok; t.onerror = () => bad(t.error); });
    }catch(e){
      try{ localStorage.setItem('book-sorter-state', JSON.stringify(copy)); }catch(e2){ console.error('Could not save', e2); throw e2; }
    }
  });
  return saving;
}
const ready = (async () => {
  const s = await readState();
  if(s && typeof s === 'object'){
    state.books = s.books || {}; state.trash = s.trash || {}; state.boxes = s.boxes || {}; state.lookups = s.lookups || {};
  }
  // ask Android to keep this storage even when the phone runs low on space
  try{ if(navigator.storage && navigator.storage.persist) await navigator.storage.persist(); }catch(e){}
  giveBooksBoxes();
})();

/* ---------- boxes ---------- */
function loadBoxes(){
  const out = {};
  for(const [pile, letter] of Object.entries(BOX_LETTER)){
    let n = state.boxes[pile];
    if(!Number.isInteger(n) || n < 1){
      const used = Object.values(state.books).filter(b => (b.box || '').startsWith(letter)).map(b => +b.box.slice(1));
      n = used.length ? Math.max(...used) : 1;
    }
    out[pile] = n;
  }
  return out;
}
const currentBox = pile => BOX_LETTER[pile] + loadBoxes()[pile];
function boxesJson(){ const c = loadBoxes(), o = {}; for(const p in c) o[p] = BOX_LETTER[p] + c[p]; return o; }
function giveBooksBoxes(){
  let changed = false;
  for(const b of Object.values(state.books)){
    if(!BOX_LETTER[b.pile]) continue;
    if(!BOX_RE.test(b.box || '') || b.box[0] !== BOX_LETTER[b.pile]){ b.box = currentBox(b.pile); changed = true; }
  }
  if(changed) writeState();
}

/* ---------- cleaning and selling ---------- */
const CLEAN_METHODS = {
  soap_disinfect: 'washed with soap and water, then disinfected',
  bleach: 'washed with soap and water, then soaked in a diluted bleach solution and rinsed',
  laundered: 'laundered following its care label',
  wiped: 'wiped with disinfecting wipes (not water-safe)',
};
const SHIP_CHECKS = ['recall', 'cleaned', 'bagged', 'card'];
function cleanSold(v){
  if(!v || typeof v !== 'object') return null;
  return {at: Number.isFinite(+v.at) && +v.at > 0 ? Math.round(+v.at) : Date.now(),
          where: String(v.where || '').trim().slice(0, 30), price: String(v.price || '').trim().slice(0, 20),
          checks: Array.isArray(v.checks) ? v.checks.filter(c => SHIP_CHECKS.includes(c)) : []};
}

/* ---------- checking a book before it is kept ---------- */
const okThumb = t => t.startsWith('data:image/jpeg;base64,') || t.startsWith('data:image/png;base64,') || COVER_HOSTS.some(h => t.startsWith(h));
function cleanItem(id, body){
  if(!body || typeof body !== 'object') return null;
  const s = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const pile = PILES[body.pile] ? body.pile : null;
  if(!pile) return null;
  const isbn = s(body.isbn, 14).replace(/[^0-9X]/g, '');
  let thumb = String(body.thumb || '');
  if(!okThumb(thumb) || thumb.length > 150000) thumb = '';
  const box = s(body.box, 5).toUpperCase();
  return {
    id, isbn, title: s(body.title, 200), price: s(body.price, 20), pile,
    cond: CONDS[body.cond] ? body.cond : '',
    box: BOX_RE.test(box) ? box : '',
    set: s(body.set, 60).replace(/\s+/g, ' '),
    cat: CATS[body.cat] ? body.cat : 'book',
    brand: s(body.brand, 60), size: s(body.size, 30), notes: s(body.notes, 400),
    sanitized: !!body.sanitized, complete: !!body.complete,
    cleanMethod: CLEAN_METHODS[body.cleanMethod] ? body.cleanMethod : '',
    cleanedOn: /^\d{4}-\d{2}-\d{2}$/.test(body.cleanedOn || '') ? body.cleanedOn : '',
    sold: cleanSold(body.sold),
    thumb, added: Number.isFinite(+body.added) && +body.added > 0 ? Math.round(+body.added) : Date.now()
  };
}

/* ---------- book lookups (Open Library, then Google Books — both free) ---------- */
async function getJson(url){
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 12000);
  try{ const r = await fetch(url, {signal: ctl.signal}); if(!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally{ clearTimeout(t); }
}
// Open Library answers "no picture" with a 404 when ?default=false is on.
// An <img> can test that without the site's permission to read it.
function hasImage(url){
  return new Promise(ok => {
    const im = new Image(), t = setTimeout(() => { im.src = ''; ok(false); }, 15000);
    im.onload = () => { clearTimeout(t); ok(im.naturalWidth > 1); };
    im.onerror = () => { clearTimeout(t); ok(false); };
    im.src = url;
  });
}
const fixGoogle = u => String(u || '').replace('http://', 'https://').replace('&edge=curl', '');
const isBookCode = c => /^97[89]\d{10}$/.test(c);
async function lookupProduct(code){
  const info = {}; let failed = false;
  const hosts = ['world.openproductsfacts.org', 'world.openfoodfacts.org', 'world.openbeautyfacts.org'];
  for(const h of hosts){
    try{
      const d = await getJson('https://' + h + '/api/v2/product/' + code + '.json?fields=product_name,brands,image_front_small_url,image_front_url,generic_name');
      const p = d && d.status === 1 ? d.product || {} : null;
      if(!p) continue;
      info.title = (p.product_name || p.generic_name || '').trim();
      info.brand = (p.brands || '').split(',')[0].trim();
      const img = p.image_front_small_url || p.image_front_url || '';
      if(COVER_HOSTS.some(x => img.startsWith(x))) info.cover = img;
      if(h === 'world.openfoodfacts.org') info.food = true;
      if(info.title || info.cover) break;
    }catch(e){ failed = true; }
  }
  return {info, failed};
}
async function lookup(isbn){
  if(state.lookups[isbn]) return state.lookups[isbn];
  if(!isBookCode(isbn)){
    const {info, failed} = await lookupProduct(isbn);
    if(!failed || info.title){ state.lookups[isbn] = info; trimLookups(); writeState(); }
    return info;
  }
  const info = {}; let failed = false;
  try{
    const d = (await getJson('https://openlibrary.org/api/books?bibkeys=ISBN:' + isbn + '&format=json&jscmd=data'))['ISBN:' + isbn] || {};
    if(d.title){
      info.title = d.title;
      if(d.authors && d.authors.length) info.author = d.authors[0].name || '';
      const c = (d.cover || {}).medium || '';
      if(COVER_HOSTS.some(h => c.startsWith(h))) info.cover = c;
    }
  }catch(e){ failed = true; }
  if(!info.cover){
    const u = 'https://covers.openlibrary.org/b/isbn/' + isbn + '-M.jpg?default=false';
    if(await hasImage(u)) info.cover = u;
  }
  if(!info.cover || !info.title){
    try{
      const g = await getJson('https://www.googleapis.com/books/v1/volumes?q=isbn:' + isbn);
      const v = ((g.items || [])[0] || {}).volumeInfo;
      if(v){
        if(!info.title){ info.title = v.title || ''; if(v.authors && v.authors.length) info.author = v.authors[0]; }
        const img = fixGoogle((v.imageLinks || {}).thumbnail);
        if(img && !info.cover && COVER_HOSTS.some(h => img.startsWith(h))) info.cover = img;
      }
    }catch(e){ failed = true; }
  }
  if(!failed){ state.lookups[isbn] = info; trimLookups(); writeState(); }
  return info;
}
function trimLookups(){
  const k = Object.keys(state.lookups);
  if(k.length > 3000) for(const x of k.slice(0, k.length - 3000)) delete state.lookups[x];
}
const coverCache = {};
async function findCovers(q){
  const key = q.toLowerCase();
  if(coverCache[key]) return coverCache[key];
  const out = [], seen = new Set();
  try{
    const d = await getJson('https://openlibrary.org/search.json?limit=12&fields=title,author_name,cover_i,first_publish_year&q=' + encodeURIComponent(q));
    for(const doc of d.docs || []){
      if(!doc.cover_i || seen.has(doc.cover_i)) continue;
      seen.add(doc.cover_i);
      out.push({title: doc.title || '', author: (doc.author_name || [''])[0], year: doc.first_publish_year || '',
                cover: 'https://covers.openlibrary.org/b/id/' + doc.cover_i + '-M.jpg'});
    }
  }catch(e){}
  if(out.length < 4){
    try{
      const g = await getJson('https://www.googleapis.com/books/v1/volumes?maxResults=10&q=intitle:' + encodeURIComponent(q));
      for(const it of g.items || []){
        const v = it.volumeInfo || {}, img = fixGoogle((v.imageLinks || {}).thumbnail);
        if(img && COVER_HOSTS.some(h => img.startsWith(h)) && !seen.has(img)){
          seen.add(img);
          out.push({title: v.title || '', author: (v.authors || [''])[0], year: (v.publishedDate || '').slice(0, 4), cover: img});
        }
      }
    }catch(e){}
  }
  return (coverCache[key] = out.slice(0, 12));
}

/* ---------- files: spreadsheet and eBay drafts ---------- */
const csvCell = v => { v = String(v == null ? '' : v); return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const csv = rows => rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
const boxSort = b => { const m = /^([SLD])(\d+)$/.exec(b.box || ''); return m ? 'SLD'.indexOf(m[1]) * 100000 + +m[2] : 9e9; };
function exportCsv(){
  const rows = Object.values(state.books).sort((a, b) => boxSort(a) - boxSort(b) || a.added - b.added);
  return csv([['Box', 'Pile', 'Kind', 'Barcode / ISBN', 'Title', 'Brand', 'Size', 'Set', 'Condition', 'Cleaned & sanitized', 'How cleaned', 'All parts', 'Notes', 'Price', 'Sold on', 'Sold where', 'Sold for'],
    ...rows.map(b => [b.box, PILES[b.pile], CATS[b.cat || 'book'], b.isbn, b.title, b.brand || '', b.size || '', b.set,
      CONDS[b.cond] || '', b.sanitized ? 'Yes' + (b.cleanedOn ? ' ' + b.cleanedOn : '') : '', CLEAN_METHODS[b.cleanMethod] || '', b.complete ? 'Yes' : '', b.notes || '', b.price,
      b.sold ? new Date(b.sold.at).toLocaleDateString() : '', b.sold ? b.sold.where : '', b.sold ? b.sold.price : ''])]);
}
function ebayTitle(t){
  t = (t || '').trim().replace(/\s+—\s+/g, ' by ').replace(/\s+/g, ' ');
  if(t.length > 80) t = t.slice(0, 79).replace(/\s+\S*$/, '');
  return t;
}
const priceNum = p => { const m = /\d+(?:\.\d{1,2})?/.exec(String(p || '').replace(/,/g, '')); return m ? +m[0] : 0; };
const escHtml = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ebayCond = b => (b.cat === 'parts' ? 'FOR_PARTS_OR_NOT_WORKING' : 'USED');
function itemTitle(b){
  if((b.cat || 'book') === 'book') return ebayTitle(b.title);
  const t = [b.brand && !(b.title || '').toLowerCase().includes(b.brand.toLowerCase()) ? b.brand : '', b.title, b.size ? 'Size ' + b.size : '', b.cat === 'parts' ? '- For Parts or Incomplete' : ''].filter(Boolean).join(' ');
  return ebayTitle(t);
}
function ebayDesc(b){
  const book = (b.cat || 'book') === 'book';
  const parts = ['<p><b>' + (escHtml(b.title) || (book ? 'Children&#39;s book' : 'Item')) + '</b></p>'];
  if(!book){
    if(b.brand) parts.push('<p>Brand: ' + escHtml(b.brand) + '</p>');
    if(b.size) parts.push('<p>Size: ' + escHtml(b.size) + '</p>');
  }
  if(b.isbn) parts.push('<p>' + (book ? 'ISBN: ' : 'Barcode: ') + b.isbn + '</p>');
  if(b.cat === 'parts') parts.push('<p><b>Sold as-is for parts, or incomplete.</b>' + (b.notes ? ' Missing or not working: ' + escHtml(b.notes) + '.' : ' See the photos for what is included.') + '</p>');
  if(b.sanitized) parts.push('<p>Cleaned and sanitized' + (b.cleanMethod ? ': ' + CLEAN_METHODS[b.cleanMethod] : '') + (b.cleanedOn ? ' (' + b.cleanedOn + ')' : '') + '. It will be cleaned again before shipping.</p>');
  if(b.complete) parts.push('<p>All parts and pieces included.</p>');
  if(b.notes && b.cat !== 'parts') parts.push('<p>' + escHtml(b.notes) + '</p>');
  parts.push(b.cond ? '<p>Condition: ' + CONDS[b.cond] + '. Please see the photos.</p>' : '<p>Please see the photos for condition.</p>');
  return parts.join('');
}
const publicPhoto = t => COVER_HOSTS.some(h => (t || '').startsWith(h)) ? t.replace(/-M\.jpg$/, '-L.jpg') : '';
function boxLabel(group){ const b = [...new Set(group.map(x => x.box).filter(Boolean))].sort(); return b.length ? b.join(',').slice(0, 18) + ' ' : ''; }
function groupRow(group, sku, title, heading){
  const total = group.reduce((t, b) => t + priceNum(b.price), 0);
  const items = group.map(b => '<li>' + escHtml(itemTitle(b) || 'Untitled') + (b.isbn && (b.cat || 'book') === 'book' ? ' (ISBN ' + b.isbn + ')' : '') + (b.cond ? ' - ' + CONDS[b.cond] : '') + (b.sanitized ? ', cleaned and sanitized' : '') + '</li>').join('');
  const photos = group.map(b => publicPhoto(b.thumb)).filter(Boolean).slice(0, 12).join('|');
  const kinds = [...new Set(group.map(b => b.cat || 'book'))];
  return ['Draft', sku, kinds.length === 1 ? EBAY_CAT[kinds[0]] : '', title, '', total ? total.toFixed(2) : '', '1', photos, kinds.length === 1 && kinds[0] === 'parts' ? 'FOR_PARTS_OR_NOT_WORKING' : 'USED',
    '<p><b>' + escHtml(heading) + ':</b></p><ul>' + items + '</ul><p>Please see the photos.</p>', 'FixedPrice'];
}
function ebayDrafts(){
  const rows = Object.values(state.books).sort((a, b) => a.added - b.added);
  const out = [[EBAY_ACTION, 'Custom label (SKU)', 'Category ID', 'Title', 'UPC', 'Price', 'Quantity', 'Item photo URL', 'Condition ID', 'Description', 'Format']];
  const sets = {};
  for(const b of rows) if(b.pile !== 'donate' && b.set && !b.sold) (sets[b.set.toLowerCase()] = sets[b.set.toLowerCase()] || []).push(b);
  for(const b of rows){
    if(b.pile !== 'sell' || b.set || b.sold) continue;
    const p = priceNum(b.price);
    out.push(['Draft', ((b.box ? b.box + ' ' : '') + (b.isbn || ebayTitle(b.title) || b.id)).slice(0, 50), EBAY_CAT[b.cat || 'book'],
      itemTitle(b) || ((b.cat || 'book') === 'book' ? "Children's book" : 'Item'), '', p ? p.toFixed(2) : '', '1', publicPhoto(b.thumb), ebayCond(b), ebayDesc(b), 'FixedPrice']);
  }
  for(const group of Object.values(sets)){
    const name = group[0].set;
    const authors = new Set(group.filter(b => b.title.includes(' — ')).map(b => b.title.split(' — ')[1].trim()));
    const author = authors.size === 1 ? [...authors][0] : '';
    const kinds = [...new Set(group.map(b => b.cat || 'book'))];
    const noun = kinds.length === 1 && kinds[0] === 'book' ? ['Book', 'Books'] : ['', 'Items'];
    const head = group.length > 1 ? 'Lot of ' + group.length + ' ' + name + ' ' + noun[1] : (name + ' ' + noun[0]).trim();
    out.push(groupRow(group, boxLabel(group) + 'SET ' + name.replace(/[^A-Za-z0-9]+/g, '-').slice(0, 30),
      ebayTitle(head + (author ? ' by ' + author : '')), name + ' set of ' + group.length + ' book' + (group.length > 1 ? 's' : '')));
  }
  // the rest of the Lot pile: one lot for each kind of item, so books and toys aren't sold together
  const lots = {};
  for(const b of rows) if(b.pile === 'lot' && !b.set && !b.sold) (lots[b.cat || 'book'] = lots[b.cat || 'book'] || []).push(b);
  for(const [kind, lot] of Object.entries(lots)){
    const names = lot.filter(b => b.title).map(itemTitle);
    out.push(groupRow(lot, boxLabel(lot) + 'LOT-' + kind.toUpperCase() + '-' + lot.length,
      ebayTitle('Lot of ' + lot.length + ' ' + LOT_NAME[kind] + ' - ' + names.join(', ')), 'Lot of ' + lot.length + ' ' + LOT_NAME[kind].toLowerCase()));
  }
  return csv(out);
}

/* ---------- backup and restore (a file she can keep somewhere safe) ---------- */
function backupText(){
  return JSON.stringify({app: 'book-sorter', version: 1, saved: new Date().toISOString(), books: state.books, trash: state.trash, boxes: state.boxes}, null, 1);
}
async function restoreBackup(text, mode){
  const d = JSON.parse(text);
  // a backup from this app, or the books.json file from the home server
  const books = d && d.app === 'book-sorter' ? d.books : d;
  if(!books || typeof books !== 'object' || Array.isArray(books)) throw new Error('Not a Book Sorter backup');
  const clean = {};
  for(const [id, b] of Object.entries(books)){ if(!ID_RE.test(id)) continue; const c = cleanItem(id, b); if(c) clean[id] = c; }
  if(!Object.keys(clean).length && Object.keys(books).length) throw new Error('No books in that file');
  if(mode === 'replace'){ state.books = clean; if(d.trash) state.trash = d.trash; if(d.boxes) state.boxes = d.boxes; }
  else Object.assign(state.books, clean);
  giveBooksBoxes();
  await writeState();
  return Object.keys(clean).length;
}

/* ---------- the "server": answers the page's api/... requests ---------- */
const json = (data, status) => new Response(JSON.stringify(data), {status: status || 200, headers: {'Content-Type': 'application/json'}});
const text = (body, type) => new Response(body, {status: 200, headers: {'Content-Type': type}});
async function handle(method, path, body){
  await ready;
  const url = new URL(path, 'http://x/'), p = url.pathname;
  let m;
  if(method === 'GET'){
    if(p === '/api/books') return json(Object.values(state.books));
    if(p === '/api/boxes') return json(boxesJson());
    if(p === '/api/trash') return json(Object.values(state.trash).sort((a, b) => (b.deleted || 0) - (a.deleted || 0)));
    if(p === '/api/export.csv') return text(exportCsv(), 'text/csv');
    if(p === '/api/ebay-drafts.csv') return text(ebayDrafts(), 'text/csv');
    if((m = /^\/api\/lookup\/([0-9X]{8,14})$/.exec(p))) return json(await lookup(m[1]));
    if(p === '/api/covers'){ const q = (url.searchParams.get('q') || '').trim().slice(0, 120); return json(q ? await findCovers(q) : []); }
  }
  if(method === 'PUT' && (m = /^\/api\/books\/([^/]+)$/.exec(p))){
    const id = decodeURIComponent(m[1]);
    if(!ID_RE.test(id)) return json({error: 'bad id'}, 400);
    const item = cleanItem(id, typeof body === 'string' ? JSON.parse(body) : body);
    if(!item) return json({error: 'bad book'}, 400);
    // a book goes in the box being packed for its pile, unless a box for the right pile was typed
    if(!item.box || item.box[0] !== BOX_LETTER[item.pile]) item.box = currentBox(item.pile);
    state.books[id] = item;
    await writeState();
    return new Response(null, {status: 204});
  }
  if(method === 'DELETE' && (m = /^\/api\/books\/([^/]+)$/.exec(p))){
    const id = decodeURIComponent(m[1]), gone = state.books[id];
    if(gone){
      delete state.books[id];
      gone.deleted = Date.now(); state.trash[id] = gone;
      const keep = Object.values(state.trash).sort((a, b) => (a.deleted || 0) - (b.deleted || 0)).slice(-300);
      state.trash = Object.fromEntries(keep.map(b => [b.id, b]));
      await writeState();
    }
    return new Response(null, {status: 204});
  }
  if(method === 'POST'){
    if((m = /^\/api\/boxes\/(sell|lot|donate)\/next$/.exec(p))){
      const c = loadBoxes(); c[m[1]] += 1; state.boxes = c; await writeState(); return json(boxesJson());
    }
    if((m = /^\/api\/restore\/([^/]+)$/.exec(p))){
      const id = decodeURIComponent(m[1]), item = state.trash[id];
      if(!item) return json({error: 'not in the recycle bin'}, 404);
      delete state.trash[id]; delete item.deleted; state.books[id] = item;
      await writeState(); return json(item);
    }
  }
  return json({error: 'not found'}, 404);
}

const realFetch = window.fetch.bind(window);
window.fetch = function(input, init){
  const u = typeof input === 'string' ? input : (input && input.url) || '';
  if(/^(\.\/)?api\//.test(u)){
    init = init || {};
    return handle((init.method || 'GET').toUpperCase(), '/' + u.replace(/^\.\//, ''), init.body);
  }
  return realFetch(input, init);
};

window.BookStore = {ready, backupText, restoreBackup, count: () => Object.keys(state.books).length};
})();
