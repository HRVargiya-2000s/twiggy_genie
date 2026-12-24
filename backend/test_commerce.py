import unittest

from pydantic import ValidationError

from .commerce import STAGES, Problem, current, dishes, restaurants, run


class Checks(unittest.TestCase):
    def setUp(self):
        self.s = {
            "profile": {
                "city": "Bengaluru",
                "diet": "veg",
                "allergens": [],
                "budget": 9000,
            },
            "items": {},
            "orders": [],
        }

    def call(self, name, t=0, **kwargs):
        return run(self.s, name, kwargs, t)

    def test_original_catalogue_excludes_simulated_ids(self):
        self.s["profile"]["city"] = "Pune"
        self.assertEqual(
            self.call("search_restaurants", cuisine="Biryani")["restaurants"], []
        )
        self.s["profile"]["demo_branches"] = True
        restaurant = self.call("search_restaurants", cuisine="Biryani")["restaurants"][
            0
        ]
        self.s["profile"]["demo_branches"] = False
        with self.assertRaises(Problem):
            self.call("get_menu", restaurant_id=restaurant["id"])
        with self.assertRaises(Problem):
            self.call("add_to_cart", dish_id=restaurant["dishes"][0]["id"])

    def test_expiry_and_edits(self):
        self.call("add_to_cart", dish_id="D0001")
        cid = self.call("preview_order")["confirmation_id"]
        with self.assertRaises(Problem):
            self.call("place_order", 300000, confirmation_id=cid)
        self.call("add_to_cart", dish_id="D0001")
        with self.assertRaises(Problem):
            self.call("place_order", 1, confirmation_id=cid)
        with self.assertRaises(ValidationError):
            self.call("place_order")

    def test_quoted_terms_are_bound_to_checkout(self):
        self.call("add_to_cart", dish_id="D0001")
        cid = self.call("preview_order")["confirmation_id"]
        self.s["items"]["D0001"] = 2
        with self.assertRaisesRegex(Problem, "changed"):
            self.call("place_order", confirmation_id=cid)
        self.assertFalse(self.s["orders"])

    def test_exclusions(self):
        from .agent import exclusions

        self.assertEqual(
            exclusions("no dairy, peanuts or tree nuts"),
            {"dairy", "peanut", "tree_nut"},
        )
        self.assertEqual(
            exclusions("egg-free, without milk and soy"), {"egg", "dairy", "soy"}
        )

    def test_large_order(self):
        self.call("add_to_cart", dish_id="D0001", quantity=7)
        cid = self.call("preview_order")["confirmation_id"]
        with self.assertRaises(Problem):
            self.call("place_order", confirmation_id=cid)
        order = self.call("place_order", confirmation_id=cid, confirm_high_value=True)
        self.assertEqual(
            [current(order, t)["status"] for t in range(0, 150000, 30000)], STAGES
        )
        with self.assertRaises(Problem):
            self.call("cancel_order", 60000, order_id=order["order_id"])

    def test_allergy_and_diet(self):
        p = self.s["profile"]
        for diet, did in [("veg", "D0002"), ("jain", "D0001"), ("eggetarian", "D0002")]:
            p.update(diet=diet)
            with self.assertRaisesRegex(Problem, "Blocked"):
                self.call("add_to_cart", dish_id=did)
        for label in [
            "peanut",
            "tree_nut",
            "egg",
            "gluten",
            "soy",
            "dairy",
            "shellfish",
        ]:
            d = next(
                d
                for d in dishes.values()
                if label in d["allergens"]
                and restaurants[d["restaurant_id"]]["is_open"]
            )
            p.update(
                diet="nonveg",
                city=restaurants[d["restaurant_id"]]["city"],
                allergens=[label],
            )
            with self.assertRaisesRegex(Problem, "Blocked"):
                self.call("add_to_cart", dish_id=d["id"])
        self.assertFalse(self.s["items"])

    def test_closed(self):
        d = next(
            d for d in dishes.values() if not restaurants[d["restaurant_id"]]["is_open"]
        )
        self.s["profile"]["city"] = restaurants[d["restaurant_id"]]["city"]
        with self.assertRaisesRegex(Problem, "closed"):
            self.call("add_to_cart", dish_id=d["id"])

    def test_travel(self):
        r = restaurants["R001"]
        self.s["profile"].update(lat=r["lat"], lng=r["lng"])
        ds = self.call("get_menu", restaurant_id="R001", max_eta=10)["dishes"]
        self.assertTrue(any(d["id"] == "D0001" and d["eta_minutes"] == 10 for d in ds))
        self.assertTrue(all(d["eta_minutes"] <= 10 for d in ds))


