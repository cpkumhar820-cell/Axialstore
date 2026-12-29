require("dotenv").config();
const express = require("express");
const path = require("path");
const crypto = require("crypto");
const fs = require("fs");
const Database = require("better-sqlite3");
const Razorpay = require("razorpay");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, "axial-store.sqlite"));
db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL, category TEXT NOT NULL, description TEXT DEFAULT '',
  price INTEGER NOT NULL CHECK(price >= 0), image TEXT DEFAULT '',
  stock INTEGER NOT NULL DEFAULT 20, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL,
  pincode TEXT NOT NULL, payment_method TEXT NOT NULL,
  payment_status TEXT NOT NULL DEFAULT 'pending',
  order_status TEXT NOT NULL DEFAULT 'placed',
  total INTEGER NOT NULL, items_json TEXT NOT NULL,
  razorpay_order_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

const count = db.prepare("SELECT COUNT(*) AS n FROM products").get().n;
if (!count) {
  const seed = [
    ["Everyday Backpack","Fashion","Lightweight everyday backpack.",1299,"https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=600",18],
    ["Wireless Headphones","Electronics","Comfortable wireless headphones.",1999,"https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=600",15],
    ["Classic Wrist Watch","Fashion","Minimal everyday wrist watch.",1499,"https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600",12],
    ["Insulated Water Bottle","Home & Kitchen","Reusable stainless-steel bottle.",499,"https://images.unsplash.com/photo-1602143407151-7111542de6e8?w=600",30],
    ["Desk Lamp","Home & Kitchen","Modern lamp for your workspace.",899,"https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=600",10],
    ["Bluetooth Speaker","Electronics","Portable speaker for everyday listening.",1599,"https://images.unsplash.com/photo-1608043152269-423dbba4e7e1?w=600",14]
  ];
  const insert = db.prepare("INSERT INTO products(name,category,description,price,image,stock) VALUES(?,?,?,?,?,?)");
  const tx = db.transaction(rows => rows.forEach(p => insert.run(...p)));
  // Avoid relying on external image availability; products without a valid image use the UI fallback.
  tx(seed);
}

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

const razorpayReady = Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET);
const razorpay = razorpayReady ? new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET
}) : null;

app.get("/api/config", (req, res) => {
  res.json({ storeName: "Axial Store", razorpayEnabled: razorpayReady,
    razorpayKeyId: razorpayReady ? process.env.RAZORPAY_KEY_ID : null });
});

app.get("/api/products", (req, res) => {
  const products = db.prepare("SELECT id,name,category,description,price,image,stock FROM products WHERE active=1 ORDER BY id DESC").all();
  res.json(products);
});

function validateCustomer(c) {
  return c && typeof c.name === "string" && c.name.trim().length >= 2 &&
    typeof c.phone === "string" && /^[6-9]\d{9}$/.test(c.phone) &&
    typeof c.address === "string" && c.address.trim().length >= 8 &&
    typeof c.pincode === "string" && /^\d{6}$/.test(c.pincode);
}
function getOrderItems(items) {
  if (!Array.isArray(items) || !items.length || items.length > 30) throw new Error("Invalid cart.");
  const ids = [...new Set(items.map(x => Number(x.id)))];
  const products = db.prepare(`SELECT id,name,price,stock FROM products WHERE active=1 AND id IN (${ids.map(()=>"?").join(",")})`).all(...ids);
  const map = new Map(products.map(p => [p.id,p]));
  return items.map(x => {
    const p = map.get(Number(x.id)), qty = Number(x.qty);
    if (!p || !Number.isInteger(qty) || qty < 1 || qty > 10 || qty > p.stock) throw new Error("A product is unavailable or quantity is invalid.");
    return { id:p.id, name:p.name, price:p.price, qty, lineTotal:p.price*qty };
  });
}
function createOrder(customer, items, method, paymentStatus, razorOrderId=null) {
  const total = items.reduce((s,x)=>s+x.lineTotal,0);
  const result = db.prepare(`INSERT INTO orders(customer_name,phone,address,pincode,payment_method,payment_status,total,items_json,razorpay_order_id)
    VALUES(?,?,?,?,?,?,?,?,?)`).run(customer.name.trim(),customer.phone,customer.address.trim(),customer.pincode,method,paymentStatus,total,JSON.stringify(items),razorOrderId);
  return { id: Number(result.lastInsertRowid), total };
}

