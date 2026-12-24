CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Users (M1 + Eval Token)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  password_hash TEXT,
  name TEXT NOT NULL DEFAULT 'Twiggy User',
  city TEXT NOT NULL DEFAULT 'Bengaluru',
  address TEXT NOT NULL DEFAULT 'Default Address',
  diet TEXT NOT NULL CHECK (diet IN ('veg', 'nonveg', 'jain', 'eggetarian')) DEFAULT 'veg',
  allergens TEXT[] NOT NULL DEFAULT '{}',
  budget INTEGER NOT NULL DEFAULT 500,
  is_eval BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Restaurants (120 from dataset)
CREATE TABLE IF NOT EXISTS restaurants (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  cuisine TEXT[] NOT NULL DEFAULT '{}',
  rating NUMERIC(2,1) NOT NULL DEFAULT 4.0,
  prep_time_mins INTEGER NOT NULL DEFAULT 20,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  location TEXT,
  description TEXT NOT NULL DEFAULT ''
);

-- 3. Dishes (3,000 from dataset)
CREATE TABLE IF NOT EXISTS dishes (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  cuisine TEXT,
  diet TEXT NOT NULL CHECK (diet IN ('veg', 'nonveg', 'jain', 'eggetarian')),
  is_jain_friendly BOOLEAN NOT NULL DEFAULT FALSE,
  spice_level TEXT NOT NULL DEFAULT 'medium',
  allergens TEXT[],
  price NUMERIC(10,2) NOT NULL,
  prep_time_mins INTEGER NOT NULL DEFAULT 15,
  rating NUMERIC(2,1) NOT NULL DEFAULT 4.0,
  description TEXT NOT NULL DEFAULT ''
);

-- 4. Carts & Cart Items (One active cart per user)
CREATE TABLE IF NOT EXISTS carts (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT REFERENCES restaurants(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id UUID NOT NULL REFERENCES carts(user_id) ON DELETE CASCADE,
  dish_id TEXT NOT NULL REFERENCES dishes(id),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  PRIMARY KEY (user_id, dish_id)
);

-- 5. Order Previews (Single-use, time-limited confirmation_id)
CREATE TABLE IF NOT EXISTS order_previews (
  confirmation_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  cart_snapshot JSONB NOT NULL,
  item_total NUMERIC(10,2) NOT NULL,
  taxes NUMERIC(10,2) NOT NULL,
  delivery_fee NUMERIC(10,2) NOT NULL,
  grand_total NUMERIC(10,2) NOT NULL,
  requires_high_value_confirm BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Orders (Lifecycle Simulator)
CREATE TABLE IF NOT EXISTS orders (
  order_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  restaurant_id TEXT NOT NULL REFERENCES restaurants(id),
  items JSONB NOT NULL,
  grand_total NUMERIC(10,2) NOT NULL,
  status TEXT NOT NULL CHECK (
    status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED')
  ) DEFAULT 'PLACED',
  status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Helpful indexes for fast filtering
CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
CREATE INDEX IF NOT EXISTS idx_dishes_diet ON dishes(diet);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);