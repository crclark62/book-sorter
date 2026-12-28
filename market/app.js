'use strict';
/* Clean Hand-Downs — invite-only beta marketplace.
   Buyers pay sellers directly. The site handles listings, messages, ratings and suggestions. */

const LIVE = {url: 'https://obfedulcyiecqdgzpcpq.supabase.co', key: 'sb_publishable_2rxuffAjisPyVAcsgJw5NA_qa5idNeX'};
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const CFG = LOCAL ? {url: location.origin, key: 'local-test-key'} : LIVE;
const sb = supabase.createClient(CFG.url, CFG.key, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}});

const KINDS = {book:'Book', toy:'Toy or game', clothing:'Clothing', baby:'Baby & kids gear', home:'Household', parts:'Parts & incomplete', other:'Other'};
const CONDS = {likenew:'Like new', verygood:'Very good', good:'Good', acceptable:'Acceptable', parts:'For parts / incomplete'};
const CLEAN = {soap_disinfect:'Washed with soap and water, then disinfected', bleach:'Washed, then soaked in a diluted bleach solution and rinsed',
  laundered:'Machine washed and dried on the hottest safe setting', wiped:'Wiped down with soap and water, then a disinfecting wipe'};
const REPORT = {recall:'It may be recalled', unsafe:'It looks unsafe for kids', not_as_described:'Not as described', not_clean:'Not clean', other:'Something else'};

