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
centres = dict(
    Bengaluru=(12.9716, 77.5946),
    Mumbai=(19.076, 72.8777),
    Delhi=(28.6139, 77.209),
    Hyderabad=(17.385, 78.4867),
    Chennai=(13.0827, 80.2707),
    Pune=(18.5204, 73.8567),
)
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
    query: str = ""
    cuisine: str = ""
    veg: bool = False
    diet: Diet = "nonveg"
    exclude_allergens: list[str] = Field(default_factory=list, max_length=30)
    min_rating: float = Field(0, ge=0, le=5)
    max_price: float = Field(1000000, ge=0)
    max_eta: float = Field(1000000, ge=0)
    min_spice: int = Field(0, ge=0, le=5)
    max_spice: int = Field(5, ge=0, le=5)
    open_only: bool = True


class MenuRequest(Filters):
    restaurant_id: str


class Edit(Model):
    dish_id: str
    quantity: int = Field(1, ge=0, le=100, strict=True)
    mode: Literal["add", "set"] = "add"
    replace_dish_id: str | None = None


class Confirm(Model):
    confirmation_id: str = Field(min_length=1)
    confirm_high_value: bool = Field(False, strict=True)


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


class Preview(Cart):
    confirmation_id: str
    expires_at: int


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
        "Search local safe dishes. Prices in rupees per item and ETA in minutes. Open only by default.",
    ),
    "get_menu": (MenuRequest, Menu, "List safe dishes by local restaurant ID."),
    "add_to_cart": (
        Edit,
        Cart,
        "Add a dish. Use mode set for quantity edits, zero to remove or replace_dish_id to swap.",
    ),
    "view_cart": (Model, Cart, "Show current cart and full total."),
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


aliases = dict(
    milk="dairy",
    groundnut="peanut",
    cashew="tree_nut",
    almond="tree_nut",
    walnut="tree_nut",
    wheat="gluten",
    shrimp="shellfish",
    prawn="shellfish",
    soya="soy",
)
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
            r["city"] != p["city"]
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
                or not f.min_spice <= d["spice_level"] <= f.max_spice
            ):
                continue
            if any(
                f.query.lower() in text.lower()
                for text in [r["name"], r["cuisine"], d["name"]]
            ):
                rows.append(dict(d, eta_minutes=eta))
        rows.sort(key=lambda d: (-d["rating"], d["price"]))
        if single:
            return dict(restaurant=r, dishes=rows)
        if rows:
            matches.append(
                dict(
                    r, dishes=rows[:4], eta_minutes=min(d["eta_minutes"] for d in rows)
                )
            )
    check(not isinstance(f, MenuRequest), "No matching local restaurant.")
    return dict(restaurants=sorted(matches, key=lambda r: -r["rating"]))


def summary(p, items):
    lines = []
    restaurant = ""
    for did, n in items.items():
        d = dishes[did]
        r = restaurants[d["restaurant_id"]]
        check(
            r["city"] == p["city"] and r["is_open"],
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
    return dict(
        items=lines,
        restaurant_name=restaurant,
        total=total,
        eta_minutes=max((d["eta_minutes"] for d in lines), default=0),
        over_budget=total > p["budget"],
        requires_extra_confirmation=total > min(2000, p["budget"]),
    )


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


def run(s, name, args, t=None):
    check(name in TOOLS, "Unknown tool.")
    f = TOOLS[name][0].model_validate(args)
    t = now() if t is None else t
    p = s["profile"]
    if name in ("search_restaurants", "get_menu"):
        return search(p, f)
    if name == "add_to_cart":
        items = s["items"].copy()
        check(f.dish_id in dishes, "Unknown dish.")
        if f.replace_dish_id:
            check(f.replace_dish_id in items, "Item to swap missing.")
            del items[f.replace_dish_id]
        old = items.pop(f.dish_id, 0)
        if f.quantity:
            n = f.quantity + (old if f.mode == "add" else 0)
            check(n <= 100, "Maximum quantity is 100.")
            items[f.dish_id] = n
        cart = summary(p, items)
        enforce_request(cart, s.get("constraints", {}))
        s.update(items=items, preview=None, pending=None)
        if not items:
            s.pop("constraints", None)
        return cart
    if name == "view_cart":
        return summary(p, s["items"])
    if name == "preview_order":
        cart = summary(p, s["items"])
        check(cart["items"], "Your cart is empty.")
        s.update(
            preview=dict(confirmation_id=key(), expires_at=t + 300000), pending=None
        )
        return dict(cart, **s["preview"])
    if name == "place_order":
        preview = s.get("preview")
        check(
            preview
            and preview["confirmation_id"] == f.confirmation_id
            and t < preview["expires_at"],
            "Preview expired or invalid. Review your cart again.",
        )
        cart = summary(p, s["items"])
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