class ModelAdapter(unittest.IsolatedAsyncioTestCase):
    async def test_parser_and_offline_fallback(self):
        import json
        import os
        from unittest.mock import AsyncMock, patch

        import httpx

        from .agent import interpret

        events = []
        data = {
            "query": "dosa",
            "quantity": 2,
            "max_price": 400,
            "max_eta": None,
            "clarify": False,
            "exclude_allergens": ["dairy"],
        }
        sample = {
            "usageMetadata": {"promptTokenCount": 10},
            "candidates": [{"content": {"parts": [{"text": json.dumps(data)}]}}],
        }
        response = httpx.Response(
            200, json=sample, request=httpx.Request("POST", "https://example.org")
        )
        with (
            patch.dict(os.environ, {"GEMINI_API_KEY": "fixture"}),
            patch.object(httpx.AsyncClient, "post", new_callable=AsyncMock) as post,
        ):
            post.return_value = response
            self.assertEqual(await interpret("do dosa", events.append), data)
            self.assertEqual(events[0]["usage"]["promptTokenCount"], 10)
            post.side_effect = httpx.ReadTimeout("timeout")
            self.assertEqual(await interpret("do dosa", events.append), {})
            self.assertIn("notice", events[-1])

    async def test_gateway_identity_stays_out_of_chat(self):
        import json
        import os
        from unittest.mock import AsyncMock, patch

        import httpx

        from .agent import interpret

        events = []
        intent = {
            "query": "dosa",
            "quantity": 1,
            "max_price": None,
            "max_eta": None,
            "clarify": False,
            "exclude_allergens": [],
        }
        with (
            patch.dict(os.environ, {"VERCEL": "1"}, clear=True),
            patch.object(httpx.AsyncClient, "post", new_callable=AsyncMock) as post,
        ):
            post.return_value = httpx.Response(
                200,
                json={
                    "choices": [{"message": {"content": json.dumps(intent)}}],
                    "usage": {"total_tokens": 45},
                },
                request=httpx.Request("POST", "https://example.org"),
            )
            self.assertEqual(
                await interpret("dosa", events.append, "fixture-identity"), intent
            )
            self.assertEqual(
                post.call_args.kwargs["headers"]["Authorization"],
                "Bearer fixture-identity",
            )
            self.assertNotIn("fixture-identity", str(events))
            self.assertEqual(events[0]["usage"]["total_tokens"], 45)

    async def test_quick_filters_are_read_only_and_need_no_cuisine(self):
        from unittest.mock import patch

        from .agent import turn

        for message in ("Show options under ₹300", "Show food within 30 minutes"):
            state = {
                "profile": {
                    "city": "Bengaluru",
                    "diet": "veg",
                    "allergens": [],
                    "budget": 500,
                },
                "items": {},
                "orders": [],
            }

            async def call(name, state=state, **kwargs):
                self.assertIn(name, ("view_cart", "search_restaurants"))
                return run(
                    state, name, {k: v for k, v in kwargs.items() if v is not None}
                )

            with patch(
                "backend.agent.interpret", return_value={"clarify": True}
            ) as model:
                answer = await turn(state, message, call, lambda e: None)
                model.assert_not_called()
            self.assertIn("My picks", answer)
            self.assertTrue(state["pending"]["picks"])
            self.assertFalse(state["items"])
