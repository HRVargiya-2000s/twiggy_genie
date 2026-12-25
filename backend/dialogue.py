"""Read-only menu suggestions and references shared by typed and spoken turns."""

import re

from .commerce import check, dishes, now, restaurants

NUM = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
}
ORDINALS = {
    "first": 1,
    "second": 2,
    "third": 3,
    "one": 1,
    "two": 2,
    "three": 3,
    "1st": 1,
    "2nd": 2,
    "3rd": 3,
}


def normalize_request(message):
    text = " ".join(message.lower().replace("’", "'").split()).strip(" ,.!?")
    text = re.sub(r"^(?:(?:hi|hello|hey|ok|okay)\s+)?genie\b[, ]*", "", text) or "hello"
    text = re.sub(
        r"^(?:(?:please|pls|plz|can you|could you|would you|can i|could i|i want to|i'd like to|i would like to)\b[, ]+)+",
        "",
        text,
    )
    text = re.sub(r"(?:[, ]+(?:please|pls|plz|thanks))+$", "", text)
    text = re.sub(
        r"\b(\w+) hundred\b",
        lambda m: str(NUM[m[1]] * 100) if m[1] in NUM else m[0],
        text,
    )
    text = re.sub(r"\b(\d+)\s*(?:rupees?|rs\.?|bucks)\b", r"₹\1", text)
    text = re.sub(r"\b(?:rs\.?|inr)\s*(?=\d)", "₹", text)
    text = re.sub(r"\b(?:ordr|oder|ordar)\b", "order", text)
    text = re.sub(r"\b(?:fod|foood)\b", "food", text)
    text = re.sub(r"\bdosas?\b", "dosa", text)
    text = re.sub(r"\b(?:biryanis|biriyani|biryani's)\b", "biryani", text)
    text = re.sub(r"\b(?:a couple of)\b", "two", text)
    text = re.sub(
        r"^(?:make (?:that|this)|change (?:that|it) to|increase it to) ",
        "make it ",
        text,
    )
    return text.replace("₹ ", "₹")


def broad_request(t):
    return bool(
        re.fullmatch(
            r"(?:(?:i'm|i am|im) (?:really |very )?(?:hungry|starving)|(?:i want |i need |i'd like |i would like |let's |help me |just )?(?:(?:order|find|get|have|show|suggest|recommend|buy|bring|send|deliver)(?: me)? )?(?:(?:some|a|any|my) )?(?:food|food delivery|meal|something to eat|something for (?:lunch|dinner)|lunch|dinner|breakfast|snacks?|options|food options|something|anything)|(?:order|eat|start an order|order in|feed me|let me order|let me order food|help me order|place an order|place my order)|(?:kuch )?khana (?:order karo|chahiye|mangwa do)|what (?:can|should) i (?:order|eat)|what(?:'s| is) available)(?: (?:right )?now| today| for me| abhi){0,2}",
            t,
        )
    )


def render_options(state, pending, lead="My picks"):
    state["pending"] = pending
    q = pending["quantity"]
    return (
        lead
        + " · "
        + ", ".join(
            f"{i}. {dishes[k]['name']} ₹{q * dishes[k]['price']} ({pending['eta'][k]} min)"
            for i, k in enumerate(pending["picks"], 1)
        )
        + ". Which would you like?"
    )


def shortlist(state, choices, constraints, q, lead):
    # Prefer distinct dishes, retaining lower-ranked variants for the next page.
    unique, others, seen = [], [], set()
    for dish in choices:
        name = dish["name"].split(" (")[0]
        (others if name in seen else unique).append(dish)
        seen.add(name)
    pool = (unique + others)[:80]
    ids = [d["id"] for d in pool]
    return render_options(
        state,
        {
            "picks": ids[:3],
            "pool": ids,
            "eta": {d["id"]: d["eta_minutes"] for d in pool},
            "offset": 0,
            "quantity": q,
            "until": now() + 300000,
            "constraints": constraints,
        },
        lead,
    )


