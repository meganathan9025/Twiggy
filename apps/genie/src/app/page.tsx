"use client";
import ReactMarkdown from "react-markdown";
import { useState, useEffect, useCallback, useRef } from "react";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

export default function GeniePage() {
  const [token, setToken] = useState<string>("");
  const [diet, setDiet] = useState<"veg" | "jain" | "eggetarian" | "nonveg">("veg");
  const [allergens, setAllergens] = useState<string>("peanuts");
  const [city, setCity] = useState<string>("Bengaluru");
  const [budget, setBudget] = useState<number>(500);
  const [cart, setCart] = useState<any>(null);
  const [input, setInput] = useState<string>("");
  const [listening, setListening] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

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

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || !token) return;
    sendMessage({ text: input });
    setInput("");
  };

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
    <div className="relative min-h-screen bg-[#0D0E12] text-zinc-100 flex flex-col overflow-hidden">
      {/* Animated Cyber Grid + Aurora + Floating Particles */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        {/* Drifting subtle grid */}
        <div className="bg-cyber-grid absolute inset-0 opacity-80" />

        {/* Rotating conic aurora glow */}
        <div className="animate-aurora absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-[680px] w-[680px] rounded-full blur-[120px] opacity-80" />

        {/* Corner ambient orbs */}
        <div className="animate-float-slow absolute -top-28 -left-24 h-80 w-80 rounded-full bg-[#C084FC]/20 blur-[110px]" />
        <div className="animate-float-reverse absolute bottom-0 right-10 h-96 w-96 rounded-full bg-[#FACC15]/16 blur-[120px]" />

        {/* Floating Lemon & Lavender particles */}
        {[
          { left: "8%", size: "6px", color: "#FACC15", dur: "14s", delay: "0s" },
          { left: "22%", size: "4px", color: "#C084FC", dur: "18s", delay: "2s" },
          { left: "38%", size: "5px", color: "#FEF08A", dur: "16s", delay: "5s" },
          { left: "55%", size: "6px", color: "#C084FC", dur: "20s", delay: "1s" },
          { left: "69%", size: "4px", color: "#FACC15", dur: "15s", delay: "4s" },
          { left: "83%", size: "5px", color: "#E9D5FF", dur: "19s", delay: "3s" },
          { left: "92%", size: "6px", color: "#FACC15", dur: "17s", delay: "6s" },
        ].map((p, idx) => (
          <span
            key={idx}
            className="particle"
            style={{
              left: p.left,
              width: p.size,
              height: p.size,
              backgroundColor: p.color,
              boxShadow: `0 0 12px ${p.color}`,
              animationDuration: p.dur,
              animationDelay: p.delay,
            }}
          />
        ))}
      </div>

      {/* Top Profile Bar */}
      <header className="relative z-10 border-b border-white/10 bg-[#14161D]/80 backdrop-blur-xl px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <img
            src="/logo.png"
            alt="Twiggy Logo"
            className="h-9 w-9 rounded-xl object-cover border border-[#C084FC]/40 shadow-[0_0_15px_rgba(192,132,252,0.3)]"
          />
          <span className="text-xl font-extrabold tracking-tight bg-gradient-to-r from-[#FACC15] via-[#FEF08A] to-[#C084FC] bg-clip-text text-transparent">
            Twiggy
          </span>
          <span className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-[#C084FC]/15 border border-[#C084FC]/40 text-[#E9D5FF]">
            <span className="h-2 w-2 rounded-full bg-[#FACC15] animate-pulse" />
            MCP Live
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-sm">
          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            className="bg-[#1C1F29] border border-white/10 rounded-lg px-2.5 py-1.5 text-zinc-100 focus:outline-none focus:border-[#C084FC] transition"
          >
            {["Bengaluru", "Chennai", "Hyderabad", "Mumbai", "Delhi", "Pune"].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <select
            value={diet}
            onChange={(e) => setDiet(e.target.value as any)}
            className="bg-[#1C1F29] border border-white/10 rounded-lg px-2.5 py-1.5 text-zinc-100 focus:outline-none focus:border-[#C084FC] transition"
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
            className="bg-[#1C1F29] border border-white/10 rounded-lg px-2.5 py-1.5 w-36 text-zinc-100 focus:outline-none focus:border-[#C084FC] transition"
          />
          <input
            type="number"
            value={budget}
            onChange={(e) => setBudget(Number(e.target.value))}
            className="bg-[#1C1F29] border border-white/10 rounded-lg px-2.5 py-1.5 w-20 text-zinc-100 focus:outline-none focus:border-[#FACC15] transition"
          />
          <button
            onClick={createSession}
            className="bg-[#FACC15] hover:bg-[#FEF08A] text-[#0D0E12] px-4 py-1.5 rounded-lg font-bold transition-all duration-200 hover:scale-[1.03] active:scale-[0.98] shadow-[0_0_20px_rgba(250,204,21,0.28)]"
          >
            Apply Profile
          </button>
        </div>
      </header>

      {/* Main 2-Column Layout */}
      <div className="relative z-10 flex-1 flex overflow-hidden">
        {/* Chat Column */}
        <main className="flex-1 flex flex-col p-6 overflow-y-auto">
          <div className="flex-1 space-y-4 max-w-3xl w-full mx-auto">
            {messages.length === 0 && (
              <div className="animate-message-in text-center py-16 px-4">
                <div className="inline-block mb-4 px-3 py-1 rounded-full bg-[#FACC15]/15 border border-[#FACC15]/35 text-[#FACC15] text-xs font-semibold tracking-wide uppercase">
                  AI Food Concierge
                </div>
                <h1 className="text-3xl font-extrabold mb-3 text-white">
                  What are you craving in{" "}
                  <span className="text-[#C084FC]">{city}</span>?
                </h1>
                <p className="italic text-zinc-400 max-w-lg mx-auto mb-6">
                  &ldquo;Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I&apos;m vegetarian&rdquo;
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  {[
                    "Spicy veg under ₹300 in 30 mins",
                    "Jain dinner no peanuts under ₹400",
                    "Quick biryani combo under ₹500",
                  ].map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => setInput(prompt)}
                      className="text-xs px-3.5 py-2 rounded-full bg-[#1C1F29]/90 border border-[#C084FC]/30 text-[#E9D5FF] hover:border-[#FACC15] hover:text-[#FACC15] transition-all duration-200 hover:-translate-y-0.5"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`animate-message-in p-4 rounded-2xl backdrop-blur-md transition-all duration-200 ${
                  m.role === "user"
                    ? "bg-gradient-to-br from-[#FACC15]/18 to-[#FACC15]/5 border border-[#FACC15]/40 ml-12 shadow-[0_0_25px_rgba(250,204,21,0.08)]"
                    : "bg-[#161822]/90 border border-[#C084FC]/30 mr-12 shadow-[0_0_25px_rgba(192,132,252,0.08)]"
                }`}
              >
                <div
                  className={`text-[11px] font-bold tracking-wider mb-1.5 uppercase ${
                    m.role === "user" ? "text-[#FACC15]" : "text-[#C084FC]"
                  }`}
                >
                  {m.role === "user" ? "You" : "Genie"}
                </div>

                {m.parts.map((part: any, i: number) => {
                  if (part.type === "text") {
                    return (
                      <div key={i} className="text-sm leading-relaxed text-zinc-100">
                        <ReactMarkdown
                          components={{
                            p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
                            ul: ({ children }) => <ul className="list-disc pl-5 mb-2 space-y-1">{children}</ul>,
                            ol: ({ children }) => <ol className="list-decimal pl-5 mb-2 space-y-1">{children}</ol>,
                            strong: ({ children }) => <strong className="font-semibold text-[#FEF08A]">{children}</strong>,
                            code: ({ children }) => (
                              <code className="rounded bg-[#0D0E12] border border-[#C084FC]/30 px-1.5 py-0.5 text-xs text-[#E9D5FF]">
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
                      <details
                        key={i}
                        className="my-2 text-xs bg-[#0D0E12]/90 border border-[#C084FC]/30 rounded-xl p-2.5 transition"
                      >
                        <summary className="cursor-pointer text-[#FACC15] font-mono font-medium">
                          ⚡ {toolName} · <span className="text-[#C084FC]">{part.state}</span>
                        </summary>
                        <pre className="mt-2 text-zinc-300 overflow-x-auto max-h-48">
                          {JSON.stringify({ input: part.input, output: part.output }, null, 2)}
                        </pre>
                      </details>
                    );
                  }
                  return null;
                })}
              </div>
            ))}

            {status === "streaming" && (
              <div className="animate-message-in flex items-center gap-1.5 px-4 py-3 w-fit rounded-2xl bg-[#161822]/90 border border-[#C084FC]/35">
                <span className="typing-dot h-2 w-2 rounded-full bg-[#FACC15]" />
                <span className="typing-dot h-2 w-2 rounded-full bg-[#C084FC]" />
                <span className="typing-dot h-2 w-2 rounded-full bg-[#FACC15]" />
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="animate-pulse-glow max-w-3xl w-full mx-auto mt-4 flex gap-2 p-2 rounded-2xl bg-[#161822]/90 border border-white/10 backdrop-blur-xl"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask Genie in English or Hinglish..."
              className="flex-1 bg-transparent px-3 py-2 text-zinc-100 placeholder-zinc-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={toggleVoice}
              className={`px-4 rounded-xl border text-sm font-semibold transition-all duration-200 ${
                listening
                  ? "bg-red-600 border-red-400 text-white animate-pulse"
                  : "bg-[#1C1F29] border-[#C084FC]/40 text-[#E9D5FF] hover:border-[#FACC15] hover:text-[#FACC15]"
              }`}
              title="Voice input"
            >
              {listening ? "Listening..." : "Mic"}
            </button>
            <button
              type="submit"
              disabled={status === "streaming" || !token}
              className="bg-gradient-to-r from-[#FACC15] to-[#C084FC] hover:opacity-95 disabled:opacity-40 text-[#0D0E12] px-6 py-2 rounded-xl font-extrabold transition-all duration-200 hover:scale-[1.03] active:scale-[0.98]"
            >
              Send
            </button>
          </form>
        </main>

        {/* Live Cart Sidebar */}
        <aside className="w-80 border-l border-white/10 bg-[#14161D]/85 backdrop-blur-xl p-5 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-lg text-white">Live Cart</h2>
            <button
              onClick={refreshCart}
              className="text-xs font-semibold text-[#C084FC] hover:text-[#FACC15] transition"
            >
              Refresh
            </button>
          </div>
          {!cart || !cart.items || cart.items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-zinc-500">
              <div className="h-12 w-12 rounded-2xl bg-[#1C1F29] border border-[#C084FC]/25 flex items-center justify-center mb-3 text-[#C084FC] text-xl">
                🛒
              </div>
              <p className="text-sm">Your cart is empty.</p>
            </div>
          ) : (
            <div className="animate-message-in space-y-4 flex-1">
              {cart.restaurant && (
                <div className="p-3 rounded-xl bg-[#1C1F29] border border-white/10 text-sm">
                  <div className="font-semibold text-[#FEF08A]">{cart.restaurant.name}</div>
                  <div className="text-xs text-[#C084FC] mt-0.5">
                    ETA: {cart.restaurant.delivery_eta_mins} min
                  </div>
                </div>
              )}
              <div className="space-y-2.5 border-t border-white/10 pt-3">
                {cart.items.map((item: any) => (
                  <div key={item.dish_id} className="flex justify-between text-sm">
                    <div>
                      <div className="text-zinc-100">{item.quantity}x {item.name}</div>
                      <div className="text-[11px] font-semibold text-[#C084FC] uppercase">{item.diet}</div>
                    </div>
                    <div className="font-medium text-white">₹{item.line_total}</div>
                  </div>
                ))}
              </div>
              <div className="border-t border-white/10 pt-3 text-sm space-y-1.5">
                <div className="flex justify-between text-zinc-400">
                  <span>Item total</span><span>₹{cart.itemTotal}</span>
                </div>
                <div className="flex justify-between text-zinc-400">
                  <span>GST (5%)</span><span>₹{cart.gst}</span>
                </div>
                <div className="flex justify-between text-zinc-400">
                  <span>Delivery fee</span><span>₹{cart.deliveryFee}</span>
                </div>
                <div className="flex justify-between font-extrabold text-base pt-2.5 border-t border-white/10 text-[#FACC15]">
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