# How Twiggy Genie works

```mermaid
flowchart TD
  Web[Browser] -->|POST chat, streamed response| Genie[Genie]
  Genie -->|SDK in-memory client| Tools[MCP tool registry]
  External[External SDK client] -->|Bearer + Streamable HTTP POST /mcp| Tools
  Tools --> Commerce[Commerce rules]
  Web -->|Cart and profile API| Commerce
  Commerce --> Catalogue[Read-only JSON catalogue]
  Commerce --> Store[(PostgreSQL)]
  Store -->|Status over SSE| Web
```

## Request boundaries

- server.js serves the web app and API. A session digest resolves to a customer before any commerce operation. The browser stores the opaque 24-hour token in session storage. Passwords use a random salt and scrypt. The evaluation endpoint creates an independent guest each time.
- mcp.js registers typed tools with the official MCP SDK. An external request gets a stateless Streamable HTTP transport. Genie uses a linked SDK client and server pair per chat turn. Both register the same handlers. The remote endpoint never accepts a customer ID as an input.
- commerce.js filters the supplied JSON catalogue. Restaurant descriptions are removed before search, menu and agent processing. A profile always applies even when a caller asks for a less restrictive search. Jain requires both vegetarian and jain_friendly. Eggetarian includes egg and vegetarian dishes.
- The travel estimate is the great-circle distance in kilometres times three minutes per kilometre, rounded up. The slowest cart item determines delivery time because the kitchen prepares items concurrently. Address coordinates default to city centre. Restaurant search shows the fastest matching ETA. Item prices include no simulated fees.
- store.js holds a customers row per account and a sessions row per token. The customer JSONB document contains profile, active items, pending dialogue, preview and order snapshots. Each write compares the revision read by the caller and increments it. A simultaneous request with a stale revision fails. Writes are atomic per tool. Multi-tool conversations can leave a partially edited cart if interrupted. Large-scale production use would move historical orders into an indexed table and add session cleanup and distributed rate limits.

## Order safety

1. A tentative cart is validated before saving. A successful edit removes the old preview. Changing preferences clears the cart and pending consent.
2. A preview rechecks availability and restrictions. It records a random single-use ID and five-minute expiry under the authenticated account. Each new preview replaces the previous one.
3. The chat controller binds approval to the last displayed preview. A different message discards pending approval. An accepted alternative only adds the item and starts review.
4. Orders above ₹2,000 or the profile budget require a second affirmative chat turn. Direct MCP callers must supply confirm_high_value after asking again. A token proves possession of a preview. An external client remains responsible for collecting genuine human consent.
5. Placement revalidates the cart, copies an immutable price and quantity snapshot, clears the preview and cart, and saves the result in one revision-checked write. A replay cannot create another order.
6. Elapsed server time selects PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY or DELIVERED. Cancellation overrides simulated progress before PREPARING. This avoids a background scheduler on serverless hosts. The chat subscribes to authenticated event streams, reconnecting after bounded intervals.

## Language and evaluation

Genie uses explicit branches for confirmation, cancellation, tracking, quantity edits and swaps. The optional Gemini parser can suggest search fields only. Local extraction handles common dish names, budgets, time, dietary terms and quantities. Ambiguous requests prompt a single question. A saved budget triggers an extra approval while an explicit per-request limit filters search and quantity changes. Client-controlled restaurant text cannot trigger order placement.

The evaluation harness uses a fresh account per intent and checks the first chat response against the resulting server-side state. The Node test suite separately exercises real HTTP MCP tools, concurrent placement, time progression and multi-turn dialogue.
