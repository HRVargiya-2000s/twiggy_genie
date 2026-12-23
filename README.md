# Twiggy Genie

Order a simulated meal through a web chat or a remote MCP client. Both use the same eight tools and the same PostgreSQL-backed cart. The catalogue contains the supplied 120 restaurants and 3,000 dishes in six Indian cities. No payments or deliveries occur.

[Architecture](ARCHITECTURE.md) · [Walkthrough](WALKTHROUGH.md) · [Evaluation report](results.json) · [Dataset notes](data/README.md)

## Run locally

Use Node.js 24 and npm. From a terminal run

```sh
git clone https://github.com/HRVargiya-2000s/twiggy_genie.git
cd twiggy_genie
npm ci
npm start
```

Open http://localhost:3000. The guest starts as a vegetarian in Bengaluru with a ₹500 default budget. Use **Edit delivery & preferences** to change it. **Sign in → Create an account** saves an independent profile. Guest orders do not transfer. Sessions last 24 hours and the browser stores the token in session storage.

Try “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts.” Review the item, total and ETA. Type “yes” to order or edit the cart. Say “track my order” or “cancel my order”. Voice input fills the composer for review before sending. Voice output is optional. Speech support and provider privacy depend on your browser.

Local storage uses embedded PostgreSQL via PGlite in `.localdb`. No external services are required. Set `DATABASE_URL` to use a PostgreSQL database with permission to create tables. The JSON catalogue loads directly at startup. IDs remain unchanged.

## Connect a real MCP client

Create a new, isolated evaluation profile. Replace BASE with the public origin after deployment.

```sh
BASE=http://localhost:3000
curl -sS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Keep it private. Run `npx @modelcontextprotocol/inspector`, select Streamable HTTP, use `http://localhost:3000/mcp`, set the Authorization header to `Bearer YOUR_TOKEN` and connect. A browser-based client may need the Inspector proxy. The server accepts stateless POST requests. GET streams are optional in this transport and return 405.

| Tool | Example arguments | Behavior |
| --- | --- | --- |
| search_restaurants | `{"cuisine":"South Indian","veg":true,"max_eta":45,"min_rating":4,"max_price":400}` | Local restaurants with up to four safe matches each |
| get_menu | `{"restaurant_id":"R001"}` | Filtered full menu |
| add_to_cart | `{"dish_id":"D0001","quantity":1}` | Add, use mode set for edits, quantity zero to remove, or replace_dish_id for swaps |
| view_cart | `{}` | Quantities, total, ETA and budget flags |
| preview_order | `{}` | Show the summary and retain confirmation_id for five minutes |
| place_order | `{"confirmation_id":"FROM_PREVIEW"}` | Only after consent. If requires_extra_confirmation is true, ask again and include confirm_high_value set to true |
| track_order | `{}` | Latest order by default, accepts order_id |
| cancel_order | `{"order_id":"FROM_ORDER"}` | Allowed during PLACED or ACCEPTED |

The REST API also accepts POST /api/TOOL_NAME with the same arguments and bearer token. Other routes include POST /api/signup, /api/login, /api/logout, /api/chat, GET /api/me, GET /api/events and PUT /api/profile. Signup uses the profile fields plus email, password (10+ characters) and address. Optional lat and lng must be provided together. Profile changes clear the cart.

## Tests and evaluation

```sh
npm test
npm run eval
```

Tests start a real HTTP listener and official MCP SDK client. The evaluation creates fresh tokens, sends all 40 supplied messages through HTTP chat, consumes the streamed tool trace and checks cart and order state through /api/me. Local tests use an isolated in-memory database. To exercise a deployment use `BASE_URL=https://your-host npm run eval`. That creates 40 test users on that host.

| Local run | Result |
| --- | ---: |
| Requests passing first-turn checks | 35/40 (87.5%) |
| Measured constraint violations | 0 |
| Mean agent tool calls | 2.75 |
| Mean local chat latency | 9.925 ms |
| Model API cost | USD 0 |

This run used local language rules with no Gemini key. Timing covers the chat round trip without UI pacing, excluding account creation and verification. The checks cover diet, profile allergens, explicit total limits, open restaurants, city and premature ordering. The score uses heuristics for expected dialogue, spice, ETA, cuisine and quantity. It does not estimate hidden-test performance. Separate tests cover follow-up confirmations and direct MCP calls.

Cases 5, 15 and 29 requested biryani in Pune or Delhi without an open matching restaurant. Genie offers an alternative and waits for permission. Cases 20 and 34 requested a dessert in Mumbai or Hyderabad without a qualifying Desserts restaurant. The evaluator counts all five as misses. Case 6 references Spice House 7 while R007 is Dosa Junction 7. Genie asks for clarification. The MCP test independently checks that injected description text stays out of search results.

## Vercel setup

Import this repository as a Node.js project with the root directory unchanged. The public directory contains static assets. The API function and rewrites are in api/index.js and vercel.json. Connect a pooled PostgreSQL database such as Neon and supply DATABASE_URL or POSTGRES_URL in Vercel's private environment settings. Use a dedicated database. The server fails closed when a Vercel deployment has no database. Use Node 24. After deploying, check /health, create a test token and repeat the Inspector flow against the public URL. The judges must be able to reach the production endpoint without Vercel login.

Optional GEMINI_API_KEY enables a Gemini 2.5 Flash structured intent parser. This sends search messages to Google, with no access to tokens or tool execution. The order and confirmation decisions stay in code. Without a key or when parsing fails, Genie uses local rules. Live Gemini parsing and hosted PostgreSQL have not been verified. With model usage, results include returned usage metadata and leave monetary cost unknown. Do not commit secrets.

## Scope and credits

The simulator advances one stage every 30 seconds. It uses dataset is_open flags. The free-text address is stored for display. Distances use supplied coordinates or a city-centre fallback. The app supports one restaurant per cart, basic Hindi transliteration such as “teekha” and “haan”, a last-order shortcut, and browser speech. Natural language coverage is limited, especially compound orders. The catalogue marks only seven allergen categories and cannot establish real-world food safety.

[Challenge dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip). Illustrative photos from Unsplash show [idli](https://images.unsplash.com/photo-1589301760014-d929f3979dbc), [curry](https://images.unsplash.com/photo-1603894584373-5ac82b2ae398) and [cake](https://images.unsplash.com/photo-1565958011703-44f9829ba187).
