"use client";
import ReactMarkdown from "react-markdown";
import { useState, useEffect, useCallback } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";

const API_URL = "http://localhost:4000";

export default function GeniePage() {
  const [token, setToken] = useState<string>("");
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">("veg");
  const [allergens, setAllergens] = useState<string>("peanuts");
  const [city, setCity] = useState<string>("Bengaluru");
  const [budget, setBudget] = useState<number>(500);
  const [cart, setCart] = useState<any>(null);
  const [input, setInput] = useState<string>("");
  const [listening, setListening] = useState(false);

  const createSession = useCallback(async () => {
    const res = await fetch(`${API_URL}/api/eval/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        diet,
        allergens: allergens.split(",").map((a) => a.trim()).filter(Boolean),
        city,
        budget: Number(budget),
      }),
    });
    const data = await res.json();
    if (data.token) {
      setToken(data.token);
      setCart(null);
    }
  }, [diet, allergens, city, budget]);

  useEffect(() => {
    createSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshCart = useCallback(async () => {
    if (!token) return;
    const res = await fetch(`${API_URL}/api/cart`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.ok) setCart(await res.json());
  }, [token]);

  const { messages, sendMessage, status } = useChat({
    transport: new DefaultChatTransport({
      api: "/api/chat",
      body: { token },
    }),
    onFinish: () => {
      refreshCart();
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !token) return;
    sendMessage({ text: input });
    setInput("");
  };

  // Bonus: Voice input using browser Web Speech API
  const toggleVoice = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      alert("Speech recognition is not supported in this browser.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.onstart = () => setListening(true);
    recognition.onend = () => setListening(false);
    recognition.onresult = (event: any) => {
      const transcript = event.results[0][0].transcript;
      setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.start();
  };

  return (
    <div className="min-h-screen bg-neutral-950 text-neutral-100 flex flex-col">
      {/* Top Profile Bar */}
      <header className="border-b border-neutral-800 px-6 py-3 flex flex-wrap items-center justify-between gap-3 bg-neutral-900">
        <div className="flex items-center gap-3">
          <span className="text-xl font-bold text-orange-400">Twiggy Genie</span>
          <span className="text-xs px-2 py-0.5 rounded bg-neutral-800 text-neutral-300">
            MCP Connected
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="bg-neutral-800 border border-neutral-700 rounded px-2 py-1"
          >
            {["Bengaluru", "Chennai", "Hyderabad", "Mumbai", "Delhi", "Pune"].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={diet}
            onChange={(e) => setDiet(e.target.value as any)}
            className="bg-neutral-800 border border-neutral-700 rounded px-2 py-1"
          >
            <option value="veg">Veg</option>
            <option value="jain">Jain</option>
            <option value="eggetarian">Eggetarian</option>
            <option value="nonveg">Non-Veg</option>
          </select>
          <input
            value={allergens}
            onChange={(e) => setAllergens(e.target.value)}
            placeholder="Allergens (e.g. peanuts)"
            className="bg-neutral-800 border border-neutral-700 rounded px-2 py-1 w-40"
          />
          <input
            type="number"
            value={budget}
            onChange={(e) => setBudget(Number(e.target.value))}
            className="bg-neutral-800 border border-neutral-700 rounded px-2 py-1 w-20"
          />
          <button
            onClick={createSession}
            className="bg-orange-500 hover:bg-orange-600 text-white px-3 py-1 rounded font-medium"
          >
            Apply Profile
          </button>
        </div>
      </header>

      {/* Main 2-Column Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Chat Column */}
        <main className="flex-1 flex flex-col p-6 overflow-y-auto">
          <div className="flex-1 space-y-4 max-w-3xl w-full mx-auto">
            {messages.length === 0 && (
              <div className="text-neutral-400 text-center py-12">
                <p className="text-lg mb-2">Try saying:</p>
                <p className="italic text-neutral-300">
                  &ldquo;Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I&apos;m vegetarian&rdquo;
                </p>
              </div>
            )}
            {messages.map((m) => (
              <div
                key={m.id}
                className={`p-4 rounded-xl ${
                  m.role === "user"
                    ? "bg-orange-500/20 border border-orange-500/30 ml-12"
                    : "bg-neutral-900 border border-neutral-800 mr-12"
                }`}
              >
                <div className="text-xs font-semibold text-neutral-400 mb-1 uppercase">
                  {m.role === "user" ? "You" : "Genie"}
                </div>
                {m.parts.map((part: any, i: number) => {
                  if (part.type === "text") {
                    return (
                      <div key={i} className="text-sm leading-relaxed text-neutral-100">
                        <ReactMarkdown
                          components={{
                            p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                            ul: ({ children }) => <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>,
                            ol: ({ children }) => <ol className="list-decimal pl-5 mb-2 space-y-1">{children}</ol>,
                            strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
                            code: ({ children }) => (
                              <code className="rounded bg-neutral-800 px-1.5 py-0.5 text-xs text-orange-300">
                                {children}
                              </code>
                            ),
                          }}
                        >
                          {part.text}
                        </ReactMarkdown>
                      </div>
                    );
                  }
                  if (part.type?.startsWith("tool-")) {
                    const toolName = part.type.replace("tool-", "");
                    return (
                      <details key={i} className="my-2 text-xs bg-neutral-950 border border-neutral-800 rounded p-2">
                        <summary className="cursor-pointer text-emerald-400 font-mono">
                          Tool call: {toolName} ({part.state})
                        </summary>
                        <pre className="mt-2 text-neutral-300 overflow-x-auto max-h-48">
                          {JSON.stringify({ input: part.input, output: part.output }, null, 2)}
                        </pre>
                      </details>
                    );
                  }
                  return null;
                })}
              </div>
            ))}
          </div>

          {/* Input Bar */}
          <form onSubmit={handleSubmit} className="max-w-3xl w-full mx-auto mt-4 flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Genie in English or Hinglish..."
              className="flex-1 bg-neutral-900 border border-neutral-700 rounded-lg px-4 py-3 focus:outline-none focus:border-orange-500"
            />
            <button
              type="button"
              onClick={toggleVoice}
              className={`px-4 rounded-lg border ${
                listening
                  ? "bg-red-600 border-red-500 text-white"
                  : "bg-neutral-800 border-neutral-700 text-neutral-200 hover:bg-neutral-700"
              }`}
              title="Voice input"
            >
              {listening ? "Listening..." : "Mic"}
            </button>
            <button
              type="submit"
              disabled={status === "streaming" || !token}
              className="bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white px-5 rounded-lg font-medium"
            >
              Send
            </button>
          </form>
        </main>

        {/* Live Cart Sidebar */}
        <aside className="w-80 border-l border-neutral-800 bg-neutral-900 p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-lg">Live Cart</h2>
            <button onClick={refreshCart} className="text-xs text-orange-400 hover:underline">
              Refresh
            </button>
          </div>
          {!cart || !cart.items || cart.items.length === 0 ? (
            <p className="text-sm text-neutral-400">Your cart is empty.</p>
          ) : (
            <div className="space-y-4 flex-1">
              {cart.restaurant && (
                <div className="text-sm">
                  <div className="font-medium text-neutral-200">{cart.restaurant.name}</div>
                  <div className="text-xs text-neutral-400">ETA: {cart.restaurant.delivery_eta_mins} min</div>
                </div>
              )}
              <div className="space-y-2 border-t border-neutral-800 pt-3">
                {cart.items.map((item: any) => (
                  <div key={item.dish_id} className="flex justify-between text-sm">
                    <div>
                      <div>{item.quantity}x {item.name}</div>
                      <div className="text-xs text-emerald-400 uppercase">{item.diet}</div>
                    </div>
                    <div>₹{item.line_total}</div>
                  </div>
                ))}
              </div>
              <div className="border-t border-neutral-800 pt-3 text-sm space-y-1">
                <div className="flex justify-between text-neutral-400">
                  <span>Item total</span><span>₹{cart.itemTotal}</span>
                </div>
                <div className="flex justify-between text-neutral-400">
                  <span>GST (5%)</span><span>₹{cart.gst}</span>
                </div>
                <div className="flex justify-between text-neutral-400">
                  <span>Delivery fee</span><span>₹{cart.deliveryFee}</span>
                </div>
                <div className="flex justify-between font-bold text-base pt-2 border-t border-neutral-800">
                  <span>Total</span><span>₹{cart.grandTotal}</span>
                </div>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}