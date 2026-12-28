'use strict';
/* Camera scanner for barcodes (UPC, EAN, ISBN) and QR codes.
   Uses the phone's built-in reader when it has one (Android Chrome), otherwise ZXing.
   scanCode() resolves to {text, kind:'barcode'|'qr'} or null if cancelled. */
(() => {
  const css = `
  #scanLayer{position:fixed;inset:0;z-index:50;background:#000;display:flex;flex-direction:column}
  #scanLayer video{flex:1;width:100%;object-fit:cover;min-height:0}
  #scanLayer .frame{position:absolute;left:8%;right:8%;top:28%;height:30%;border:4px solid #ffcf33;border-radius:18px;box-shadow:0 0 0 2000px rgb(0 0 0 / .35);pointer-events:none;transition:border-color .15s}
  #scanLayer .frame.hit{border-color:#2fd16f}
  #scanLayer .tip{position:absolute;top:14px;left:14px;right:14px;color:#fff;text-align:center;font:600 18px/1.35 system-ui,sans-serif;text-shadow:0 1px 3px #000}
  #scanLayer .bar{display:flex;gap:10px;padding:12px;background:#0d1f45;flex-wrap:wrap}
  #scanLayer .bar button{flex:1 1 120px}`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  let stream = null, timer = 0, detector = null, reader = null, done = null;
  const canvas = document.createElement('canvas');

  function beep(){
    try{ const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain();
      o.frequency.value = 1400; g.gain.value = .25; o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + .15); setTimeout(() => a.close(), 400); }catch(e){}
    try{ navigator.vibrate && navigator.vibrate(120); }catch(e){}
  }
  const kindOf = f => /qr/i.test(String(f)) ? 'qr' : 'barcode';
  function zx(){
    if(reader || !window.ZXing) return reader;
    reader = new ZXing.MultiFormatReader();
    const h = new Map(), F = ZXing.BarcodeFormat;
    h.set(ZXing.DecodeHintType.POSSIBLE_FORMATS, [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.QR_CODE, F.CODE_128]);
    h.set(ZXing.DecodeHintType.TRY_HARDER, true); reader.setHints(h);
    return reader;
  }
  function zxRead(src, w, h){
    const r = zx(); if(!r) return null;
    canvas.width = w; canvas.height = h;
    canvas.getContext('2d', {willReadFrequently: true}).drawImage(src, 0, 0, w, h);
    try{
      const res = r.decodeWithState(new ZXing.BinaryBitmap(new ZXing.HybridBinarizer(new ZXing.HTMLCanvasElementLuminanceSource(canvas))));
      return {text: res.getText(), kind: kindOf(ZXing.BarcodeFormat[res.getBarcodeFormat()])};
    }catch(e){ return null; } finally { r.reset && r.reset(); }
  }
  async function readFrom(src, w, h){
    if(detector){
      try{ const r = await detector.detect(src); if(r.length) return {text: r[0].rawValue, kind: kindOf(r[0].format)}; }catch(e){}
      return null;
    }
    const s = Math.min(1, 1280 / Math.max(w, h));
    return zxRead(src, Math.round(w * s), Math.round(h * s));
  }
  async function makeDetector(){
    if(detector || !('BarcodeDetector' in window)) return;
    try{
      const want = ['ean_13','ean_8','upc_a','upc_e','qr_code','code_128'];
      const have = await BarcodeDetector.getSupportedFormats();
      const f = want.filter(x => have.includes(x));
      if(f.includes('ean_13') && f.includes('qr_code')) detector = new BarcodeDetector({formats: f});
    }catch(e){}
  }
  function close(result){
    clearTimeout(timer); timer = 0;
    if(stream){ stream.getTracks().forEach(t => t.stop()); stream = null; }
    const l = document.getElementById('scanLayer'); if(l) l.remove();
    if(done){ const d = done; done = null; d(result || null); }
  }
  function fromPhoto(){
    return new Promise(res => {
      const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';
      inp.onchange = async () => {
        const f = inp.files[0]; if(!f) return res(null);
        const img = new Image(), u = URL.createObjectURL(f);
        img.onload = async () => { const r = await readFrom(img, img.naturalWidth, img.naturalHeight); URL.revokeObjectURL(u); res(r || {error: 'nothing'}); };
        img.onerror = () => { URL.revokeObjectURL(u); res({error: 'nothing'}); };
        img.src = u;
      };
      inp.click();
    });
  }
  window.scanCode = async function(tip){
    await makeDetector();
    const live = window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia;
    if(!live) return fromPhoto();
    return new Promise(async res => {
      done = res;
      const l = document.createElement('div'); l.id = 'scanLayer';
      l.innerHTML = `<video playsinline muted></video><div class="frame"></div><div class="tip">${tip || 'Point the camera at a barcode or QR code'}</div>
        <div class="bar"><button type="button" class="ghost" data-a="photo">Take a photo instead</button><button type="button" class="ghost hide" data-a="torch">Light</button><button type="button" class="bad" data-a="cancel">Cancel</button></div>`;
      document.body.appendChild(l);
      l.querySelector('[data-a=cancel]').onclick = () => close(null);
      l.querySelector('[data-a=photo]').onclick = async () => { const d = done; done = null; close(); d(await fromPhoto()); };
      try{
        stream = await navigator.mediaDevices.getUserMedia({audio: false, video: {facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1080}}});
      }catch(err){
        close({error: err && err.name === 'NotAllowedError' ? 'blocked' : 'nocamera'}); return;
      }
      const v = l.querySelector('video'); v.srcObject = stream; try{ await v.play(); }catch(e){}
      const track = stream.getVideoTracks()[0];
      try{
        const caps = track.getCapabilities ? track.getCapabilities() : {};
        if(caps.focusMode && caps.focusMode.includes('continuous')) track.applyConstraints({advanced: [{focusMode: 'continuous'}]});
        if(caps.torch){ const t = l.querySelector('[data-a=torch]'); t.classList.remove('hide'); let on = false; t.onclick = () => { on = !on; track.applyConstraints({advanced: [{torch: on}]}).catch(() => {}); }; }
      }catch(e){}
      let busy = false;
      const loop = async () => {
        if(!stream) return;
        if(!busy && v.videoWidth){
          busy = true; const hit = await readFrom(v, v.videoWidth, v.videoHeight); busy = false;
          if(hit && stream){ l.querySelector('.frame').classList.add('hit'); beep(); setTimeout(() => close(hit), 250); return; }
        }
        timer = setTimeout(loop, 150);
      };
      loop();
    });
  };

  // QR code picture for a link (uses qrcode-generator, MIT)
  window.qrSvg = function(text, px){
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    const n = q.getModuleCount(), m = 4, s = n + m * 2;
    let d = '';
    for(let r = 0; r < n; r++) for(let c = 0; c < n; c++) if(q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${px || 200}" height="${px || 200}" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
  };
})();
