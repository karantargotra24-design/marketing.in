(() => {
  const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  let paused = RM;

  /* ---------- analytics (conversion-ready, no IDs hard-coded) ---------- */
  const track = (name, params = {}) => {
    window.dataLayer.push({ event: name, ...params });
    if (window.fbq && name === 'generate_lead') window.fbq('track', 'Lead', params);
    if (window.gtag) window.gtag('event', name, params);
  };
  document.addEventListener('click', e => {
    const a = e.target.closest('[data-ev]');
    if (a) track(a.dataset.ev, { label: a.textContent.trim().slice(0, 60) });
  });

  /* ---------- intro ---------- */
  const intro = $('#intro');
  const endIntro = () => { intro.classList.add('done'); document.body.classList.remove('is-loading'); startHero(); };
  if (RM || sessionStorage.getItem('sm_intro')) { intro.classList.add('done'); document.body.classList.remove('is-loading'); }
  else { try { sessionStorage.setItem('sm_intro', '1'); } catch (e) {} setTimeout(endIntro, 1500); intro.addEventListener('click', endIntro, { once: true }); }

  /* ---------- nav ---------- */
  const nav = $('#nav'), menuBtn = $('#menuBtn'), menu = $('#mobileMenu');
  const onScroll = () => nav.classList.toggle('stuck', scrollY > 40);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();
  const setMenu = open => { menuBtn.setAttribute('aria-expanded', open); menu.hidden = !open; document.body.style.overflow = open ? 'hidden' : ''; };
  menuBtn.addEventListener('click', () => setMenu(menuBtn.getAttribute('aria-expanded') !== 'true'));
  $$('a', menu).forEach(a => a.addEventListener('click', () => setMenu(false)));
  addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

  /* ---------- hero chart: noisy clicks vs rising ROAS ---------- */
  const cv = $('#heroChart'), ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1, t0 = 0, mx = 0, heroRunning = false;
  const N = 140;
  const clicks = [], roas = [];
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < N; i++) {
    const x = i / (N - 1);
    clicks.push(0.55 + Math.sin(i * 0.9) * 0.08 + (rnd() - 0.5) * 0.22 - x * 0.05);
    roas.push(0.86 - Math.pow(x, 1.6) * 0.62 + Math.sin(i * 0.25) * 0.012);
  }
  const size = () => { dpr = Math.min(devicePixelRatio || 1, 2); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); };
  new ResizeObserver(size).observe(cv); size();
  const drawLine = (arr, prog, color, width, glow) => {
    const n = Math.max(2, Math.floor(arr.length * prog));
    const x0 = W * 0.04, x1 = W * 0.98, top = H * 0.16, h = H * 0.7;
    ctx.beginPath();
    for (let i = 0; i < n; i++) { const x = x0 + (x1 - x0) * (i / (arr.length - 1)); const y = top + arr[i] * h; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineJoin = 'round'; ctx.stroke();
    if (glow) { const i = n - 1, x = x0 + (x1 - x0) * (i / (arr.length - 1)), y = top + arr[i] * h; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fill(); ctx.strokeStyle = 'rgba(225,6,0,.35)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(x, y, 12 + Math.sin(performance.now() / 300) * 3, 0, 7); ctx.stroke(); }
  };
  const drawGrid = () => {
    ctx.strokeStyle = 'rgba(255,255,255,.05)'; ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) { const y = H * 0.16 + (H * 0.7) * (i / 6); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  };
  const frame = now => {
    if (!heroRunning) return;
    if (!t0) t0 = now;
    const p = RM ? 1 : Math.min(1, (now - t0) / 2600);
    const e = 1 - Math.pow(1 - p, 3);
    ctx.clearRect(0, 0, W, H);
    ctx.save(); ctx.translate(mx * -10, 0);
    drawGrid();
    drawLine(clicks, e, 'rgba(255,255,255,.22)', 1.5, false);
    drawLine(roas, e, '#E10600', 3, true);
    ctx.restore();
    if (!paused || p < 1) requestAnimationFrame(frame); else heroRunning = false;
  };
  function startHero() { if (heroRunning) return; heroRunning = true; requestAnimationFrame(frame); }
  if (document.body.classList.contains('is-loading') === false) startHero();
  addEventListener('pointermove', e => { mx = e.clientX / innerWidth - 0.5; }, { passive: true });
  new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting && !paused) startHero(); else heroRunning = false; })).observe(cv);

  /* ---------- services stage ---------- */
  const S = [
    ['Advertising', 'Meta Ads', 'Facebook and Instagram campaigns built to bring qualified enquiries, not likes.', 'meta'],
    ['Advertising', 'Google Ads', 'Show up the moment someone searches for what you sell, on Search, YouTube and Maps.', 'google'],
    ['Advertising', 'Snapchat Ads', 'Full-screen ads that reach a younger audience where they spend their evenings.', 'snap'],
    ['Advertising', 'Spotify Ads', 'Audio ads heard between songs and podcasts, with a tap to visit or call.', 'spotify'],
    ['Web & local', 'Websites & landing pages', 'Fast, mobile-first pages with one job: turn ad clicks into enquiries.', 'web'],
    ['Web & local', 'Google Business Profile', 'Rank on Maps, collect reviews and win the customers searching nearby.', 'gbp'],
    ['Automation', 'Lead automation', 'Instant WhatsApp and email replies, follow-up sequences and a live lead dashboard.', 'auto'],
    ['Creative', 'Performance creative', 'Ad videos, statics and copy, tested side by side so budget goes to the winner.', 'creative']
  ];
  const R = '#E10600';
  const VIS = {
    meta: `<svg viewBox="0 0 640 400"><style>.c{animation:up 6s linear infinite}@keyframes up{to{transform:translateY(-240px)}}</style><g class="c">${[0,1,2,3].map(i=>`<g transform="translate(200 ${40+i*240})"><rect width="240" height="210" rx="14" fill="#1a1a1a"/><rect x="16" y="16" width="24" height="24" rx="12" fill="${R}"/><rect x="50" y="20" width="90" height="8" rx="4" fill="#444"/><rect x="50" y="32" width="50" height="6" rx="3" fill="#333"/><rect x="16" y="54" width="208" height="96" rx="8" fill="#262626"/><circle cx="${90+i*20}" cy="102" r="30" fill="${R}" opacity=".9"/><rect x="16" y="164" width="208" height="30" rx="8" fill="${R}"/><rect x="28" y="175" width="90" height="8" rx="4" fill="#fff"/></g>`).join('')}</g></svg>`,
    google: `<svg viewBox="0 0 640 400"><style>.q{animation:ty 4s steps(20) infinite}@keyframes ty{0%{width:0}60%,100%{width:230px}}.r{animation:fi 4s infinite}@keyframes fi{0%,60%{opacity:0}75%,100%{opacity:1}}</style><rect x="90" y="60" width="460" height="56" rx="28" fill="#1a1a1a" stroke="#333"/><circle cx="122" cy="88" r="9" fill="none" stroke="#888" stroke-width="3"/><foreignObject x="145" y="74" width="300" height="30"><div xmlns="http://www.w3.org/1999/xhtml" class="q" style="overflow:hidden;white-space:nowrap;color:#fff;font:500 17px Inter;border-right:2px solid ${R}">car showroom near me</div></foreignObject><g class="r"><rect x="90" y="150" width="40" height="18" rx="4" fill="${R}"/><text x="98" y="163" fill="#fff" font-family="Inter" font-size="11" font-weight="700">Ad</text><rect x="140" y="152" width="250" height="14" rx="7" fill="#fff"/><rect x="90" y="180" width="380" height="9" rx="4" fill="#444"/><rect x="90" y="198" width="320" height="9" rx="4" fill="#333"/></g>${[0,1].map(i=>`<g opacity=".5"><rect x="90" y="${240+i*60}" width="220" height="12" rx="6" fill="#666"/><rect x="90" y="${260+i*60}" width="360" height="9" rx="4" fill="#333"/></g>`).join('')}</svg>`,
    snap: `<svg viewBox="0 0 640 400"><style>.p{animation:pb 3s linear infinite;transform-origin:left}@keyframes pb{from{transform:scaleX(0)}to{transform:scaleX(1)}}</style>${[0,1,2].map(i=>`<g transform="translate(${130+i*130} ${40+(i%2)*20}) rotate(${(i-1)*4})"><rect width="120" height="300" rx="16" fill="${i==1?'#1f1f1f':'#151515'}" stroke="#333"/><rect x="10" y="12" width="100" height="3" rx="2" fill="#333"/>${i==1?`<rect class="p" x="10" y="12" width="100" height="3" rx="2" fill="#fff"/>`:''}<circle cx="60" cy="140" r="${i==1?38:26}" fill="${i==1?R:'#2a2a2a'}"/><rect x="14" y="250" width="92" height="30" rx="15" fill="${i==1?'#fff':'#2a2a2a'}"/></g>`).join('')}</svg>`,
    spotify: `<svg viewBox="0 0 640 400"><style>.b{animation:eq 1.2s ease-in-out infinite alternate;transform-origin:center bottom;transform-box:fill-box}@keyframes eq{from{transform:scaleY(.2)}to{transform:scaleY(1)}}</style><rect x="120" y="70" width="400" height="260" rx="18" fill="#141414" stroke="#2a2a2a"/>${Array.from({length:26},(_,i)=>`<rect class="b" style="animation-delay:${(i*97%700)/1000}s" x="${150+i*13.5}" y="${130}" width="8" height="110" rx="4" fill="${i>9&&i<16?R:'#555'}"/>`).join('')}<rect x="150" y="270" width="340" height="4" rx="2" fill="#333"/><rect x="150" y="270" width="150" height="4" rx="2" fill="${R}"/><rect x="150" y="288" width="120" height="8" rx="4" fill="#666"/><rect x="400" y="284" width="90" height="26" rx="13" fill="${R}"/></svg>`,
    web: `<svg viewBox="0 0 640 400"><style>.cur{animation:mv 4s var(--e,ease-in-out) infinite}@keyframes mv{0%{transform:translate(420px,320px)}50%,70%{transform:translate(318px,262px)}100%{transform:translate(420px,320px)}}.btn{animation:pr 4s infinite}@keyframes pr{0%,55%{fill:${R}}62%{fill:#fff}70%,100%{fill:${R}}}</style><rect x="90" y="40" width="460" height="320" rx="12" fill="#141414" stroke="#2a2a2a"/><rect x="90" y="40" width="460" height="30" rx="12" fill="#1f1f1f"/>${[0,1,2].map(i=>`<circle cx="${110+i*16}" cy="55" r="5" fill="#444"/>`).join('')}<rect x="130" y="110" width="260" height="22" rx="6" fill="#fff"/><rect x="130" y="142" width="200" height="22" rx="6" fill="${R}"/><rect x="130" y="184" width="300" height="9" rx="4" fill="#444"/><rect x="130" y="200" width="250" height="9" rx="4" fill="#333"/><rect class="btn" x="130" y="240" width="200" height="44" rx="8" fill="${R}"/><rect x="160" y="258" width="140" height="8" rx="4" fill="#fff"/><path class="cur" d="M0 0 L0 22 L6 16 L11 26 L15 24 L10 14 L18 14 Z" fill="#fff"/></svg>`,
    gbp: `<svg viewBox="0 0 640 400"><style>.rp{animation:rp 2.4s ease-out infinite;transform-origin:320px 210px;transform-box:view-box}@keyframes rp{from{transform:scale(.2);opacity:1}to{transform:scale(2.4);opacity:0}}</style>${Array.from({length:9},(_,i)=>`<line x1="${80+i*60}" y1="40" x2="${80+i*60}" y2="370" stroke="#1d1d1d"/>`).join('')}${Array.from({length:6},(_,i)=>`<line x1="60" y1="${60+i*60}" x2="580" y2="${60+i*60}" stroke="#1d1d1d"/>`).join('')}<path d="M60 300 Q 240 200 400 260 T 580 150" stroke="#2c2c2c" stroke-width="14" fill="none"/><circle class="rp" cx="320" cy="210" r="40" fill="none" stroke="${R}" stroke-width="2"/><circle class="rp" style="animation-delay:1.2s" cx="320" cy="210" r="40" fill="none" stroke="${R}" stroke-width="2"/><path d="M320 120c-28 0-48 21-48 47 0 36 48 83 48 83s48-47 48-83c0-26-20-47-48-47Z" fill="${R}"/><circle cx="320" cy="166" r="16" fill="#fff"/><g transform="translate(390 90)"><rect width="150" height="54" rx="10" fill="#fff"/><text x="14" y="24" font-family="Inter" font-size="13" font-weight="700" fill="#0A0A0A">Your business</text><text x="14" y="42" font-family="Inter" font-size="12" fill="${R}">★★★★★  Open now</text></g></svg>`,
    auto: `<svg viewBox="0 0 640 400"><style>.m{opacity:0;animation:ms 6s infinite}@keyframes ms{0%{opacity:0;transform:translateY(10px)}8%,85%{opacity:1;transform:none}100%{opacity:0}}</style><rect x="170" y="30" width="300" height="340" rx="22" fill="#141414" stroke="#2a2a2a"/><rect x="170" y="30" width="300" height="56" rx="22" fill="#1d1d1d"/><circle cx="204" cy="58" r="14" fill="#25D366"/><rect x="228" y="50" width="100" height="8" rx="4" fill="#fff"/><rect x="228" y="62" width="60" height="6" rx="3" fill="#666"/><g class="m" style="animation-delay:0s"><rect x="190" y="104" width="190" height="46" rx="12" fill="#262626"/><rect x="204" y="118" width="150" height="7" rx="3" fill="#888"/><rect x="204" y="132" width="90" height="7" rx="3" fill="#666"/></g><g class="m" style="animation-delay:.9s"><rect x="250" y="166" width="200" height="56" rx="12" fill="#0b5c3a"/><rect x="264" y="180" width="160" height="7" rx="3" fill="#d6ffe6"/><rect x="264" y="194" width="120" height="7" rx="3" fill="#9fe8be"/><text x="398" y="214" font-family="Inter" font-size="10" fill="#9fe8be">instant</text></g><g class="m" style="animation-delay:1.8s"><rect x="190" y="238" width="160" height="40" rx="12" fill="#262626"/><rect x="204" y="254" width="110" height="7" rx="3" fill="#888"/></g><g class="m" style="animation-delay:2.7s"><rect x="290" y="294" width="160" height="46" rx="12" fill="${R}"/><text x="306" y="322" font-family="Inter" font-size="13" font-weight="700" fill="#fff">Call booked ✓</text></g></svg>`,
    creative: `<svg viewBox="0 0 640 400"><style>.w{animation:gr 4s ease-in-out infinite;transform-origin:bottom;transform-box:fill-box}@keyframes gr{0%{transform:scaleY(.3)}60%,100%{transform:scaleY(1)}}</style>${['A','B','C'].map((k,i)=>`<g transform="translate(${110+i*150} 50)"><rect width="120" height="170" rx="12" fill="#151515" stroke="${i==1?R:'#2a2a2a'}" stroke-width="${i==1?2:1}"/><rect x="12" y="12" width="96" height="96" rx="8" fill="${i==1?R:'#262626'}"/><rect x="12" y="120" width="80" height="8" rx="4" fill="#666"/><text x="12" y="155" font-family="Plus Jakarta Sans,Inter" font-weight="800" font-size="18" fill="${i==1?'#fff':'#666'}">Ad ${k}</text></g><rect class="${i==1?'w':''}" x="${140+i*150}" y="${i==1?250:300-i*10}" width="60" height="${i==1?110:60+i*10}" rx="6" fill="${i==1?R:'#333'}"/>`).join('')}<line x1="100" y1="360" x2="540" y2="360" stroke="#333"/></svg>`
  };
  const stageVis = $('#stageVis'), sg = $('#stageG'), st = $('#stageT'), sp = $('#stageP'), sc = $('#stageCta'), svcSel = $('#svcSelect');
  let cur = -1;
  const show = i => {
    if (i === cur) return; cur = i; const s = S[i];
    $$('#svcList button').forEach((b, k) => { b.classList.toggle('on', k === i); b.setAttribute('aria-pressed', k === i); });
    stageVis.innerHTML = VIS[s[3]]; stageVis.firstElementChild.classList.add('vis-fade');
    sg.textContent = s[0]; st.textContent = s[1]; sp.textContent = s[2]; sc.firstChild.textContent = `Enquire about ${s[1]} `; sc.dataset.svc = s[1];
  };
  $$('#svcList button').forEach(b => { const i = +b.dataset.i; b.addEventListener('click', () => show(i)); b.addEventListener('mouseenter', () => matchMedia('(hover:hover)').matches && show(i)); });
  show(0);
  sc.addEventListener('click', () => { for (const o of svcSel.options) if (o.text === sc.dataset.svc) svcSel.value = o.value; });

  /* ---------- growth engine ---------- */
  const ENG = [['Ads', 'Meta, Google, Snapchat and Spotify campaigns put your offer in front of people likely to buy.'],
    ['Website', 'A landing page built for the ad: one promise, one form, loads fast on a phone.'],
    ['Follow-up', 'The lead gets a WhatsApp reply in minutes and your team gets the details instantly.'],
    ['Sales', 'Your team closes. We track which ad, page and message produced each customer.']];
  const nodes = $$('.eng-node'), det = $('#engDetail');
  const setNode = k => { nodes.forEach((n, i) => n.setAttribute('aria-pressed', i === k)); det.innerHTML = `<h3>${ENG[k][0]}</h3><p>${ENG[k][1]}</p>`; };
  nodes.forEach((n, i) => n.addEventListener('click', () => setNode(i)));
  const path = $('#engDraw'), base = $('#engPath'), L = path.getTotalLength();
  path.style.strokeDasharray = L; path.style.strokeDashoffset = L;
  const pk = $('#engPackets'), packets = [];
  for (let i = 0; i < 7; i++) { const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle'); c.setAttribute('r', i % 3 ? 5 : 7); c.setAttribute('class', 'eng-pk'); pk.appendChild(c); packets.push({ c, t: i / 7 }); }
  let engProg = 0;
  const engTick = () => {
    packets.forEach(p => { if (!paused) p.t = (p.t + 0.0016) % 1; const d = p.t * L * Math.max(engProg, 0.02); const pt = base.getPointAtLength(d); p.c.setAttribute('cx', pt.x); p.c.setAttribute('cy', pt.y); p.c.style.opacity = engProg > 0.05 ? 1 : 0; });
    requestAnimationFrame(engTick);
  };
  requestAnimationFrame(engTick);
  const setEng = p => { engProg = p; path.style.strokeDashoffset = L * (1 - p); const lit = Math.min(3, Math.floor(p * 4.2)); nodes.forEach((n, i) => n.classList.toggle('lit', i <= lit && p > 0.02)); };

  /* ---------- versus rows, process steps, reveals (IO fallback, GSAP enhance) ---------- */
  const io = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { x.target.classList.add('on'); } }), { threshold: 0.6 });
  $$('.versus li').forEach(li => io.observe(li));
  const procNum = $('#procNum'), procFill = $('#procFill'), steps = $$('.pstep');
  const pio = new IntersectionObserver(es => es.forEach(x => { if (x.isIntersecting) { steps.forEach(s => s.classList.toggle('on', s === x.target)); const k = steps.indexOf(x.target); procNum.textContent = x.target.dataset.n; procFill.style.width = ((k + 1) / steps.length * 100) + '%'; } }), { rootMargin: '-45% 0px -45% 0px' });
  steps.forEach(s => pio.observe(s));

  /* ---------- plan + form ---------- */
  $$('[data-plan]').forEach(a => a.addEventListener('click', () => { $('#planSelect').value = a.dataset.plan; }));
  const form = $('#leadForm'), err = $('#formErr'), waSend = $('#waSend');
  form.addEventListener('submit', e => {
    e.preventDefault(); const d = new FormData(form); err.textContent = '';
    if (d.get('website')) return;
    const phone = String(d.get('phone') || '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '');
    const bad = !String(d.get('name') || '').trim() ? 'Please enter your name.' : !String(d.get('biz') || '').trim() ? 'Please enter your business name.' : !/^[6-9]\d{9}$/.test(phone) ? 'Please enter a valid 10-digit mobile number.' : !d.get('consent') ? 'Please agree to be contacted.' : '';
    if (bad) { err.textContent = bad; return; }
    const msg = `Hi Karan, I'd like a free growth audit.\nName: ${d.get('name')}\nBusiness: ${d.get('biz')}\nWhatsApp: ${phone}\nInterested in: ${d.get('svc')}${d.get('plan') ? `\nPlan: ${d.get('plan')}` : ''}`;
    const url = `https://wa.me/${window.SM.wa}?text=${encodeURIComponent(msg)}`;
    track('generate_lead', { service: d.get('svc'), plan: d.get('plan') || 'none' });
    waSend.href = url; waSend.hidden = false;
    const w = window.open(url, '_blank', 'noopener');
    if (!w) waSend.focus();
  });

  /* ---------- pause motion ---------- */
  const pb = $('#pauseBtn');
  const setPaused = v => { paused = v; document.body.classList.toggle('paused', v); pb.setAttribute('aria-pressed', v); pb.textContent = v ? 'Play motion' : 'Pause motion'; if (!v) startHero(); };
  pb.addEventListener('click', () => setPaused(!paused)); if (RM) setPaused(true);
  $('#yr').textContent = new Date().getFullYear();

  /* ---------- magnetic buttons ---------- */
  if (matchMedia('(hover:hover) and (pointer:fine)').matches && !RM) $$('.magnetic').forEach(b => {
    b.addEventListener('pointermove', e => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px,${(e.clientY - r.top - r.height / 2) * 0.25}px)`; });
    b.addEventListener('pointerleave', () => { b.style.transform = ''; });
  });

  /* ---------- GSAP layer (smooth scroll + scrubs); site works without it ---------- */
  const boot = () => {
    if (!window.gsap || !window.ScrollTrigger) { setEng(1); return; }
    gsap.registerPlugin(ScrollTrigger);
    if (!RM && window.Lenis) { const lenis = new Lenis({ lerp: 0.1 }); lenis.on('scroll', ScrollTrigger.update); gsap.ticker.add(t => lenis.raf(t * 1000)); gsap.ticker.lagSmoothing(0);
      $$('a[href^="#"]').forEach(a => a.addEventListener('click', e => { const id = a.getAttribute('href'); if (id.length > 1 && $(id)) { e.preventDefault(); lenis.scrollTo(id, { offset: -70 }); } })); }
    ScrollTrigger.create({ trigger: '#engine', start: 'top 70%', end: 'bottom 60%', scrub: true, onUpdate: s => setEng(s.progress) });
    if (RM) { setEng(1); return; }
    gsap.from('.hero h1 .h-line', { yPercent: 110, opacity: 0, duration: 1.1, stagger: 0.12, ease: 'expo.out', delay: sessionStorage.getItem('sm_intro') ? 0.2 : 1.6 });
    gsap.from('.hero-sub,.hero .acts,.hero .eyebrow', { y: 20, opacity: 0, duration: 0.9, stagger: 0.08, ease: 'power3.out', delay: 1.9 });
    gsap.to('.roas', { scale: 1.02, transformOrigin: 'left bottom', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to('.hero-in', { yPercent: -18, opacity: .2, scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
    gsap.fromTo('.mega .serif', { xPercent: -6 }, { xPercent: 0, scrollTrigger: { trigger: '.philo', start: 'top bottom', end: 'top 30%', scrub: true } });
    gsap.fromTo('.mega .punch', { xPercent: 8 }, { xPercent: 0, scrollTrigger: { trigger: '.philo', start: 'top bottom', end: 'top 30%', scrub: true } });
    gsap.to('.f-photo img', { scale: 1, yPercent: -4, scrollTrigger: { trigger: '.founder', start: 'top bottom', end: 'bottom top', scrub: true } });
    gsap.fromTo('.wordmark', { yPercent: 30 }, { yPercent: 0, scrollTrigger: { trigger: '.foot', start: 'top bottom', end: 'bottom bottom', scrub: true } });
    $$('.sec-head,.svc-wrap,.ind-list li,.why-grid article,.plan,.faq-list details,.fin-grid>*').forEach(el => {
      gsap.from(el, { y: 32, opacity: 0, duration: 0.9, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 88%', once: true } });
    });
  };
  if (document.readyState === 'complete') boot(); else addEventListener('load', boot);
})();
