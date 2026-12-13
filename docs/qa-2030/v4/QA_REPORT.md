# Project 2030 — v4 QA

## What changed
- **Philosophy:** words flip from vanity to revenue (Likes → Sales and the others).
- **Services:** cards now stack as you scroll, with less text.
- **Growth system:** an animated phone walks through ad → page → WhatsApp → pipeline. It is labelled "Illustrative example".
- **Industries:** 8 panels that expand, with Unsplash photos and client brand tags.
- **Founder:** one clear photo and 3 short lines.
- **Footer:** made compact.
- **Wording:** removed "Jammu" from the hero eyebrow, the client intro, the hero stat, the founder tag and the footer.
- **New footage:**
  - Showroom reel, used in the hero phone and as a client card.
  - Leadership interview card. The uploaded video turns black after 19.9s, so only the first 19.5s is used.

## Results
- Automated suite: 32/32 pass. This includes the new flip and industry-panel tests.
- Lighthouse (local server, no gzip):
  - Desktop: Performance 98, Accessibility 100, LCP 1.0s.
  - Mobile: Performance 82, Accessibility 100, LCP 4.4s.
  - Mobile LCP should improve on Hostinger, where gzip and caching are on.

## Image credits
Industry photos are from Unsplash (Unsplash License).
