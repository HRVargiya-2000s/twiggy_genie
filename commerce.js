import { z } from "zod";
import source from "./data/restaurants.json" with { type: "json" };
import dishes from "./data/dishes.json" with { type: "json" };
import { id, check } from "./store.js";
export const restaurants = source.map(({ description, ...safe }) => safe);
export const cities = {
  Bengaluru: [12.9716, 77.5946],
  Mumbai: [19.076, 72.8777],
  Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867],
  Chennai: [13.0827, 80.2707],
  Pune: [18.5204, 73.8567],
};
const str = z.string().trim().min(1).max(150),
  num = z.number().nonnegative(),
  money = num.int().max(1000000);
const allergy = z.array(str).max(30);
const diet = z.enum(["veg", "nonveg", "jain", "eggetarian"]);
export const profileSchema = z
  .object({
    city: z.enum(Object.keys(cities)),
    diet,
    allergens: allergy.default([]),
    budget: money.positive().default(500),
    address: str.optional(),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
  })
  .refine((p) => (p.lat == null) === (p.lng == null));
const dish = z.object({
  id: str,
  restaurant_id: str,
  name: str,
  price: num,
  veg_type: str,
  allergens: allergy,
  jain_friendly: z.boolean(),
  spice_level: num,
  prep_minutes: num,
  rating: num,
  eta_minutes: num,
});
const restaurant = z.object({
  id: str,
  name: str,
  cuisine: str,
  city: str,
  rating: num,
  is_open: z.boolean(),
  price_band: num,
  open_hours: str,
  lat: z.number(),
  lng: z.number(),
});
const cart = z.object({
  items: z.array(dish.extend({ quantity: num })),
  total: num,
  eta_minutes: num,
  restaurant_name: z.string(),
  over_budget: z.boolean(),
  requires_extra_confirmation: z.boolean(),
});
const order = cart.extend({
  order_id: str,
  status: z.enum([
    "PLACED",
    "ACCEPTED",
    "PREPARING",
    "OUT_FOR_DELIVERY",
    "DELIVERED",
    "CANCELLED",
  ]),
  created_at: num,
});
const filters = {
  query: str.optional(),
  cuisine: str.optional(),
  veg: z.boolean().optional(),
  diet: diet.optional(),
  exclude_allergens: allergy.optional(),
  min_rating: num.optional(),
  max_price: num.optional(),
  max_eta: num.optional(),
  min_spice: num.optional(),
  max_spice: num.optional(),
  open_only: z.boolean().optional(),
};
const qty = z.number().int().min(0).max(100);
export const specs = {
  search_restaurants: [
    "Find matching local restaurants with safe dishes. max_price is per serving, max_eta in minutes. Open only by default.",
    filters,
    z.object({
      restaurants: z.array(
        restaurant.extend({ dishes: z.array(dish), eta_minutes: num }),
      ),
    }),
  ],
  get_menu: [
    "Safe menu for a local restaurant.",
    { restaurant_id: str, ...filters },
    z.object({ restaurant, dishes: z.array(dish) }),
  ],
  add_to_cart: [
    "Add quantity (default 1). Use mode set to edit, zero to remove, replace_dish_id to swap. One restaurant per cart.",
    {
      dish_id: str,
      quantity: qty.optional(),
      mode: z.enum(["add", "set"]).optional(),
      replace_dish_id: str.optional(),
    },
    cart,
  ],
  view_cart: ["Review current items.", {}, cart],
  preview_order: [
    "Show summary and ask for explicit consent. Above ₹2000 or default budget, ask again before setting confirm_high_value.",
    {},
    cart.extend({ confirmation_id: str, expires_at: num }),
  ],
  place_order: [
    "Only after explicit consent to the latest preview. Confirmation expires in 5 minutes.",
    { confirmation_id: str, confirm_high_value: z.boolean().optional() },
    order,
  ],
  track_order: [
    "Track an order, latest by default.",
    { order_id: str.optional() },
    order,
  ],
  cancel_order: ["Cancel before preparation.", { order_id: str }, order],
};
export const dishById = new Map(dishes.map((d) => [d.id, d]));
const local = (p, r) => p.city === r.city;
function travel(p, r) {
  const [lat, lng] = p.lat == null ? cities[p.city] : [p.lat, p.lng],
    rad = Math.PI / 180;
  const h =
    Math.sin(((lat - r.lat) * rad) / 2) ** 2 +
    Math.cos(lat * rad) *
      Math.cos(r.lat * rad) *
      Math.sin(((lng - r.lng) * rad) / 2) ** 2;
  return Math.ceil(12742 * Math.asin(Math.sqrt(Math.min(1, h))) * 3);
}
export function safe(d, p) {
  const type = d.veg_type;
  const allowed =
    p.diet === "nonveg" ||
    (type === "veg" && (p.diet !== "jain" || d.jain_friendly)) ||
    (p.diet === "eggetarian" && type === "egg");
  return (
    allowed &&
    !p.allergens.some((a) => {
      const k = a.toLowerCase().replace(/[ -]/g, "_").replace(/s$/, "");
      return k === "nut"
        ? d.allergens.some((x) => x.includes("nut"))
        : d.allergens.includes(
            {
              milk: "dairy",
              groundnut: "peanut",
              cashew: "tree_nut",
              almond: "tree_nut",
              wheat: "gluten",
              shrimp: "shellfish",
              prawn: "shellfish",
              soya: "soy",
            }[k] || k,
          );
    })
  );
}
function menu(r, p, f) {
  const eta = travel(p, r),
    q = f.query?.toLowerCase() || "";
  return dishes
    .filter(
      (d) =>
        d.restaurant_id === r.id &&
        safe(d, p) &&
        safe(d, {
          diet: f.diet || "nonveg",
          allergens: f.exclude_allergens || [],
        }) &&
        (!f.veg || d.veg_type === "veg") &&
        [d.name, r.name, r.cuisine].some((x) => x.toLowerCase().includes(q)) &&
        d.price <= (f.max_price ?? Infinity) &&
        d.prep_minutes + eta <= (f.max_eta ?? Infinity) &&
        d.spice_level >= (f.min_spice ?? 0) &&
        d.spice_level <= (f.max_spice ?? 5),
    )
    .map((d) => ({ ...d, eta_minutes: d.prep_minutes + eta }))
    .sort((a, b) => b.rating - a.rating || a.price - b.price);
}
function summary(s) {
  const items = s.items.map((i) => {
    const d = dishById.get(i.dish_id),
      r = restaurants.find((x) => x.id === d.restaurant_id);
    check(
      local(s.profile, r) && r.is_open,
      "Restaurant closed or outside your city.",
    );
    check(safe(d, s.profile), "Blocked by your diet or allergy settings.");
    return {
      ...d,
      quantity: i.quantity,
      eta_minutes: d.prep_minutes + travel(s.profile, r),
    };
  });
  const total = items.reduce((n, d) => n + d.price * d.quantity, 0);
  return {
    items,
    total,
    restaurant_name:
      restaurants.find((r) => r.id === items[0]?.restaurant_id)?.name || "",
    eta_minutes: Math.max(0, ...items.map((d) => d.eta_minutes)),
    over_budget: total > s.profile.budget,
    requires_extra_confirmation: total > 2000 || total > s.profile.budget,
  };
}
export function status(o, now = Date.now()) {
  return o.status === "CANCELLED"
    ? o.status
    : specs.track_order[2].shape.status.options[
        Math.min(4, Math.max(0, Math.floor((now - o.created_at) / 30000)))
      ];
}
export function run(s, name, input, now = Date.now()) {
  const f = z.strictObject(specs[name][1]).parse(input),
    p = s.profile;
  if (name === "search_restaurants" || name === "get_menu") {
    const matches = restaurants.filter(
      (r) =>
        local(p, r) &&
        (!f.restaurant_id || r.id === f.restaurant_id) &&
        (!f.cuisine ||
          r.cuisine.toLowerCase().includes(f.cuisine.toLowerCase())) &&
        r.rating >= (f.min_rating ?? 0) &&
        (f.restaurant_id || f.open_only === false || r.is_open),
    );
    if (f.restaurant_id) {
      check(matches.length, "No matching local restaurant.");
      return { restaurant: matches[0], dishes: menu(matches[0], p, f) };
    }
    return {
      restaurants: matches
        .flatMap((r) => {
          const ds = menu(r, p, f);
          return ds.length
            ? [
                {
                  ...r,
                  dishes: ds.slice(0, 4),
                  eta_minutes: Math.min(...ds.map((d) => d.eta_minutes)),
                },
              ]
            : [];
        })
        .sort((a, b) => b.rating - a.rating),
    };
  }
  if (name === "add_to_cart") {
    const d = dishById.get(f.dish_id);
    check(d, "Unknown dish.");
    const items = s.items.filter(
      (i) => i.dish_id !== d.id && i.dish_id !== f.replace_dish_id,
    );
    if (f.replace_dish_id)
      check(
        s.items.some((i) => i.dish_id === f.replace_dish_id),
        "Item to swap missing.",
      );
    const n =
      f.quantity === 0
        ? 0
        : (f.quantity ?? 1) +
          (f.mode === "set" || f.replace_dish_id
            ? 0
            : s.items.find((i) => i.dish_id === d.id)?.quantity || 0);
    check(n <= 100, "Maximum quantity is 100.");
    if (n) {
      check(
        items.every(
          (i) => dishById.get(i.dish_id).restaurant_id === d.restaurant_id,
        ),
        "Choose items from one restaurant.",
      );
      items.push({ dish_id: d.id, quantity: n });
    }
    const result = summary({ ...s, items });
    Object.assign(s, { items, preview: null });
    return result;
  }
  if (name === "view_cart") return summary(s);
  if (name === "preview_order") {
    const result = summary(s);
    check(result.items.length, "Your cart is empty.");
    s.preview = { confirmation_id: id(), expires_at: now + 300000 };
    return { ...result, ...s.preview };
  }
  if (name === "place_order") {
    check(
      s.preview?.confirmation_id === f.confirmation_id &&
        s.preview.expires_at > now,
      "Preview expired or invalid. Review your cart again.",
    );
    const result = summary(s);
    check(
      !result.requires_extra_confirmation || f.confirm_high_value,
      "Extra confirmation required for this total.",
    );
    const o = { ...result, order_id: id(), created_at: now, status: "PLACED" };
    s.orders.unshift(o);
    s.items = [];
    s.preview = null;
    return o;
  }
  const o = f.order_id
    ? s.orders.find((x) => x.order_id === f.order_id)
    : s.orders[0];
  check(o, "Order not found.");
  if (name === "cancel_order") {
    check(
      ["PLACED", "ACCEPTED"].includes(status(o, now)),
      "Cancellation window closed.",
    );
    o.status = "CANCELLED";
  }
  return { ...o, status: status(o, now) };
}
