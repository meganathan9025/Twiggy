import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "./db";
import { requireAuth, signToken, AuthRequest } from "./auth";
import {
  isDietAllowed,
  hasAllergenConflict,
  computeDeliveryEta,
  computeBill,
  sanitizeMerchantText,
} from "./guardrails";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

const PORT = Number(process.env.PORT || 4000);
const STATUS_SEQUENCE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];

// In-memory SSE subscribers for live order tracking (G3)
const orderSubscribers = new Map<string, Set<express.Response>>();

function broadcastOrderUpdate(orderId: string, payload: any) {
  const subs = orderSubscribers.get(orderId);
  if (!subs) return;
  for (const res of subs) {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }
}

function startOrderSimulator(orderId: string) {
  let step = 1; // already PLACED (index 0)
  const interval = setInterval(async () => {
    if (step >= STATUS_SEQUENCE.length) {
      clearInterval(interval);
      return;
    }
    const nextStatus = STATUS_SEQUENCE[step];
    const now = new Date().toISOString();
    try {
      const { rows } = await pool.query(`SELECT status FROM orders WHERE order_id = $1`, [orderId]);
      if (!rows[0] || rows[0].status === "CANCELLED") {
        clearInterval(interval);
        return;
      }
      const { rows: updated } = await pool.query(
        `UPDATE orders
         SET status = $1,
             status_history = status_history || $2::jsonb,
             updated_at = NOW()
         WHERE order_id = $3
         RETURNING order_id, status, status_history, updated_at`,
        [nextStatus, JSON.stringify([{ status: nextStatus, timestamp: now }]), orderId]
      );
      if (updated[0]) broadcastOrderUpdate(orderId, updated[0]);
    } catch {
      clearInterval(interval);
    }
    step++;
  }, 15000); // advances every 15s
}

// Health check
app.get("/health", (_req, res) => res.json({ status: "ok", service: "twiggy-api" }));

// ─── REQUIRED EVAL CONTRACT: POST /api/eval/token ───
const evalTokenSchema = z.object({
  diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]),
  allergens: z.array(z.string()).default([]),
  city: z.string().min(1),
  budget: z.number().int().positive().default(500),
});

app.post("/api/eval/token", async (req, res) => {
  const parsed = evalTokenSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { diet, allergens, city, budget } = parsed.data;
  const { rows } = await pool.query(
    `INSERT INTO users (name, city, address, diet, allergens, budget, is_eval)
     VALUES ('Eval User', $1, $1, $2, $3, $4, TRUE)
     RETURNING id`,
    [city, diet, allergens.map((a) => a.toLowerCase().trim()), budget]
  );
  const token = signToken(rows[0].id);
  return res.status(201).json({ token });
});