const $ = id => document.getElementById(id);
const V = () => $('view');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const f1 = n => Number(n).toFixed(1);
const money = n => n == null || n === '' ? '' : '$' + Number(n).toFixed(2);
const day = d => d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'}) : '';
const when = d => new Date(d).toLocaleString(undefined, {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'});
const today = () => new Date(Date.now() - new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);
const say = (el, text, ok) => { el = typeof el === 'string' ? $(el) : el; if(!el) return; el.textContent = text; el.className = 'msg on ' + (ok ? 'ok' : 'bad'); };
const nice = e => {
  const m = (e && (e.message || e.error_description || e.msg)) || String(e);
  if(/parts_say_whats_missing/.test(m)) return "Say what's missing or broken (at least a few words).";
  if(/no_incomplete_baby/.test(m)) return 'Baby gear has to be complete with every part. Broken or incomplete baby gear may not be sold.';
  if(/some_delivery/.test(m)) return 'Pick local pickup, shipping, or both.';
  if(/cleaned_needs_method/.test(m)) return 'Pick how it was cleaned and the date, or leave both blank.';
  if(/row-level security|permission denied/.test(m)) return "You're not allowed to do that.";
  if(/Invalid login/i.test(m)) return 'That email and password do not match.';
  if(/Email not confirmed/i.test(m)) return 'Open the email we sent you and tap the link first.';
  return m.replace(/^.*?ERROR:\s*/,'');
};

let me = null;          // {id, email, profile}
let shutOut = false;    // set when a removed tester tries to sign in
let scoreCache = {};

// ---------- photos (private bucket, short-lived links) ----------
const urlCache = new Map();
async function photoUrls(paths){
  const need = [...new Set(paths.filter(p => p && !urlCache.has(p)))];
  if(need.length){
    const {data} = await sb.storage.from('photos').createSignedUrls(need, 3600);
    (data || []).forEach(d => { if(d.signedUrl) urlCache.set(d.path, d.signedUrl); });
  }
  return paths.map(p => urlCache.get(p) || '');
}
function shrink(file){
  return new Promise((res, rej) => {
    const img = new Image(); const u = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth*s); c.height = Math.round(img.naturalHeight*s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u);
      c.toBlob(b => b ? res(b) : rej(new Error('Could not read that picture')), 'image/jpeg', 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Could not read that picture')); };
    img.src = u;
  });
}

// ---------- barcode lookups (free: Open Library for books, Open Products Facts for other things) ----------
async function getJson(url){
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 10000);
  try{ const r = await fetch(url, {signal: ctl.signal}); if(!r.ok) throw new Error('HTTP ' + r.status); return await r.json(); }
  finally{ clearTimeout(t); }
}
const isBookCode = c => /^97[89]\d{10}$/.test(c);
function cleanCode(t){
  let c = String(t || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if(c.length === 12 && /^\d+$/.test(c)) return c;          // UPC-A
  if(c.length === 13 || c.length === 8) return c;            // EAN-13 / ISBN-13 / EAN-8
  if(c.length === 10 && /^\d{9}[\dX]$/.test(c)){             // old ISBN-10 -> ISBN-13
    const b = '978' + c.slice(0, 9); let sum = 0;
    for(let i = 0; i < 12; i++) sum += (+b[i]) * (i % 2 ? 3 : 1);
    return b + ((10 - sum % 10) % 10);
  }
  return '';
}
async function lookupCode(code){
  if(isBookCode(code)){
    try{
      const d = (await getJson('https://openlibrary.org/api/books?bibkeys=ISBN:' + code + '&format=json&jscmd=data'))['ISBN:' + code];
      if(d && d.title) return {kind: 'book', title: d.title + (d.authors && d.authors[0] ? ' by ' + d.authors[0].name : ''), brand: (d.publishers && d.publishers[0] && d.publishers[0].name) || ''};
    }catch(e){}
    try{
      const g = await getJson('https://www.googleapis.com/books/v1/volumes?q=isbn:' + code);
      const v = g.items && g.items[0] && g.items[0].volumeInfo;
      if(v && v.title) return {kind: 'book', title: v.title + (v.authors ? ' by ' + v.authors[0] : ''), brand: v.publisher || ''};
    }catch(e){}
    return {kind: 'book'};
  }
  for(const h of ['world.openproductsfacts.org', 'world.openfoodfacts.org', 'world.openbeautyfacts.org']){
    try{
      const d = await getJson('https://' + h + '/api/v2/product/' + code + '.json?fields=product_name,brands,generic_name');
      if(d && d.status === 1 && d.product){
        const t = (d.product.product_name || d.product.generic_name || '').trim();
        if(t) return {title: t, brand: (d.product.brands || '').split(',')[0].trim(), food: h === 'world.openfoodfacts.org'};
      }
    }catch(e){}
  }
  return {};
}
// A QR code that points at a listing on this site opens it. Returns true if handled.
function openQrLink(text){
  const m = String(text).match(/book-sorter\/market\/?#\/item\/([0-9a-f-]{36})/i);
  if(m){ location.hash = '#/item/' + m[1]; return true; }
  return false;
}
function scanTrouble(r, msgId){
  if(r && r.error === 'blocked') say(msgId, 'The camera is blocked for this site. Tap the lock or settings icon left of the web address, then Permissions, then allow Camera, and try again. The install page has pictures of this.');
  else if(r && r.error === 'nocamera') say(msgId, "Couldn't start the camera. Try Take a photo instead, or type the barcode numbers.");
  else if(r && r.error === 'nothing') say(msgId, "Couldn't read a code in that photo. Get closer, hold steady, and make sure the lines are sharp and well lit.");
}

// ---------- seller scores ----------
async function scores(ids){
  const need = [...new Set(ids)].filter(i => i && !scoreCache[i]);
  if(need.length){
    const {data} = await sb.from('seller_scores').select('*').in('seller_id', need);
    (data || []).forEach(s => scoreCache[s.seller_id] = s);
  }
  return scoreCache;
}
function sellerLine(s, name){
  if(!s) return esc(name || '');
  const r = s.ratings ? ` · ★ ${f1(s.clean_avg)} clean, ${f1(s.honest_avg)} honest (${s.ratings})` : ' · no ratings yet';
  return `<a href="#/seller/${esc(s.seller_id)}">${esc(s.name)}</a>${s.clean_honest_badge ? ' <span class="badge">Clean &amp; Honest</span>' : ''}<span class="sub">${r}</span>`;
}

// ---------- routing ----------
const routes = [];
const route = (re, fn) => routes.push([re, fn]);
async function go(){
  const h = location.hash.replace(/^#/, '') || '/';
  if(!me && !/^\/(join|login|terms)/.test(h)){ location.hash = '#/login'; return; }
  scoreCache = {};
  if(me) countUnread();
  for(const [re, fn] of routes){
    const m = h.match(re);
    if(m){
      document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('on', h === '/' ? a.dataset.nav === 'browse' : h.startsWith('/' + a.dataset.nav)));
      try { await fn(...m.slice(1)); } catch(e){ V().innerHTML = `<div class="msg on bad">${esc(nice(e))}</div>`; }
      V().focus({preventScroll:true}); return;
    }
  }
  location.hash = '#/';
}
addEventListener('hashchange', () => { scrollTo(0,0); go(); });

// ---------- sign in / join ----------
route(/^\/login$/, () => {
  V().innerHTML = `
  ${shutOut ? '<div class="msg on bad">This account is no longer part of the beta. Contact the person who invited you.</div>' : ''}
  <h2>Welcome to the Clean Hand-Downs beta</h2>
  <p>Buy and sell clean, honest used kids' things with other beta testers. Joining needs an invite code.</p>
  <p class="sub">On a phone? After you sign in, <a href="install.html">install it as an app</a> to scan barcodes.</p>
  <div class="row" style="align-items:stretch">
    <form class="box" id="inForm" style="flex:1 1 300px">
      <h3 style="margin-top:0">Sign in</h3>
      <label for="inEmail">Email</label><input id="inEmail" class="field" type="email" autocomplete="email" required>
      <label for="inPw">Password</label><input id="inPw" class="field" type="password" autocomplete="current-password" required>
      <div class="msg" id="inMsg" role="status"></div>
      <p><button type="submit">Sign in</button> <button type="button" class="ghost small" id="forgot">Forgot password?</button></p>
    </form>
    <form class="box" id="joinForm" style="flex:1 1 300px">
      <h3 style="margin-top:0">Join with an invite code</h3>
      <label for="jCode">Invite code</label><input id="jCode" class="field" autocomplete="off" required maxlength="20" style="text-transform:uppercase;letter-spacing:.1em">
      <label for="jName">Your first name (shown to other testers)</label><input id="jName" class="field" autocomplete="given-name" required maxlength="40">
      <label for="jTown">Your town</label><input id="jTown" class="field" autocomplete="address-level2" maxlength="60" placeholder="Like Ottumwa, IA">
      <label for="jEmail">Email</label><input id="jEmail" class="field" type="email" autocomplete="email" required>
      <label for="jPw">Make a password (8 or more characters)</label><input id="jPw" class="field" type="password" autocomplete="new-password" minlength="8" required>
      <label class="chk"><input type="checkbox" id="jTerms" required><span>I agree to the <a href="terms.html" target="_blank">beta rules</a>: I only sell clean, honest, safe items, and I pay or get paid directly by the other person.</span></label>
      <div class="msg" id="jMsg" role="status"></div>
      <p><button type="submit">Join the beta</button></p>
    </form>
  </div>`;
  $('inForm').onsubmit = async ev => {
    ev.preventDefault();
    const {error} = await sb.auth.signInWithPassword({email: $('inEmail').value.trim(), password: $('inPw').value});
    if(error) return say('inMsg', nice(error));
    await loadMe(); if(!me) return go(); location.hash = '#/';
  };
  $('forgot').onclick = async () => {
    const email = $('inEmail').value.trim();
    if(!email) return say('inMsg', 'Type your email first, then tap Forgot password.');
    const {error} = await sb.auth.resetPasswordForEmail(email, {redirectTo: location.origin + location.pathname});
    say('inMsg', error ? nice(error) : 'If that email has an account, a reset link is on its way.', !error);
  };
  $('joinForm').onsubmit = async ev => {
    ev.preventDefault();
    const code = $('jCode').value.trim().toUpperCase();
    const {data, error} = await sb.auth.signUp({email: $('jEmail').value.trim(), password: $('jPw').value,
      options: {data: {invite: code, name: $('jName').value.trim(), town: $('jTown').value.trim()},
                emailRedirectTo: location.origin + location.pathname}});
    if(error){
      const m = /invite code/i.test(error.message) ? error.message : /Database error/i.test(error.message) ? 'That invite code is not valid or was already used.' : nice(error);
      return say('jMsg', m);
    }
    if(!data.session) return say('jMsg', 'Almost done: open the email we just sent you and tap the link to finish joining.', true);
    await loadMe(); location.hash = '#/';
  };
});

// ---------- browse ----------
route(/^\/$/, async () => {
  const q = JSON.parse(sessionStorage.getItem('chd-filters') || '{}');
  V().innerHTML = `
  <h2>Shop</h2>
  <div class="filters">
    <div style="display:flex;gap:8px;flex:2 1 280px"><input id="fText" class="field" type="search" placeholder="Search, like stroller or 3T" value="${esc(q.text||'')}" aria-label="Search">
      <button type="button" id="fScan" class="ghost" style="flex:none" aria-label="Scan a barcode or QR code">Scan</button></div>
    <select id="fKind" class="field" aria-label="Kind of item"><option value="">Every kind of item</option>${Object.entries(KINDS).map(([k,v]) => `<option value="${k}" ${q.kind===k?'selected':''}>${esc(v)}</option>`).join('')}</select>
    <input id="fTown" class="field" placeholder="Town" value="${esc(q.town||'')}" aria-label="Town">
    <select id="fHow" class="field" aria-label="Pickup or shipping"><option value="">Pickup or shipping</option><option value="pickup" ${q.how==='pickup'?'selected':''}>Local pickup</option><option value="ships" ${q.how==='ships'?'selected':''}>Ships</option></select>
  </div>
  <div class="msg" id="fMsg" role="status"></div>
  <div id="results" class="grid"></div>
  <p id="none" class="muted center hide">Nothing matches yet. Try fewer filters, or be the first to <a href="#/sell">list something</a>.</p>`;
  let t;
  const run = async () => {
    const f = {text: $('fText').value.trim(), kind: $('fKind').value, town: $('fTown').value.trim(), how: $('fHow').value};
    sessionStorage.setItem('chd-filters', JSON.stringify(f));
    let qb = sb.from('listings').select('id,title,brand,size,kind,cond,price,town,photos,pickup,ships,clean_method,status,seller_id,seller:profiles!listings_seller_id_fkey(name)')
      .in('status', ['active','pending']).order('created_at', {ascending:false}).limit(120);
    if(f.kind) qb = qb.eq('kind', f.kind);
    if(f.how) qb = qb.eq(f.how, true);
    if(f.town) qb = qb.ilike('town', '%' + f.town.replace(/[%_,()]/g,'') + '%');
    if(f.text){ const w = f.text.replace(/[%_,()]/g,' ').trim(); const code = /^[0-9X]{8,14}$/i.test(w) ? cleanCode(w) : '';
      if(w) qb = qb.or(`title.ilike.%${w}%,brand.ilike.%${w}%,size.ilike.%${w}%,details.ilike.%${w}%` + (code ? `,barcode.eq.${code}` : '')); }
    const {data, error} = await qb;
    if(error) throw error;
    await scores(data.map(d => d.seller_id));
    const urls = await photoUrls(data.map(d => d.photos[0]).filter(Boolean));
    let i = 0;
    $('results').innerHTML = data.map(d => {
      const u = d.photos[0] ? urls[i++] : '';
      const s = scoreCache[d.seller_id];
      return `<a class="card" href="#/item/${esc(d.id)}">
        <div class="ph">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : 'No photo'}</div>
        <div class="bd"><span class="price">${money(d.price)}</span><span class="t">${esc(d.title)}</span>
        <span class="sub">${[d.brand, d.size && 'Size ' + d.size].filter(Boolean).map(esc).join(' · ')}</span>
        <span><span class="tag ${d.kind === 'parts' ? 'parts' : ''}">${esc(KINDS[d.kind])}</span>${d.clean_method ? '<span class="tag clean">Cleaned</span>' : ''}${d.status === 'pending' ? '<span class="tag">Sale pending</span>' : ''}</span>
        <span class="sub">${esc(d.town)}${d.pickup ? ' · Pickup' : ''}${d.ships ? ' · Ships' : ''}</span>
        <span class="sub">${esc(d.seller?.name || '')}${s?.clean_honest_badge ? ' <span class="badge">Clean &amp; Honest</span>' : ''}</span></div></a>`;
    }).join('');
    $('none').classList.toggle('hide', data.length > 0);
  };
  ['fKind','fHow'].forEach(id => $(id).onchange = run);
  $('fScan').onclick = async () => {
    $('fMsg').className = 'msg';
    const r = await scanCode('Scan a barcode to find that item, or a Clean Hand-Downs QR label');
    if(!r) return; if(r.error) return scanTrouble(r, 'fMsg');
    if(openQrLink(r.text)) return;
    const code = cleanCode(r.text);
    if(!code) return say('fMsg', "That QR code isn't a Clean Hand-Downs label.");
    $('fText').value = code; await run();
    if(!$('results').children.length) say('fMsg', 'Nobody is selling that exact item yet. Try searching by its name.');
  };
  ['fText','fTown'].forEach(id => $(id).oninput = () => { clearTimeout(t); t = setTimeout(run, 350); });
  await run();
});

// ---------- one item ----------
route(/^\/item\/([0-9a-f-]{36})$/, async id => {
  const {data: it, error} = await sb.from('listings').select('*, seller:profiles!listings_seller_id_fkey(id,name,town,pay_note)').eq('id', id).maybeSingle();
  if(error) throw error;
  if(!it){ V().innerHTML = '<h2>Not found</h2><p>This item was sold, removed, or the link is wrong. <a href="#/">Back to shopping</a></p>'; return; }
  await scores([it.seller_id]);
  const urls = await photoUrls(it.photos);
  const mine = it.seller_id === me.id;
  const s = scoreCache[it.seller_id];
  V().innerHTML = `
  <p><a href="#/">← Back to shopping</a></p>
  <div class="detail">
    <div class="gallery">${urls.length ? `<img class="big" id="big" src="${esc(urls[0])}" alt="Photo of ${esc(it.title)}">
      ${urls.length > 1 ? `<div class="thumbs">${urls.map((u,i) => `<img src="${esc(u)}" data-i="${i}" class="${i?'':'on'}" alt="Photo ${i+1}">`).join('')}</div>` : ''}` : '<div class="box center muted">No photos</div>'}</div>
    <div>
      <h2 style="margin-bottom:4px">${esc(it.title)}</h2>
      <div class="price">${money(it.price)}</div>
      <p><span class="tag ${it.kind==='parts'?'parts':''}">${esc(KINDS[it.kind])}</span> <span class="status ${esc(it.status)}">${it.status === 'active' ? '' : it.status === 'pending' ? 'Sale pending' : it.status === 'sold' ? 'Sold' : 'Removed'}</span></p>
      ${it.kind === 'parts' ? `<div class="note warn"><b>For parts or incomplete.</b> Missing or not working: ${esc(it.missing)}</div>` : ''}
      <dl class="facts">
        ${it.brand ? `<dt>Brand</dt><dd>${esc(it.brand)}</dd>` : ''}${it.size ? `<dt>Size</dt><dd>${esc(it.size)}</dd>` : ''}
        <dt>Condition</dt><dd>${esc(CONDS[it.cond])}</dd>
        ${it.kind !== 'clothing' && it.kind !== 'parts' ? `<dt>All parts</dt><dd>${it.complete ? 'Yes, complete' : 'Not stated'}</dd>` : ''}
        <dt>Cleaned</dt><dd>${it.clean_method ? esc(CLEAN[it.clean_method]) + ', ' + esc(day(it.cleaned_on)) : 'Not stated'}</dd>
        ${it.kind === 'toy' || it.kind === 'baby' || it.kind === 'parts' ? `<dt>Recalls</dt><dd>${it.recall_checked ? 'Seller checked CPSC recalls' : 'Not checked'} · <a href="https://www.cpsc.gov/Recalls?search_combined_fields=${encodeURIComponent([it.brand, it.title].filter(Boolean).join(' '))}" target="_blank" rel="noopener">Check yourself</a></dd>` : ''}
        <dt>Getting it</dt><dd>${[it.pickup && 'Local pickup in ' + (it.town || 'seller\'s town'), it.ships && 'Ships' + (it.ship_price != null ? ' for ' + money(it.ship_price) : '')].filter(Boolean).map(esc).join(' · ')}</dd>
        ${it.barcode ? `<dt>Barcode</dt><dd>${esc(it.barcode)}</dd>` : ''}
        <dt>Listed</dt><dd>${esc(day(it.created_at))}</dd>
      </dl>
      ${it.details ? `<p style="white-space:pre-wrap">${esc(it.details)}</p>` : ''}
      <div class="box"><b>Seller:</b> ${sellerLine(s, it.seller?.name)}${it.seller?.pay_note ? `<br><span class="sub">Takes payment: ${esc(it.seller.pay_note)}</span>` : ''}</div>
      <div id="act"></div>
    </div>
  </div>`;
  document.querySelectorAll('.thumbs img').forEach(im => im.onclick = () => { $('big').src = im.src; document.querySelectorAll('.thumbs img').forEach(x => x.classList.toggle('on', x === im)); });
  const act = $('act');
  if(mine){
    const {data: msgs} = await sb.from('messages').select('from_id, from:profiles!messages_from_id_fkey(name)').eq('listing_id', id).eq('to_id', me.id);
    const askers = [...new Map((msgs||[]).map(m => [m.from_id, m.from?.name || 'Someone'])).entries()];
    act.innerHTML = it.status === 'sold' ? `<div class="note">Sold ${esc(day(it.sold_at))}. The buyer can now rate you.</div>` : `
      <div class="row"><a class="btn" href="#/sell/${esc(id)}">Change it</a><button class="ghost" id="qrLabel">Print QR label</button>
      ${it.status === 'active' ? '<button class="ghost" id="pend">Mark sale pending</button>' : it.status === 'pending' ? '<button class="ghost" id="unpend">Back on sale</button>' : '<button class="ghost" id="unpend">Put it back on sale</button>'}
      ${it.status !== 'removed' ? '<button class="ghost" id="remove">Take it down</button>' : ''}</div>
      <div class="box"><h3 style="margin-top:0">Sold it?</h3>
      ${askers.length ? `<label for="buyer">Who bought it?</label><select id="buyer" class="field">${askers.map(([i,n]) => `<option value="${esc(i)}">${esc(n)}</option>`).join('')}</select>
        <p><button id="sold">Mark sold to them</button></p><p class="sub">They'll be asked to rate how clean and honest it was.</p>` : '<p class="sub">When someone messages you about this item, you can mark it sold to them here.</p>'}
      <div class="msg" id="actMsg" role="status"></div></div>`;
    if($('qrLabel')) $('qrLabel').onclick = () => {
      const link = SITE_LINK + '#/item/' + id;
      const w = open('', '_blank');
      if(!w) return say('actMsg', 'Allow pop-ups for this site to print a label.');
      w.document.write(`<!DOCTYPE html><title>Label</title><style>body{font:16px system-ui,sans-serif;margin:20px}.l{display:inline-block;border:2px dashed #999;border-radius:10px;padding:12px 16px;text-align:center;width:260px}b{display:block;font-size:18px;margin:6px 0 2px}@media print{button{display:none}}</style>
        <button onclick="print()">Print</button><p>Stick this on the item or its box. Testers can scan it with the Scan button in the Shop.</p>
        <div class="l">${qrSvg(link, 200)}<b>${esc(it.title)}</b>${money(it.price)} · Clean Hand-Downs</div>`);
      w.document.close();
    };
    const setStatus = async st => { const {error} = await sb.from('listings').update({status: st}).eq('id', id); if(error) return say('actMsg', nice(error)); go(); };
    if($('pend')) $('pend').onclick = () => setStatus('pending');
    if($('unpend')) $('unpend').onclick = () => setStatus('active');
    if($('remove')) $('remove').onclick = () => setStatus('removed');
    if($('sold')) $('sold').onclick = async () => {
      const {error} = await sb.rpc('mark_sold', {p_listing: id, p_buyer: $('buyer').value});
      if(error) return say('actMsg', nice(error)); go();
    };
  } else if(it.status === 'sold' && it.buyer_id === me.id){
    act.innerHTML = `<div class="note">You bought this. <a href="#/mine">Rate the seller</a> if you haven't yet.</div>`;
  } else {
    act.innerHTML = `
      <div class="box"><h3 style="margin-top:0">Ask ${esc(it.seller?.name || 'the seller')}</h3>
      <label for="ask" class="sub" style="font-weight:400">Ask a question or set up pickup. Don't share card or bank numbers here.</label>
      <textarea id="ask" class="field" maxlength="1000">Hi! Is this still available?</textarea>
      <p><button id="send">Send message</button></p><div class="msg" id="askMsg" role="status"></div></div>
      <details><summary>Report a problem with this item</summary>
        <select id="repWhy" class="field" style="margin-top:8px">${Object.entries(REPORT).map(([k,v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select>
        <textarea id="repNote" class="field" style="margin-top:8px" maxlength="500" placeholder="What did you notice?"></textarea>
        <p><button class="bad small" id="rep">Send report</button></p><div class="msg" id="repMsg" role="status"></div></details>`;
    $('send').onclick = async () => {
      const body = $('ask').value.trim(); if(!body) return;
      const {error} = await sb.from('messages').insert({listing_id: id, from_id: me.id, to_id: it.seller_id, body});
      if(error) return say('askMsg', nice(error));
      location.hash = `#/inbox/${id}/${it.seller_id}`;
    };
    $('rep').onclick = async () => {
      const {error} = await sb.from('reports').insert({listing_id: id, reporter_id: me.id, reason: $('repWhy').value, note: $('repNote').value.trim()});
      say('repMsg', error ? nice(error) : 'Thanks. The beta admin will look at it.', !error);
    };
  }
});

// ---------- sell / change a listing ----------
route(/^\/sell(?:\/([0-9a-f-]{36}))?$/, async id => {
  let it = {kind:'toy', cond:'good', pickup:true, ships:false, photos:[], complete:false, recall_checked:false, clean_method:'', cleaned_on:null, town: me.profile.town};
  if(id){
    const {data, error} = await sb.from('listings').select('*').eq('id', id).eq('seller_id', me.id).maybeSingle();
    if(error) throw error; if(!data){ location.hash = '#/mine'; return; }
    it = data;
  }
  let photos = [...it.photos];
  V().innerHTML = `
  <h2>${id ? 'Change your listing' : 'Sell something'}</h2>
  <form id="sf" novalidate>
    ${id ? '' : `<button type="button" id="sScan" style="width:100%;min-height:72px;font-size:22px">Scan its barcode</button>
    <p class="sub" style="margin:6px 0 0">Books and many toys fill in by themselves. No barcode? Just type it in below.</p>
    <div class="msg" id="scanMsg" role="status"></div>`}
    <label>What is it?</label>
    <div class="kinds" id="kinds">${Object.entries(KINDS).map(([k,v]) => `<button type="button" data-k="${k}" aria-pressed="${k===it.kind}">${esc(v)}</button>`).join('')}</div>
    <div class="note warn hide" id="partsNote">Parts &amp; incomplete: say exactly what's missing or broken. Never sell baby gear or nursery furniture that is broken or missing parts, even for parts.</div>
    <div class="note warn hide" id="babyNote">Baby gear must be complete, unbroken and not recalled. Cribs made before June 2011 can't be sold. Check for recalls before listing.</div>
    <label for="sTitle">Name</label><input id="sTitle" class="field" maxlength="120" required value="${esc(it.title||'')}" placeholder="Like Wooden train set, 24 pieces">
    <div class="row"><div><label for="sBrand">Brand (optional)</label><input id="sBrand" class="field" maxlength="60" value="${esc(it.brand||'')}"></div>
      <div id="sizeBox"><label for="sSize">Size (optional)</label><input id="sSize" class="field" maxlength="30" value="${esc(it.size||'')}" placeholder="Like 3T or 8"></div>
      <div><label for="sCode">Barcode (optional)</label><input id="sCode" class="field" inputmode="numeric" maxlength="14" value="${esc(it.barcode||'')}"></div></div>
    <div class="row"><div><label for="sCond">Condition</label><select id="sCond" class="field">${Object.entries(CONDS).filter(([k]) => k !== 'parts').map(([k,v]) => `<option value="${k}" ${it.cond===k?'selected':''}>${esc(v)}</option>`).join('')}</select></div>
      <div><label for="sPrice">Price ($)</label><input id="sPrice" class="field" inputmode="decimal" required value="${it.price != null ? esc(Number(it.price).toFixed(2)) : ''}"></div></div>
    <div id="missBox" class="hide"><label for="sMiss">What's missing or broken</label><textarea id="sMiss" class="field" maxlength="500" placeholder="Like 3 track pieces missing, whistle doesn't work">${esc(it.missing||'')}</textarea></div>
    <label class="chk" id="compBox"><input type="checkbox" id="sComp" ${it.complete?'checked':''}><span>It has all its parts and pieces</span></label>
    <label for="sDetails">Details (optional)</label><textarea id="sDetails" class="field" maxlength="2000" placeholder="Anything a buyer should know: small stain, batteries not included…">${esc(it.details||'')}</textarea>
    <h3>Cleaning</h3>
    <div class="row"><div><label for="sClean">How was it cleaned?</label><select id="sClean" class="field"><option value="">Not cleaned yet</option>${Object.entries(CLEAN).map(([k,v]) => `<option value="${k}" ${it.clean_method===k?'selected':''}>${esc(v)}</option>`).join('')}</select></div>
      <div><label for="sCleanOn">When</label><input id="sCleanOn" class="field" type="date" max="${today()}" value="${esc(it.cleaned_on||'')}"></div></div>
    <div id="recallBox"><label class="chk"><input type="checkbox" id="sRecall" ${it.recall_checked?'checked':''}><span>I checked it is not recalled. <a id="recallLink" target="_blank" rel="noopener" href="https://www.cpsc.gov/Recalls">Check CPSC recalls</a></span></label></div>
    <h3>Getting it to the buyer</h3>
    <label class="chk"><input type="checkbox" id="sPick" ${it.pickup?'checked':''}><span>Local pickup (meet somewhere public)</span></label>
    <div class="row"><label for="sTown" style="flex:2 1 200px">Pickup town<input id="sTown" class="field" maxlength="60" value="${esc(it.town||'')}"></label></div>
    <label class="chk"><input type="checkbox" id="sShip" ${it.ships?'checked':''}><span>I'll ship it</span></label>
    <div id="shipBox"><label for="sShipPrice">Shipping price ($)</label><input id="sShipPrice" class="field" inputmode="decimal" value="${it.ship_price != null ? esc(Number(it.ship_price).toFixed(2)) : ''}" style="max-width:12em"></div>
    <h3>Photos (up to 8)</h3>
    <div class="pics" id="pics"></div>
    <label class="btn ghost" for="sPhotos" style="display:inline-flex;margin:0">Add photos</label>
    <input id="sPhotos" type="file" accept="image/*" multiple class="hide">
    <div class="msg" id="sMsg" role="status"></div>
    <p class="row"><button type="submit" id="sSave">${id ? 'Save changes' : 'List it'}</button>${id ? `<a class="btn ghost" href="#/item/${esc(id)}">Cancel</a>` : ''}</p>
  </form>`;
  let kind = it.kind;
  const sync = () => {
    document.querySelectorAll('#kinds button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === kind)));
    $('partsNote').classList.toggle('hide', kind !== 'parts');
    $('babyNote').classList.toggle('hide', kind !== 'baby');
    $('missBox').classList.toggle('hide', kind !== 'parts');
    $('compBox').classList.toggle('hide', kind === 'parts' || kind === 'clothing');
    $('sCond').disabled = kind === 'parts';
    $('sizeBox').classList.toggle('hide', !['clothing','baby','other'].includes(kind));
    $('recallBox').classList.toggle('hide', !['toy','baby','parts','home'].includes(kind));
    $('shipBox').classList.toggle('hide', !$('sShip').checked);
    $('recallLink').href = 'https://www.cpsc.gov/Recalls?search_combined_fields=' + encodeURIComponent([$('sBrand').value, $('sTitle').value].filter(Boolean).join(' '));
  };
  document.querySelectorAll('#kinds button').forEach(b => b.onclick = () => { kind = b.dataset.k; sync(); });
  ['sShip','sBrand','sTitle'].forEach(i => $(i).addEventListener('input', sync));
  $('sShip').onchange = sync;
  $('sClean').onchange = () => { if($('sClean').value && !$('sCleanOn').value) $('sCleanOn').value = today(); if(!$('sClean').value) $('sCleanOn').value = ''; };
  sync();
  if($('sScan')) $('sScan').onclick = async () => {
    $('scanMsg').className = 'msg';
    const r = await scanCode("Point at the item's barcode (on books it's on the back)");
    if(!r) return; if(r.error) return scanTrouble(r, 'scanMsg');
    if(openQrLink(r.text)) return;
    const code = cleanCode(r.text);
    if(!code) return say('scanMsg', "That isn't a product barcode. Try the barcode with numbers under it.");
    $('sCode').value = code; say('scanMsg', 'Got ' + code + '. Looking it up…', true);
    const info = await lookupCode(code);
    if(info.kind === 'book'){ kind = 'book'; sync(); }
    if(info.title && !$('sTitle').value.trim()) $('sTitle').value = info.title.slice(0, 120);
    if(info.brand && !$('sBrand').value.trim()) $('sBrand').value = info.brand.slice(0, 60);
    sync();
    if(info.food) say('scanMsg', "That barcode is a food product. Food can't be sold on Clean Hand-Downs.");
    else say('scanMsg', info.title ? 'Found it. Check the name, then add photos and a price.' : "Saved the barcode, but couldn't find a name for it. Type the name below.", true);
  };
  const drawPics = async () => {
    const urls = await photoUrls(photos);
    $('pics').innerHTML = photos.map((p,i) => `<div class="p"><img src="${esc(urls[i])}" alt="Photo ${i+1}"><button type="button" data-i="${i}" aria-label="Remove photo ${i+1}">×</button></div>`).join('');
    $('pics').querySelectorAll('button').forEach(b => b.onclick = () => { photos.splice(+b.dataset.i, 1); drawPics(); });
  };
  drawPics();
  $('sPhotos').onchange = async ev => {
    const files = [...ev.target.files].slice(0, 8 - photos.length); ev.target.value = '';
    for(const f of files){
      say('sMsg', 'Adding photo…', true);
      try {
        const blob = await shrink(f);
        const path = me.id + '/' + crypto.randomUUID() + '.jpg';
        const {error} = await sb.storage.from('photos').upload(path, blob, {contentType: 'image/jpeg', upsert: false});
        if(error) throw error;
        photos.push(path);
      } catch(e){ return say('sMsg', nice(e)); }
    }
    $('sMsg').className = 'msg'; drawPics();
  };
  $('sf').onsubmit = async ev => {
    ev.preventDefault();
    const price = parseFloat($('sPrice').value.replace(/[$,\s]/g,''));
    const shipPrice = $('sShip').checked && $('sShipPrice').value.trim() ? parseFloat($('sShipPrice').value.replace(/[$,\s]/g,'')) : null;
    if($('sTitle').value.trim().length < 2) return say('sMsg', 'Give it a name.');
    if(!(price >= 0)) return say('sMsg', 'Type a price, like 12 or 4.50.');
    if(shipPrice != null && !(shipPrice >= 0)) return say('sMsg', 'Type a shipping price, like 6.50, or leave it blank.');
    if(kind === 'baby' && !$('sComp').checked) return say('sMsg', 'Baby gear has to be complete with every part. Broken or incomplete baby gear may not be sold.');
    if(!!$('sClean').value !== !!$('sCleanOn').value) return say('sMsg', 'Pick how it was cleaned and the date, or leave both blank.');
    const row = {kind, title: $('sTitle').value.trim(), brand: $('sBrand').value.trim(), size: $('sSize').value.trim(),
      barcode: $('sCode').value.replace(/[^0-9X]/gi,'').toUpperCase().slice(0,14), cond: kind === 'parts' ? 'parts' : $('sCond').value,
      price: Math.round(price*100)/100, details: $('sDetails').value.trim(), missing: kind === 'parts' ? $('sMiss').value.trim() : '',
      complete: kind === 'parts' ? false : $('sComp').checked, clean_method: $('sClean').value, cleaned_on: $('sCleanOn').value || null,
      recall_checked: $('sRecall').checked, pickup: $('sPick').checked, ships: $('sShip').checked, ship_price: shipPrice,
      town: $('sTown').value.trim(), photos};
    if(row.cond === 'parts' && kind !== 'parts') row.cond = 'acceptable';
    $('sSave').disabled = true;
    const res = id ? await sb.from('listings').update(row).eq('id', id).select('id').single()
                   : await sb.from('listings').insert(row).select('id').single();
    $('sSave').disabled = false;
    if(res.error) return say('sMsg', nice(res.error));
    location.hash = '#/item/' + res.data.id;
  };
});

// ---------- messages ----------
async function threads(){
  const {data, error} = await sb.from('messages').select('id,listing_id,from_id,to_id,body,read_at,created_at, listing:listings(title,status,seller_id), from:profiles!messages_from_id_fkey(name), to:profiles!messages_to_id_fkey(name)')
    .order('created_at', {ascending:false}).limit(500);
  if(error) throw error;
  const map = new Map();
  for(const m of data){
    const other = m.from_id === me.id ? m.to_id : m.from_id;
    const key = m.listing_id + '/' + other;
    if(!map.has(key)) map.set(key, {key, listing_id: m.listing_id, other, otherName: m.from_id === me.id ? m.to?.name : m.from?.name, title: m.listing?.title || '(item no longer listed)', last: m, unread: 0});
    if(m.to_id === me.id && !m.read_at) map.get(key).unread++;
  }
  return [...map.values()];
}
route(/^\/inbox$/, async () => {
  const ts = await threads();
  V().innerHTML = `<h2>Messages</h2>${ts.length ? `<ul class="list">${ts.map(t => `<li><div class="grow"><a href="#/inbox/${esc(t.key)}"><b>${esc(t.title)}</b></a>
    <div class="sub">with ${esc(t.otherName || 'someone')} · ${esc(when(t.last.created_at))}${t.unread ? ` · <b style="color:var(--red)">${t.unread} new</b>` : ''}</div>
    <div class="sub">${esc(t.last.body.slice(0,90))}</div></div></li>`).join('')}</ul>` : '<p class="muted">No messages yet. Ask a seller about an item, or wait for buyers to ask about yours.</p>'}`;
});
route(/^\/inbox\/([0-9a-f-]{36})\/([0-9a-f-]{36})$/, async (lid, other) => {
  const {data, error} = await sb.from('messages').select('*').eq('listing_id', lid)
    .or(`and(from_id.eq.${me.id},to_id.eq.${other}),and(from_id.eq.${other},to_id.eq.${me.id})`).order('created_at');
  if(error) throw error;
  const {data: l} = await sb.from('listings').select('id,title,status,seller_id').eq('id', lid).maybeSingle();
  const {data: p} = await sb.from('profiles').select('name').eq('id', other).maybeSingle();
  V().innerHTML = `<p><a href="#/inbox">← All messages</a></p>
    <h2>${l ? `<a href="#/item/${esc(lid)}">${esc(l.title)}</a>` : 'Item no longer listed'}</h2><p class="sub">with ${esc(p?.name || 'someone')}</p>
    <div class="thread">${data.map(m => `<div class="bubble ${m.from_id === me.id ? 'me' : ''}">${esc(m.body)}<span class="when">${esc(when(m.created_at))}</span></div>`).join('')}</div>
    ${l && l.status !== 'sold' && l.status !== 'removed' ? `<label for="reply">Reply</label><textarea id="reply" class="field" maxlength="1000"></textarea>
    <p><button id="rsend">Send</button></p>
    <p class="sub">Meet somewhere public for pickup. Many police stations have a safe exchange spot. Never send card or bank numbers in messages.</p>` : '<p class="muted">This conversation is closed because the item is no longer for sale.</p>'}
    <div class="msg" id="rMsg" role="status"></div>`;
  const unread = data.filter(m => m.to_id === me.id && !m.read_at).map(m => m.id);
  if(unread.length){ await sb.from('messages').update({read_at: new Date().toISOString()}).in('id', unread); countUnread(); }
  if($('rsend')) $('rsend').onclick = async () => {
    const body = $('reply').value.trim(); if(!body) return;
    const {error} = await sb.from('messages').insert({listing_id: lid, from_id: me.id, to_id: other, body});
    if(error) return say('rMsg', nice(error)); go();
  };
});
async function countUnread(){
  const {count} = await sb.from('messages').select('id', {count:'exact', head:true}).eq('to_id', me.id).is('read_at', null);
  $('unread').textContent = count || ''; $('unread').classList.toggle('hide', !count);
}

// ---------- my stuff: listings, purchases to rate ----------
route(/^\/mine$/, async () => {
  const [{data: sell}, {data: bought}, {data: mine}] = await Promise.all([
    sb.from('listings').select('id,title,price,status,kind,created_at').eq('seller_id', me.id).order('created_at', {ascending:false}),
    sb.from('listings').select('id,title,price,seller_id,sold_at, seller:profiles!listings_seller_id_fkey(name)').eq('buyer_id', me.id).order('sold_at', {ascending:false}),
    sb.from('reviews').select('listing_id').eq('buyer_id', me.id)]);
  const rated = new Set((mine||[]).map(r => r.listing_id));
  const toRate = (bought||[]).filter(b => !rated.has(b.id));
  await scores([me.id]);
  const s = scoreCache[me.id];
  V().innerHTML = `<h2>My stuff</h2>
    <div class="box"><b>Your seller record:</b> ${s ? `${s.sales} sold · ${s.ratings ? `★ ${f1(s.clean_avg)} clean, ${f1(s.honest_avg)} honest from ${s.ratings} rating${s.ratings>1?'s':''}` : 'no ratings yet'}${s.clean_honest_badge ? ' <span class="badge">Clean &amp; Honest</span>' : `<br><span class="sub">Earn the Clean &amp; Honest badge with 3 or more ratings averaging 4.5 stars or better for both.</span>`}` : ''}</div>
    ${toRate.length ? `<h3>Rate what you bought</h3>${toRate.map(b => `<div class="box rate" data-id="${esc(b.id)}"><b>${esc(b.title)}</b> from ${esc(b.seller?.name)}
      <p style="margin:8px 0 2px">Did it arrive clean?</p><div class="stars" data-f="clean">${[1,2,3,4,5].map(n => `<button type="button" data-n="${n}" aria-pressed="false" aria-label="${n} star${n>1?'s':''}">★</button>`).join('')}</div>
      <p style="margin:8px 0 2px">Was it as described?</p><div class="stars" data-f="honest">${[1,2,3,4,5].map(n => `<button type="button" data-n="${n}" aria-pressed="false" aria-label="${n} star${n>1?'s':''}">★</button>`).join('')}</div>
      <label>Comment (optional)<textarea class="field cmt" maxlength="500"></textarea></label>
      <p><button type="button" class="sendRate">Send rating</button></p><div class="msg" role="status"></div></div>`).join('')}` : ''}
    <h3>Things I'm selling</h3>
    ${sell?.length ? `<ul class="list">${sell.map(l => `<li><div class="grow"><a href="#/item/${esc(l.id)}"><b>${esc(l.title)}</b></a> <span class="sub">${money(l.price)} · ${esc(KINDS[l.kind])}</span></div><span class="status ${esc(l.status)}">${l.status === 'active' ? 'For sale' : l.status === 'pending' ? 'Sale pending' : l.status === 'sold' ? 'Sold' : 'Taken down'}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing yet. <a href="#/sell">Sell something</a>.</p>'}
    <h3>Things I bought</h3>
    ${bought?.length ? `<ul class="list">${bought.map(b => `<li><div class="grow"><a href="#/item/${esc(b.id)}"><b>${esc(b.title)}</b></a> <span class="sub">${money(b.price)} from ${esc(b.seller?.name)} · ${esc(day(b.sold_at))}</span></div>${rated.has(b.id) ? '<span class="sub">Rated</span>' : ''}</li>`).join('')}</ul>` : '<p class="muted">Nothing yet.</p>'}`;
  document.querySelectorAll('.rate').forEach(box => {
    const val = {};
    box.querySelectorAll('.stars').forEach(st => st.querySelectorAll('button').forEach(b => b.onclick = () => {
      val[st.dataset.f] = +b.dataset.n; st.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(+x.dataset.n <= val[st.dataset.f])));
    }));
    box.querySelector('.sendRate').onclick = async () => {
      const m = box.querySelector('.msg');
      if(!val.clean || !val.honest) return say(m, 'Pick stars for both questions.');
      const b = toRate.find(x => x.id === box.dataset.id);
      const {error} = await sb.from('reviews').insert({listing_id: b.id, seller_id: b.seller_id, buyer_id: me.id, clean: val.clean, honest: val.honest, comment: box.querySelector('.cmt').value.trim()});
      if(error) return say(m, nice(error));
      delete scoreCache[b.seller_id]; go();
    };
  });
});

// ---------- a seller's record ----------
route(/^\/seller\/([0-9a-f-]{36})$/, async sid => {
  delete scoreCache[sid];
  await scores([sid]);
  const s = scoreCache[sid];
  if(!s){ V().innerHTML = '<p>Not found.</p>'; return; }
  const [{data: rv}, {data: ls}] = await Promise.all([
    sb.from('reviews').select('clean,honest,comment,created_at').eq('seller_id', sid).order('created_at', {ascending:false}).limit(50),
    sb.from('listings').select('id,title,price').eq('seller_id', sid).in('status', ['active','pending']).order('created_at', {ascending:false}).limit(40)]);
  V().innerHTML = `<h2>${esc(s.name)} ${s.clean_honest_badge ? '<span class="badge">Clean &amp; Honest</span>' : ''}</h2>
    <p class="sub">${esc(s.town)} · ${s.sales} sold${s.ratings ? ` · ★ ${f1(s.clean_avg)} clean, ${f1(s.honest_avg)} as described, from ${s.ratings} rating${s.ratings>1?'s':''}` : ' · no ratings yet'}</p>
    <h3>Ratings</h3>${rv?.length ? `<ul class="list">${rv.map(r => `<li><div class="grow">Clean ${'★'.repeat(r.clean)}${'☆'.repeat(5-r.clean)} · As described ${'★'.repeat(r.honest)}${'☆'.repeat(5-r.honest)}<div class="sub">${esc(day(r.created_at))}</div>${r.comment ? `<div>${esc(r.comment)}</div>` : ''}</div></li>`).join('')}</ul>` : '<p class="muted">No ratings yet.</p>'}
    <h3>For sale now</h3>${ls?.length ? `<ul class="list">${ls.map(l => `<li><a href="#/item/${esc(l.id)}">${esc(l.title)}</a> <span class="sub">${money(l.price)}</span></li>`).join('')}</ul>` : '<p class="muted">Nothing listed right now.</p>'}`;
});

// ---------- ideas (beta suggestions) ----------
const IDEA_ST = {new:'New', planned:'Planned', done:'Done', wont:'Not now'};
route(/^\/ideas$/, async () => {
  const {data, error} = await sb.from('suggestions').select('id,page,body,status,reply,created_at,user_id, who:profiles!suggestions_user_id_fkey(name)').order('created_at', {ascending:false}).limit(300);
  if(error) throw error;
  V().innerHTML = `<h2>Ideas from testers</h2>
    <p>Tap <b>Suggest a change</b> at the bottom of any page to send an idea. Everyone in the beta can see these, so check first whether yours is already here.</p>
    ${data.length ? `<ul class="list">${data.map(s => `<li><div class="grow"><span class="tag">${esc(IDEA_ST[s.status])}</span> ${esc(s.body)}
      <div class="sub">${esc(s.who?.name || '')} · ${esc(day(s.created_at))}${s.page ? ' · on ' + esc(s.page) : ''}</div>
      ${s.reply ? `<div class="note" style="margin:6px 0 0"><b>Reply:</b> ${esc(s.reply)}</div>` : ''}</div></li>`).join('')}</ul>` : '<p class="muted">No ideas yet. Be the first!</p>'}`;
});
$('suggestBtn').onclick = () => { $('sgBody').value = ''; $('sgMsg').className = 'msg'; $('suggestDlg').showModal(); $('sgBody').focus(); };
$('sgClose').onclick = () => $('suggestDlg').close();
$('sgSend').onclick = async () => {
  const body = $('sgBody').value.trim();
  if(body.length < 3) return say('sgMsg', 'Write a few words about your idea.');
  const page = (location.hash.replace(/^#\//,'').split('/')[0] || 'shop').slice(0,60);
  const {error} = await sb.from('suggestions').insert({user_id: me.id, page, body});
  if(error) return say('sgMsg', nice(error));
  say('sgMsg', 'Thanks! Your idea was sent.', true);
  setTimeout(() => { $('suggestDlg').close(); if(location.hash === '#/ideas') go(); }, 1200);
};

// ---------- me ----------
route(/^\/me$/, async () => {
  const p = me.profile;
  V().innerHTML = `<h2>Me</h2>
    <form id="pf" class="box">
      <label for="pName">First name (shown to other testers)</label><input id="pName" class="field" maxlength="40" value="${esc(p.name)}">
      <label for="pTown">Town</label><input id="pTown" class="field" maxlength="60" value="${esc(p.town)}">
      <label for="pPay">How you take payment (shown on your listings)</label><input id="pPay" class="field" maxlength="120" value="${esc(p.pay_note)}" placeholder="Like PayPal, Venmo or cash at pickup">
      <div class="msg" id="pMsg" role="status"></div><p><button type="submit">Save</button></p>
    </form>
    <form id="refForm" class="box"><h3 style="margin-top:0">Recommend a tester</h3>
      <p class="sub" style="margin-top:0">Know someone who'd buy or sell kids' things? Recommend them and Craig can send them an invite.</p>
      <label for="rName">Their name</label><input id="rName" class="field" maxlength="60" required>
      <label for="rContact">Their email (or phone)</label><input id="rContact" class="field" maxlength="120" placeholder="So the invite can reach them">
      <label for="rWhy">Why they'd be good (optional)</label><input id="rWhy" class="field" maxlength="500" placeholder="Like: has a lot of baby gear to sell">
      <div class="msg" id="rMsg" role="status"></div><p><button type="submit">Send recommendation</button></p>
      <div id="myRefs"></div></form>
    <div class="box" id="installBox"><h3 style="margin-top:0">Put the app on your phone</h3>
      <p style="margin-top:0">Installing puts a Clean Hand-Downs icon on your home screen and makes the barcode scanner work full screen.</p>
      <p><button type="button" id="installBtn" class="hide">Install the app</button> <a class="btn ghost" href="install.html" target="_blank">Step-by-step instructions</a></p></div>
    <form id="pwf" class="box"><h3 style="margin-top:0">Change password</h3>
      <label for="pPw">New password (8 or more characters)</label><input id="pPw" class="field" type="password" autocomplete="new-password" minlength="8">
      <div class="msg" id="pwMsg" role="status"></div><p><button type="submit" class="ghost">Change password</button></p></form>
    <p class="sub">Signed in as ${esc(me.email)}</p>
    <p><button class="ghost" id="out">Sign out</button> <a href="terms.html" target="_blank">Beta rules</a></p>`;
  $('pf').onsubmit = async ev => {
    ev.preventDefault();
    const row = {name: $('pName').value.trim() || p.name, town: $('pTown').value.trim(), pay_note: $('pPay').value.trim()};
    const {error} = await sb.from('profiles').update(row).eq('id', me.id);
    if(error) return say('pMsg', nice(error));
    Object.assign(me.profile, row); delete scoreCache[me.id]; say('pMsg', 'Saved.', true);
  };
  $('pwf').onsubmit = async ev => {
    ev.preventDefault();
    if($('pPw').value.length < 8) return say('pwMsg', 'Use 8 or more characters.');
    const {error} = await sb.auth.updateUser({password: $('pPw').value});
    $('pPw').value = '';
    say('pwMsg', error ? nice(error) : 'Password changed.', !error);
  };
  const drawRefs = async () => {
    const {data} = await sb.from('referrals').select('name,status,created_at').eq('by_id', me.id).order('created_at', {ascending:false});
    $('myRefs').innerHTML = data && data.length ? `<h3>Your recommendations</h3><ul class="list">${data.map(r => `<li><div class="grow">${esc(r.name)} <span class="sub">${esc(day(r.created_at))}</span></div><span class="sub">${r.status === 'invited' ? 'Invited' : r.status === 'declined' ? 'Not this time' : 'Waiting'}</span></li>`).join('')}</ul>` : '';
  };
  drawRefs();
  $('refForm').onsubmit = async ev => {
    ev.preventDefault();
    const name = $('rName').value.trim(); if(!name) return say('rMsg', 'Type their name.');
    const {error} = await sb.from('referrals').insert({by_id: me.id, name, contact: $('rContact').value.trim(), why: $('rWhy').value.trim()});
    if(error) return say('rMsg', nice(error));
    $('rName').value = $('rContact').value = $('rWhy').value = '';
    say('rMsg', 'Thanks! Craig will see your recommendation.', true); drawRefs();
  };
  showInstall();
  $('out').onclick = async () => { await sb.auth.signOut(); me = null; showNav(); location.hash = '#/login'; };
});

// ---------- admin ----------
const SITE_LINK = 'https://crclark62.github.io/book-sorter/market/';
function inviteMail(code, note, to, recommendedBy){
  const first = (note || '').trim().split(/\s+/)[0] || 'there';
  const subject = "You're invited: Clean Hand-Downs beta (buy & sell clean kids' stuff)";
  const body = `Hi ${first},

I'm testing a new website and app called Clean Hand-Downs, and I'd love for you to be one of a small group of beta testers.${recommendedBy ? ` ${recommendedBy} recommended you.` : ''}

It's a place to buy and sell used kids' things (books, toys, clothes, baby gear, household items, and even parts or incomplete sets) with one big difference: sellers say how and when each item was cleaned, and buyers rate every sale on whether it arrived clean and was honestly described. Sellers with great ratings earn a "Clean & Honest" badge.

How it works during the beta:
- It's invite-only, so you'll only be buying from and selling to other testers.
- You pay the seller directly (PayPal, Venmo, or cash at pickup). No money goes through the site.
- Pick up locally or have it shipped. The seller chooses which they offer.
- Tap "Suggest a change" on any page to tell me what to fix or add. Every idea gets read.

To join:
1. Go to ${SITE_LINK}
2. Under "Join with an invite code," enter your code: ${code}
3. Fill in your first name, town, email, and a password.
4. Open the confirmation email and tap the link.

To put it on your phone as an app (with a barcode scanner for listing things fast), follow the steps here: ${SITE_LINK}install.html

Your code works once, so please don't share it. If someone else wants in, tell me and I'll send them their own.

A few safety rules: only list things that are clean, complete, and not recalled; never sell broken or incomplete baby gear; meet somewhere public for pickups; and never send card or bank numbers in messages.

Thanks for helping me test it!

${me.profile.name}`;
  const addr = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to || '') ? encodeURIComponent(to.trim()) : '';
  return {subject, body, href: 'mailto:' + addr + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body)};
}
route(/^\/admin$/, async () => {
  if(!me.profile.is_admin){ location.hash = '#/'; return; }
  const [{data: inv}, {data: reps}, {data: ideas}, {data: people}, {data: refs}] = await Promise.all([
    sb.from('invites').select('*').order('created_at', {ascending:false}),
    sb.from('reports').select('*, listing:listings(id,title,status), who:profiles!reports_reporter_id_fkey(name)').eq('resolved', false).order('created_at', {ascending:false}),
    sb.from('suggestions').select('*, who:profiles!suggestions_user_id_fkey(name)').order('created_at', {ascending:false}),
    sb.from('profiles').select('id,name,town,is_admin,banned,created_at').order('created_at'),
    sb.from('referrals').select('*').order('created_at', {ascending:false})]);
  const names = Object.fromEntries((people||[]).map(p => [p.id, p.name]));
  V().innerHTML = `<h2>Admin</h2>
  <div class="box"><h3 style="margin-top:0">Invite a tester</h3>
    <div class="row"><div><label for="invNote">Who is it for?</label><input id="invNote" class="field" maxlength="60" placeholder="Like Haley"></div><div style="flex:0 0 auto"><button id="invMake">Make invite code</button></div></div>
    <div class="msg" id="invMsg" role="status"></div>
    <p class="sub">After you make a code, tap <b>Email it</b> to open your email app with the invite already written, or <b>Copy</b> to paste it into a text or Facebook message.</p>
    <ul class="list">${(inv||[]).map(i => `<li><div class="grow"><b style="letter-spacing:.08em">${esc(i.code)}</b> <span class="sub">${esc(i.note)}</span></div>
      <span class="sub">${i.used_by ? 'Used by ' + esc(names[i.used_by] || 'someone') + ' ' + esc(day(i.used_at)) : 'Not used yet'}</span>
      ${i.used_by ? '' : `<a class="btn small" style="min-height:40px;padding:6px 12px;font-size:16px" href="${esc(inviteMail(i.code, i.note).href)}">Email it</a>
        <button class="ghost small copyInv" data-c="${esc(i.code)}" data-n="${esc(i.note)}">Copy</button>
        <button class="ghost small delInv" data-c="${esc(i.code)}">Cancel</button>`}</li>`).join('')}</ul></div>
  <div class="box"><h3 style="margin-top:0">Recommended by testers (${(refs||[]).filter(r => r.status === 'new').length} waiting)</h3>
    ${refs?.length ? `<ul class="list">${refs.map(r => `<li><div class="grow"><b>${esc(r.name)}</b> <span class="sub">${esc(r.contact)}</span>
      <div class="sub">recommended by ${esc(names[r.by_id] || 'a tester')} · ${esc(day(r.created_at))}</div>${r.why ? `<div>${esc(r.why)}</div>` : ''}</div>
      ${r.status === 'new' ? `<button class="small refInvite" data-r="${r.id}">Invite them</button><button class="ghost small refNo" data-r="${r.id}">Not now</button>`
        : r.status === 'invited' ? `<span class="sub">Invited${r.invite_code ? ' · code ' + esc(r.invite_code) : ''}</span>${r.invite_code && !(inv||[]).find(i => i.code === r.invite_code)?.used_by ? ` <a class="btn small" style="min-height:40px;padding:6px 12px;font-size:16px" href="${esc(inviteMail(r.invite_code, r.name, r.contact, names[r.by_id]).href)}">Email again</a>` : ''}`
        : '<span class="sub">Not now</span>'}</li>`).join('')}</ul>` : '<p class="muted">No recommendations yet. Testers can recommend people on their Me page.</p>'}</div>
  <div class="box"><h3 style="margin-top:0">Safety reports (${reps?.length || 0} open)</h3>
    ${reps?.length ? `<ul class="list">${reps.map(r => `<li><div class="grow"><b>${esc(REPORT[r.reason])}</b>: ${r.listing ? `<a href="#/item/${esc(r.listing.id)}">${esc(r.listing.title)}</a>` : 'item gone'}
      <div class="sub">from ${esc(r.who?.name)} · ${esc(day(r.created_at))}</div>${r.note ? `<div>${esc(r.note)}</div>` : ''}</div>
      ${r.listing && r.listing.status !== 'removed' && r.listing.status !== 'sold' ? `<button class="bad small takeDown" data-l="${esc(r.listing.id)}" data-r="${r.id}">Take item down</button>` : ''}
      <button class="ghost small resolve" data-r="${r.id}">Done</button></li>`).join('')}</ul>` : '<p class="muted">No open reports.</p>'}</div>
  <div class="box"><h3 style="margin-top:0">Ideas</h3>
    ${ideas?.length ? `<ul class="list">${ideas.map(s => `<li style="align-items:flex-start"><div class="grow">${esc(s.body)}<div class="sub">${esc(s.who?.name)} · ${esc(day(s.created_at))}${s.page ? ' · on ' + esc(s.page) : ''}</div>
      <div class="row" style="margin-top:6px"><select class="field idSt" data-i="${s.id}" style="flex:0 1 160px">${Object.entries(IDEA_ST).map(([k,v]) => `<option value="${k}" ${s.status===k?'selected':''}>${v}</option>`).join('')}</select>
      <input class="field idRe" data-i="${s.id}" maxlength="1000" placeholder="Reply (optional)" value="${esc(s.reply)}"><button class="small idSave" data-i="${s.id}" style="flex:0 0 auto">Save</button></div></div></li>`).join('')}</ul>` : '<p class="muted">No ideas yet.</p>'}</div>
  <div class="box"><h3 style="margin-top:0">Testers (${people?.length || 0})</h3>
    <ul class="list">${(people||[]).map(p => `<li><div class="grow"><a href="#/seller/${esc(p.id)}">${esc(p.name)}</a> <span class="sub">${esc(p.town)} · joined ${esc(day(p.created_at))}${p.is_admin ? ' · admin' : ''}</span></div>
      ${p.id === me.id ? '' : `<button class="${p.banned ? 'ghost' : 'bad'} small ban" data-u="${esc(p.id)}" data-b="${p.banned ? 0 : 1}">${p.banned ? 'Let back in' : 'Remove from beta'}</button>`}</li>`).join('')}</ul></div>`;
  $('invMake').onclick = async () => {
    const {data, error} = await sb.from('invites').insert({note: $('invNote').value.trim(), made_by: me.id}).select('code').single();
    if(error) return say('invMsg', nice(error));
    sessionStorage.setItem('chd-new-invite', data.code); go();
  };
  const fresh = sessionStorage.getItem('chd-new-invite');
  if(fresh){
    sessionStorage.removeItem('chd-new-invite');
    const i = (inv||[]).find(x => x.code === fresh);
    say('invMsg', `New code ${fresh}${i && i.note ? ' for ' + i.note : ''} is ready. Tap Email it below to send it.`, true);
  }
  document.querySelectorAll('.copyInv').forEach(b => b.onclick = async () => {
    const m = inviteMail(b.dataset.c, b.dataset.n);
    try { await navigator.clipboard.writeText(m.body); b.textContent = 'Copied'; }
    catch(e){ prompt('Copy this invite:', m.body); }
    setTimeout(() => b.textContent = 'Copy', 1500);
  });
  document.querySelectorAll('.refInvite').forEach(b => b.onclick = async () => {
    const r = refs.find(x => String(x.id) === b.dataset.r);
    const {data, error} = await sb.from('invites').insert({note: r.name, made_by: me.id}).select('code').single();
    if(error) return say('invMsg', nice(error));
    await sb.from('referrals').update({status: 'invited', invite_code: data.code}).eq('id', r.id);
    location.href = inviteMail(data.code, r.name, r.contact, names[r.by_id]).href;
    setTimeout(go, 800);
  });
  document.querySelectorAll('.refNo').forEach(b => b.onclick = async () => { await sb.from('referrals').update({status: 'declined'}).eq('id', b.dataset.r); go(); });
  document.querySelectorAll('.delInv').forEach(b => b.onclick = async () => { await sb.from('invites').delete().eq('code', b.dataset.c).is('used_by', null); go(); });
  document.querySelectorAll('.resolve').forEach(b => b.onclick = async () => { await sb.from('reports').update({resolved: true}).eq('id', b.dataset.r); go(); });
  document.querySelectorAll('.takeDown').forEach(b => b.onclick = async () => {
    await sb.from('listings').update({status: 'removed'}).eq('id', b.dataset.l);
    await sb.from('reports').update({resolved: true}).eq('id', b.dataset.r); go(); });
  document.querySelectorAll('.idSave').forEach(b => b.onclick = async () => {
    const i = b.dataset.i;
    const {error} = await sb.from('suggestions').update({status: document.querySelector(`.idSt[data-i="${i}"]`).value, reply: document.querySelector(`.idRe[data-i="${i}"]`).value.trim()}).eq('id', i);
    b.textContent = error ? 'Error' : 'Saved'; setTimeout(() => b.textContent = 'Save', 1500);
  });
  document.querySelectorAll('.ban').forEach(b => b.onclick = async () => { await sb.rpc('admin_set_banned', {p_user: b.dataset.u, p_banned: b.dataset.b === '1'}); go(); });
});

// ---------- install as an app ----------
let installEvent = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvent = e; showInstall(); });
addEventListener('appinstalled', () => { installEvent = null; showInstall(); });
function showInstall(){
  const b = $('installBtn'); if(!b) return;
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if($('installBox')) $('installBox').classList.toggle('hide', !!installed);
  b.classList.toggle('hide', !installEvent);
  b.onclick = async () => { if(!installEvent) return; installEvent.prompt(); await installEvent.userChoice.catch(() => {}); installEvent = null; showInstall(); };
}

// ---------- start ----------
function showNav(){
  const on = !!me;
  $('nav').classList.toggle('hide', !on); $('suggestBtn').classList.toggle('hide', !on);
  $('adminLink').classList.toggle('hide', !(on && me.profile.is_admin));
}
async function loadMe(){
  const {data: {session}} = await sb.auth.getSession();
  if(!session){ me = null; showNav(); return; }
  const {data: profile} = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  if(!profile || profile.banned){
    await sb.auth.signOut(); me = null; showNav(); shutOut = true; return;
  }
  me = {id: session.user.id, email: session.user.email, profile};
  showNav(); countUnread();
}
sb.auth.onAuthStateChange((ev) => { if(ev === 'SIGNED_OUT'){ me = null; showNav(); } if(ev === 'PASSWORD_RECOVERY'){ location.hash = '#/me'; } });
if('serviceWorker' in navigator && !LOCAL) navigator.serviceWorker.register('sw.js').catch(() => {});
(async () => { await loadMe(); go(); setInterval(() => { if(me && !document.hidden) countUnread(); }, 60000); })();
