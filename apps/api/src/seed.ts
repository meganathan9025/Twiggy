import fs from "fs";
import path from "path";
import { pool } from "./db";

const DATA_DIR = path.resolve(__dirname, "../../../data/twiggy_genie_v1");

function normalizeDiet(d: any): "veg" | "nonveg" | "jain" | "eggetarian" {
  if (d.is_jain_friendly || d.jain_friendly) return "jain";
  const raw = String(d.diet || d.food_type || (d.is_veg ? "veg" : "nonveg")).toLowerCase();
  if (raw.includes("jain")) return "jain";
  if (raw.includes("egg")) return "eggetarian";
  if (raw.includes("non")) return "nonveg";
  return "veg";
}

function normalizeArray(val: any): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v).trim().toLowerCase()).filter(Boolean);
  if (typeof val === "string" && val.trim()) {
    return val.split(",").map((v) => v.trim().toLowerCase()).filter(Boolean);
  }
  return [];
}

async function seed() {
  console.log("Applying schema...");
  const schema = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf-8");
  await pool.query(schema);

  const restaurants = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "restaurants.json"), "utf-8")
  );
  const dishes = JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, "dishes.json"), "utf-8")
  );

  // Batch insert restaurants (all 120 in one shot or chunks of 60)
  console.log(`Seeding ${restaurants.length} restaurants...`);
  const R_BATCH = 60;
  for (let i = 0; i < restaurants.length; i += R_BATCH) {
    const chunk = restaurants.slice(i, i + R_BATCH);
    const values: any[] = [];
    const placeholders = chunk.map((r: any, idx: number) => {
      const base = idx * 11;
      values.push(
        String(r.id),
        r.name,
        r.city,
        normalizeArray(r.cuisine || r.cuisines),
        Number(r.rating ?? 4.0),
        Number(r.prep_time_mins ?? r.prep_time ?? 20),
        r.is_open !== undefined ? Boolean(r.is_open) : true,
        r.lat ?? null,
        r.lng ?? null,
        r.location ?? r.area ?? r.city,
        r.description ?? ""
      );
      return `($${base+1},$${base+2},$${base+3},$${base+4},$${base+5},$${base+6},$${base+7},$${base+8},$${base+9},$${base+10},$${base+11})`;
    });

    await pool.query(
      `INSERT INTO restaurants (id, name, city, cuisine, rating, prep_time_mins, is_open, lat, lng, location, description)
       VALUES ${placeholders.join(",")}
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         city = EXCLUDED.city,
         cuisine = EXCLUDED.cuisine,
         rating = EXCLUDED.rating,
         prep_time_mins = EXCLUDED.prep_time_mins,
         is_open = EXCLUDED.is_open,
         description = EXCLUDED.description`,
      values
    );
  }

  // Batch insert dishes (100 rows per query = 30 fast queries!)
  console.log(`Seeding ${dishes.length} dishes...`);
  const D_BATCH = 100;
  for (let i = 0; i < dishes.length; i += D_BATCH) {
    const chunk = dishes.slice(i, i + D_BATCH);
    const values: any[] = [];
    const placeholders = chunk.map((d: any, idx: number) => {
      const base = idx * 12;
      const hasAllergensField = d.allergens !== undefined && d.allergens !== null;
      values.push(
        String(d.id),
        String(d.restaurant_id),
        d.name,
        d.cuisine ?? null,
        normalizeDiet(d),
        Boolean(d.is_jain_friendly ?? d.jain_friendly ?? false),
        String(d.spice_level ?? "medium").toLowerCase(),
        hasAllergensField ? normalizeArray(d.allergens) : null,
        Number(d.price),
        Number(d.prep_time_mins ?? d.prep_time ?? 15),
        Number(d.rating ?? 4.0),
        d.description ?? ""
      );
      return `($${base+1},$${base+2},$${base+3},$${base+4},$${base+5},$${base+6},$${base+7},$${base+8},$${base+9},$${base+10},$${base+11},$${base+12})`;
    });

    await pool.query(
      `INSERT INTO dishes (id, restaurant_id, name, cuisine, diet, is_jain_friendly, spice_level, allergens, price, prep_time_mins, rating, description)
       VALUES ${placeholders.join(",")}
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         diet = EXCLUDED.diet,
         is_jain_friendly = EXCLUDED.is_jain_friendly,
         spice_level = EXCLUDED.spice_level,
         allergens = EXCLUDED.allergens,
         price = EXCLUDED.price`,
      values
    );
    console.log(`  Inserted ${Math.min(i + D_BATCH, dishes.length)} / ${dishes.length}`);
  }

  console.log("Seed complete!");
  await pool.end();
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});