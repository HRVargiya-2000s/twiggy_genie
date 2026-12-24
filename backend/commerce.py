"""Shared, transport-independent catalogue and order invariants."""

import json
import math
import re
import secrets
import time
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

DATA = Path(__file__).resolve().parents[1] / "data"


def read(name):
    return json.loads((DATA / f"{name}.json").read_text())


restaurants = {
    r["id"]: {k: v for k, v in r.items() if k != "description"}
    for r in read("restaurants")
}
dishes = {d["id"]: d for d in read("dishes")}
menus = {
    rid: [d for d in dishes.values() if d["restaurant_id"] == rid]
    for rid in restaurants
}
centres = {
    "Bengaluru": (12.9716, 77.5946),
    "Mumbai": (19.076, 72.8777),
    "Delhi": (28.6139, 77.209),
    "Hyderabad": (17.385, 78.4867),
    "Chennai": (13.0827, 80.2707),
    "Pune": (18.5204, 73.8567),
}


def build_demo_branches():
    """Mirror the first open menu for each missing cuisine only in opt-in mode."""
    originals = tuple(r for r in restaurants.values() if r["is_open"])
    for city, (lat, lng) in centres.items():
        available = {r["cuisine"] for r in originals if r["city"] == city}
        for template in originals:
            cuisine = template["cuisine"]
            if cuisine in available:
                continue
            available.add(cuisine)
            rid = f"SIM-{city}-{template['id']}"
            restaurants[rid] = {
                **template,
                "id": rid,
                "name": f"Demo · {city} {cuisine}",
                "city": city,
                "lat": lat,
                "lng": lng,
            }
            menus[rid] = []
            for source in menus[template["id"]]:
                did = f"{rid}-{source['id']}"
                item = {**source, "id": did, "restaurant_id": rid}
                dishes[did] = item
                menus[rid].append(item)


build_demo_branches()


def visible(profile, rid):
    return not rid.startswith("SIM-") or profile.get("demo_branches", False)


Diet = Literal["veg", "nonveg", "jain", "eggetarian"]
STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]


class Problem(ValueError):
    pass


def check(ok, message):
    if not ok:
        raise Problem(message)


def now():
    return time.time_ns() // 1000000


def key():
    return secrets.token_hex(32)


class Model(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        str_max_length=300,
        allow_inf_nan=False,
    )


class Profile(Model):
    demo_branches: bool = False
    city: Literal["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"]
    diet: Diet
    allergens: list[str] = Field(default_factory=list, max_length=30)
    address: str = Field(default="City centre", min_length=1)
    budget: int = Field(default=500, gt=0, le=1000000)
    lat: float | None = Field(None, ge=-90, le=90)
    lng: float | None = Field(None, ge=-180, le=180)

    @model_validator(mode="after")
    def coordinates(self):
        if (self.lat is None) != (self.lng is None):
            raise ValueError("Provide both coordinates.")
        return self


class Filters(Model):
    dish_only: bool = Field(
        False,
        description="Match query against dish names only. Use for a specific food request.",
    )
    query: str = ""
    cuisine: str = ""
    veg: bool = False
    diet: Diet = "nonveg"
    exclude_allergens: list[str] = Field(default_factory=list, max_length=30)
    min_rating: float = Field(0, ge=0, le=5)
    max_price: float = Field(1000000, ge=0, description="Maximum rupees per serving.")
    quantity: int = Field(
        1,
        ge=1,
        le=100,
        description="Servings used with max_total. Search never edits a cart.",
    )
    max_total: int | None = Field(
        None,
        ge=0,
        description="Rupee ceiling for the requested servings of a single dish.",
    )
    max_eta: float = Field(1000000, ge=0)
    min_spice: int = Field(0, ge=0, le=5)
    max_spice: int = Field(5, ge=0, le=5)
    open_only: bool = True


class MenuRequest(Filters):
    restaurant_id: str


