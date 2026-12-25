<div align="center">
  <img src="public/genie.svg" width="112" alt="Twiggy's smiling chef mascot">
  <h1>Twiggy Genie</h1>
  <p><strong>Order food by chat, voice or an MCP client.</strong><br>One cart follows you from the first suggestion to the final confirmation.</p>
  <p>India AI Open · Round 2 · AI Engineer<br>Submitted by <a href="https://github.com/HRVargiya-2000s"><strong>Hiren Vargiya</strong></a></p>
  <p>
    <a href="https://twiggygenie-khaki.vercel.app"><img alt="Open live demo" src="https://img.shields.io/badge/Open_live_demo-6544E9?style=for-the-badge"></a>
    <a href="https://twiggygenie-khaki.vercel.app/api/docs"><img alt="API reference" src="https://img.shields.io/badge/API_reference-242145?style=for-the-badge"></a>
    <a href="ARCHITECTURE.md"><img alt="Architecture" src="https://img.shields.io/badge/Architecture-35465B?style=for-the-badge"></a>
  </p>
  <p><a href="#try-it-in-one-minute">Quick demo</a> · <a href="#connect-an-mcp-client">MCP setup</a> · <a href="#evaluation">Evaluation</a> · <a href="#run-locally">Local setup</a> · <a href="docs/WALKTHROUGH.md">Walkthrough</a></p>
</div>

