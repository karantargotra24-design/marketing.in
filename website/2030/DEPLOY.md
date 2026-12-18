# ScapeMedia · Project 2030 — deploy & rollback

Static site (HTML/CSS/JS, GSAP + ScrollTrigger + Lenis self-hosted). No build step.

## Run locally
    cd website/2030 && python3 -m http.server 4030   # open http://localhost:4030

## Before going live (needs Karan's approval)
1. Add Meta Pixel ID / GA4 ID in `index.html` (`window.SM`) and load the tags (none are loaded today).
2. Confirm the DRAFT plan inclusions (Plans cards, "Compare every feature" table, JSON-LD offers in `<head>`, and `llms.txt`).
3. Review `privacy.html` and `terms.html` (drafts).

## Staging, then production (Hostinger)
1. Backup current site: hPanel → File Manager → public_html → Compress → download the zip (or Hostinger Backups).
2. Staging: deploy this folder to a temporary Hostinger subdomain first and test forms, WhatsApp, tracking.
3. Production: upload `scapemedia-2030.zip` to public_html, extract, confirm `index.html` is at the root.
4. Verify: https://www.scapemedia.in loads, SSL valid, http → https and scapemedia.in → www redirect (in `.htaccess`).

## Rollback
Upload the backup zip from step 1 to public_html and extract it (overwrite). Live again in under 5 minutes.

## SEO after launch
1. Google Search Console: add the `https://www.scapemedia.in` property, verify (DNS TXT via Hostinger), submit `sitemap.xml`.
2. Request indexing for the home page; check Enhancements → FAQ and Organization show no errors (Rich Results Test).
3. Google Business Profile: website link → `https://www.scapemedia.in/?utm_source=gbp&utm_medium=organic`.
4. Bing Webmaster Tools: import from Search Console.

## Live on Netlify (13 Dec 2026)
- Project `scapemedia` → https://scapemedia.netlify.app (deploy 6b1ec1c2c4425d838d2eae36). `netlify.toml` sets publish dir and headers.
- Rollback: Netlify → Deploys → previous deploy 6af5d852b0cc812f9136985b → "Publish deploy".
- scapemedia.in: Hostinger websites are disabled and the domain's DNS does not resolve. After paying Hostinger / fixing the domain, either upload this folder to public_html, or point the domain to Netlify (Domain management → add scapemedia.in).


## Custom domain live (14 Dec 2026)
- GoDaddy DNS: A @ -> 75.2.60.5, CNAME www -> scapemedia.netlify.app
- Netlify primary domain scapemedia.in (www redirects to it), Let's Encrypt SSL active
- Canonical/sitemap/schema URLs switched to https://scapemedia.in (non-www)
