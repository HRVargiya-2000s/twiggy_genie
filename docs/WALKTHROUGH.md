# Round 2 demo and interview notes

## A five-minute demo

1. Start with the default Bengaluru vegetarian guest. Say “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts.” Expand the MCP calls row to show timing and outcomes for search, cart and preview trace. The cart shows ₹272 for a Mysore Masala Dosa in the supplied catalogue.
2. Say “make it two.” Two ₹272 portions exceed the explicit limit. Review the unchanged cart, type “preview” and then “yes”. Watch the status change after 30 seconds. Cancel before the next 30 seconds elapse or wait two minutes for delivery.
3. Set Pune, vegetarian, ₹400. Ask for “order 10 paneer biryanis for the office.” Explain that no open Pune menu offers this biryani. If you accept the alternative, the first yes only adds it. Review the total and show the separate high-value confirmation. The orders are simulated.
4. Open MCP Inspector using the README instructions. Create a fresh Bengaluru vegetarian token. Try adding D0002, then D0001. The first dish is chicken. Preview the second, change its quantity, and attempt placement with the old ID. Show the rejection.
5. To show group ordering, open the invite in a second browser profile with the same city and an empty host cart. Add a dish under the host budget and show the item appearing without a refresh.
6. Run `npm run test:mcp` for the client checks and `npm run eval` for the supplied intents. Open evaluations/results.json and discuss a failed case.

## Questions to practise

**Why keep confirmation in code?** A model can misunderstand a user or follow untrusted text. The commerce service checks the authenticated account, current preview, expiry, total and revision. A stale ID cannot place an edited cart. The chat checks actual affirmative turns separately.

**When does Genie ask instead of acting?** It asks when there is no identifiable dish or preference, an edit lacks a target, or a requested meal is unavailable. A specific request can fill a cart. Placement requires explicit review and consent.

**What changed after a failed evaluation?** Pune lacked paneer biryani, so the first implementation returned a generic no-match message. The revised flow quotes an available alternative and asks before adding it. A follow-up test checks all three approvals. Case 5 remains a first-turn miss because no original biryani cart was created.

**What would you improve next?** Validate the optional model with a separate language benchmark, add geocoding with user consent, and measure deployment latency separately. Be clear about the limited allergen labels and the city-centre ETA fallback.

## Showing unavailable dishes honestly

Start with the original catalog. Ask for chicken biryani for two in Delhi. Explain why the agent asks before adding a different meal. Open the city button, select **Include simulated branches**, save and repeat. Point out the Demo label and the two servings in the preview. The extra branch demonstrates the ordering flow separately from the original score. Expand the tool trace to identify the parser that handled the request.