def follow_up(state, pending, t):
    """Return a read-only answer or the user's explicit selection index."""
    if "pool" not in pending:
        return None
    shown = pending["picks"]
    q = pending["quantity"]

    def retain(text):
        check(
            pending["until"] > now(),
            "These suggestions expired. Please ask for a new list.",
        )
        state["pending"] = pending
        return text

    if re.fullmatch(
        r"(?:show |give |suggest |find )?(?:me )?(?:some )?(?:more|other|different|next|another|something else|anything else|what else)(?: (?:options|choices|meals|food|suggestions|ones|dishes|three|3))?",
        t,
    ):
        start = pending["offset"] + len(shown)
        batch = pending["pool"][start : start + 3]
        if not batch:
            return retain("Those are all the matches. Would you like a different dish?")
        pending.update(offset=start, picks=batch)
        pending.pop("focus", None)
        return retain(render_options(state, pending, "More options"))
    t = re.sub(r"^(add .+) to (?:my |the )?cart$", r"\1", t)
    ref = re.fullmatch(
        r"(?:(?:i(?:'ll| will) (?:have|take)|i want|i choose|go with|choose|select|add|order|get|take|pick|give me|let's try|tell me about|what about|how about|how spicy is|what is in|what's in|how much is|details (?:for|on)) )?(?:the )?(?:(?:option|number|choice|item) )?(first|second|third|one|two|three|1st|2nd|3rd|[1-3]|last|cheapest|fastest|quickest|least spicy|highest rated)(?: (?:one|option|dish|choice|item|to my cart))?",
        t,
    )
    if t in {
        "what about it",
        "how spicy is it",
        "what's in it",
        "how much is it",
        "tell me more about it",
        "does it have allergens",
    }:
        if not pending.get("focus"):
            return retain("Which option would you like to know about?")
        t = f"tell me about option {shown.index(pending['focus']) + 1}"
        ref = re.search(r"([1-3])$", t)
    if t in {
        "add it",
        "add that",
        "i'll take it",
        "order that",
        "order it",
        "add it to my cart",
        "go with that",
        "get that one",
        "that one",
        "add that one",
        "yes add it",
    }:
        if not pending.get("focus"):
            return retain("Which option would you like to add?")
        return shown.index(pending["focus"]) + 1
    metric = re.search(
        r"\b(cheapest|fastest|quickest|least spicy|highest rated|most affordable|best rated)\b",
        t,
    )
    if metric and (
        ref or re.fullmatch(r"(?:what|which|tell me|show me|compare|is).{0,55}", t)
    ):
        key = metric[1]

        def score(k):
            d = dishes[k]
            if key in ("quickest", "fastest"):
                return pending["eta"][k]
            if key == "least spicy":
                return d["spice_level"]
            if "rated" in key:
                return -d["rating"]
            return d["price"]

        idx = shown.index(min(shown, key=score)) + 1
    elif ref:
        word = ref[1]
        idx = (
            len(shown)
            if word == "last"
            else ORDINALS.get(word, int(word) if word.isdigit() else 0)
        )
    else:
        idx = None
    if idx:
        if idx > len(shown):
            return retain(
                f"I have {len(shown)} options here. Which one would you like?"
            )
        if not re.match(r"(tell|show|how|what|which|compare|is|details)", t) and (
            not metric
            or re.match(
                r"(add|order|select|choose|take|pick|go with|get|give me|i |i'll)", t
            )
        ):
            return idx
        k = shown[idx - 1]
        pending["focus"] = k
        d = dishes[k]
        return retain(
            f"Option {idx} · {d['name']} from {restaurants[d['restaurant_id']]['name']} · ₹{d['price'] * q} · {pending['eta'][k]} min · ★ {d['rating']} · Spice {d['spice_level']}/5. Listed allergens — {', '.join(d['allergens']) or 'none listed'}. Say “add it” or choose another option."
        )
    # Refine a search without relaxing the profile or any previously stated limits.
    sort = re.fullmatch(
        r"(?:show |give |find |make )?(?:me |it )?(?:something |some )?(cheaper|faster|quicker|milder|less spicy|spicier|spicy|mild|cheap|quick|fast)(?: (?:options|ones|meals|food))?",
        t,
    )
    price = re.fullmatch(
        r"(?:(?:only|anything|something|show me|keep it|make it|my budget is|budget) )?(?:under |below |within |up to )?₹?(\d{2,5})",
        t,
    )
    eta = re.fullmatch(
        r"(?:(?:within|under|in|less than) )?(\d+)\s*(?:minutes?|mins?)", t
    )
    if not (sort or price or eta):
        return None
    constraints = pending["constraints"].copy()
    pool = pending["pool"]
    if sort:
        rule = sort[1]
        if rule in ("cheaper", "cheap"):
            pool = sorted(pool, key=lambda k: dishes[k]["price"])
            if rule == "cheaper":
                pool = [
                    k for k in pool if dishes[k]["price"] < dishes[shown[0]]["price"]
                ]
        elif rule in ("faster", "quicker", "fast", "quick"):
            pool = sorted(pool, key=lambda k: pending["eta"][k])
            if rule in ("faster", "quicker"):
                pool = [k for k in pool if pending["eta"][k] < pending["eta"][shown[0]]]
        else:
            hot = rule in ("spicier", "spicy")
            pool = [
                k
                for k in pool
                if (
                    dishes[k]["spice_level"] >= 4
                    if hot
                    else dishes[k]["spice_level"] <= 2
                )
            ]
    else:
        field = "limit" if price else "time"
        cap = int((price or eta)[1])
        constraints[field] = min(cap, constraints.get(field) or cap)
        if price:
            subtotal = sum(dishes[k]["price"] * n for k, n in state["items"].items())
            pool = [k for k in pool if subtotal + q * dishes[k]["price"] <= cap]
        else:
            pool = [k for k in pool if pending["eta"][k] <= cap]
    if not pool:
        return "None of those matches fit. What else would you like to try?"
    pending.update(picks=pool[:3], pool=pool, offset=0, constraints=constraints)
    pending.pop("focus", None)
    return retain(render_options(state, pending, "Updated picks"))
