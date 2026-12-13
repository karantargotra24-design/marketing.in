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

  /* intro: once per session, skippable, skipped for reduced motion */
  const intro = $('#intro');
  const endIntro = () => { intro.classList.add('out'); document.documentElement.style.overflow = ''; setTimeout(() => intro.remove(), 950); };
  if (RM || SMALL.matches || SAVE || sessionStorage.getItem('sm_intro')) intro.remove();
  else {
    sessionStorage.setItem('sm_intro', '1');
    document.documentElement.style.overflow = 'hidden';
    $('#introSkip').tabIndex = 0; $('#introSkip').addEventListener('click', endIntro);
    requestAnimationFrame(() => intro.classList.add('go'));
    setTimeout(endIntro, 2500);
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
  const hero = $('.hero-v');
  const loadVid = v => {
    if (v.dataset.loaded || !v.dataset.src) return;
    const n = v.dataset.src;
    v.innerHTML = `<source src="assets/media/${n}.webm" type="video/webm"><source src="assets/media/${n}.mp4" type="video/mp4">`;
    v.dataset.loaded = 1; v.load();
  };
  const tryPlay = v => { if (paused || RM) return; const p = v.play(); if (p) p.catch(() => {}); };
  const vids = $$('video[data-src]:not(.hero-v)');
  const vObs = new IntersectionObserver(ens => ens.forEach(en => {
    const v = en.target;
    if (en.isIntersecting) { loadVid(v); if (!v.classList.contains('sm') || v.classList.contains('on')) tryPlay(v); }
    else v.pause();
  }), { rootMargin: SMALL.matches ? '0px' : '200px 0px', threshold: SMALL.matches ? .5 : .15 });
  if (!SAVE) vids.forEach(v => vObs.observe(v));
  let heroReady = false, heroVis = true;
  addEventListener('load', () => { if (RM || SAVE) return; setTimeout(() => { heroReady = true; loadVid(hero); if (heroVis) tryPlay(hero); }, 300); });
  new IntersectionObserver(([en]) => { heroVis = en.isIntersecting; if (!heroReady) return; heroVis ? tryPlay(hero) : hero.pause(); }).observe(hero);
  const vt = $('.vid-toggle');
  const setHeroBtn = () => { const off = hero.paused; vt.textContent = off ? 'Play video' : 'Pause video'; vt.setAttribute('aria-pressed', off); };
  vt.addEventListener('click', () => { if (hero.paused) { heroReady = true; loadVid(hero); hero.play().catch(() => {}); } else hero.pause(); });
  hero.addEventListener('play', setHeroBtn); hero.addEventListener('pause', setHeroBtn); setHeroBtn();

  /* global pause */
  const pa = $('#pauseAll');
  pa.addEventListener('click', () => {
    paused = !paused; document.documentElement.classList.toggle('paused', paused);
    pa.textContent = paused ? 'Resume motion' : 'Pause motion'; pa.setAttribute('aria-pressed', paused);
    $$('video').forEach(v => paused ? v.pause() : null);
    if (!paused && heroReady) tryPlay(hero);
  });

  /* rails */
  const rail = $('#rail');
  $$('.work .rn').forEach(b => b.addEventListener('click', () => rail.scrollBy({ left: +b.dataset.dir * (rail.querySelector('.clip').offsetWidth + 20) * 2, behavior: RM ? 'auto' : 'smooth' })));

  /* philosophy switch */
  const sw = $('.switch'), pairs = $('#pairs'), phv = $('#phVis');
  const setMode = m => {
    pairs.dataset.mode = m; phv.dataset.mode = m; sw.classList.toggle('scale', m === 'scale');
    $('#swB').classList.toggle('on', m === 'boost'); $('#swS').classList.toggle('on', m === 'scale');
    $('#swB').setAttribute('aria-pressed', m === 'boost'); $('#swS').setAttribute('aria-pressed', m === 'scale');
    if (m === 'scale') { phv.classList.remove('in'); void phv.offsetWidth; phv.classList.add('in'); }
  };
  $('#swB').addEventListener('click', () => setMode('boost'));
  $('#swS').addEventListener('click', () => setMode('scale'));
  sw.classList.add('scale');
  new IntersectionObserver(([en], o) => { if (en.isIntersecting) { setMode('boost'); setTimeout(() => setMode('scale'), RM ? 0 : 1400); o.disconnect(); } }, { threshold: .45 }).observe(phv);

  /* growth system */
  const steps = $$('#sysSteps li'), media = $$('.sys-media .sm'), bar = $('#sysBar');
  let cur = -1;
  const setStep = k => {
    if (k === cur) return; cur = k;
    steps.forEach((s, i) => s.classList.toggle('on', i === k));
    media.forEach((m, i) => {
      const on = i === k; m.classList.toggle('on', on);
      if (m.tagName === 'VIDEO') { if (on) { loadVid(m); m.currentTime = 0; tryPlay(m); } else m.pause(); }
    });
    bar.style.width = (k + 1) * 25 + '%';
  };
  steps.forEach((s, i) => { s.tabIndex = 0; s.addEventListener('click', () => setStep(i)); s.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setStep(i); } }); });
  setStep(0);
  let sysTimer;
  const sysSec = $('#system');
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
  $$('.ins-bars i').forEach((b, i) => b.style.setProperty('--d', (i * .05).toFixed(2)));
  new IntersectionObserver(([en], o) => { if (en.isIntersecting) { en.target.classList.add('in'); o.disconnect(); } }, { threshold: .3 }).observe($('.case'));

  /* reveal */
  const rvTargets = $$('.case-s, .sh, .sh-row, .ph-tx, .sys-steps li, .ab-tx, .pl, .fq details, .ct-tx, .form, .ic');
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

  /* GSAP: hero entrance + footer wordmark + light parallax */
  addEventListener('load', () => {
    if (RM || !window.gsap) return;
    const { gsap } = window; if (window.ScrollTrigger) gsap.registerPlugin(ScrollTrigger);
    const delay = $('#intro') ? 2.4 : 0.1;
    gsap.from('.hero-p, .acts, .reel-f', { y: 40, opacity: 0, duration: 1, stagger: .09, ease: 'power3.out', delay });
    if (window.ScrollTrigger) {
      gsap.fromTo('.reel-f', { scale: .94 }, { scale: 1, ease: 'none', scrollTrigger: { trigger: '.reel-f', start: 'top bottom', end: 'center center', scrub: true } });
      gsap.from('.ft-word', { yPercent: 25, ease: 'none', scrollTrigger: { trigger: '.ft', start: 'top bottom', end: 'bottom bottom', scrub: true } });
      if (!SMALL.matches) $$('.ap2').forEach(el => gsap.to(el, { yPercent: -18, ease: 'none', scrollTrigger: { trigger: '.about', start: 'top bottom', end: 'bottom top', scrub: true } }));
    }
    if (window.Lenis && !SMALL.matches) {
      const lenis = new Lenis({ lerp: .11 });
      if (window.ScrollTrigger) lenis.on('scroll', ScrollTrigger.update);
      gsap.ticker.add(t => lenis.raf(t * 1000)); gsap.ticker.lagSmoothing(0);
      $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => { const t = a.getAttribute('href'); if (t.length > 1 && $(t)) { e.preventDefault(); lenis.scrollTo($(t), { offset: -76 }); } }));
    }
  });
})();