app.post("/api/orders/cod", (req,res) => {
  try {
    const { customer, items } = req.body;
    if (!validateCustomer(customer)) return res.status(400).json({error:"Enter a valid name, 10-digit Indian mobile number, address and 6-digit PIN code."});
    const clean = getOrderItems(items);
    const order = createOrder(customer,clean,"COD","pending");
    res.json({ok:true,orderId:order.id,total:order.total});
  } catch(e) { res.status(400).json({error:e.message || "Could not place order."}); }
});

app.post("/api/payments/create-order", async (req,res) => {
  try {
    if (!razorpayReady) return res.status(503).json({error:"Online UPI checkout is not configured yet. Use Cash on Delivery or add Razorpay API keys."});
    const { customer, items } = req.body;
    if (!validateCustomer(customer)) return res.status(400).json({error:"Please complete valid delivery details."});
    const clean = getOrderItems(items);
    const total = clean.reduce((s,x)=>s+x.lineTotal,0);
    const rpOrder = await razorpay.orders.create({amount:total*100,currency:"INR",receipt:`axial_${Date.now()}`,notes:{store:"Axial Store"}});
    const local = createOrder(customer,clean,"UPI","created",rpOrder.id);
    res.json({keyId:process.env.RAZORPAY_KEY_ID,razorpayOrderId:rpOrder.id,amount:total*100,currency:"INR",localOrderId:local.id});
  } catch(e) { res.status(400).json({error:e.message || "Could not start payment."}); }
});

app.post("/api/payments/verify", (req,res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature, localOrderId } = req.body;
    if (!razorpayReady) return res.status(503).json({error:"Payment gateway is not configured."});
    const expected = crypto.createHmac("sha256",process.env.RAZORPAY_KEY_SECRET)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`).digest("hex");
    const a = Buffer.from(expected), b = Buffer.from(String(razorpay_signature || ""));
    if (a.length !== b.length || !crypto.timingSafeEqual(a,b)) return res.status(400).json({error:"Payment verification failed."});
    const result = db.prepare("UPDATE orders SET payment_status='paid', order_status='confirmed' WHERE id=? AND razorpay_order_id=?")
      .run(Number(localOrderId),razorpay_order_id);
    if (!result.changes) return res.status(404).json({error:"Order not found."});
    res.json({ok:true,orderId:Number(localOrderId)});
  } catch(e) { res.status(400).json({error:"Could not verify payment."}); }
});

// Basic admin API. Keep ADMIN_KEY private; call from a trusted admin tool only.
app.get("/api/admin/orders", (req,res) => {
  if (!process.env.ADMIN_KEY || req.get("x-admin-key") !== process.env.ADMIN_KEY) return res.sendStatus(401);
  const orders = db.prepare("SELECT id,customer_name,phone,address,pincode,payment_method,payment_status,order_status,total,items_json,created_at FROM orders ORDER BY id DESC LIMIT 200").all();
  res.json(orders);
});
app.post("/api/admin/products", (req,res) => {
  if (!process.env.ADMIN_KEY || req.get("x-admin-key") !== process.env.ADMIN_KEY) return res.sendStatus(401);
  const {name,category,description,price,image,stock} = req.body;
  if (!name || !category || !Number.isInteger(Number(price)) || Number(price)<0) return res.status(400).json({error:"Name, category and valid price are required."});
  const r = db.prepare("INSERT INTO products(name,category,description,price,image,stock) VALUES(?,?,?,?,?,?)")
    .run(String(name).slice(0,100),String(category).slice(0,60),String(description||"").slice(0,500),Number(price),String(image||"").slice(0,1000),Math.max(0,Number(stock)||0));
  res.json({ok:true,id:Number(r.lastInsertRowid)});
});

app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
app.listen(PORT,()=>console.log(`Axial Store running at ${process.env.BASE_URL || `http://localhost:${PORT}`}`));
