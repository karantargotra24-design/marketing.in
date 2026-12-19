(() => {
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const SMALL = matchMedia('(max-width: 760px)');
  const SAVE = !!(navigator.connection && navigator.connection.saveData);
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const SM = window.SM || {};
  let paused = false;

  /* analytics: pushes to dataLayer; real tags load only when IDs are set */
  const track = (event, params = {}) => {
    (window.dataLayer = window.dataLayer || []).push({ event, ...params });
    if (window.fbq && event === 'generate_lead') window.fbq('track', 'Lead', params);
  };
  if (SM.ga4Id) {
    const s = document.createElement('script'); s.async = true;
    s.src = 'https://www.googletagmanager.com/gtag/js?id=' + encodeURIComponent(SM.ga4Id);
    document.head.appendChild(s);
    window.gtag = function () { dataLayer.push(arguments); }; gtag('js', new Date()); gtag('config', SM.ga4Id);
  }
  if (SM.metaPixelId) {
    !function(f,b,e,v,n,t,s){if(f.fbq)return;n=f.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments)};if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';n.queue=[];t=b.createElement(e);t.async=!0;t.src=v;s=b.getElementsByTagName(e)[0];s.parentNode.insertBefore(t,s)}(window,document,'script','https://connect.facebook.net/en_US/fbevents.js');
    fbq('init', SM.metaPixelId); fbq('track', 'PageView');
  }
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-ev]'); if (a) track(a.dataset.ev, { label: a.textContent.trim().slice(0, 60), plan: a.dataset.plan || undefined });
  });
  $('#yr').textContent = new Date().getFullYear();

  /* opening (ROAS Slam): decided in <head> before paint, first visit per session. Any tap, key or scroll skips it */
  const DOC = document.documentElement;
  const OPMS = 1600; /* hero wall + header logo start as the red wipe clears */
  const OP = DOC.classList.contains('op'), OPD = OP ? OPMS : 0;
  const opTpl = $('#op') ? $('#op').cloneNode(true) : null;
  const heroRestart = () => $$('.hero h1.split .ln>span, .hero-k, .hero-p, .hero .acts, .hero-stats>div, .hw-tag').forEach(el => { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; });
  function opRun(op) {
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    const tEnd = (parseFloat(getComputedStyle(DOC).getPropertyValue('--opt')) || 3) * 1000 + 700;
    const end = () => { if (op.isConnected) op.remove(); evs.forEach(e => removeEventListener(e, skip, true)); };
    const skip = e => {
      if (e && e.target && e.target.closest && e.target.closest('.stsw')) return;
      evs.forEach(ev => removeEventListener(ev, skip, true)); op.classList.add('skip');
      DOC.classList.remove('op'); heroRestart(); /* hero entrance starts now instead of waiting for the opening */
    };
    op.addEventListener('animationend', e => { if (e.target === op) end(); });
    evs.forEach(e => addEventListener(e, skip, { capture: true, passive: true }));
    setTimeout(end, tEnd);
  }
  if (OP && $('#op')) opRun($('#op'));
  /* preview builds only (never on scapemedia.in): replay the opening, since it normally shows once per session */
  if (!/(^|\.)scapemedia\.in$/.test(location.hostname) && opTpl && !RM) {
    const rb = document.createElement('button'); rb.type = 'button'; rb.className = 'stsw'; rb.textContent = '▶ Replay intro';
    document.body.appendChild(rb);
    rb.addEventListener('click', () => {
      const old = $('#op'); if (old) old.remove();
      scrollTo(0, 0);
      const op = opTpl.cloneNode(true); document.body.prepend(op); DOC.classList.add('op');
      if (window.smOpDraw) window.smOpDraw(op);
      heroRestart();
      const hp = $('#heroPhones'); hp.classList.remove('go'); void hp.offsetWidth; setTimeout(() => hp.classList.add('go'), 60 + OPMS);
      opRun(op);
    });
  }
  const hl = $('.hl'); if (hl && !RM) setTimeout(() => requestAnimationFrame(() => hl.classList.add('go')), OPD); else if (hl) hl.classList.add('done');
  /* scroll progress */
  const sp = $('#sprog'); if (sp) { const up = () => { const h = document.documentElement; sp.style.transform = `scaleX(${h.scrollTop / Math.max(1, h.scrollHeight - innerHeight)})`; }; addEventListener('scroll', up, { passive: true }); up(); }

  /* header + menu */
  const hdr = $('#hdr'), fab = $('.wa-fab'), contact = $('#contact');
  const onScroll = () => { hdr.classList.toggle('sc', scrollY > 8); };
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  const burger = $('#burger'), mnav = $('#mnav');
  const setMenu = open => { burger.setAttribute('aria-expanded', open); burger.setAttribute('aria-label', open ? 'Close menu' : 'Open menu'); mnav.hidden = !open; document.body.style.overflow = open ? 'hidden' : ''; };
  burger.addEventListener('click', () => setMenu(burger.getAttribute('aria-expanded') !== 'true'));
  mnav.addEventListener('click', e => { if (e.target.closest('a')) setMenu(false); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && !mnav.hidden) setMenu(false); });
  new IntersectionObserver(([en]) => fab.classList.toggle('hide', en.isIntersecting), { threshold: .2 }).observe(contact);
  const navLinks = $$('.nav a');
  /* nav: red liquid pill stretches from link to link */
  const nav = $('.nav'); let navHover = false, navGo = () => {};
  if (nav) {
    const blob = document.createElement('span'); blob.className = 'nav-blob'; blob.setAttribute('aria-hidden', 'true'); nav.prepend(blob);
    let lastL = null;
    navGo = a => {
      navLinks.forEach(l => l.classList.toggle('bl', l === a));
      if (!a || !a.offsetWidth) { blob.classList.remove('on'); return; }
      const l = a.offsetLeft, r = nav.clientWidth - l - a.offsetWidth, fwd = lastL !== null && l > lastL;
      if (!blob.classList.contains('on') || lastL === null) { blob.style.transition = 'none'; blob.style.setProperty('--l', l + 'px'); blob.style.setProperty('--r', r + 'px'); void blob.offsetWidth; blob.style.transition = ''; }
      blob.style.setProperty('--dl', fwd ? '.12s' : '0s'); blob.style.setProperty('--dr', fwd ? '0s' : '.12s');
      blob.style.setProperty('--l', l + 'px'); blob.style.setProperty('--r', r + 'px'); blob.classList.add('on'); lastL = l;
    };
    nav.addEventListener('pointerover', e => { const a = e.target.closest('a'); if (a) { navHover = true; navGo(a); } });
    nav.addEventListener('pointerleave', () => { navHover = false; navGo($('.nav a.on')); });
    addEventListener('resize', () => navGo($('.nav a.bl')));
  }
  const secObs = new IntersectionObserver(ens => ens.forEach(en => { if (en.isIntersecting) { navLinks.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id)); if (!navHover) navGo($('.nav a.on')); } }), { rootMargin: '-45% 0px -50% 0px' });
  ['work', 'services', 'system', 'plans', 'about', 'contact'].forEach(id => $('#' + id) && secObs.observe($('#' + id)));

  /* creative wall: duplicate each column so it can loop upward without a gap */
  $$('.cw-col').forEach(c => [...c.children].forEach(f => { const k = f.cloneNode(true); k.setAttribute('aria-hidden', 'true'); c.appendChild(k); }));

  /* video: lazy sources, play only while visible */
  const tryPlay = v => { if (paused || RM) return; const p = v.play(); if (p) p.catch(() => {}); };
  const loadVid = v => {
    if (v.dataset.loaded) return;
    if (v.dataset.src) v.innerHTML = `<source src="assets/media/${v.dataset.src}.webm" type="video/webm"><source src="assets/media/${v.dataset.src}.mp4" type="video/mp4">`;
    else if (v.dataset.hsrc || v.dataset.csrc) v.src = `assets/media/${v.dataset.hsrc || v.dataset.csrc}.mp4`;
    else return;
    v.dataset.loaded = 1; v.load();
  };
  const vids = $$('video[data-src], video[data-csrc]');
  const vObs = new IntersectionObserver(ens => ens.forEach(en => {
    const v = en.target;
    if (en.isIntersecting) { loadVid(v); if (v.closest('.stack .sv')) { svFront(); return; } if (!v.classList.contains('sm') || v.classList.contains('on')) tryPlay(v); }
    else v.pause();
  }), { rootMargin: SMALL.matches ? '0px 100px' : '200px 400px', threshold: SMALL.matches ? .5 : .1 });
  /* services stack: only the card in front plays; cards covered by the next one pause (big scroll-speed win) */
  const svCards = $$('.stack .sv'); let svTick = 0;
  function svFront() {
    svTick = 0; if (!svCards.length) return;
    const vh = innerHeight; let front = null;
    svCards.forEach(c => { const r = c.getBoundingClientRect(); if (r.top < vh * .75 && r.bottom > 0) front = c; });
    svCards.forEach(c => c.querySelectorAll('video').forEach(v => { if (c === front && v.dataset.loaded) tryPlay(v); else v.pause(); }));
  }
  addEventListener('scroll', () => { if (!svTick) svTick = requestAnimationFrame(svFront); }, { passive: true });
  if (!SAVE) vids.forEach(v => vObs.observe(v));
  /* posters below the fold load only when near view, so first paint and scripts are not held up */
  const pObs = new IntersectionObserver(ens => ens.forEach(en => { if (en.isIntersecting) { const v = en.target; v.poster = v.dataset.poster; pObs.unobserve(v); } }), { rootMargin: '900px 3000px' });
  $$('video[data-poster]').forEach(v => pObs.observe(v));
  addEventListener('load', () => setTimeout(() => $$('video[data-poster]').forEach(v => { if (!v.getAttribute('poster')) v.poster = v.dataset.poster; }), 400));
  /* hero phones: entrance after intro */
  setTimeout(() => $('#heroPhones').classList.add('go'), 60 + OPD);
  /* hero phones: short silent loops, loaded after page load */
  const hVids = $$('.hero-phones video');
  addEventListener('load', () => { if (RM || SAVE) return; setTimeout(() => hVids.forEach(v => { v.addEventListener('canplay', () => tryPlay(v), { once: true }); loadVid(v); tryPlay(v); }), 250); });
  let heroVis = true, hpRun = false;
  new IntersectionObserver(([en]) => { heroVis = en.isIntersecting; DOC.classList.toggle('past-hero', !heroVis); hVids.forEach(v => (en.isIntersecting && v.dataset.loaded) ? tryPlay(v) : v.pause()); if (heroVis) hpStart(); }).observe($('#heroPhones'));
  /* hero phones: every reel takes a turn in the front slot. The front reel holds for HOLD seconds of
     real playback (counted from the video clock, so buffering or a paused tab never eats its turn) */
  const hpFigs = $$('#heroPhones .hp'), HOLD = 4.6; let hpK = 0, hpAcc = 0, hpT = -1, hpLast = 0;
  const hpFront = () => hpFigs.find(f => f.classList.contains('hp-2'));
  function hpRotate() {
    hpK = (hpK + 4) % 5; hpAcc = 0; hpT = -1;
    hpFigs.forEach((f, i) => { for (let s = 0; s < 5; s++) f.classList.remove('hp-' + s); f.classList.add('hp-' + ((i + hpK) % 5)); f.style.setProperty('--p', 0); });
    const v = hpFront().querySelector('video');
    if (v.dataset.loaded) { try { v.currentTime = 0; } catch (e) {} tryPlay(v); }
  }
  function hpTick(now) {
    if (!heroVis) { hpRun = false; return; }
    const dt = Math.min((now - hpLast) / 1000, .1); hpLast = now;
    if (!paused && !document.hidden) {
      const f = hpFront(), v = f.querySelector('video');
      if (v.dataset.loaded && !v.error) {
        if (!v.paused && v.readyState >= 3) { const t = v.currentTime; if (hpT >= 0) { let d = t - hpT; if (d < 0) d += v.duration || 0; if (d > 0 && d < .5) hpAcc += d; } hpT = t; } else hpT = -1;
      } else if (SAVE || v.error) hpAcc += dt; /* no video (data saver / failed): posters rotate on the clock */
      f.style.setProperty('--p', Math.min(hpAcc / HOLD, 1).toFixed(3));
      if (hpAcc >= HOLD) hpRotate();
    }
    requestAnimationFrame(hpTick);
  }
  function hpStart() { if (hpRun || RM || hpFigs.length !== 5) return; hpRun = true; hpLast = performance.now(); requestAnimationFrame(hpTick); }
  hpStart();
  /* client reels: tap for sound (one at a time) */
  /* sound starts only from a tap; once on, it follows the viewer to the next reel in view and stops when reels leave view */
  const crVids = $$('.cr video').filter(v => v.parentElement.querySelector('.snd')); let sndOn = false, sndV = null;
  const sndUI = (v, on) => { const b = v.parentElement.querySelector('.snd'); b.setAttribute('aria-pressed', on); b.setAttribute('aria-label', on ? 'Mute reel' : 'Play with sound'); b.lastChild.textContent = on ? 'Sound on' : 'Sound'; v.parentElement.classList.toggle('live', on); };
  const sndOff = () => { if (sndV) { sndV.muted = true; sndUI(sndV, false); sndV = null; } };
  const sndTo = (v, fromStart) => {
    sndOff(); crVids.forEach(o => { o.muted = true; }); loadVid(v);
    sndV = v; v.muted = false; if (fromStart) { try { v.currentTime = 0; } catch (e) {} }
    sndUI(v, true); const p = v.play();
    if (p) p.catch(() => { if (sndV === v) { v.muted = true; sndUI(v, false); sndV = null; } tryPlay(v); }); /* browser refused audible play: stay muted */
  };
  crVids.forEach(v => v.parentElement.querySelector('.snd').addEventListener('click', () => {
    if (sndV === v) { sndOff(); sndOn = false; return; }
    sndOn = true; sndTo(v, true); track('reel_sound', { label: v.closest('.cr').querySelector('h3').textContent });
  }));
  const crVis = new Set();
  const crObs = new IntersectionObserver(ens => {
    ens.forEach(en => { const v = en.target; if (en.intersectionRatio >= .6) crVis.add(v); else { crVis.delete(v); if (v === sndV) sndOff(); } });
    if (sndOn && !sndV && !paused && crVis.size) sndTo([...crVis][0], false);
  }, { threshold: [0, .6] });
  crVids.forEach(v => crObs.observe(v));
  const work = $('#work'); if (work) new IntersectionObserver(([en]) => { if (!en.isIntersecting) { sndOff(); sndOn = false; } }).observe(work);
  document.addEventListener('visibilitychange', () => { if (document.hidden) sndOff(); });

  /* global pause */
  const pa = $('#pauseAll');
  if (pa) pa.addEventListener('click', () => {
    paused = !paused; document.documentElement.classList.toggle('paused', paused);
    pa.textContent = paused ? 'Resume motion' : 'Pause motion'; pa.setAttribute('aria-pressed', paused);
    if (paused) { sndOff(); $$('video').forEach(v => v.pause()); } else hVids.forEach(v => v.dataset.loaded && tryPlay(v));
  });

  /* custom cursor (fine pointers only) */
  if (!RM && matchMedia('(hover:hover) and (pointer:fine)').matches) {
    const cur = document.createElement('div'); cur.className = 'cur'; cur.innerHTML = '<span></span>'; document.body.appendChild(cur);
    let x = innerWidth / 2, y = innerHeight / 2, cx = x, cy = y;
    addEventListener('pointermove', e => { x = e.clientX; y = e.clientY; cur.classList.add('on'); }, { passive: true });
    document.addEventListener('pointerleave', () => cur.classList.remove('on'));
    const loop = () => { cx += (x - cx) * .2; cy += (y - cy) * .2; cur.style.transform = `translate(${cx}px,${cy}px)`; requestAnimationFrame(loop); }; loop();
    document.addEventListener('pointerover', e => {
      const t = e.target;
      cur.classList.toggle('big', !!t.closest('a,button,summary'));
      const ph = t.closest('.cr-ph,.hp'); cur.classList.toggle('vid', !!ph);
      cur.querySelector('span').textContent = ph ? (t.closest('.cr-ph') ? 'Sound' : 'Watch') : '';
    });
    /* 3D tilt on cards */
    $$('.cr, .pl').forEach(el => {
      el.addEventListener('pointermove', e => { const r = el.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5; el.style.transform = `perspective(900px) rotateY(${px * 8}deg) rotateX(${-py * 8}deg) translateZ(0)`; });
      el.addEventListener('pointerleave', () => { el.style.transform = ''; });
    });
    /* hero phones follow pointer */
    const hp = $('#heroPhones');
    hp.addEventListener('pointermove', e => { const r = hp.getBoundingClientRect(); hp.style.setProperty('--mx', ((e.clientX - r.left) / r.width - .5).toFixed(3)); hp.style.setProperty('--my', ((e.clientY - r.top) / r.height - .5).toFixed(3)); });
    hp.addEventListener('pointerleave', () => { hp.style.setProperty('--mx', 0); hp.style.setProperty('--my', 0); });
  }

  /* philosophy: words flip as each row reaches the middle of the screen */
  const flipObs = new IntersectionObserver(ens => ens.forEach(en => { if (en.isIntersecting) { en.target.classList.add('on'); flipObs.unobserve(en.target); } }), { rootMargin: '0px 0px -35% 0px', threshold: .6 });
  $$('#flip li').forEach((li, i) => { if (RM) li.classList.add('on'); else { li.style.transitionDelay = ''; flipObs.observe(li); } });

  /* industries: expanding panels (hover or tap), auto-cycle on desktop */
  const ics = $$('.ic'); let icHover = false, icI = 0, icTimer;
  const setIc = k => { icI = k; ics.forEach((c, i) => c.classList.toggle('act', i === k)); };
  ics.forEach((c, i) => { c.addEventListener('pointerenter', () => { icHover = true; setIc(i); }); c.addEventListener('click', () => setIc(i)); });
  $('.ind-rail').addEventListener('pointerleave', () => { icHover = false; });
  if (!SMALL.matches && !RM) new IntersectionObserver(([en]) => { clearInterval(icTimer); if (en.isIntersecting) icTimer = setInterval(() => !icHover && !paused && setIc((icI + 1) % ics.length), 2600); }, { threshold: .3 }).observe($('.ind-rail'));

  /* process: scrolling fills the timeline and lights each step in turn */
  const pf = $('#pf'), pfSteps = $$('.pf-step'), pfDots = $$('.pf-line b'), pfNow = $('#pfNow'), NARROW = matchMedia('(max-width: 1100px)');
  let pfCur = -2, pfTick = 0;
  const pfUpdate = () => {
    pfTick = 0; if (!pf) return;
    const r = pf.getBoundingClientRect(), vh = innerHeight;
    const p = Math.min(1, Math.max(0, NARROW.matches ? (vh * .6 - r.top) / r.height : (vh * .85 - r.top) / (vh * .55)));
    pf.style.setProperty('--p', p.toFixed(3));
    let cur = -1;
    pfSteps.forEach((s, k) => { const d = p >= k / 4 + .02; s.classList.toggle('done', d); if (pfDots[k]) pfDots[k].classList.toggle('done', d); if (d) cur = k; });
    pfSteps.forEach((s, k) => { s.classList.toggle('on', k === cur); if (pfDots[k]) pfDots[k].classList.toggle('on', k === cur); });
    if (cur !== pfCur) { pfCur = cur; pfNow.textContent = '0' + Math.max(1, cur + 1); pfNow.classList.remove('tk'); void pfNow.offsetWidth; pfNow.classList.add('tk'); }
  };
  addEventListener('scroll', () => { if (!pfTick) pfTick = requestAnimationFrame(pfUpdate); }, { passive: true });
  addEventListener('resize', pfUpdate); pfUpdate();

  /* counters */
  const fmt = (v, el) => (el.dataset.pre || '') + (+el.dataset.dec ? v.toFixed(+el.dataset.dec) : Math.round(v).toLocaleString('en-IN')) + (el.dataset.suf || '');
  /* hero stats keep the suffix in its own red span */
  const put = (el, v) => { if (el.closest('.hw')) { el.textContent = fmt(v, el).slice(0, -(el.dataset.suf || '').length || undefined); const i = document.createElement('i'); i.textContent = el.dataset.suf || ''; el.appendChild(i); } else el.textContent = fmt(v, el); };
  const cObs = new IntersectionObserver(ens => ens.forEach(en => {
    if (!en.isIntersecting) return; const el = en.target; cObs.unobserve(el);
    const to = parseFloat(el.dataset.count); if (RM) { put(el, to); return; }
    const t0 = performance.now(), D = 1400;
    const step = t => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); put(el, to * e); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), { threshold: .6 });
  $$('[data-count]').forEach(el => cObs.observe(el));
  
  /* reveal */
  const rvTargets = $$('.sh, .sh-row, .fq details');
  rvTargets.forEach(el => el.classList.add('rv'));
  const rvObs = new IntersectionObserver(ens => ens.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); rvObs.unobserve(en.target); } }), { threshold: .12 });
  rvTargets.forEach(el => rvObs.observe(el));

  /* plan buttons preselect */
  $$('[data-plan]').forEach(b => b.addEventListener('click', () => { $('#planSelect').value = b.dataset.plan; }));

  /* form: validates, then opens a prefilled WhatsApp message (nothing stored on site) */
  $$('#chips button').forEach(c => c.addEventListener('click', () => c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') !== 'true')));
  const form = $('#leadForm'), err = $('#fErr'), waSend = $('#waSend');
  form.addEventListener('submit', e => {
    e.preventDefault(); err.textContent = '';
    const f = new FormData(form);
    if (f.get('website')) return;
    const name = (f.get('name') || '').trim(), biz = (f.get('biz') || '').trim();
    const phone = (f.get('phone') || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
    const bad = [];
    form.querySelectorAll('input').forEach(i => i.removeAttribute('aria-invalid'));
    if (name.length < 2) bad.push(['name', 'Please add your name.']);
    if (biz.length < 2) bad.push(['biz', 'Please add your business name.']);
    if (!/^[6-9]\d{9}$/.test(phone)) bad.push(['phone', 'Enter a valid 10-digit Indian mobile number.']);
    if (!f.get('consent')) bad.push(['consent', 'Please agree to be contacted.']);
    if (bad.length) { bad.forEach(([n]) => form.elements[n].setAttribute('aria-invalid', 'true')); err.textContent = bad[0][1]; form.elements[bad[0][0]].focus(); return; }
    const svcs = $$('#chips button[aria-pressed=true]').map(b => b.textContent);
    const plan = f.get('plan') || 'Decide after audit';
    const msg = `Hi Karan, I'd like a free growth audit.\nName: ${name}\nBusiness: ${biz}\nWhatsApp: +91 ${phone}\nInterested in: ${svcs.join(', ') || 'Not sure yet'}\nPlan: ${plan}`;
    const url = `https://wa.me/${SM.wa || '919682514271'}?text=${encodeURIComponent(msg)}`;
    track('generate_lead', { method: 'whatsapp_form', plan, services: svcs.join('|') });
    /* keep a copy of the enquiry (Netlify Forms) so a lead is not lost if WhatsApp is closed before sending */
    try {
      const body = new URLSearchParams({ 'form-name': 'audit', name, biz, phone: '+91 ' + phone, plan, consent: 'yes' });
      fetch('/', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString(), keepalive: true }).catch(() => {});
    } catch (_) {}
    waSend.href = url; waSend.hidden = false;
    const w = window.open(url, '_blank'); /* 'noopener' would make window.open return null, so detach the opener by hand */
    if (w) try { w.opener = null; } catch (_) {}
    const ok = $('#fOk');
    if (ok) { ok.hidden = false; ok.textContent = w ? `Thanks, ${name.split(' ')[0]}. WhatsApp has opened with your details. Press send there and Karan will reply on WhatsApp.` : `Thanks, ${name.split(' ')[0]}. Tap "Open WhatsApp to send" below to finish.`; }
  });

  /* magnetic CTA (desktop pointer only) */
  if (!RM && matchMedia('(hover:hover) and (pointer:fine)').matches) {
    $$('.mag').forEach(b => {
      b.addEventListener('pointermove', e => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .12}px,${(e.clientY - r.top - r.height / 2) * .2}px)`; });
      b.addEventListener('pointerleave', () => { b.style.transform = ''; });
    });
  }

  /* GSAP: kinetic hero, pinned reel track, kinetic lines, marquee skew, parallax */
  addEventListener('load', () => {
    if (RM || !window.gsap) return;
    const { gsap } = window; const ST = window.ScrollTrigger; if (ST) gsap.registerPlugin(ST);
    /* hero entrance runs in CSS from first paint (no wait for scripts) */
    if (!ST) return;
    const mm = gsap.matchMedia();
    mm.add('(min-width: 761px)', () => {
      gsap.to('.hero-phones', { yPercent: -12, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
      const track = $('#clTrack'), pin = $('#clPin');
      const dist = () => track.scrollWidth - innerWidth;
      const tw = gsap.to(track, { x: () => -dist(), ease: 'none', scrollTrigger: { trigger: pin, start: 'top top', end: () => '+=' + dist(), pin: true, scrub: .8, invalidateOnRefresh: true, anticipatePin: 1 } });
      $$('.cr').forEach(c => gsap.fromTo(c, { rotateY: -28, scale: .86 }, { rotateY: 0, scale: 1, ease: 'none', scrollTrigger: { trigger: c, containerAnimation: tw, start: 'left 100%', end: 'left 45%', scrub: true } }));
    });
    $$('.ic').forEach((el, i) => gsap.fromTo(el, { clipPath: 'inset(100% 0 0 0 round 20px)' }, { clipPath: 'inset(0% 0 0 0 round 20px)', duration: 1.2, ease: 'expo.out', delay: i * .06, scrollTrigger: { trigger: '.ind-rail', start: 'top 85%' } }));
    /* services: each card shrinks and dims as the next one stacks on top */
    const svs = $$('.stack .sv');
    svs.forEach((c, i) => { const nx = svs[i + 1]; if (!nx) return; const dim = document.createElement('i'); dim.className = 'sv-dim'; c.appendChild(dim); const tl = gsap.timeline({ scrollTrigger: { trigger: nx, start: 'top bottom', end: 'top 20%', scrub: true } }); tl.fromTo(c, { scale: 1 }, { scale: .9, ease: 'none' }, 0).fromTo(dim, { opacity: 0 }, { opacity: .55, ease: 'none' }, 0); });
    svs.forEach(c => gsap.from(c.querySelectorAll('h3, p, li'), { y: 40, opacity: 0, stagger: .05, duration: .8, ease: 'expo.out', scrollTrigger: { trigger: c, start: 'top 70%' } }));
    /* founder: photo wipes open and zooms out, lines slide in */
    gsap.fromTo('.ab-ph', { clipPath: 'inset(0 0 100% 0 round 24px)' }, { clipPath: 'inset(0 0 0% 0 round 24px)', duration: 1.4, ease: 'expo.inOut', scrollTrigger: { trigger: '.about', start: 'top 70%' } });
    gsap.fromTo('.ab-ph img', { scale: 1.35 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: '.about', start: 'top bottom', end: 'center center', scrub: true } });
    gsap.from('.ab-stats > div, .ab-sig', { x: 60, opacity: 0, stagger: .12, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: '.ab-tx', start: 'top 85%' } });
    /* creative wall: columns drift at different speeds */
    /* process: step tabs rise in, card wipes open */
    gsap.from('.pf-step', { y: 40, opacity: 0, stagger: .1, duration: .8, ease: 'expo.out', clearProps: 'transform,opacity', scrollTrigger: { trigger: '.pf', start: 'top 85%' } });
    gsap.from('.cw-v', { scale: .8, opacity: 0, stagger: .06, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: '.cwall', start: 'top 70%' } });
    /* service reels: phone straightens as card arrives */
    /* services: every card's media gets the same entrance (phone straightens / map settles), logo pops */
    svs.forEach(c => {
      const tl = gsap.timeline({ scrollTrigger: { trigger: c, start: 'top 75%', toggleActions: 'play none none reverse' } });
      const ph = c.querySelector('.sv-phone'), map = c.querySelector('.sv-map svg'), logo = c.querySelector('.sv-logo');
      if (ph) tl.fromTo(ph, { rotate: -12, y: 80 }, { rotate: -3, y: 0, duration: 1.1, ease: 'expo.out' }, 0);
      if (map) tl.fromTo(map, { scale: 1.18, y: 40 }, { scale: 1, y: 0, duration: 1.1, ease: 'expo.out' }, 0);
      if (logo) tl.fromTo(logo, { scale: .4, rotate: -20 }, { scale: 1, rotate: 0, duration: .9, ease: 'back.out(2)' }, .1);
    });
    /* plans: cards flip up in 3D, prices count, recommended card floats */
    gsap.fromTo('.pl', { y: 40, opacity: 0 }, { y: 0, opacity: 1, duration: .8, stagger: .1, ease: 'expo.out', scrollTrigger: { trigger: '.pl-grid', start: 'top 82%' } });
    /* audit: headline letters, checklist, form slide */
    /* play-once reveals driven by IntersectionObserver (robust near page end) */
    const onView = (sel, vars) => { const els = $$(sel); if (!els.length) return; const { stagger, duration, ease, ...fr } = vars; const to = { stagger, duration, ease, paused: true, clearProps: 'transform,opacity' }; Object.keys(fr).forEach(k => to[k] = k === 'opacity' ? 1 : 0); els.forEach(e => e.style.transition = 'none'); const tw = gsap.fromTo(els, fr, { ...to, onComplete: () => els.forEach(e => e.style.transition = '') }); const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { tw.play(); io.disconnect(); } }, { threshold: .15 }); io.observe(els[0].parentElement); };
    onView('.ct-get li', { y: 24, opacity: 0, stagger: .12, duration: 1, ease: 'expo.out' });
    onView('.form', { y: 120, rotate: 3, opacity: 0, duration: 1.3, ease: 'expo.out' });
    gsap.to('.ct-marq', { xPercent: -25, ease: 'none', scrollTrigger: { trigger: '.cta', start: 'top bottom', end: 'bottom top', scrub: true } });
    gsap.to('.ct-badge', { rotate: 360, ease: 'none', scrollTrigger: { trigger: '.cta', start: 'top bottom', end: 'bottom top', scrub: true } });
    /* footer: wordmark letters jump up one by one */
    onView('.ft-word b', { yPercent: 110, rotate: 12, stagger: .05, duration: 1.1, ease: 'expo.out' });
    onView('.ft-cta', { y: 60, opacity: 0, duration: 1, ease: 'expo.out' });
    $$('.sec h2, .cta h2').forEach(h => gsap.from(h, { y: 40, opacity: 0, duration: .8, ease: 'expo.out', scrollTrigger: { trigger: h, start: 'top 88%' } }));
    /* marquee reacts to scroll speed */
    const strip = $('.strip'); let skew = 0;
    ST.create({ onUpdate: s => { const v = gsap.utils.clamp(-12, 12, s.getVelocity() / 250); if (Math.abs(v) > Math.abs(skew)) skew = v; } });
    /* native scroll (no scroll-jacking); in-page links glide smoothly */
    $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => { const t = a.getAttribute('href'); const el = t.length > 1 && $(t); if (!el) return; e.preventDefault(); scrollTo({ top: el.getBoundingClientRect().top + scrollY - ($('#hdr')?.offsetHeight || 72), behavior: RM ? 'auto' : 'smooth' }); }));
    gsap.ticker.add(() => { if (Math.abs(skew) < .01) { if (skew) { skew = 0; if (strip) strip.style.transform = 'rotate(-1.6deg)'; } return; } skew *= .9; if (strip) strip.style.transform = `rotate(-1.6deg) skewX(${(-skew).toFixed(2)}deg)`; });
  });
})();
