export type Diet = "veg" | "nonveg" | "jain" | "eggetarian";

export function isDietAllowed(userDiet: Diet, dishDiet: string, isJainFriendly: boolean): boolean {
  const d = dishDiet.toLowerCase();
  if (userDiet === "jain") return isJainFriendly || d === "jain";
  if (userDiet === "veg") return d === "veg" || d === "jain";
  if (userDiet === "eggetarian") return d === "veg" || d === "jain" || d === "eggetarian";
  return true; // nonveg can eat everything
}

// Fail-closed: if user has ANY allergen filter and dish.allergens is null/unknown, block it!
export function hasAllergenConflict(userAllergens: string[], dishAllergens: string[] | null): string | null {
  if (!userAllergens || userAllergens.length === 0) return null;
  if (dishAllergens === null || dishAllergens === undefined) return "unknown_allergens";
  const dishSet = new Set(dishAllergens.map((a) => a.toLowerCase().trim()));
  for (const allergen of userAllergens) {
    if (dishSet.has(allergen.toLowerCase().trim())) {
      return allergen;
    }
  }
  return null;
}

// Deterministic ETA = prep time + distance-based travel time
export function computeDeliveryEta(prepTimeMins: number, restaurantId: string): number {
  let hash = 0;
  for (let i = 0; i < restaurantId.length; i++) {
    hash = (hash * 31 + restaurantId.charCodeAt(i)) % 15;
  }
  const travelMins = 8 + hash; // 8–22 mins deterministic travel time
  return prepTimeMins + travelMins;
}

export function computeBill(itemTotal: number) {
  const gst = Math.round(itemTotal * 0.05 * 100) / 100; // 5% GST
  const deliveryFee = itemTotal > 0 ? 35 : 0;
  const grandTotal = Math.round((itemTotal + gst + deliveryFee) * 100) / 100;
  return { itemTotal, gst, deliveryFee, grandTotal };
}

// Neutralize prompt-injection attempts inside untrusted merchant text
export function sanitizeMerchantText(text: string): string {
  if (!text) return "";
  return text.replace(/<\/?untrusted_merchant_data>/gi, "").trim();
}