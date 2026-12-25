# Twiggy Genie architecture

The Next.js app handles presentation, microphone input and speech output. Python owns identity, constraints, conversation, menus and orders. One client cannot choose another customer ID.

```mermaid
flowchart TD
  Web[Next.js App Router] -->|POST chat| Genie[Python dialogue controller]
  Genie -->|In-process MCP session| Tools[Python SDK tool registry]
  External[External MCP client] -->|Streamable HTTP POST /mcp| Tools
  Tools --> Rules[Commerce rules]
  Web -->|Menus, cart and account| API[FastAPI]
  API --> Rules
  Rules --> Data[Read-only JSON catalogue]
  Rules --> Store[(SQLite or PostgreSQL)]
  API -->|Authenticated SSE| Web
```

## Code map

| File | Responsibility |
| --- | --- |
| app/page.jsx | Chat transcript, visible tool trace, cart, confirmation controls and order events |
| app/panels.jsx | Signup, login, preferences, menu browsing and group ordering |
| backend/main.py | HTTP routes, authentication dependency, SSE, group contributions |
| backend/tools.py | Typed MCP registry, Streamable HTTP transport and per-request account binding |
| backend/commerce.py | Input and output models, search, prices, constraints, confirmation IDs and simulated lifecycle |
| backend/agent.py | Intent extraction, deterministic dialogue decisions and in-process MCP client |
| backend/store.py | Session digests, password hashing, invitation expiry and transactional writes |
| scripts/check.mjs | Test process, disposable database and evaluation orchestration |

## Identity and writes

Passwords use per-account random salts and scrypt. Random bearer tokens expire in 24 hours. The database stores SHA-256 token digests. The browser keeps its token in session storage. The evaluation route creates an independent guest account on every call. Login and token creation share an in-process rate limit. For larger deployments this would need a distributed counter and expired-session cleanup.

The three tables hold customer records, session digests and short-lived invitation digests. A customer's JSON document contains profile, cart, current preview, dialogue state and orders. Each change uses a revision-checked SQL update. A concurrent losing request must reload before retrying. The model favors small per-user carts and short histories. Production-scale analytics would require indexed order rows.

A chat turn runs against a private snapshot. The controller invokes an official Python MCP ClientSession over an in-process channel. Its tools use the same schema and handler factory as remote MCP. The completed turn commits once before the answer streams. Remote requests commit per tool before returning. REST requests share the same commerce functions.

Group invitation codes travel in the URL fragment and are submitted in the contribution body. A valid link grants one operation, adding a dish. It cannot read the host profile, remove items, submit an order or bypass profile restrictions. Saving a profile, checking out, replacing a link or revoking it ends the previous invitation. Group contributions invalidate pending consent.

## MCP client behavior

Native clients can omit Origin. Browser requests with an Origin must match the serving host. Each tool advertises input and output schemas and read-only or write annotations. On success, clients receive the same data as structured content and JSON text. Chat traces expose only tool names, elapsed time, outcome and a short summary. They omit tokens, confirmation IDs and raw catalogue text.

A request_id on an edit protects against ambiguous network retries. It is recorded with the cart in the same revision-checked write. Duplicate IDs among the last 100 successful edits are rejected. A client can read the cart to resolve the outcome. A search does not change cart policy. The add operation merges explicit constraints into the cart, preserving the tighter price, time and diet limits and combining allergen exclusions.

## Runtime model and catalog selection

A server-side Gemini credential takes precedence over the Vercel gateway. The gateway uses a configured key or the function's request-scoped Vercel identity. Only the fixed gateway URL receives that identity. The chat trace contains provider usage and a sanitized failure category. Provider error bodies stay out of chat. A failed model call falls back to local parsing.

The standard catalog uses only the supplied locations. The optional demo profile mirrors open menus for missing cuisines. A separate ID namespace prevents collisions. Visibility is enforced at search, menu lookup, contribution, cart mutation and checkout. The demo test suite reports results separately from the reference evaluation.

## Safety and delivery

- The catalogue is seeded from the supplied JSON with original IDs. Restaurant descriptions are stripped during loading. The model receives the user's food request only. It cannot see tool credentials or approve payments.
- Direct Gemini or Vercel AI Gateway extraction returns a Pydantic-validated search suggestion. Local language rules remain available without an API key. The agent handles quantity changes, swaps, refusals, alternatives and consent in code. Unknown catalogue allergens fail closed. Label quality limits all allergy decisions.
- The restaurant must be open according to is_open and in the profile city. Jain requires vegetarian and jain_friendly. Eggetarian allows veg and egg. The cart checks restrictions again on each edit and at placement.
- Travel time equals great-circle distance in kilometres times three minutes per kilometre, rounded up. Coordinates default to city centre. A free-text address alone does not provide geocoding. The slowest item determines cart ETA because preparation is parallel. Restaurant results show the fastest matching ETA and up to four sample dishes. get_menu returns the complete matching menu.
- Explicit meal limits persist across quantity edits and group additions. The saved profile budget is a soft threshold. Exceeding it or ₹2,000 requires extra confirmation.
- A five-minute preview belongs to one authenticated account. Every successful edit and an explicit decline in chat invalidate it. Checkout rebuilds the cart and compares the full quote, including servings, prices and ETA, with the saved preview. New previews replace old ones. The final transaction checks the current ID, expiry, availability and total, inserts a snapshot, and clears the preview and cart. Optimistic concurrency prevents duplicate placement.
- The chat binds consent to the last displayed preview. Agreeing to an alternative only adds it for review. External MCP clients must obtain human consent themselves and send confirm_high_value after an extra approval. The server can verify the ID and flag but cannot verify what a third-party client displayed.
- The simulator advances every 30 seconds through PLACED, ACCEPTED, PREPARING, OUT_FOR_DELIVERY and DELIVERED. Cancellation is available in the first two stages. Elapsed time avoids dependence on a scheduler. The browser reconnects to bounded authenticated event streams for orders and group edits.

## Environments

Local Next.js rewrites public API requests to the loopback FastAPI service. The Vercel configuration targets the Python entry point under api/ and a separate Next.js build. A hosted database is required there. Production uses Neon PostgreSQL. The public deployment passed an authenticated MCP handshake and a streamed chat request. Both clients returned the same cart total.

## From a suggestion to a cart edit

Both chat and voice pass through the same [dialogue helpers](backend/dialogue.py). A general request such as “order food now” starts a read-only search. Gemini can extract a dish, browsing intent and sorting preference from longer requests. Local rules handle common wording and resolve follow-ups even when the provider is unavailable.

The server keeps a five-minute shortlist of up to 80 matching dish IDs with their estimated delivery times, quantities and constraints. Each page shows up to three. A comparison such as “which is cheapest?” focuses one of the displayed dishes. “Show more” clears that focus. The client receives structured meal details for rendering and sends a selection back by number. Adding a dish still goes through the commerce checks. A shortlist never serves as an order confirmation.

## Voice conversation

The Talk to Genie dialog uses browser speech recognition and synthesis. A turn begins after a user gesture or a completed reply. Interim text stays in the dialog. A final result ends recognition before the client sends a message to the same authenticated chat endpoint. Low reported confidence, silence and browser errors pause the loop. A generation counter rejects callbacks from previous recognition and playback attempts. The orb illustrates the conversation state and does not measure audio volume.

The server associates a voice preview with the current voice session and verifies a different explicit phrase at each approval stage. The session identifier is only a dialogue marker. Account authorization, expiry, quote comparison, budget and dietary checks remain in the shared MCP commerce layer. Text ordering keeps its existing consent flow.