class Edit(Model):
    dish_id: str = Field(
        description="Use the exact dish id returned by a menu or search, e.g. D0001."
    )
    request_id: str | None = Field(
        None,
        min_length=1,
        max_length=96,
        description="Optional unique edit identifier. Reuse for retries to prevent duplicate additions.",
    )
    max_total: int | None = Field(
        None,
        ge=1,
        description="Hard cap on the entire cart in rupees, retained until empty.",
    )
    max_eta: int | None = Field(
        None, ge=1, description="Maximum delivery minutes for the whole cart."
    )
    exclude_allergens: list[str] = Field(
        default_factory=list,
        max_length=30,
        description="Additional exclusions for this cart. Never overrides profile allergies.",
    )
    diet: Diet | None = Field(None, description="Additional restriction for this cart.")
    quantity: int = Field(1, ge=0, le=100, strict=True)
    mode: Literal["add", "set"] = "add"
    replace_dish_id: str | None = None


class Confirm(Model):
    confirmation_id: str = Field(
        min_length=1,
        description="Single-use ID from the latest preview of this exact cart. Expires in five minutes.",
    )
    confirm_high_value: bool = Field(
        False,
        strict=True,
        description="True only after the user confirms the exact total a second time when required.",
    )


class Track(Model):
    order_id: str | None = None


class Cancel(Model):
    order_id: str = Field(min_length=1)


class Restaurant(Model):
    id: str
    name: str
    city: str
    cuisine: str
    lat: float
    lng: float
    rating: float
    open_hours: str
    is_open: bool
    price_band: int


class Dish(Model):
    id: str
    restaurant_id: str
    name: str
    veg_type: str
    jain_friendly: bool
    spice_level: int
    allergens: list[str]
    price: int
    prep_minutes: int
    rating: float
    eta_minutes: int


class Match(Restaurant):
    dishes: list[Dish]
    eta_minutes: int


class Results(Model):
    restaurants: list[Match]


class Menu(Model):
    restaurant: Restaurant
    dishes: list[Dish]


class Item(Dish):
    quantity: int


class Cart(Model):
    items: list[Item]
    total: int
    restaurant_name: str
    eta_minutes: int
    over_budget: bool
    requires_extra_confirmation: bool
    budget: int | None = None
    max_total: int | None = None
    max_eta: int | None = None
    confirmation_reasons: list[str] = Field(default_factory=list)


class Preview(Cart):
    confirmation_id: str
    expires_at: int = Field(description="Expiry as Unix milliseconds.")


class Order(Cart):
    order_id: str
    status: Literal[
        "PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"
    ]
    created_at: int


TOOLS = {
    "search_restaurants": (
        Filters,
        Results,
        "Find open restaurants in the authenticated city with up to four matching dishes each. Profile restrictions always apply. Use get_menu for all matches. ETA in minutes.",
    ),
    "get_menu": (MenuRequest, Menu, "List safe dishes by local restaurant ID."),
    "add_to_cart": (
        Edit,
        Cart,
        "Add a dish. Use mode set for quantity edits, zero to remove or replace_dish_id to swap.",
    ),
    "view_cart": (
        Model,
        Cart,
        "Read cart quantities, rupee total, ETA, budget, hard limits and confirmation reasons.",
    ),
    "preview_order": (
        Model,
        Preview,
        "Present this summary and ask for consent. Ask again when requires_extra_confirmation is true.",
    ),
    "place_order": (
        Confirm,
        Order,
        "Place after consent using latest five-minute preview. Set confirm_high_value only after extra consent.",
    ),
    "track_order": (Track, Order, "Track your order, latest by default."),
    "cancel_order": (Cancel, Order, "Cancel before preparation."),
}


def travel(p, r):
    lat, lng = centres[p["city"]] if p.get("lat") is None else (p["lat"], p["lng"])
    a, b = map(math.radians, [lat, r["lat"]])
    h = (
        math.sin((a - b) / 2) ** 2
        + math.cos(a) * math.cos(b) * math.sin(math.radians(lng - r["lng"]) / 2) ** 2
    )
    return math.ceil(12742 * math.asin(math.sqrt(min(h, 1))) * 3)


aliases = {
    "milk": "dairy",
    "groundnut": "peanut",
    "cashew": "tree_nut",
    "almond": "tree_nut",
    "walnut": "tree_nut",
    "wheat": "gluten",
    "shrimp": "shellfish",
    "prawn": "shellfish",
    "soya": "soy",
}
known = {"dairy", "tree_nut", "gluten", "peanut", "soy", "egg", "shellfish"}


