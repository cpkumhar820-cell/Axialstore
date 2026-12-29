# Axial Store

A small full-stack e-commerce starter using Node.js, Express, SQLite and Razorpay Checkout.

## Included
- Responsive Amazon-inspired storefront, product search and category filters
- Server-side product prices and stock validation
- Shopping cart
- Cash on Delivery order creation
- Razorpay online checkout (UPI options depend on your Razorpay account/payment-method activation)
- Server-side payment signature verification
- Basic protected admin endpoints for viewing orders and adding products

## Requirements
- Node.js 20+
- A Razorpay account for online payments. Use test keys while testing.
- A hosting provider with persistent storage for SQLite, or migrate the database to a managed database before production.

## Run locally
1. Extract the ZIP.
2. In this folder run `npm install`.
3. Copy `.env.example` to `.env`.
4. Set `ADMIN_KEY` to a long random secret.
5. Add Razorpay test `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` to enable online checkout. Leave them blank to test COD only.
6. Run `npm start`.
7. Open `http://localhost:3000`.

## Add products
Use the protected endpoint:
`POST /api/admin/products`
Header: `x-admin-key: YOUR_ADMIN_KEY`
JSON body:
`{"name":"Cotton T-shirt","category":"Fashion","description":"Everyday cotton T-shirt","price":599,"image":"https://example.com/image.jpg","stock":20}`

## View orders
`GET /api/admin/orders` with header `x-admin-key: YOUR_ADMIN_KEY`.

## Before taking real orders
- Replace demo products and placeholder support email.
- Add a real privacy policy, terms, shipping, cancellation, refund and contact pages.
- Configure Razorpay webhooks and reconcile payment state server-to-server; signature verification in the browser callback alone is not a complete production reconciliation workflow.
- Add admin login, rate limiting, CSRF protections where applicable, logging, backups, delivery/shipping integration and customer order notifications.
- Use HTTPS and a persistent database. Do not commit `.env` or expose `RAZORPAY_KEY_SECRET` or `ADMIN_KEY`.
- Confirm business, tax, invoicing and consumer-law requirements for your operation with a qualified professional.

## Admin dashboard
After starting the server, open `http://localhost:3000/admin.html`.
Sign in using the `ADMIN_KEY` value from your private `.env` file.
You can add products and view recent orders. The admin key is sent to the server over HTTP headers; deploy only behind HTTPS, keep the key secret, and add proper user authentication before public production use.
