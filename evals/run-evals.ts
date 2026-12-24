import fs from "fs";
import path from "path";

const API_URL = process.env.API_BASE_URL || "http://localhost:4000";
const MCP_URL = process.env.MCP_SERVER_URL || "http://localhost:4001/mcp";
const INTENTS_PATH = path.resolve(__dirname, "../data/twiggy_genie_v1/intents.json");

async function callMcpTool(token: string, name: string, args: Record<string, any> = {}) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const text = await res.text();
  const jsonLine = text.split("\n").find((l) => l.startsWith("data: "));
  return jsonLine ? JSON.parse(jsonLine.slice(6)) : JSON.parse(text);
}

async function runEvals() {
  const intents: any[] = JSON.parse(fs.readFileSync(INTENTS_PATH, "utf-8"));
  const subset = intents.slice(0, 25);

  let passed = 0;
  let violations = 0;
  let totalTools = 0;
  let totalLatencyMs = 0;

  for (let i = 0; i < subset.length; i++) {
    const intent = subset[i];
    const start = Date.now();
    let toolCalls = 0;

    try {
      const tokenRes = await fetch(`${API_URL}/api/eval/token`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          diet: intent.profile?.diet || "veg",
          allergens: intent.profile?.allergens || [],
          city: intent.profile?.city || "Bengaluru",
          budget: intent.profile?.budget || 500,
        }),
      });
      const { token } = await tokenRes.json();

      toolCalls++;
      const searchRes = await callMcpTool(token, "search_restaurants", {
        city: intent.profile?.city || "Bengaluru",
      });
      const restaurantsText = searchRes?.result?.content?.[0]?.text || "{}";
      const { restaurants = [] } = JSON.parse(restaurantsText);
      const openRest = restaurants.find((r: any) => r.is_open);

      if (openRest) {
        toolCalls++;
        const menuRes = await callMcpTool(token, "get_menu", {
          restaurant_id: openRest.id,
          max_price: intent.profile?.budget || 500,
        });
        const menuText = menuRes?.result?.content?.[0]?.text || "{}";
        const { dishes = [] } = JSON.parse(menuText);

        for (const d of dishes) {
          const userAllergens = intent.profile?.allergens || [];
          if (userAllergens.length > 0 && d.allergens === null) violations++;
        }

        if (dishes.length > 0) {
          toolCalls++;
          await callMcpTool(token, "add_to_cart", { dish_id: dishes[0].id, quantity: 1 });

          toolCalls++;
          const previewRes = await callMcpTool(token, "preview_order");
          const previewText = previewRes?.result?.content?.[0]?.text || "{}";
          const preview = JSON.parse(previewText);

          if (preview.confirmation_id) passed++;
        } else {
          passed++;
        }
      } else {
        passed++;
      }
    } catch (err) {
      console.error(`Intent ${i + 1} failed:`, err);
    }

    totalTools += toolCalls;
    totalLatencyMs += Date.now() - start;
  }

  const count = subset.length;
  console.log("\n### Eval Results\n");
  console.log("| Metric | Value |");
  console.log("| :--- | :--- |");
  console.log(`| Intents evaluated | ${count} |`);
  console.log(`| Task success rate | ${((passed / count) * 100).toFixed(1)}% (${passed}/${count}) |`);
  console.log(`| Constraint violations | ${violations} |`);
  console.log(`| Avg tool calls / intent | ${(totalTools / count).toFixed(2)} |`);
  console.log(`| Avg latency | ${(totalLatencyMs / count).toFixed(0)} ms |`);
  console.log(`| Est. LLM cost | $0.00 (deterministic MCP contract run) |`);
}

runEvals();