[![Genie chat with meal suggestions, a live cart and a voice conversation button](docs/images/conversation.gif)](https://twiggygenie-khaki.vercel.app)

> **120 restaurants · 3,000 dishes · 6 cities · 8 MCP tools**
> Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune. All orders are simulated. No payments or deliveries occur.

## Try it in one minute

[Open Genie](https://twiggygenie-khaki.vercel.app) as a guest. The default profile is vegetarian, in Bengaluru, with a ₹500 meal budget. Tap **Order food** or open **Talk to Genie** and say “Order food now.” Both start a search using your current profile.

| Your next turn | What changes |
| --- | --- |
| “Show more.” | Genie shows the next available matches. |
| “Under three hundred rupees.” | The shortlist narrows to dishes that fit the remaining budget. |
| “Which one is fastest?” | Genie compares the displayed delivery estimates. |
| “Tell me about the second one.” | Check the restaurant, price, spice level and listed allergens. |
| “Add it.” | Genie adds that dish and shows a preview. You can still edit or decline. |

[Desktop screenshot](docs/images/desktop.png) · [Mobile screenshot](docs/images/mobile.png) · [Voice preview](docs/images/voice-desktop.png)

### Try a request with four constraints

Start a new chat with an empty cart and try the first request from the [supplied evaluation set](data/intents.json).

> **You** · Order something spicy under ₹300 that arrives in 30 minutes, no peanuts. I am vegetarian.
>
> **Genie** · 1 × Mysore Masala Dosa (Regular) from Sweet Corner 85 · ₹272 · 20 min. Place this order? Reply yes to confirm.

That preview comes from [the recorded run](evaluations/results.json). Expand **MCP calls** to inspect which tools ran and how long they took. Then try these follow-ups.

| Say or type | What to watch for |
| --- | --- |
| “Make it two.” | Two portions would cost ₹544. The original ₹300 limit still applies, so the cart stays unchanged. |
| “Preview.” | Genie reads the cart again and issues a fresh confirmation. |
| “Yes.” | In text chat, the reviewed order is placed. Open **Orders** to follow it. |
| “Track my order.” | Chat and the order panel show the same status. Cancel while the order is still placed or accepted. |

**Why the two budgets matter** · “Under ₹300” is a hard limit for this cart. The ₹500 saved in the profile is a warning threshold. Spending above the saved budget or ₹2,000 requires another confirmation.

## Talk to Genie

<div align="center">
  <img src="docs/images/mobile.png" width="29%" alt="Mobile chat and meal suggestions">
  &nbsp;&nbsp;
  <img src="docs/images/voice-mobile.png" width="32%" alt="Voice mode reading a dosa preview and waiting for spoken consent">
</div>

Tap **Talk to Genie**, allow microphone access and say “Hey Genie, order a dosa under 400 rupees.” Genie shows a live transcript, reads its reply aloud and listens for the next turn.

- **Choose a dish** with “show options under ₹300” and “first one”. Basic Hinglish phrases such as “kuch teekha 300 ke andar” also work in chat.
- **Approve a voice preview** with “Yes, place order.” For a higher total, say “Yes, review total” and then “Yes, confirm total” when prompted. A bare “yes” cannot place a voice order.
- **Control the conversation** with Interrupt, Pause, Type or End. Say “stop listening” to close the voice session. Ending the session leaves submitted requests intact.

[Desktop voice preview](docs/images/voice-desktop.png) · Voice mode uses Indian English and browser speech services over HTTPS or localhost. Browser support varies. Your browser may process audio online. Twiggy receives text. Speech recognition does not authenticate a speaker.

<details>
<summary><strong>More ways to try the app</strong> · menus, group orders and repeat meals</summary>

- **Explore → Ask Genie** checks a dish’s price, spice, ETA and listed allergens before adding it. Switch between Explore, Orders and chat without losing the conversation. Phones have a dedicated Cart tab.
- **Start a group order → Create invite link** lets another user in the same city contribute for 30 minutes. Both profiles and the host’s budget apply. Only the host can check out. The host can revoke the link.
- **“My usual”** previews the latest non-cancelled order in an empty cart. Suggestions can use Indian local time to favour breakfast, lunch, snacks or dinner.
- **Delivery & preferences** changes city, diet, allergens, address and budget. Saving clears the cart and ends sharing. **Sign in → Create an account** starts a separate profile. Guest orders stay with the guest.
- The small microphone dictates a message for review. The speaker button reads typed-chat replies aloud.

</details>

## Connect an MCP client

| Setting | Value |
| --- | --- |
| Endpoint | `https://twiggygenie-khaki.vercel.app/mcp` |
| Transport | Streamable HTTP, stateless POST |
| Authentication | `Authorization: Bearer YOUR_TOKEN` |
| Service checks | [Health](https://twiggygenie-khaki.vercel.app/health) · [OpenAPI](https://twiggygenie-khaki.vercel.app/api/docs) |

### 1. Create a test user

Every `POST /api/eval/token` creates an isolated guest with its own cart and orders. For a local run, change `BASE` to `http://localhost:3000`.

```sh
BASE=https://twiggygenie-khaki.vercel.app
curl -fsS "$BASE/api/eval/token" \
  -H 'Content-Type: application/json' \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

The response is `{"token":"..."}`. Keep it private. Sessions last 24 hours. Supported diets are `veg`, `jain`, `eggetarian` and `nonveg`.

### 2. Connect and discover the tools

```sh
npx @modelcontextprotocol/inspector
```

Select **Streamable HTTP**, paste the endpoint and add the bearer header. Connect, then select **List Tools**. Use the Inspector proxy if the browser blocks a direct connection. Opening `/mcp` in a browser sends GET and does not run the MCP handshake.

### 3. Walk through an order

The examples use the Bengaluru test profile above. A client should always use IDs returned by the current search, menu and preview.

| Tool | Example input | Result |
| --- | --- | --- |
| `search_restaurants` | `{"query":"dosa","dish_only":true,"max_price":400}` | Open local kitchens and up to four matching dishes each |
| `get_menu` | `{"restaurant_id":"R001"}` | Menu filtered by the user’s profile |
| `add_to_cart` | `{"dish_id":"D0001","quantity":1,"max_total":400}` | Updated cart with a hard ₹400 limit |
| `view_cart` | `{}` | Quantities, total, ETA and budget flags |
| `preview_order` | `{}` | A five-minute quote and a user-bound `confirmation_id` |
| `place_order` | `{"confirmation_id":"FROM_PREVIEW"}` | A simulated order, only after approval |
| `track_order` | `{}` | Latest status, or pass an `order_id` |
| `cancel_order` | `{"order_id":"FROM_ORDER"}` | Cancellation during `PLACED` or `ACCEPTED` |

> [!IMPORTANT]
> Show the preview and wait for explicit consent. If `requires_extra_confirmation` is true, ask again before sending `confirm_high_value: true`. The server validates the quote and flag. A third-party assistant is responsible for obtaining the user’s consent.

**Try a rejected order** · Preview the cart, remove the dish with `{"dish_id":"D0001","quantity":0}`, then try the old confirmation ID. Checkout must fail. The same protection applies to expired, replaced, reused and other users’ previews.

<details>
<summary><strong>Client integration notes</strong> · filters, retries and REST routes</summary>

- For two portions within ₹500 and 35 minutes, search with `{"quantity":2,"max_total":500,"max_eta":35}`. Search is read-only. Pass those limits again on `add_to_cart` to enforce them across later edits. Extra `diet` and `exclude_allergens` restrictions can only tighten the profile.
- Use `mode: "set"` to change quantity, zero to remove, or `replace_dish_id` to swap. Each cart holds food from one restaurant.
- Give each edit a unique `request_id`. Reuse it only when retrying that edit. The server rejects duplicates among the last 100 successful IDs. Read `view_cart` to reconcile an uncertain result.
- REST clients can call `POST /api/TOOL_NAME` with the same arguments and bearer token. Other endpoints include `POST /api/signup`, `/api/login`, `/api/logout`, `/api/chat`, `GET /api/me`, `GET /api/events` and `PUT /api/profile`. Signup requires an email, a password of at least 10 characters and an address. Provide both `lat` and `lng` or omit both.

</details>

## How it works

```mermaid
flowchart LR
    A["Next.js chat and voice"] --> B["Python dialogue controller"]
    B -->|In-process MCP| D["8 typed tools"]
    C["External assistant"] -->|Streamable HTTP| D
    D --> E["Commerce rules"]
    E --> F[("PostgreSQL or SQLite")]
    E --> G["Supplied menus"]
    B -.->|Intent extraction| H["Gemini"]
    style D fill:#ede9ff,stroke:#6544e9,color:#372580
    style E fill:#e8f4eb,stroke:#346749,color:#183d27
```

| Responsibility | Implementation |
| --- | --- |
| Dialogue | [Genie](backend/agent.py) asks clarifying questions, interprets edits and handles consent. [Dialogue helpers](backend/dialogue.py) resolve references to menu results. Gemini extracts search fields and ranking preferences. Local rules handle fallback. |
| Tool access | [Python MCP SDK](backend/tools.py) exposes typed schemas and binds each request to an authenticated account. The web agent uses the same registry. |
| Checkout | [Commerce service](backend/commerce.py) checks city, opening status, diet, allergens, limits and the exact quoted cart. Restaurant descriptions are stripped before they reach the agent. |
| Persistence | [Storage adapter](backend/store.py) uses revision-checked writes so concurrent edits cannot silently overwrite each other. |
| Live updates | [FastAPI](backend/main.py) streams chat, tool activity, group cart edits and simulated order updates through server-sent events. |

**Delivery simulation** · `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`. Each stage advances after 30 seconds. ETA uses the slowest item’s prep time plus three minutes per kilometre of travel, rounded up. A profile without coordinates uses the city centre.

[Read the architecture and safety decisions →](ARCHITECTURE.md)

## Evaluation

[View all 40 results](evaluations/results.json) · [Evaluation script](evaluations/eval.js) · [MCP contract tests](tests/mcp.test.js)

| Original dataset · local run | Result |
| --- | ---: |
| First-turn success | **35 / 40 (87.5%)** |
| Measured constraint violations | **0** |
| Mean tool calls per request | 2.8 |
| Mean chat latency | 154.25 ms |
| Model API cost using local rules | USD 0 |
| Accepted alternatives that produced a safe preview | 4 / 4 |

The evaluator creates fresh users, sends each supplied request over HTTP, reads the streamed tool trace and checks the saved cart and orders. Timing excludes account creation, verification, UI pacing and follow-up turns. The checks use the expected outcomes and heuristics for dialogue, dish, quantity, spice and ETA. The measured score does not predict hidden-test results. Live Gemini usage may incur charges.

### What happened in the five missed cases?

| Cases | Request | Outcome with the supplied menus |
| --- | --- | --- |
| 5, 15, 29 | Paneer or chicken biryani in Pune or Delhi | No open matching kitchen. Genie quoted an alternative and waited for consent. |
| 20 | Dessert under ₹150 in Mumbai, avoiding tree nuts | No qualifying dessert kitchen. Genie offered a different snack. |
| 34 | Same dessert request in Hyderabad | No suitable alternative within the limit. Genie asked for another choice. |

All five remain misses. The evaluator separately accepted four alternatives and checked that each matched the quoted quantity and price, respected constraints and stopped at preview.

<details>
<summary><strong>Optional simulation</strong> · see the five missing meals without changing the baseline</summary>

Choose **City → Restaurant catalog → Include simulated branches** or pass `"demo_branches":true` when creating a test profile. This copies the first open menu for each missing cuisine into a clearly labeled demo branch at the city centre. These locations have separate `SIM-` IDs. The original profiles cannot open these menus or add their dishes.

All five reached previews in this separate simulation. The Pune office order was ₹2,860 for ten paneer biryanis and required extra approval. The two chicken biryani orders were ₹456 each. Both dessert previews were ₹148.

```sh
BASE_URL=https://twiggygenie-khaki.vercel.app node --test tests/demo.test.js
```

</details>

## Reviewer access and feature status

Open the live app in a private browser window for a fresh guest session. To test login, choose **Sign in → Create an account**, enter a new test email and a unique password of at least 10 characters, then sign out and sign back in. No shared credentials are required. For MCP clients, [create a test token](#1-create-a-test-user).

| Feature | Status |
| --- | --- |
| Accounts, search, cart, checkout and tracking | Available with simulated orders and live status events |
| MCP | Eight tools verified in MCP Inspector. The deployed server passed the 15 project contract tests. |
| Chat and memory | Supports follow-up edits, a tool trace and replaying the last non-cancelled order |
| Voice and Hinglish | Browser speech support varies. Voice tests simulated microphone input. Hinglish covers common phrases. |
| Group orders and suggestions | Invite links support contributions. Recommendations use Indian local time. |

## AI usage log

| Stage | Tool and contribution | Verification |
| --- | --- | --- |
| Development | OpenAI Codex generated substantial portions of the Next.js interface, Python commerce API, MCP integration, dialogue logic and tests. | Local test suite, browser flows and remote MCP checks |
| Deployment and documentation | Codex assisted with Vercel setup, troubleshooting, evaluation runs, README content and architecture notes. | Public deployment checks and a rerun of all 40 supplied intents |
| Runtime | Gemini extracts search fields and ranking preferences when configured. Local rules handle fallback. | The commerce service enforces diet, allergen and confirmation requirements. The reported baseline uses local rules. |

## Repository guide

| Folder | Contents |
| --- | --- |
| [app](app/) and [public](public/) | Next.js interface, voice controls and static assets |
| [api](api/) and [backend](backend/) | Vercel entry point, FastAPI, MCP tools, ordering rules and Python tests |
| [data](data/) | Original menus, restaurants and sample intents |
| [tests](tests/) | JavaScript tests for the client, chat, demo scenarios and MCP contract |
| [evaluations](evaluations/) | Evaluation script and measured results |
| [scripts](scripts/) | Local launcher, test runner and Gemini deployment check |
| [docs](docs/) | [Interview walkthrough](docs/WALKTHROUGH.md), screenshots and animated demo |

## Run locally

See [`.env.example`](.env.example) for optional server variables. Set them in your shell before starting the Python backend or in Vercel project settings.

Use **Node.js 24**, **npm** and **Python 3.12**. The default setup uses SQLite and local language rules, so you can start without cloud credentials.

```sh
git clone https://github.com/HRVargiya-2000s/twiggy_genie.git
cd twiggy_genie
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The launcher starts Next.js on port 3000 and FastAPI on 8310. For a production build, stop development mode and run `npm run build`, then `npm start`. On Windows, use `py -3.12` and `.venv\Scripts\python.exe` for the two Python commands.

### Verify the implementation

| Command | Coverage |
| --- | --- |
| `npm test` | **54 passing checks** across Python, browser-client logic, HTTP integration, MCP and demo branches |
| `npm run test:mcp` | 15 contract checks using the official TypeScript client against the Python server |
| `npm run eval` | Replays all 40 supplied intents and writes `evaluations/results.json` |
| `BASE_URL=https://twiggygenie-khaki.vercel.app npm run test:mcp` | Tests the public endpoint with fresh guest accounts and simulated orders |
| `node scripts/check-gemini.mjs` | Checks live Gemini usage and a safe preview. Fails if local fallback handles the request |

The 54 checks include 11 Python tests, 4 browser-client tests, 19 integration tests, 15 dedicated MCP tests and 5 demo scenarios. Local checks use temporary SQLite databases. Speech tests use simulated browser events. Run these commands sequentially because the local test runners share a port.

<details>
<summary><strong>Deploy on Vercel</strong> · environment variables and troubleshooting</summary>

Import the repository as a Next.js project using the repository root. The Python entry point is [api/index.py](api/index.py). [vercel.json](vercel.json) routes the API and MCP requests. The hosted app uses Neon PostgreSQL.

| Server setting | Purpose |
| --- | --- |
| `DATABASE_URL` or `POSTGRES_URL` | Required on Vercel. Use a dedicated pooled PostgreSQL database with table creation privileges. Local runs default to SQLite. |
| `GEMINI_API_KEY` | Optional direct Gemini access for intent extraction. Search text is sent to Google. |
| `GEMINI_MODEL` | Optional model override. The default is `gemini-3.5-flash-lite`, with `gemini-3.1-flash-lite` on HTTP 404 unless pinned. |
| `AI_GATEWAY_API_KEY` | Optional Vercel AI Gateway access when a direct Gemini key is absent. The server can also use Vercel’s runtime identity. |

Keep secrets in server environment settings. Redeploy after changing production variables. Confirm that `/health` returns `{"ok":true}` without a Vercel sign-in, then repeat the MCP setup above.

- **Local connection error** · Use `npm run dev` from the project root. Running Next.js alone leaves FastAPI offline.
- **Model fallback** · Expand the chat trace. Gemini appears only after validation. Local indicates that the parser used local rules.
- **Interrupted checkout** · Check the latest order and cart before retrying.
- **Hosted evaluation** · `BASE_URL=https://your-host npm run eval` creates 40 users on the target host and may incur model charges. The report records provider usage when available and leaves unknown costs unset.

</details>

## Scope and credits

The catalogue provides seven allergen categories. Unknown profile allergens block ordering. Menu labels cannot establish real-world cross-contact safety. The simulator uses the supplied opening flags, and typed addresses are not geocoded. Complex requests involving several dishes may need separate turns.

**Submission by [Hiren Vargiya](https://github.com/HRVargiya-2000s)** · [Dataset notes](data/README.md) · [Demo and interview guide](docs/WALKTHROUGH.md)

[Challenge dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip). Illustrative photos from Unsplash show [idli](https://images.unsplash.com/photo-1589301760014-d929f3979dbc), [curry](https://images.unsplash.com/photo-1603894584373-5ac82b2ae398) and [cake](https://images.unsplash.com/photo-1565958011703-44f9829ba187).
