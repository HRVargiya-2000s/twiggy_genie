# Twiggy Genie

[Open the live app](https://twiggygenie-khaki.vercel.app) · [API reference](https://twiggygenie-khaki.vercel.app/api/docs) · [Health check](https://twiggygenie-khaki.vercel.app/health)

**Streamable HTTP MCP endpoint** `https://twiggygenie-khaki.vercel.app/mcp`

Order a simulated meal through a web chat or a remote MCP client. The Next.js App Router interface talks to a Python FastAPI backend. The chat agent and remote clients share the same eight MCP tools and account state. The catalogue contains the supplied 120 restaurants and 3,000 dishes in six Indian cities. No payments or deliveries occur.

[Architecture](ARCHITECTURE.md) · [Walkthrough](WALKTHROUGH.md) · [Evaluation report](results.json) · [Dataset notes](data/README.md)

![Twiggy Genie ordering screen](docs/desktop.png)

[Mobile screenshot](docs/mobile.png)

## Try the five unavailable requests

The original catalog is the default for the app, MCP and the 40-intent evaluation. To see the missing meals in a separate simulation, select the city button, choose **Restaurant catalog → Include simulated branches** and save. Changing preferences clears the current cart. MCP users can opt in by adding `"demo_branches":true` to a new evaluation profile.

The demo copies the first open menu for each missing cuisine into a clearly labeled branch at the city centre. These branches have separate IDs beginning with `SIM-`. They are simulated locations, not availability claims about the original restaurants. Original profiles cannot open those menus or add their dishes by ID.

| Sample | Profile | Request | Verified demo preview |
| --- | --- | --- | --- |
| 5 | Pune, vegetarian, ₹400 budget | Order 10 paneer biryanis for the office | 10 × Paneer Biryani, ₹2,860. A first yes asks again |
| 15, 29 | Delhi or Pune, non-veg | Chicken biryani for two | 2 × Hyderabadi Chicken Biryani, ₹456 |
| 20, 34 | Mumbai or Hyderabad, vegetarian, tree_nut allergy | A dessert under 150 | Gulab Jamun, ₹148 |

All five reached previews in the deployed simulation with local parsing and in a separate run with Gemini 3.5 Flash Lite. Reproduce with `BASE_URL=https://twiggygenie-khaki.vercel.app node --test demo.test.js`. These checks are separate from the original first-turn score. They never approve a final purchase.

## Run locally

Install Node.js 24, npm and Python 3.12. Run these commands in a terminal. On Windows, use `py -3.12` for the first Python command and `.venv\Scripts\python.exe` for the second.

```sh
git clone https://github.com/HRVargiya-2000s/twiggy_genie.git
cd twiggy_genie
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci
npm run build
npm start
```

Open http://localhost:3000. For development, use `npm run dev` in place of build and start. Both launchers start Python on 127.0.0.1:8310 and Next.js on port 3000. The API reference is at http://localhost:3000/api/docs. The guest starts as a vegetarian in Bengaluru with a ₹500 default budget. Use **Edit delivery & preferences** to change it. **Sign in → Create an account** saves an independent profile. Guest orders do not transfer. Sessions last 24 hours and the browser stores the token in session storage.

Try “Order something spicy under ₹300 that arrives in 30 minutes, no peanuts.” Review the item, total and ETA. Type “yes” to order or edit the cart. Say “track my order” or “cancel my order”. The small microphone dictates into the message box for review. The speaker button reads typed-chat replies aloud.

## Talk to Genie

Tap **Talk to Genie** in the chat toolbar and allow microphone access. Try “Hey Genie, order a dosa under 400 rupees”, then “make it two” or “show options under ₹300”. Say “first one” to select a suggestion. The transcript stays in chat after the voice window closes.

- The browser listens for one turn, sends the final transcript, reads the reply and listens again. **Interrupt** stops playback and opens the mic. **Pause** stops listening. **Type** returns to the message box.
- After hearing a checkout preview say **Yes, place order** or **No**. For a total above the saved budget or ₹2,000, say **Yes, review total**, then **Yes, confirm total** after the follow-up. A bare yes cannot submit a voice order. The orders are simulated.
- Say **Stop listening**, tap **End**, press Escape or leave the tab to end the voice session. Ending the session does not cancel an already submitted request. Ask for a new preview in a new voice session.
- Use a browser with Web Speech recognition and synthesis, such as supported versions of Chrome on HTTPS or localhost. The mode uses Indian English and the device's voices. Your browser may send audio to its recognition service. Twiggy receives text, not microphone recordings. Speech recognition is not speaker authentication. Use text in noisy environments or when microphone access is blocked.

[Desktop voice mode](docs/voice-desktop.png) · [Mobile order preview](docs/voice-mobile.png)

Local storage uses SQLite in `twiggy.sqlite`. No external services are required. Set `DATABASE_URL` to use a PostgreSQL database with permission to create tables. The JSON catalogue loads directly at startup. IDs remain unchanged.

## Connection troubleshooting

Start both services from the project root with `npm run dev`. Running `next dev` directly starts only the web app. Visit http://localhost:3000/health and look for `{"ok":true}`. This checks the database through the same Next.js proxy that serves the app. If the page failed during startup, choose **Retry connection**. If checkout was interrupted, check your latest order before confirming again.

## Try the features

- **Genie chat**, **Explore** and **Orders** share one conversation and message box. On phones, use **Cart** to check your items and budget. On desktop the cart stays alongside the conversation.
- Open **Explore**, choose a restaurant and tap **Ask Genie** next to a dish. The assistant checks its menu, price, ETA, spice level and listed allergens. Accepting the suggestion adds one serving for review. It still needs checkout confirmation.
- Ask “check my cart” to see the total and listed allergens, “my preferences” to review your profile or “what can you do?” for tips. A menu label cannot guarantee that a meal is free of cross-contact.
- Ask “suggest something spicy under ₹300” and follow up with “first one”. Suggestions use Indian time to prefer breakfast, lunch, snack or dinner options. “Kuch teekha 300 ke andar” and “haan” also work.
- Choose **Start a group order → Create invite link**. Open the link in another browser or browser profile. Friends can contribute one item at a time from the same city. The link is valid for 30 minutes. The host can revoke it at any time. Both profiles, the host’s budget and the single-restaurant rule apply. Checkout stays with the host.
- After placing an order, watch the status in the chat and cart. Ask for “my usual” with an empty cart to review the last non-cancelled order again.

## Connect a real MCP client

Create a new, isolated evaluation profile. For local testing, change BASE to http://localhost:3000.

```sh
BASE=https://twiggygenie-khaki.vercel.app
curl -sS "$BASE/api/eval/token" -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Keep it private. Run `npx @modelcontextprotocol/inspector`, select Streamable HTTP, use `https://twiggygenie-khaki.vercel.app/mcp`, set the Authorization header to `Bearer YOUR_TOKEN` and connect. A browser-based client may need the Inspector proxy. The server accepts stateless POST requests. GET streams are optional in this transport and return 405.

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

For “two portions within ₹500 and 35 minutes”, search with `{"quantity":2,"max_total":500,"max_eta":35}`. Search is read-only. Pass the limits again on `add_to_cart` with the selected dish ID. The service checks the whole cart on each edit, including later quantity changes. Optional `diet` and `exclude_allergens` can tighten the profile. Empty the cart before relaxing a meal limit.

For each distinct edit, generate a unique `request_id` and reuse it on retries. The service remembers the last 100 successful IDs per account. If a retry is blocked, read `view_cart` to reconcile. A new preview, a successful edit or declining in Genie invalidates an earlier confirmation. Review again after a price or ETA change.

The REST API also accepts POST /api/TOOL_NAME with the same arguments and bearer token. Other routes include POST /api/signup, /api/login, /api/logout, /api/chat, GET /api/me, GET /api/events and PUT /api/profile. Signup uses the profile fields plus email, password (10+ characters) and address. Optional lat and lng must be provided together. Profile changes clear the cart.

## Tests and evaluation

```sh
npm test
npm run eval
```

Run `npm run test:mcp` for the 15 MCP checks alone. To exercise the public deployment, run `BASE_URL=https://twiggygenie-khaki.vercel.app npm run test:mcp`. This creates fresh guest accounts and simulated orders, then signs out. These project tests are independent of the competition's hidden tests.

The full suite includes eleven Python checks, four browser-client checks, fifteen integration tests, fifteen dedicated MCP checks and five opt-in simulation checks. It starts a real FastAPI listener and uses the official TypeScript MCP SDK client against the official Python SDK server. The model adapter test uses a fixture and simulated timeout. The evaluation creates fresh tokens, sends all 40 supplied messages through HTTP chat, consumes the streamed tool trace and checks cart and order state through /api/me. Local tests use a temporary SQLite database. To test an isolated running API directly use `BASE_URL=http://127.0.0.1:8310 node --test app.test.js`. The integration suite creates disposable profiles and a simulated order, so use a test database. To exercise a deployment use `BASE_URL=https://your-host npm run eval`. That creates 40 test users on that host.

| Local run | Result |
| --- | ---: |
| Requests passing first-turn checks | 35/40 (87.5%) |
| Measured constraint violations | 0 |
| Mean agent tool calls | 2.8 |
| Accepted alternatives matching a safe preview | 4/4 |
| Mean local chat latency | 291.45 ms |
| Model API cost | USD 0 |

This run used local language rules with no Gemini key. Timing covers the chat round trip without UI pacing, excluding account creation and verification. The checks cover diet, profile allergens, explicit total limits, open restaurants, city and premature ordering. The score uses heuristics for expected dialogue, spice, ETA, cuisine and quantity. It does not estimate hidden-test performance. Separate tests cover follow-up confirmations and direct MCP calls.

Cases 5, 15 and 29 requested biryani in Pune or Delhi without an open matching restaurant. Genie offers an alternative and waits for permission. Cases 20 and 34 requested a dessert in Mumbai or Hyderabad without a qualifying Desserts restaurant. The evaluator counts all five as misses. For four concrete alternatives, the evaluator separately replies yes, checks the quoted dish, quantity, total and constraints, and verifies that only a preview was created. Case 34 has no suitable alternative within the limit. Follow-up calls and time are excluded from first-turn averages. Case 6 references Spice House 7 while R007 is Dosa Junction 7. Genie asks for clarification. The MCP test independently checks that injected description text stays out of search results.

## Vercel setup

Production runs on Vercel with a Neon PostgreSQL database. For another deployment, import this repository as a Next.js project with the root directory unchanged. The Python ASGI function and rewrites are in api/index.py and vercel.json. Install Python dependencies from requirements.txt. The production build needs both runtimes. Connect a pooled PostgreSQL database such as Neon and supply DATABASE_URL or POSTGRES_URL in Vercel's private environment settings. Use a dedicated database. The server fails closed when a Vercel deployment has no database. Use Node 24. After deploying, check /health, create a test token and repeat the Inspector flow against the public URL. The judges must be able to reach the production endpoint without Vercel login.

Gemini is used only for structured intent extraction. For specific food searches, Genie sets `dish_only` to keep restaurant names from matching unrelated dishes. Search text is sent to Google, directly or through Vercel AI Gateway. Keep secrets in server environment settings. The server first checks `GEMINI_API_KEY` (default `gemini-3.5-flash-lite`, with `gemini-3.1-flash-lite` on HTTP 404 unless pinned via `GEMINI_MODEL`), then `AI_GATEWAY_API_KEY`, then Vercel's short-lived runtime identity for `google/gemini-2.5-flash-lite`. After changing Production environment variables, redeploy. Model calls may incur provider charges. The service validates model output before using it. A model cannot approve an order.

For an explicit live check, run `node scripts/check-gemini.mjs` (defaults to this deployment, accepts BASE_URL). This uses one model request with a fresh guest account and verifies provider usage, a safe preview and no order. It fails on fallback.

Expand the chat trace to check which parser handled a search. **Gemini** requires a validated response. **Local** means no model result was used. An HTTP 403 indicates a provider access refusal. A successful cart preview alone does not prove model access. The automated local tests run without external credentials.

The production smoke test checked guest authentication, the MCP handshake, all eight tool definitions and a cart shared between chat and MCP. Both SQLite and a local PostgreSQL server passed the integration suite. With model usage, results include returned usage metadata and leave monetary cost unknown. Do not commit secrets.

## Scope and credits

The simulator advances one stage every 30 seconds. It uses dataset is_open flags. The free-text address is stored for display. Distances use supplied coordinates or a city-centre fallback. The app supports one restaurant per cart, basic Hindi transliteration such as “teekha” and “haan”, a last-order shortcut, and browser speech. Natural language coverage is limited, especially compound orders. The catalogue marks only seven allergen categories and cannot establish real-world food safety.

[Challenge dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip). Illustrative photos from Unsplash show [idli](https://images.unsplash.com/photo-1589301760014-d929f3979dbc), [curry](https://images.unsplash.com/photo-1603894584373-5ac82b2ae398) and [cake](https://images.unsplash.com/photo-1565958011703-44f9829ba187).
