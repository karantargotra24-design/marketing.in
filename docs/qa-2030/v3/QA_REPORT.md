# Project 2030 — v3 QA (real reels, logo, motion)

- Automated suite: 32/32 PASS (no overflow and no console errors at 320/390/768/1024/1440/1920; hero phones visible; tapping a client reel turns its sound on; pinned clients track; services; growth system; process; switch; plans; form; generate_lead; pause; reduced motion; intro).
- Lighthouse, local server without gzip:
  - Desktop: Performance 99, Accessibility 97 → 100 after the fix below, Best practices 100, SEO 100.
  - Mobile: Performance 90, Accessibility 100. LCP 3.5s.
- Fixed:
  - The old honeypot class `.hp` collided with the hero phones and pushed them off-screen. Renamed it to `.hpot`.
  - The kinetic line opacity scrub failed the contrast check. It now uses a scale/rotate scrub instead.
- Removed: the unused AI hero video and its stale preload.
- Text no longer mentions any OEM brand (Maruti Suzuki / NEXA / ARENA). Signage inside the client footage remains.
- Numbers are only public figures: 7.13L views, 2.55L+ reach, 9.9L views. No sales or booking figures.
