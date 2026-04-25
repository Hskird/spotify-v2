# Subsaver V2

Full-stack Spotify upgrade website with:

- public order page
- secure backend proxy for Upgrader.cc
- local admin dashboard
- key inventory manager
- automatic `claim unused key -> send upgrade request`

## Important

Do **not** expose your real Upgrader API key in frontend code.
This project keeps it server-side in `.env`.

## Setup

1. Copy `.env.example` to `.env`
2. Fill:
   - `UPGRADER_API_KEY`
   - `ADMIN_PASSWORD`
3. Install dependencies:

```bash
npm install
```

4. Start:

```bash
npm start
```

5. Open:
- public site: `http://localhost:3000`
- admin: `http://localhost:3000/admin.html`

## Flow

1. In admin, import unused keys from your reseller dashboard.
2. Customer fills:
   - contact email
   - Spotify email/login
   - Spotify password
   - country
3. Backend claims one unused key from your local inventory
4. Backend calls Upgrader.cc `/api/upgrade`
5. On success:
   - key becomes `used`
   - order is stored as `success`
6. On failure:
   - order is stored as `failed`
   - key is returned to inventory, unless the error looks like a key problem

## Files

- `server.js` app server + API routes
- `lib/store.js` local inventory/order storage
- `lib/upgrader.js` official API wrapper
- `public/` frontend + admin dashboard
- `data/keys.json` inventory
- `data/orders.json` order history

## Deployment note

This is **not** for GitHub Pages only, because it needs a backend.
Deploy it on a Node host like Render, Railway, VPS, or similar.
