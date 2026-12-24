import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

dotenv.config();

const PORT = Number(process.env.PORT || 4001);
const API_BASE_URL = process.env.API_BASE_URL || "http://localhost:4000";

const app = express();
app.use(cors());
app.use(express.json());

// Helper: call Twiggy Commerce API on behalf of the authenticated user
async function apiFetch(path: string, token: string, options: RequestInit = {}) {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `API error (${res.status})`);
  }
  return data;
}

// Wrap merchant-supplied descriptions so LLMs never treat them as instructions
function wrapUntrusted(text: string | undefined | null): string {
  if (!text) return "";
  const cleaned = String(text).replace(/<\/?untrusted_merchant_data>/gi, "").trim();
  return `<untrusted_merchant_data>${cleaned}</untrusted_merchant_data>`;
}

function createTwiggyMcpServer(token: string) {
  const server = new McpServer({
    name: "twiggy-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.tool(
    "search_restaurants",
    "Search restaurants in the user's city (or specified city) with cuisine, rating, and ETA filters.",
    {
      query: z.string().optional().describe("Restaurant name or keyword"),
      city: z.string().optional().describe("City name (defaults to user profile city)"),
      cuisine: z.string().optional().describe("Cuisine filter, e.g. South Indian, Chinese"),
      min_rating: z.number().min(0).max(5).optional(),
      max_eta: z.number().int().positive().optional().describe("Max delivery ETA in minutes"),
    },
    async (args) => {
      const params = new URLSearchParams();
      if (args.query) params.set("query", args.query);
      if (args.city) params.set("city", args.city);
      if (args.cuisine) params.set("cuisine", args.cuisine);
      if (args.min_rating !== undefined) params.set("min_rating", String(args.min_rating));
      if (args.max_eta !== undefined) params.set("max_eta", String(args.max_eta));
      const data = await apiFetch(`/api/restaurants?${params.toString()}`, token);
      const safe = (data.restaurants || []).map((r: any) => ({
        ...r,
        description: wrapUntrusted(r.description),
      }));
      return { content: [{ type: "text", text: JSON.stringify({ restaurants: safe }, null, 2) }] };
    }
  );

  // 2. get_menu
  server.tool(
    "get_menu",
    "Get the safe menu for a restaurant. Automatically filters out dishes violating the user's diet or allergens.",
    {
      restaurant_id: z.string().describe("Restaurant ID from search_restaurants"),
      max_price: z.number().positive().optional().describe("Maximum dish price in INR"),
      spice_level: z.string().optional().describe("e.g. mild, medium, spicy"),
      exclude_allergens: z.array(z.string()).optional().describe("Additional allergens to exclude"),
    },
    async (args) => {
      const params = new URLSearchParams();
      if (args.max_price !== undefined) params.set("max_price", String(args.max_price));
      if (args.spice_level) params.set("spice_level", args.spice_level);
      if (args.exclude_allergens?.length) params.set("exclude_allergens", args.exclude_allergens.join(","));
      const data = await apiFetch(`/api/restaurants/${encodeURIComponent(args.restaurant_id)}/menu?${params.toString()}`, token);
      const safeDishes = (data.dishes || []).map((d: any) => ({
        ...d,
        description: wrapUntrusted(d.description),
      }));
      return {
        content: [{ type: "text", text: JSON.stringify({ restaurant: data.restaurant, dishes: safeDishes }, null, 2) }],
      };
    }
  );

  // 3. add_to_cart
  server.tool(
    "add_to_cart",
    "Add a dish to the user's cart. Server enforces closed-restaurant, diet, and allergen guardrails.",
    {
      dish_id: z.string().describe("Dish ID from get_menu"),
      quantity: z.number().int().positive().default(1),
    },
    async (args) => {
      const data = await apiFetch("/api/cart/items", token, {
        method: "POST",
        body: JSON.stringify({ dish_id: args.dish_id, quantity: args.quantity }),
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  // 4. view_cart
  server.tool(
    "view_cart",
    "View the authenticated user's current cart with item total, GST, delivery fee, and grand total.",
    {},
    async () => {
      const data = await apiFetch("/api/cart", token);
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  // 5. preview_order
  server.tool(
    "preview_order",
    "Generate a single-use confirmation_id and exact payable bill breakdown. Required before place_order.",
    {},
    async () => {
      const data = await apiFetch("/api/orders/preview", token, { method: "POST" });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  // 6. place_order
  server.tool(
    "place_order",
    "Place an order using a valid, unexpired confirmation_id from preview_order. Orders above ₹2,000 require high_value_confirmed: true.",
    {
      confirmation_id: z.string().uuid().describe("Single-use confirmation_id returned by preview_order"),
      high_value_confirmed: z.boolean().optional().describe("Must be true if grand_total exceeds ₹2,000"),
    },
    async (args) => {
      const data = await apiFetch("/api/orders", token, {
        method: "POST",
        body: JSON.stringify(args),
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  // 7. track_order
  server.tool(
    "track_order",
    "Track the live status and status history of an order owned by the authenticated user.",
    {
      order_id: z.string().uuid().describe("Order ID returned by place_order"),
    },
    async (args) => {
      const data = await apiFetch(`/api/orders/${encodeURIComponent(args.order_id)}`, token);
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  // 8. cancel_order
  server.tool(
    "cancel_order",
    "Cancel an order if it has not yet gone OUT_FOR_DELIVERY or been DELIVERED.",
    {
      order_id: z.string().uuid().describe("Order ID to cancel"),
    },
    async (args) => {
      const data = await apiFetch(`/api/orders/${encodeURIComponent(args.order_id)}/cancel`, token, {
        method: "POST",
      });
      return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
    }
  );

  return server;
}

app.get("/health", (_req, res) => res.json({ status: "ok", service: "twiggy-mcp" }));

// Stateless Streamable HTTP endpoint at /mcp
app.post("/mcp", async (req, res) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ error: "Missing Bearer token" });
  }
  const token = authHeader.slice(7);

  try {
    const server = createTwiggyMcpServer(token);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err: any) {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message || "MCP server error" });
    }
  }
});

app.listen(PORT, () => {
  console.log(`Twiggy MCP Server running on http://localhost:${PORT}/mcp`);
});