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

## Put the buyer enquiry form online

Do this once. It takes about 10 minutes and needs no coding.

1. **Create the server.** Sign in to [Render](https://render.com) with GitHub, choose **New → Blueprint**, and pick this repository. Render reads `render.yaml` and sets everything up: the app, the enquiry server and a disk that keeps the enquiries. The Starter plan with a 1 GB disk costs about US$7–8 a month.
2. **Get your staff link.** When the deploy finishes, open the service's **Logs**. Near the top you'll see:
   - *Enquiry form for buyers*: the link to share with buyers.
   - *Staff connect link*: the private link for your team.
3. **Connect your devices.** On each staff phone or computer, open the staff connect link, then sign in to the app as usual. **Buyer enquiries** now shows "Online · server" and a 3-step **Get started** card.
4. **Share the form.** In **Buyer enquiries → Share the form**, copy the link, send it on WhatsApp, or download a QR code for brochures and hoardings.

To give a colleague access later, go to **Buyer enquiries → Server settings → Give a colleague access** and send them the link privately.

Optional: add your own domain in Render (**Settings → Custom Domains**), for example `enquire.yourcompany.com`.

### For technical staff

- `npm run build && npm start` runs the server locally (Node 18 or later, no dependencies). On the first start it creates a staff key in `DATA_DIR/staff-key.txt` and prints the links. To choose the key yourself, set `STAFF_TOKEN` (at least 24 characters).
- Docker: `docker build -t punarvikas . && docker run -p 8080:8080 -v punarvikas-data:/data punarvikas`
- Data is kept in `DATA_DIR` (default `server/data/`) as `enquiries.json` and `project.json`. Back up that folder.
- Behind a reverse proxy, set `TRUST_PROXY=1` so the spam limit applies per visitor. Set `PUBLIC_URL` to have the printed links use your domain.
- To use the server from the Android app or another domain, set `ALLOWED_ORIGINS` (comma-separated) and enter the server address in the app.
- Anyone can submit an enquiry (consent box required, 10 per hour per connection, hidden spam trap). Listing, editing, erasing and changing project details need the staff key.
- Tests: `npm run test:server`

Without a server the app keeps enquiries on the device, as before.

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
