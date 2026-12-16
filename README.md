# Punarvikas — Redevelopment Manager

Web app for housing societies and their PMC to run a redevelopment: members and entitlements, consent voting, payments, meetings, notices, building plans, a document vault, an AI PMC assistant, offer comparison, a PowerPoint information pack, and a buyer enquiry form (open `#enquire`) with a lead tracker for the sale flats.

Built with React 18 and Vite. All data is stored on the device (localStorage for society data, IndexedDB for uploaded files); backups are exported from **Society & terms**.

## Develop

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
```

The build in `dist/` uses relative paths, so it can be served from any folder or opened from a WebView's assets directory.

## Enquiry server (buyer enquiries online)

`server/index.js` hosts the built app and stores buyer enquiries, so the public form works from any phone or computer. It needs Node 18 or later and has no dependencies.

```bash
npm run build
STAFF_TOKEN=$(openssl rand -hex 24) npm start     # keep the token; staff enter it in the app
```

- Public form: `https://<your-domain>/enquire`. Staff open the app at `https://<your-domain>/`, go to **Buyer enquiries → Server settings** and enter the staff key.
- Anyone can submit an enquiry (consent box required, 10 per hour per connection, hidden spam trap). Listing, editing, erasing and changing project details need the staff key.
- Data is kept in `DATA_DIR` (default `server/data/`) as `enquiries.json` and `project.json`. Put it on persistent storage and back it up.
- Run it behind HTTPS. Behind a reverse proxy or load balancer, set `TRUST_PROXY=1` so rate limits apply per visitor.
- If the app is served from somewhere else (another domain, or the Android app), set `ALLOWED_ORIGINS` to those origins, comma-separated, and enter the server address in the app.
- Docker: `docker build -t punarvikas . && docker run -p 8080:8080 -e STAFF_TOKEN=... -v punarvikas-data:/data punarvikas`
- Tests: `npm run test:server`

Without a reachable server, the app keeps enquiries on the device, as before.

## Layout

```
index.html               page shell, fonts, icons
src/main.jsx             entry point (+ Android WebView print bridge)
src/App.jsx              app shell, navigation and routing
src/styles.css           all styles; design tokens live on :root
src/components/ui.jsx    icons and shared atoms (Btn, Field, Seg, Kpi, Ring, …)
src/lib/                 data store and calculations, files (IndexedDB), PMC licence codes, OTP, PPT export
src/screens/             screens: auth & member portal, members, voting & settings, journey & assistant, sales (buyer enquiries),
                         notices & plans, vault, tools (payments, offers, meetings, activity, lookup)
server/                  enquiry server (index.js) and its tests
public/                  app icons and the Universal Builtech logo
```
