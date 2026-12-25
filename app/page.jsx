"use client";
import { useEffect, useRef, useState } from "react";
import {
  MapPin,
  AudioLines,
  Sparkles,
  Compass,
  ReceiptText,
  UserRound,
  ArrowUpRight,
  Wallet,
  CircleHelp,
  ChevronRight,
  ArrowUp,
  ChevronDown,
  Plus,
  Mic,
  Users,
  ShoppingBag,
  Volume2,
  VolumeX,
  SlidersHorizontal,
  Utensils,
  ArrowRight,
  Clock3,
} from "lucide-react";
import { api, stream, openSession } from "./client";
import VoiceMode from "./voice-mode";
import { Account, Browse, Share } from "./panels";
const cards = [
  [
    "1589301760014-d929f3979dbc",
    "South Indian",
    "Breakfast favourites",
    "Order a South Indian breakfast",
  ],
  [
    "1603894584373-5ac82b2ae398",
    "Something spicy",
    "Under ₹350",
    "Order something spicy under ₹350",
  ],
  [
    "1565958011703-44f9829ba187",
    "A sweet treat",
    "Desserts under ₹200",
    "Order a dessert under ₹200",
  ],
];
const diets = {
  veg: "Vegetarian",
  nonveg: "Non-veg",
  jain: "Jain",
  eggetarian: "Eggetarian",
};
function Star() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden>
      <path
        fill="currentColor"
        d="M17 3Q18 19 34 20Q18 22 17 38Q15 22 1 20Q15 18 17 3M32 0Q33 7 40 8Q33 9 32 16Q31 9 24 8Q31 7 32 0"
      />
    </svg>
  );
}
export default function Home() {
  const [view, setView] = useState("chat");
  const [browsed, setBrowsed] = useState(false);
  useEffect(() => {
    if (view === "browse") setBrowsed(true);
  }, [view]);
  const [data, setData] = useState(null),
    [connectionError, setConnectionError] = useState(""),
    [attempt, setAttempt] = useState(0),
    [member, setMember] = useState(false),
    [panel, setPanel] = useState(""),
    [invite, setInvite] = useState(""),
    [busy, setBusy] = useState(false),
    [messages, setMessages] = useState([]),
    [voice, setVoice] = useState(false),
    [draft, setDraft] = useState(""),
    [listening, setListening] = useState(false);
  const thread = useRef(null),
    input = useRef(null);
  const p = data?.profile,
    cart = data?.cart,
    o = data?.orders[0],
    lines = cart?.items || [];
  const active = o && !["DELIVERED", "CANCELLED"].includes(o.status);
  function note(text) {
    setMessages((old) => [...old, { text }]);
  }
  async function refresh() {
    setData(await api("me"));
  }
  useEffect(() => {
    let live = true;
    openSession()
      .then((r) => {
        if (!live) return;
        setData(r);
        setMember(sessionStorage.member === "true");
        if (location.hash.startsWith("#join=")) {
          setInvite(location.hash.slice(6));
          setPanel("join");
        }
      })
      .catch((e) => {
        if (live) setConnectionError(e.message);
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  useEffect(() => {
    thread.current.scrollTop = thread.current.scrollHeight;
  }, [messages, view, busy]);
  useEffect(() => {
    if (!active && !data?.sharing) return;
    const ctrl = new AbortController();
    async function follow() {
      while (!ctrl.signal.aborted) {
        try {
          const res = await api("events", null, "GET", ctrl.signal);
          await stream(res, (e) => {
            if (ctrl.signal.aborted) return;
            if (
              e.order_id === o?.order_id &&
              e.status &&
              e.status !== o.status
            ) {
              note("Order update · " + e.status.replaceAll("_", " "));
              setData((old) => ({
                ...old,
                orders: [
                  { ...old.orders[0], status: e.status },
                  ...old.orders.slice(1),
                ],
                cart: e.cart,
              }));
            } else if (e.cart) setData((old) => ({ ...old, cart: e.cart }));
          });
        } catch {
          if (ctrl.signal.aborted) return;
        }
        await new Promise((r) => setTimeout(r, 1200));
      }
    }
    follow();
    return () => ctrl.abort();
  }, [active, o?.status, o?.order_id, data?.sharing]);
  async function send(text, display = text, voiceSession) {
    if (!text.trim() || busy || !data) return;
    setView("chat");
    setBusy(true);
    if (!voiceSession) setDraft("");
    const id = Date.now();
    setMessages((old) => [
      ...old,
      { user: true, text: display },
      { id, text: "", tools: [] },
    ]);
    let failed = false,
      decision,
      choices,
      meals,
      more,
      reply = "",
      tools = [];
    try {
      await stream(
        await api("chat", { message: text, voice_session: voiceSession }),
        (e) => {
          if (e.error) failed = true;
          if (e.tool || e.notice) tools.push(e);
          if (e.decision) decision = e.decision;
          if (e.choices) ({ choices, meals, more } = e);
          reply += e.delta || e.error || "";
          const next = {
            id,
            text: reply,
            tools: [...tools],
            decision,
            choices,
            meals,
            more,
          };
          setMessages((old) => old.map((m) => (m.id === id ? next : m)));
        },
      );
      if (!voiceSession && voice && reply)
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(reply));
      await refresh();
      return { reply, failed, meals };
    } catch (e) {
      setMessages((old) =>
        old.map((m) => (m.id === id ? { text: e.message } : m)),
      );
    } finally {
      setBusy(false);
      if (!voiceSession && window.matchMedia("(min-width: 801px)").matches)
        input.current?.focus({ preventScroll: true });
    }
  }
  async function change(d, n) {
    setView("chat");
    setBusy(true);
    try {
      await api("add_to_cart", { dish_id: d.id, mode: "set", quantity: n });
      await refresh();
      note("Cart updated. Review it before ordering.");
    } catch (e) {
      note(e.message);
    } finally {
      setBusy(false);
    }
  }
  function talk() {
    setView("chat");
    setPanel("voice");
  }
  function listen() {
    setView("chat");
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Speech)
      return note(
        "This browser does not support voice input. Try Chrome or type your request.",
      );
    const speech = new Speech();
    speech.lang = "en-IN";
    speech.onresult = (e) => {
      setDraft(e.results[0][0].transcript);
      input.current.focus();
    };
    speech.onerror = () =>
      note("Microphone unavailable. Type your request below.");
    speech.onend = () => setListening(false);
    speech.start();
    setListening(true);
  }
  useEffect(() => {
    const screen = window.matchMedia("(max-width:800px)");
    const resize = () => {
      if (!screen.matches && view === "cart") setView("chat");
    };
    screen.addEventListener("change", resize);
    return () => screen.removeEventListener("change", resize);
  }, [view]);
  const close = () => setPanel("");
  const count = lines.reduce((n, d) => n + d.quantity, 0);
  return (
    <>
      <header>
        <div>
          <strong>
            <Star />
            twiggy<span>genie</span>
          </strong>
          <nav aria-label="Main">
            {[
              ["chat", Sparkles, "Genie chat"],
              ["browse", Compass, "Explore"],
              ["orders", ReceiptText, "Orders"],
              ["cart", ShoppingBag, "Cart"],
            ].map(([name, Icon, title]) => (
              <button
                key={name}
                className={name}
                aria-current={view === name ? "page" : undefined}
                disabled={!data}
                onClick={() => setView(name)}
              >
                <Icon />
                {title}
                {name === "cart" && count > 0 && <span>{count}</span>}
                {name === "orders" && active && <i />}
              </button>
            ))}
          </nav>
          <button
            id="city"
            disabled={!data || busy}
            onClick={() => setPanel("profile")}
          >
            <MapPin />
            {p?.city || "Location"}
            <ChevronDown />
          </button>
          <button
            id="account"
            disabled={!data || busy}
            onClick={() => setPanel(member ? "profile" : "login")}
          >
            <UserRound />
            {member ? "Account" : "Sign in"}
          </button>
        </div>
      </header>
      <main data-view={view}>
        <section>
          <div className="bar">
            <b>
              <img src="/genie.svg" alt="" />
              Genie <i className={data ? "" : "offline"} />
              <span>
                {!data ? "Connecting" : busy ? "Thinking…" : "Online"}
              </span>
            </b>
            <button
              title="Read typed chat replies aloud"
              aria-label="Toggle spoken replies"
              aria-pressed={voice}
              onClick={() => {
                setView("chat");
                if (!window.speechSynthesis)
                  return note("Voice output is unavailable in this browser.");
                if (voice) window.speechSynthesis.cancel();
                setVoice(!voice);
              }}
            >
              {voice ? <Volume2 /> : <VolumeX />}
            </button>
            <button
              className="talkButton"
              disabled={busy || listening || !data}
              onClick={talk}
            >
              <AudioLines />
              Talk to Genie
            </button>
            <button
              id="reset"
              disabled={!data || busy}
              onClick={async () => {
                try {
                  await api("reset", {});
                  setView("chat");
                  setMessages([]);
                  setDraft("");
                } catch (e) {
                  note(e.message);
                }
              }}
            >
              <Plus />
              New chat
            </button>
          </div>
          {data && (view === "browse" || browsed) && (
            <div className="subview" hidden={view !== "browse"}>
              <Browse
                key={JSON.stringify(p)}
                busy={busy}
                refresh={refresh}
                done={note}
                ask={(d) =>
                  send("Tell me about dish " + d.id, "Tell me about " + d.name)
                }
                close={() => setView("chat")}
              />
            </div>
          )}
          {view === "orders" && (
            <div className="subview ordersPanel">
              <h2>Your orders</h2>
              {data?.orders.length ? (
                data.orders.map((order, index) => (
                  <div className="orderCard" key={order.order_id}>
                    <div>
                      <b>{order.restaurant_name}</b>
                      <b>₹{order.total}</b>
                    </div>
                    <small>
                      {new Date(order.created_at).toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}{" "}
                      IST
                    </small>
                    <p>
                      {order.items
                        .map((d) => d.quantity + " × " + d.name)
                        .join(", ")}
                    </p>
                    <div>
                      <span>
                        <Clock3 /> {order.status.replaceAll("_", " ")}
                      </span>
                      {index === 0 && active && (
                        <button
                          disabled={busy}
                          onClick={() => send("Track my order")}
                        >
                          Ask Genie <ArrowUpRight />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <article>
                  <ReceiptText />
                  <h2>No orders yet</h2>
                  <p>Your order history and live updates will appear here.</p>
                  <button className="browse" onClick={() => setView("browse")}>
                    Browse menus <ArrowRight />
                  </button>
                </article>
              )}
            </div>
          )}
          <div
            hidden={view !== "chat"}
            id="thread"
            ref={thread}
            aria-live="polite"
          >
            {connectionError && (
              <article role="alert">
                <h2>Couldn’t connect to Twiggy</h2>
                <p>{connectionError}</p>
                <button
                  id="reconnect"
                  onClick={() => {
                    setConnectionError("");
                    setAttempt((n) => n + 1);
                  }}
                >
                  Retry connection
                </button>
                <small>
                  Running locally? Start both services with{" "}
                  <code>npm run dev</code> in the project folder.
                </small>
              </article>
            )}
            {!connectionError && !messages.length && (
              <article>
                <img className="hero" src="/genie.svg" alt="" />
                <h1>
                  What are you <em>craving?</em>
                </h1>
                <p>
                  Tell me your mood, budget or dietary needs. I’ll find a match.
                </p>
                <div className="cards">
                  {cards.map(([img, title, sub, prompt]) => (
                    <button
                      key={img}
                      disabled={!data}
                      onClick={() => send(prompt)}
                    >
                      <img alt="" src={"/" + img + ".jpg"} />
                      <span>
                        <b>{title}</b>
                        {sub}
                      </span>
                      <ArrowUpRight />
                    </button>
                  ))}
                </div>
                <div className="startActions">
                  <button
                    className="orderFood"
                    disabled={!data}
                    onClick={() => send("Order food")}
                  >
                    <Sparkles />
                    Order food
                  </button>
                  <button
                    className="browse"
                    disabled={!data}
                    onClick={() => setView("browse")}
                  >
                    <Utensils />
                    Browse menus
                    <ArrowRight />
                  </button>
                </div>
              </article>
            )}
            {messages.map((m, i) => (
              <div key={i} className={m.user ? "outgoing" : "incoming"}>
                {m.tools?.length > 0 && (
                  <details className="trace">
                    <summary>
                      {m.tools.some((e) => e.model)
                        ? "Gemini · "
                        : m.tools.some((e) => e.notice)
                          ? "Local · "
                          : ""}
                      {m.tools.filter((e) => e.tool).length} MCP calls ·{" "}
                      {m.tools.reduce((n, e) => n + (e.elapsed_ms || 0), 0)} ms{" "}
                      {m.tools.some((e) => e.tool && !e.success) &&
                        "· Request blocked"}
                    </summary>
                    {m.tools.map((e, i) => (
                      <div key={i}>
                        {e.notice || (
                          <>
                            {e.success ? "✓" : "×"} <b>{e.tool}</b> ·{" "}
                            {e.summary} · {e.elapsed_ms} ms
                          </>
                        )}
                      </div>
                    ))}
                  </details>
                )}
                {!m.user && (
                  <img className="avatar" src="/genie.svg" alt="Genie" />
                )}
                <div className={m.user ? "user" : "reply"}>
                  {m.meals?.length &&
                  i === messages.length - 1 &&
                  !busy &&
                  /^(Open in |My picks|Updated picks|More options).*Which would you like/.test(
                    m.text,
                  )
                    ? m.text.split(" · ")[0] + " · Choose a meal to add"
                    : m.text || "Checking…"}
                </div>
                {!busy && i === messages.length - 1 && m.decision && (
                  <div className="decide">
                    <button onClick={() => send("yes")}>
                      {
                        {
                          add: "Yes, add it",
                          review: "Review total",
                          confirm: "Confirm total",
                          place: "Yes, place order",
                        }[m.decision]
                      }
                    </button>
                    <button onClick={() => send("no")}>No</button>
                  </div>
                )}
                {!busy && i === messages.length - 1 && m.choices && (
                  <>
                    <div className="picks">
                      {m.choices.map((name, n) => {
                        const dish = m.meals?.[n];
                        return (
                          <button
                            key={n}
                            onClick={() => send(String(n + 1), "Add " + name)}
                          >
                            <span>{n + 1}</span>
                            <strong>
                              {name}
                              {dish && (
                                <small>
                                  {dish.restaurant} · ★ {dish.rating} · Spice{" "}
                                  {dish.spice}/5
                                </small>
                              )}
                            </strong>
                            {dish && (
                              <b>
                                ₹{dish.total}
                                <small>{dish.minutes} min</small>
                              </b>
                            )}
                            <Plus />
                          </button>
                        );
                      })}
                    </div>
                    <div className="compare">
                      {m.text.includes("“add it”") && (
                        <button onClick={() => send("Add it")}>Add it</button>
                      )}
                      {m.choices.length > 1 &&
                        ["Cheapest", "Fastest"].map((tag) => (
                          <button
                            key={tag}
                            onClick={() =>
                              send("Which is " + tag.toLowerCase() + "?")
                            }
                          >
                            {tag}
                          </button>
                        ))}
                      {m.more && (
                        <button onClick={() => send("Show more")}>
                          Show more <ArrowRight />
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
          {data && (messages.length > 0 || view !== "chat") && (
            <div className="quick">
              {view !== "chat" && (
                <button onClick={() => setView("chat")}>
                  <Sparkles />
                  Back to chat
                </button>
              )}
              {(lines.length
                ? [
                    ["Check my cart", "Check my cart"],
                    ["Review order", "preview"],
                  ]
                : active
                  ? [["Track order", "Track my order"]]
                  : [
                      ["Under ₹300", "Show options under ₹300"],
                      ["Quick bites", "Show food within 30 minutes"],
                    ]
              ).map(([title, prompt]) => (
                <button
                  key={title}
                  disabled={busy}
                  onClick={() => send(prompt)}
                >
                  {title}
                </button>
              ))}
              <button disabled={busy} onClick={() => send("What can you do?")}>
                <CircleHelp />
                Help
              </button>
            </div>
          )}
          <form
            id="compose"
            onSubmit={(e) => {
              e.preventDefault();
              send(draft);
            }}
          >
            <textarea
              rows={2}
              ref={input}
              maxLength={600}
              aria-label="Message Genie"
              placeholder={
                listening
                  ? "Listening…"
                  : view === "chat"
                    ? "Ask Genie for something spicy under ₹300, no peanuts…"
                    : "Ask Genie about your next meal…"
              }
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  send(draft);
                }
              }}
            />
            <div>
              <button
                id="pref"
                type="button"
                disabled={!data || busy}
                onClick={() => setPanel("profile")}
              >
                <SlidersHorizontal />
                {p ? diets[p.diet] + " · ₹" + p.budget : "Preferences"}
              </button>
              <button
                type="button"
                title="Browse menus"
                aria-label="Browse menus"
                disabled={!data}
                onClick={() => setView("browse")}
              >
                <Utensils />
              </button>
              <button
                type="button"
                id="mic"
                disabled={listening}
                title="Dictate a message"
                aria-label="Dictate a message"
                onClick={listen}
              >
                <Mic />
              </button>
              <button
                className="compactVoice"
                aria-label="Open voice mode"
                type="button"
                disabled={busy || listening || !data}
                onClick={talk}
              >
                <AudioLines />
              </button>
              <button id="send" disabled={!data || busy} aria-label="Send">
                <ArrowUp />
              </button>
            </div>
          </form>
          <small>
            {p?.demo_branches ? "Demo branches enabled" : "Simulated orders"} ·
            Nothing is charged or delivered
          </small>
        </section>
        <aside>
          <h2>
            <ShoppingBag />
            Your cart <span id="count">{count}</span>
          </h2>
          {!lines.length ? (
            <div className="empty">
              <img src="/bag.svg" alt="" />
              <b>Your cart is empty</b>
              <p>Ask Genie to add your first dish.</p>
            </div>
          ) : (
            <>
              <b>{cart.restaurant_name}</b>
              {(cart.max_total || cart.max_eta) && (
                <small>
                  {[
                    cart.max_total && "Up to ₹" + cart.max_total,
                    cart.max_eta && "Within " + cart.max_eta + " min",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              )}
              {lines.map((d) => (
                <div className="line" key={d.id}>
                  <div>
                    {d.name}
                    <small>
                      ₹{d.price * d.quantity} · {d.eta_minutes} min ·{" "}
                      {d.veg_type} · Spice {d.spice_level}/5
                      {d.allergens?.length > 0 && (
                        <>
                          <br />
                          Contains {d.allergens.join(", ")}
                        </>
                      )}
                    </small>
                  </div>
                  <button
                    disabled={busy}
                    aria-label={"Decrease " + d.name}
                    onClick={() => change(d, d.quantity - 1)}
                  >
                    −
                  </button>
                  {d.quantity}
                  <button
                    disabled={busy}
                    aria-label={"Increase " + d.name}
                    onClick={() => change(d, d.quantity + 1)}
                  >
                    +
                  </button>
                </div>
              ))}
              {cart.requires_extra_confirmation && (
                <small>Extra confirmation required before ordering.</small>
              )}
              <button
                className="clear"
                disabled={busy}
                onClick={() => send("clear my cart")}
              >
                Clear cart
              </button>
            </>
          )}
          {o && (
            <div id="tracking">
              <b>
                <Clock3 />
                {o.status.replaceAll("_", " ")}
              </b>
              <small>
                {o.restaurant_name} · ₹{o.total}
              </small>
              {["PLACED", "ACCEPTED"].includes(o.status) && (
                <button disabled={busy} onClick={() => send("Cancel my order")}>
                  Cancel order
                </button>
              )}
            </div>
          )}
          <div className="limit">
            <b>
              <Wallet />
              Meal budget
            </b>
            <b>
              ₹{cart?.total || 0} / ₹{p?.budget || 500}
            </b>
          </div>
          <progress
            aria-label="Meal budget"
            value={cart?.total || 0}
            max={p?.budget || 500}
          />
          <button
            id="review"
            disabled={!lines.length || busy}
            onClick={() => {
              send("preview");
            }}
          >
            Review order <ArrowRight />
          </button>
          <button
            id="edit"
            disabled={!data || busy}
            onClick={() => setPanel("profile")}
          >
            <SlidersHorizontal />
            Delivery & preferences <ChevronRight />
          </button>
          <button
            className="group"
            disabled={!data}
            onClick={() => setPanel(invite ? "join" : "share")}
          >
            <Users />
            <span>
              {invite
                ? "Add to group order"
                : data?.sharing
                  ? "Manage group order"
                  : "Start a group order"}{" "}
            </span>
            <ChevronRight />
          </button>
          {data?.orders.length > 0 && (
            <button
              id="usual"
              disabled={busy || !!count}
              onClick={() => send("my usual")}
            >
              Reorder my usual
            </button>
          )}
        </aside>
      </main>
      {panel === "voice" && (
        <VoiceMode
          send={send}
          busy={busy}
          cart={cart}
          close={(type) => {
            close();
            if (type) requestAnimationFrame(() => input.current?.focus());
          }}
        />
      )}
      {["profile", "signup", "login"].includes(panel) && (
        <Account
          initial={panel}
          member={member}
          profile={p}
          close={close}
          refresh={async () => {
            await refresh();
            setMessages([]);
            setBrowsed(false);
            setDraft("");
            setView("chat");
          }}
        />
      )}
      {panel === "join" && (
        <Browse
          close={close}
          invite={panel === "join" ? invite : ""}
          refresh={refresh}
          done={(text) => {
            note(text);
            setView("chat");
          }}
        />
      )}
      {panel === "share" && <Share close={close} refresh={refresh} />}
    </>
  );
}
