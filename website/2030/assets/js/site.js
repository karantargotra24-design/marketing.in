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

  /* intro: logo reveal, once per session, skipped on mobile / reduced motion */
  const intro = $('#intro');
  const endIntro = () => { if (!intro.isConnected) return; intro.classList.add('out'); document.documentElement.style.overflow = ''; setTimeout(() => intro.remove(), 1100); };
  if (RM || SMALL.matches || SAVE || sessionStorage.getItem('sm_intro')) intro.remove();
  else {
    sessionStorage.setItem('sm_intro', '1');
    document.documentElement.style.overflow = 'hidden';
    $('#introSkip').tabIndex = 0; $('#introSkip').addEventListener('click', endIntro);
    requestAnimationFrame(() => intro.classList.add('go'));
    const num = $('#inNum'), t0 = performance.now();
    const tick = t => { const k = Math.min(1, (t - t0) / 1700); num.textContent = Math.round(100 * (1 - Math.pow(1 - k, 2))); if (k < 1) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    setTimeout(endIntro, 2300);
  }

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
  const secObs = new IntersectionObserver(ens => ens.forEach(en => { if (en.isIntersecting) navLinks.forEach(a => a.classList.toggle('on', a.getAttribute('href') === '#' + en.target.id)); }), { rootMargin: '-45% 0px -50% 0px' });
  ['work', 'services', 'system', 'plans', 'about'].forEach(id => $('#' + id) && secObs.observe($('#' + id)));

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
    if (en.isIntersecting) { loadVid(v); if (!v.classList.contains('sm') || v.classList.contains('on')) tryPlay(v); }
    else v.pause();
  }), { rootMargin: SMALL.matches ? '0px 100px' : '200px 400px', threshold: SMALL.matches ? .5 : .1 });
  if (!SAVE) vids.forEach(v => vObs.observe(v));
  /* hero phones: entrance after intro */
  setTimeout(() => $('#heroPhones').classList.add('go'), $('#intro') ? 2300 : 60);
  /* hero phones: short silent loops, loaded after page load */
  const hVids = $$('.hero-phones video');
  addEventListener('load', () => { if (RM || SAVE) return; setTimeout(() => hVids.forEach(v => { loadVid(v); tryPlay(v); }), 250); });
  new IntersectionObserver(([en]) => hVids.forEach(v => (en.isIntersecting && v.dataset.loaded) ? tryPlay(v) : v.pause())).observe($('#heroPhones'));
  /* client reels: tap for sound (one at a time) */
  $$('.cr .snd').forEach(btn => btn.addEventListener('click', () => {
    const v = btn.parentElement.querySelector('video'); loadVid(v);
    const on = v.muted;
    $$('.cr video').forEach(o => { o.muted = true; o.parentElement.querySelector('.snd').setAttribute('aria-pressed', 'false'); o.parentElement.classList.remove('live'); });
    if (on) { v.muted = false; v.currentTime = 0; v.play().catch(() => {}); btn.setAttribute('aria-pressed', 'true'); btn.parentElement.classList.add('live'); track('reel_sound', { label: btn.closest('.cr').querySelector('h3').textContent }); }
  }));

  /* global pause */
  const pa = $('#pauseAll');
  pa.addEventListener('click', () => {
    paused = !paused; document.documentElement.classList.toggle('paused', paused);
    pa.textContent = paused ? 'Resume motion' : 'Pause motion'; pa.setAttribute('aria-pressed', paused);
    if (paused) $$('video').forEach(v => v.pause()); else hVids.forEach(v => v.dataset.loaded && tryPlay(v));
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
      cur.classList.toggle('big', !!t.closest('a,button,summary,.sys-steps li'));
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

  /* growth system */
  const steps = $$('#sysSteps li'), media = $$('.sys-media .sm'), bar = $('#sysBar');
  let cur = -1, sysSeen = false;
  const setStep = k => {
    if (k === cur) return; cur = k;
    steps.forEach((s, i) => s.classList.toggle('on', i === k));
    media.forEach((m, i) => {
      const on = i === k; m.classList.toggle('on', on);
      const v = m.querySelector('video'); if (v) { if (on && sysSeen) { loadVid(v); tryPlay(v); } else v.pause(); }
      if (on && !m.querySelector('video')) { m.classList.remove('on'); void m.offsetWidth; m.classList.add('on'); }
    });
    bar.style.width = (k + 1) * 25 + '%';
  };
  steps.forEach((s, i) => { s.tabIndex = 0; s.addEventListener('click', () => setStep(i)); s.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setStep(i); } }); });
  setStep(0);
  let sysTimer;
  const sysSec = $('#system');
  new IntersectionObserver(([en]) => { const v = $('.sm-ad video'); if (en.isIntersecting && !SAVE) { sysSeen = true; if (cur === 0) { loadVid(v); tryPlay(v); } } else v.pause(); }, { rootMargin: '200px' }).observe(sysSec);
  if (SMALL.matches) {
    new IntersectionObserver(([en]) => { clearInterval(sysTimer); if (en.isIntersecting && !RM) sysTimer = setInterval(() => !paused && setStep((cur + 1) % 4), 3800); }, { threshold: .3 }).observe(sysSec);
  } else {
    const stObs = new IntersectionObserver(ens => ens.forEach(en => { if (en.isIntersecting) setStep(steps.indexOf(en.target)); }), { rootMargin: '-40% 0px -45% 0px' });
    steps.forEach(s => stObs.observe(s));
  }

  /* process */
  const PR = [
    ['Strategy', 'Audit, offer, audience and budget plan, agreed in writing before any spend.', ['Account & tracking audit', 'Offer and audience', 'Budget plan']],
    ['Creative', 'Ad images, videos and copy in your brand style, with several angles to test.', ['Hooks and angles', 'Images, videos, copy', 'Landing page']],
    ['Launch', 'Tracking checked, campaigns live, and every lead routed to WhatsApp and your team.', ['Pixel, CAPI, GA4 checks', 'Campaigns live', 'Lead routing']],
    ['Optimise', 'Weekly cuts and scaling. Budget moves to what brings customers, not clicks.', ['Weekly optimisation', 'Creative refresh', 'Monthly review']]
  ];
  const tabs = $$('#prDots button'), card = $('#prCard');
  let pi = 0, prTimer;
  const setPr = i => {
    pi = (i + 4) % 4; const [t, p, l] = PR[pi];
    tabs.forEach((b, j) => b.setAttribute('aria-selected', j === pi));
    $('#prNum').textContent = '0' + (pi + 1); $('#prT').textContent = t; $('#prP').textContent = p;
    $('#prL').innerHTML = l.map(x => `<li>${x.replace('&', '&amp;')}</li>`).join('');
    card.classList.remove('sw'); void card.offsetWidth; card.classList.add('sw');
  };
  tabs.forEach((b, i) => b.addEventListener('click', () => { setPr(i); restartPr(); }));
  $('#prPrev').addEventListener('click', () => { setPr(pi - 1); restartPr(); });
  $('#prNext').addEventListener('click', () => { setPr(pi + 1); restartPr(); });
  const restartPr = () => { clearInterval(prTimer); if (!RM) prTimer = setInterval(() => !paused && setPr(pi + 1), 5200); };
  new IntersectionObserver(([en]) => en.isIntersecting ? restartPr() : clearInterval(prTimer), { threshold: .4 }).observe(card);

  /* counters */
  const fmt = (v, el) => (el.dataset.pre || '') + (+el.dataset.dec ? v.toFixed(+el.dataset.dec) : Math.round(v).toLocaleString('en-IN')) + (el.dataset.suf || '');
  const cObs = new IntersectionObserver(ens => ens.forEach(en => {
    if (!en.isIntersecting) return; const el = en.target; cObs.unobserve(el);
    const to = parseFloat(el.dataset.count); if (RM) { el.textContent = fmt(to, el); return; }
    const t0 = performance.now(), D = 1400;
    const step = t => { const k = Math.min(1, (t - t0) / D), e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(to * e, el); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }), { threshold: .6 });
  $$('[data-count]').forEach(el => cObs.observe(el));
  
  /* reveal */
  const rvTargets = $$('.sh, .sh-row, .sys-steps li, .pl, .fq details, .ct-tx, .form');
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
    waSend.href = url; waSend.hidden = false;
    const w = window.open(url, '_blank', 'noopener');
    err.textContent = w ? '' : 'Tap "Open WhatsApp to send" to finish.';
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
    const delay = $('#intro') ? 2.25 : 0.05;
    gsap.from('.hero h1 .ln > span', { yPercent: 110, rotate: 4, duration: 1.1, stagger: .1, ease: 'expo.out', delay });
    gsap.from('.hero-k, .hero-p, .acts, .hero-stats > div', { y: 30, opacity: 0, duration: .9, stagger: .06, ease: 'power3.out', delay: delay + .3 });
    if (!ST) return;
    const mm = gsap.matchMedia();
    mm.add('(min-width: 761px)', () => {
      gsap.to('.hero-phones', { yPercent: -12, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
      const track = $('#clTrack'), pin = $('#clPin');
      const dist = () => track.scrollWidth - innerWidth;
      const tw = gsap.to(track, { x: () => -dist(), ease: 'none', scrollTrigger: { trigger: pin, start: 'top top', end: () => '+=' + dist(), pin: true, scrub: .8, invalidateOnRefresh: true, anticipatePin: 1 } });
      $$('.cr').forEach(c => gsap.fromTo(c, { rotateY: -28, scale: .86 }, { rotateY: 0, scale: 1, ease: 'none', scrollTrigger: { trigger: c, containerAnimation: tw, start: 'left 100%', end: 'left 45%', scrub: true } }));
    });
    gsap.to('.kin-1', { xPercent: -30, ease: 'none', scrollTrigger: { trigger: '.kin', start: 'top bottom', end: 'bottom top', scrub: true } });
    gsap.fromTo('.kin-2', { scale: .55, rotate: -4 }, { scale: 1, rotate: 0, ease: 'none', scrollTrigger: { trigger: '.kin', start: 'top 85%', end: 'center center', scrub: true } });
    gsap.fromTo('.kin-3', { xPercent: -30 }, { xPercent: 0, ease: 'none', scrollTrigger: { trigger: '.kin', start: 'top bottom', end: 'bottom top', scrub: true } });
    gsap.from('.ft-word', { yPercent: 25, ease: 'none', scrollTrigger: { trigger: '.ft', start: 'top bottom', end: 'bottom bottom', scrub: true } });
    $$('.ic').forEach((el, i) => gsap.fromTo(el, { clipPath: 'inset(100% 0 0 0 round 20px)' }, { clipPath: 'inset(0% 0 0 0 round 20px)', duration: 1.2, ease: 'expo.out', delay: i * .06, scrollTrigger: { trigger: '.ind-rail', start: 'top 85%' } }));
    /* services: each card shrinks and dims as the next one stacks on top */
    const svs = $$('.stack .sv');
    svs.forEach((c, i) => { const nx = svs[i + 1]; if (!nx) return; gsap.fromTo(c, { scale: 1, filter: 'brightness(1)' }, { scale: .9, filter: 'brightness(.45)', ease: 'none', scrollTrigger: { trigger: nx, start: 'top bottom', end: 'top 20%', scrub: true } }); });
    svs.forEach(c => gsap.from(c.querySelectorAll('h3, p, li'), { y: 40, opacity: 0, stagger: .05, duration: .8, ease: 'expo.out', scrollTrigger: { trigger: c, start: 'top 70%' } }));
    /* founder: photo wipes open and zooms out, lines slide in */
    gsap.fromTo('.ab-ph', { clipPath: 'inset(0 0 100% 0 round 24px)' }, { clipPath: 'inset(0 0 0% 0 round 24px)', duration: 1.4, ease: 'expo.inOut', scrollTrigger: { trigger: '.about', start: 'top 70%' } });
    gsap.fromTo('.ab-ph img', { scale: 1.35 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: '.about', start: 'top bottom', end: 'center center', scrub: true } });
    gsap.from('.story p, .ab-stats > div, .ab-sig', { x: 60, opacity: 0, stagger: .12, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: '.story', start: 'top 85%' } });
    /* creative wall: columns drift at different speeds */
    const sm = SMALL.matches; $$('.cw-col').forEach((c, i) => gsap.fromTo(c, { yPercent: i === 1 ? (sm ? 8 : 18) : -4 }, { yPercent: i === 1 ? (sm ? -6 : -22) : (sm ? -14 : -34), ease: 'none', scrollTrigger: { trigger: '.cwall', start: 'top bottom', end: 'bottom top', scrub: true } }));
    gsap.from('.cw-v', { scale: .8, opacity: 0, stagger: .06, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: '.cwall', start: 'top 70%' } });
    /* service reels: phone straightens as card arrives */
    $$('.sv-phone').forEach(ph => gsap.fromTo(ph, { rotate: -12, y: 80 }, { rotate: -3, y: 0, ease: 'none', scrollTrigger: { trigger: ph.closest('.sv'), start: 'top bottom', end: 'top 30%', scrub: true } }));
    /* growth phone tilts with scroll */
    gsap.fromTo('.sys-phone', { rotate: -10, y: 40 }, { rotate: 4, y: -40, ease: 'none', scrollTrigger: { trigger: '#system', start: 'top bottom', end: 'bottom top', scrub: true } });
    $$('.sec h2, .cta h2').forEach(h => gsap.from(h, { y: 60, opacity: 0, skewY: 4, duration: 1, ease: 'expo.out', scrollTrigger: { trigger: h, start: 'top 88%' } }));
    /* marquee reacts to scroll speed */
    const strip = $('.strip'); let skew = 0;
    ST.create({ onUpdate: s => { const v = gsap.utils.clamp(-12, 12, s.getVelocity() / 250); if (Math.abs(v) > Math.abs(skew)) skew = v; } });
    gsap.ticker.add(() => { skew *= .9; if (strip) strip.style.transform = `rotate(-1.6deg) skewX(${(-skew).toFixed(2)}deg)`; });
    if (window.Lenis && !SMALL.matches) {
      const lenis = new Lenis({ lerp: .1 });
      lenis.on('scroll', ST.update);
      gsap.ticker.add(t => lenis.raf(t * 1000)); gsap.ticker.lagSmoothing(0);
      $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => { const t = a.getAttribute('href'); if (t.length > 1 && $(t)) { e.preventDefault(); lenis.scrollTo($(t), { offset: -76 }); } }));
    }
  });
})();