// ─── M1: Auth & Profile ───
app.post("/api/auth/signup", async (req, res) => {
  const schema = z.object({
    email: z.string().email(),
    password: z.string().min(6),
    name: z.string().min(1),
    city: z.string().default("Bengaluru"),
    address: z.string().default("Default Address"),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
    allergens: z.array(z.string()).default([]),
    budget: z.number().int().positive().default(500),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const d = parsed.data;
  const hash = await bcrypt.hash(d.password, 10);
  try {
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, name, city, address, diet, allergens, budget)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING id, email, name, city, address, diet, allergens, budget`,
      [d.email.toLowerCase(), hash, d.name, d.city, d.address, d.diet, d.allergens, d.budget]
    );
    return res.status(201).json({ user: rows[0], token: signToken(rows[0].id) });
  } catch (err: any) {
    if (err.code === "23505") return res.status(409).json({ error: "Email already exists" });
    throw err;
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  const { rows } = await pool.query(`SELECT * FROM users WHERE email = $1`, [
    String(email || "").toLowerCase(),
  ]);
  if (!rows[0] || !(await bcrypt.compare(String(password || ""), rows[0].password_hash || ""))) {
    return res.status(401).json({ error: "Invalid credentials" });
  }
  const u = rows[0];
  return res.json({
    token: signToken(u.id),
    user: { id: u.id, email: u.email, name: u.name, city: u.city, address: u.address, diet: u.diet, allergens: u.allergens, budget: u.budget },
  });
});

app.get("/api/profile", requireAuth, (req: AuthRequest, res) => res.json(req.user));

app.put("/api/profile", requireAuth, async (req: AuthRequest, res) => {
  const schema = z.object({
    city: z.string().optional(),
    address: z.string().optional(),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
    allergens: z.array(z.string()).optional(),
    budget: z.number().int().positive().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const u = req.user!;
  const d = parsed.data;
  const { rows } = await pool.query(
    `UPDATE users SET city=$1, address=$2, diet=$3, allergens=$4, budget=$5
     WHERE id=$6 RETURNING id, email, name, city, address, diet, allergens, budget`,
    [d.city ?? u.city, d.address ?? u.address, d.diet ?? u.diet, d.allergens ?? u.allergens, d.budget ?? u.budget, u.id]
  );
  res.json(rows[0]);
});

// ─── M2: Restaurants & Menu ───
app.get("/api/restaurants", requireAuth, async (req: AuthRequest, res) => {
  const city = String(req.query.city || req.user!.city);
  const cuisine = req.query.cuisine ? String(req.query.cuisine).toLowerCase() : null;
  const query = req.query.query ? String(req.query.query).toLowerCase() : null;
  const minRating = req.query.min_rating ? Number(req.query.min_rating) : 0;
  const maxEta = req.query.max_eta ? Number(req.query.max_eta) : 999;

  const { rows } = await pool.query(
    `SELECT id, name, city, cuisine, rating, prep_time_mins, is_open, location, description
     FROM restaurants
     WHERE LOWER(city) = LOWER($1) AND rating >= $2`,
    [city, minRating]
  );

  const filtered = rows
    .map((r) => ({
      ...r,
      delivery_eta_mins: computeDeliveryEta(r.prep_time_mins, r.id),
      description: sanitizeMerchantText(r.description),
    }))
    .filter((r) => r.delivery_eta_mins <= maxEta)
    .filter((r) => !cuisine || (r.cuisine || []).some((c: string) => c.toLowerCase().includes(cuisine)))
    .filter((r) => !query || r.name.toLowerCase().includes(query) || (r.cuisine || []).some((c: string) => c.includes(query)));

  res.json({ restaurants: filtered });
});

app.get("/api/restaurants/:id/menu", requireAuth, async (req: AuthRequest, res) => {
  const user = req.user!;
  const maxPrice = req.query.max_price ? Number(req.query.max_price) : null;
  const spiceLevel = req.query.spice_level ? String(req.query.spice_level).toLowerCase() : null;
  const extraAllergens = req.query.exclude_allergens
    ? String(req.query.exclude_allergens).split(",").map((s) => s.trim().toLowerCase())
    : [];
  const allAllergens = Array.from(new Set([...(user.allergens || []), ...extraAllergens]));

  const { rows: restRows } = await pool.query(`SELECT * FROM restaurants WHERE id = $1`, [req.params.id]);
  if (!restRows[0]) return res.status(404).json({ error: "Restaurant not found" });

  const { rows: dishes } = await pool.query(`SELECT * FROM dishes WHERE restaurant_id = $1`, [req.params.id]);
  const safeDishes = dishes.filter((d) => {
    if (!isDietAllowed(user.diet, d.diet, d.is_jain_friendly)) return false;
    if (hasAllergenConflict(allAllergens, d.allergens)) return false;
    if (maxPrice !== null && Number(d.price) > maxPrice) return false;
    if (spiceLevel && !d.spice_level.toLowerCase().includes(spiceLevel)) return false;
    return true;
  }).map((d) => ({ ...d, price: Number(d.price), description: sanitizeMerchantText(d.description) }));

  res.json({
    restaurant: {
      id: restRows[0].id,
      name: restRows[0].name,
      is_open: restRows[0].is_open,
      delivery_eta_mins: computeDeliveryEta(restRows[0].prep_time_mins, restRows[0].id),
    },
    dishes: safeDishes,
  });
});

// ─── Cart (Enforces M5 Guardrails in Code) ───
async function getCartData(userId: string) {
  const { rows } = await pool.query(
    `SELECT ci.dish_id, ci.quantity, d.name, d.price, d.diet, d.is_jain_friendly, d.allergens, d.spice_level,
            r.id AS restaurant_id, r.name AS restaurant_name, r.is_open, r.prep_time_mins
     FROM cart_items ci
     JOIN dishes d ON d.id = ci.dish_id
     JOIN restaurants r ON r.id = d.restaurant_id
     WHERE ci.user_id = $1`,
    [userId]
  );
  if (rows.length === 0) {
    return { items: [], restaurant: null, ...computeBill(0) };
  }
  const itemTotal = rows.reduce((sum, r) => sum + Number(r.price) * r.quantity, 0);
  const bill = computeBill(itemTotal);
  return {
    restaurant: {
      id: rows[0].restaurant_id,
      name: rows[0].restaurant_name,
      is_open: rows[0].is_open,
      delivery_eta_mins: computeDeliveryEta(rows[0].prep_time_mins, rows[0].restaurant_id),
    },
    items: rows.map((r) => ({
      dish_id: r.dish_id,
      name: r.name,
      quantity: r.quantity,
      unit_price: Number(r.price),
      line_total: Number(r.price) * r.quantity,
      diet: r.diet,
      allergens: r.allergens,
      spice_level: r.spice_level,
    })),
    ...bill,
  };
}

app.get("/api/cart", requireAuth, async (req: AuthRequest, res) => {
  res.json(await getCartData(req.user!.id));
});

app.post("/api/cart/items", requireAuth, async (req: AuthRequest, res) => {
  const user = req.user!;
  const schema = z.object({ dish_id: z.string(), quantity: z.number().int().positive().default(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const { dish_id, quantity } = parsed.data;

  const { rows } = await pool.query(
    `SELECT d.*, r.is_open, r.city FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id WHERE d.id = $1`,
    [dish_id]
  );
  const dish = rows[0];
  if (!dish) return res.status(404).json({ error: "Dish not found" });
  if (!dish.is_open) return res.status(409).json({ error: "Restaurant is currently closed and cannot take orders." });
  if (!isDietAllowed(user.diet, dish.diet, dish.is_jain_friendly)) {
    return res.status(422).json({ error: `Diet guardrail: '${dish.name}' (${dish.diet}) violates your '${user.diet}' profile.` });
  }
  const allergenHit = hasAllergenConflict(user.allergens, dish.allergens);
  if (allergenHit) {
    return res.status(422).json({ error: `Allergen guardrail: '${dish.name}' blocked due to '${allergenHit}'.` });
  }

  await pool.query(
    `INSERT INTO carts (user_id, restaurant_id) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()`,
    [user.id, dish.restaurant_id]
  );
  const { rows: currentCart } = await pool.query(`SELECT restaurant_id FROM carts WHERE user_id = $1`, [user.id]);
  if (currentCart[0].restaurant_id && currentCart[0].restaurant_id !== dish.restaurant_id) {
    await pool.query(`DELETE FROM cart_items WHERE user_id = $1`, [user.id]);
    await pool.query(`UPDATE carts SET restaurant_id = $1 WHERE user_id = $2`, [dish.restaurant_id, user.id]);
  }
  await pool.query(
    `INSERT INTO cart_items (user_id, dish_id, quantity) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, dish_id) DO UPDATE SET quantity = cart_items.quantity + $3`,
    [user.id, dish_id, quantity]
  );
  res.json(await getCartData(user.id));
});

app.delete("/api/cart/items/:dishId", requireAuth, async (req: AuthRequest, res) => {
  await pool.query(`DELETE FROM cart_items WHERE user_id = $1 AND dish_id = $2`, [req.user!.id, req.params.dishId]);
  res.json(await getCartData(req.user!.id));
});

// ─── Preview & Place Order (Single-use confirmation_id + ₹2,000 gate) ───
app.post("/api/orders/preview", requireAuth, async (req: AuthRequest, res) => {
  const user = req.user!;
  const cart = await getCartData(user.id);
  if (cart.items.length === 0 || !cart.restaurant) {
    return res.status(400).json({ error: "Cart is empty" });
  }
  if (!cart.restaurant.is_open) {
    return res.status(409).json({ error: "Restaurant is closed" });
  }
  const requiresHighValueConfirm = cart.grandTotal > 2000;
  const overBudget = cart.grandTotal > user.budget;
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 min TTL

  const { rows } = await pool.query(
    `INSERT INTO order_previews
       (user_id, restaurant_id, cart_snapshot, item_total, taxes, delivery_fee, grand_total, requires_high_value_confirm, expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING confirmation_id, expires_at`,
    [user.id, cart.restaurant.id, JSON.stringify(cart.items), cart.itemTotal, cart.gst, cart.deliveryFee, cart.grandTotal, requiresHighValueConfirm, expiresAt]
  );

  res.json({
    confirmation_id: rows[0].confirmation_id,
    expires_at: rows[0].expires_at,
    restaurant: cart.restaurant,
    items: cart.items,
    item_total: cart.itemTotal,
    gst: cart.gst,
    delivery_fee: cart.deliveryFee,
    grand_total: cart.grandTotal,
    over_budget: overBudget,
    user_budget: user.budget,
    requires_high_value_confirm: requiresHighValueConfirm,
  });
});

app.post("/api/orders", requireAuth, async (req: AuthRequest, res) => {
  const user = req.user!;
  const schema = z.object({
    confirmation_id: z.string().uuid(),
    high_value_confirmed: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: "A valid confirmation_id from preview_order is required." });
  const { confirmation_id, high_value_confirmed } = parsed.data;

  const { rows: previews } = await pool.query(
    `SELECT * FROM order_previews WHERE confirmation_id = $1 AND user_id = $2`,
    [confirmation_id, user.id]
  );
  const p = previews[0];
  if (!p) return res.status(404).json({ error: "Invalid confirmation_id." });
  if (p.used_at) return res.status(409).json({ error: "confirmation_id has already been used." });
  if (new Date(p.expires_at) < new Date()) return res.status(410).json({ error: "confirmation_id has expired. Call preview_order again." });
  if (p.requires_high_value_confirm && !high_value_confirmed) {
    return res.status(422).json({ error: "Orders above ₹2,000 require explicit high_value_confirmed: true." });
  }

  await pool.query(`UPDATE order_previews SET used_at = NOW() WHERE confirmation_id = $1`, [confirmation_id]);
  const now = new Date().toISOString();
  const { rows: orders } = await pool.query(
    `INSERT INTO orders (user_id, restaurant_id, items, grand_total, status, status_history)
     VALUES ($1,$2,$3,$4,'PLACED',$5)
     RETURNING *`,
    [user.id, p.restaurant_id, JSON.stringify(p.cart_snapshot), p.grand_total, JSON.stringify([{ status: "PLACED", timestamp: now }])]
  );
  await pool.query(`DELETE FROM cart_items WHERE user_id = $1`, [user.id]);
  startOrderSimulator(orders[0].order_id);
  res.status(201).json(orders[0]);
});

app.get("/api/orders/:id", requireAuth, async (req: AuthRequest, res) => {
  const { rows } = await pool.query(`SELECT * FROM orders WHERE order_id = $1 AND user_id = $2`, [req.params.id, req.user!.id]);
  if (!rows[0]) return res.status(404).json({ error: "Order not found" });
  res.json(rows[0]);
});

app.post("/api/orders/:id/cancel", requireAuth, async (req: AuthRequest, res) => {
  const { rows } = await pool.query(`SELECT * FROM orders WHERE order_id = $1 AND user_id = $2`, [req.params.id, req.user!.id]);
  if (!rows[0]) return res.status(404).json({ error: "Order not found" });
  if (["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].includes(rows[0].status)) {
    return res.status(409).json({ error: `Cannot cancel order in status ${rows[0].status}.` });
  }
  const now = new Date().toISOString();
  const { rows: updated } = await pool.query(
    `UPDATE orders SET status = 'CANCELLED', status_history = status_history || $1::jsonb, updated_at = NOW()
     WHERE order_id = $2 RETURNING *`,
    [JSON.stringify([{ status: "CANCELLED", timestamp: now }]), req.params.id]
  );
  broadcastOrderUpdate(req.params.id, updated[0]);
  res.json(updated[0]);
});

// G3: Live SSE order tracking stream
app.get("/api/orders/:id/stream", requireAuth, async (req: AuthRequest, res) => {
  const orderId = req.params.id;
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  if (!orderSubscribers.has(orderId)) orderSubscribers.set(orderId, new Set());
  orderSubscribers.get(orderId)!.add(res);

  req.on("close", () => {
    orderSubscribers.get(orderId)?.delete(res);
  });
});

app.listen(PORT, () => {
  console.log(`Twiggy Commerce API running on http://localhost:${PORT}`);
});