def normalize(values):
    blocked = set()
    for raw in values:
        name = re.sub("[ -]+", "_", raw.strip().lower()).removesuffix("s")
        if name == "nut":
            blocked.update(["peanut", "tree_nut"])
        else:
            blocked.add(aliases.get(name, name))
    return blocked


def safe(d, diet, allergens):
    blocked = normalize(allergens)
    return (
        blocked <= known
        and blocked.isdisjoint(d["allergens"])
        and (
            diet == "nonveg"
            or (d["veg_type"] == "veg" and (diet != "jain" or d["jain_friendly"]))
            or (diet == "eggetarian" and d["veg_type"] == "egg")
        )
    )


def search(p, f):
    matches = []
    for rid, r in restaurants.items():
        single = isinstance(f, MenuRequest)
        if (
            not visible(p, rid)
            or r["city"] != p["city"]
            or (single and rid != f.restaurant_id)
            or (not single and f.open_only and not r["is_open"])
            or f.cuisine.lower() not in r["cuisine"].lower()
            or r["rating"] < f.min_rating
        ):
            continue
        minutes = travel(p, r)
        rows = []
        for d in menus[rid]:
            if (
                not safe(d, p["diet"], p["allergens"])
                or not safe(d, f.diet, f.exclude_allergens)
                or (f.veg and d["veg_type"] != "veg")
            ):
                continue
            eta = minutes + d["prep_minutes"]
            if (
                eta > f.max_eta
                or d["price"] > f.max_price
                or (f.max_total is not None and d["price"] * f.quantity > f.max_total)
                or not f.min_spice <= d["spice_level"] <= f.max_spice
            ):
                continue
            if f.query.lower() in d["name"].lower() or (
                not f.dish_only
                and any(
                    f.query.lower() in text.lower()
                    for text in [r["name"], r["cuisine"]]
                )
            ):
                rows.append(dict(d, eta_minutes=eta))
        rows.sort(key=lambda d: (-d["rating"], d["price"]))
        if single:
            return {"restaurant": r, "dishes": rows}
        if rows:
            matches.append(
                dict(
                    r, dishes=rows[:4], eta_minutes=min(d["eta_minutes"] for d in rows)
                )
            )
    check(not isinstance(f, MenuRequest), "No matching local restaurant.")
    return {"restaurants": sorted(matches, key=lambda r: -r["rating"])}


def summary(p, items, constraints=None):
    constraints = constraints or {}
    lines = []
    restaurant = ""
    for did, n in items.items():
        d = dishes[did]
        r = restaurants[d["restaurant_id"]]
        check(
            visible(p, r["id"]) and r["city"] == p["city"] and r["is_open"],
            "Restaurant closed or outside your city.",
        )
        check(
            not lines or lines[0]["restaurant_id"] == r["id"],
            "Choose one restaurant per cart.",
        )
        check(
            safe(d, p["diet"], p["allergens"]),
            "Blocked by your diet or allergy settings.",
        )
        restaurant = r["name"]
        lines.append(dict(d, quantity=n, eta_minutes=d["prep_minutes"] + travel(p, r)))
    total = sum(d["quantity"] * d["price"] for d in lines)
    return {
        "items": lines,
        "restaurant_name": restaurant,
        "total": total,
        "eta_minutes": max((d["eta_minutes"] for d in lines), default=0),
        "budget": p["budget"],
        "max_total": constraints.get("limit"),
        "max_eta": constraints.get("time"),
        "confirmation_reasons": [
            reason
            for reason, limit in [
                ("ABOVE_PROFILE_BUDGET", p["budget"]),
                ("ABOVE_2000", 2000),
            ]
            if total > limit
        ],
        "over_budget": total > p["budget"],
        "requires_extra_confirmation": total > min(2000, p["budget"]),
    }


