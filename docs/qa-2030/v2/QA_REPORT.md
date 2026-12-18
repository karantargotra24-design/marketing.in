# ScapeMedia Project 2030 V2: QA report

Preview: https://claude.ai/artifact/U8HoKCN4sfQSc593zuE7Zn (private). This is not deployed, and the live site has not changed.

## Reference audit (escapemedia.in, computed styles)
- Font: Poppins. H1 62px/800 with -0.04em tracking, H2 68px/800, body 15.2px, eyebrow 12.5px/600 with 0.16em tracking.
- Red #FF0000, ink #0A0A0A, soft #F4F4F2. Container 1320px with 56px padding. Sections 128px. Sticky white header at 88% with blur.
- V2 uses the same font and proportions. Small red text and buttons use #E60000 to meet AA contrast.

## Lighthouse (local server, no gzip)
| | Perf | A11y | Best practices | SEO | LCP | CLS |
|---|---|---|---|---|---|---|
| Desktop | 100 | 100 | 100 | 100 | 0.6s | 0.011 |
| Mobile | 93 | 100 | 100 | 100 | 3.2s | 0 |

Mobile LCP comes from the hero poster under simulated 4G. Hostinger gzip and caching (.htaccess) should improve it.

## Automated checks: 30/30 pass
- No horizontal overflow and no console errors at 320, 390, 768, 1024, 1440 and 1920px.
- Hero and service videos lazy-load and play only while visible. Pause-motion stops all video.
- Growth system works by scroll on desktop, by tap, and auto-advances on mobile. The process slider, Boosting/Scaling switch, plan expanders and plan preselect all work.
- The form blocks empty submits and invalid Indian mobile numbers, builds a wa.me message, and pushes generate_lead.
- Reduced motion: no intro and no autoplay. The intro auto-dismisses and is skipped on mobile and slow connections.

## Honesty
- The 8 motion videos are original renders made from code. They are labelled as sample concepts.
- The stock imagery is labelled as stock.
- There are no client names, results, testimonials, logos or awards.