def current(o, t):
    return dict(
        o,
        status="CANCELLED"
        if o["status"] == "CANCELLED"
        else STAGES[max(0, min(4, (t - o["created_at"]) // 30000))],
    )


def enforce_request(cart, constraints):
    """Keep explicit meal limits intact across chat, manual edits and shared links."""
    if not cart["items"]:
        return
    if constraints.get("limit"):
        check(
            cart["total"] <= constraints["limit"],
            "This exceeds your meal limit. Clear the cart to start a different meal.",
        )
    if constraints.get("time"):
        check(
            cart["eta_minutes"] <= constraints["time"],
            "This exceeds your delivery time limit.",
        )
    for item in cart["items"]:
        check(
            safe(
                item, constraints.get("diet") or "nonveg", constraints.get("avoid", [])
            ),
            "This conflicts with your food preferences.",
        )


def merge_constraints(previous, *, limit=None, time=None, diet=None, avoid=()):
    """A client can tighten an active cart but cannot weaken earlier restrictions."""

    def tighter(a, b):
        return min(a, b) if a is not None and b is not None else a or b

    diets = [None, "nonveg", "eggetarian", "veg", "jain"]
    return {
        "limit": tighter(previous.get("limit"), limit),
        "time": tighter(previous.get("time"), time),
        "diet": max(previous.get("diet"), diet, key=diets.index),
        "avoid": sorted(set(previous.get("avoid", [])) | set(avoid)),
    }


def checked_cart(s):
    constraints = s.get("constraints", {})
    cart = summary(s["profile"], s["items"], constraints)
    enforce_request(cart, constraints)
    return cart


def run(s, name, args, t=None):
    check(name in TOOLS, "Unknown tool.")
    f = TOOLS[name][0].model_validate(args)
    t = now() if t is None else t
    p = s["profile"]
    if name in ("search_restaurants", "get_menu"):
        return search(p, f)
    if name == "add_to_cart":
        if f.request_id:
            check(
                f.request_id not in s.get("recent_edits", []),
                "Duplicate edit. Check view_cart before sending a new request.",
            )
        constraints = merge_constraints(
            s.get("constraints", {}),
            limit=f.max_total,
            time=f.max_eta,
            diet=f.diet,
            avoid=f.exclude_allergens,
        )
        items = s["items"].copy()
        check(f.dish_id in dishes, "Unknown dish.")
        if f.quantity == 0:
            check(
                not f.replace_dish_id and f.dish_id in items,
                "Choose an existing dish to remove.",
            )
        if f.replace_dish_id:
            check(f.replace_dish_id in items, "Item to swap missing.")
            del items[f.replace_dish_id]
        old = items.pop(f.dish_id, 0)
        if f.quantity:
            n = f.quantity + (old if f.mode == "add" else 0)
            check(n <= 100, "Maximum quantity is 100.")
            items[f.dish_id] = n
        cart = summary(p, items, constraints if items else {})
        enforce_request(cart, constraints)
        s["constraints"] = constraints
        if f.request_id:
            s["recent_edits"] = (s.get("recent_edits", []) + [f.request_id])[-100:]
        s.update(items=items, preview=None, pending=None)
        if not items:
            s.pop("constraints", None)
        return cart
    if name == "view_cart":
        return checked_cart(s)
    if name == "preview_order":
        cart = checked_cart(s)
        check(cart["items"], "Your cart is empty.")
        s.update(
            preview={
                "confirmation_id": key(),
                "expires_at": t + 300000,
                "quoted_cart": cart,
            },
            pending=None,
        )
        return dict(
            cart,
            confirmation_id=s["preview"]["confirmation_id"],
            expires_at=s["preview"]["expires_at"],
        )
    if name == "place_order":
        preview = s.get("preview")
        check(
            preview
            and preview["confirmation_id"] == f.confirmation_id
            and t < preview["expires_at"],
            "Preview expired or invalid. Review your cart again.",
        )
        cart = checked_cart(s)
        check(
            cart["items"] and cart == preview.get("quoted_cart"),
            "The order details changed. Request a new preview.",
        )
        check(
            not cart["requires_extra_confirmation"] or f.confirm_high_value,
            "Extra confirmation required for this total.",
        )
        order = dict(cart, order_id=key(), created_at=t, status="PLACED")
        s["orders"].insert(0, order)
        s.update(preview=None, items={}, pending=None, constraints={}, group=None)
        return order
    order = next(
        (o for o in s["orders"] if f.order_id is None or o["order_id"] == f.order_id),
        None,
    )
    check(order, "Order not found.")
    if name == "cancel_order":
        check(current(order, t)["status"] in STAGES[:2], "Cancellation window closed.")
        order["status"] = "CANCELLED"
    return current(order, t)
