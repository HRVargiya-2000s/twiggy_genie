"use client";
import { useEffect, useRef, useState } from "react";
import {
  MapPin,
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
  }, [messages]);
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
  async function send(text) {
    if (!text.trim() || busy || !data) return;
    setBusy(true);
    setDraft("");
    const id = Date.now();
    setMessages((old) => [
      ...old,
      { user: true, text },
      { id, text: "", tools: [] },
    ]);
    let reply = "",
      tools = [];
    try {
      await stream(await api("chat", { message: text }), (e) => {
        if (e.tool || e.notice) tools.push(e);
        reply += e.delta || e.error || "";
        const next = { id, text: reply, tools: [...tools] };
        setMessages((old) => old.map((m) => (m.id === id ? next : m)));
      });
      if (voice && reply)
        window.speechSynthesis.speak(new SpeechSynthesisUtterance(reply));
      await refresh();
    } catch (e) {
      setMessages((old) =>
        old.map((m) => (m.id === id ? { text: e.message } : m)),
      );
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  }
  async function change(d, n) {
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
  function listen() {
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
          <button
            id="city"
            disabled={!data}
            onClick={() => setPanel("profile")}
          >
            <MapPin />
            {p?.city || "Location"}
            <ChevronDown />
          </button>
          <button
            id="account"
            disabled={!data}
            onClick={() => setPanel(member ? "profile" : "login")}
          >
            {member ? "Account" : "Sign in"}
          </button>
        </div>
      </header>
      <main>
        <section>
          <div className="bar">
            <b>
              <i /> Genie chat
            </b>
            <button
              aria-label="Toggle spoken replies"
              onClick={() => {
                if (!window.speechSynthesis)
                  return note("Voice output is unavailable in this browser.");
                if (voice) window.speechSynthesis.cancel();
                setVoice(!voice);
              }}
            >
              {voice ? <Volume2 /> : <VolumeX />} Voice {voice ? "on" : "off"}
            </button>
            <button
              id="reset"
              disabled={!data || busy}
              onClick={async () => {
                try {
                  await api("reset", {});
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
          <div id="thread" ref={thread} aria-live="polite">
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
                <div className="star">
                  <Star />
                </div>
                <h1>
                  What are you <em>craving?</em>
                </h1>
                <p>Tell me your mood, budget or favourite dish.</p>
                <div className="cards">
                  {cards.map(([img, title, sub, prompt]) => (
                    <button
                      key={img}
                      disabled={!data}
                      onClick={() => send(prompt)}
                    >
                      <img alt="" src={"/" + img + ".jpg"} />
                      <b>{title}</b>
                      {sub}
                    </button>
                  ))}
                </div>
                <button
                  className="browse"
                  disabled={!data}
                  onClick={() => setPanel("browse")}
                >
                  <Utensils />
                  Browse menus
                  <ArrowRight />
                </button>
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
                <div className={m.user ? "user" : "reply"}>
                  {m.text || "Checking…"}
                </div>
                {!busy &&
                  i === messages.length - 1 &&
                  /Reply yes|Add this alternative/.test(m.text) && (
                    <div className="decide">
                      <button onClick={() => send("yes")}>Yes</button>
                      <button onClick={() => send("no")}>No</button>
                    </div>
                  )}
              </div>
            ))}
          </div>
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
                  : "Try “Something spicy under ₹300, no peanuts”"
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
                disabled={!data}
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
                onClick={() => setPanel("browse")}
              >
                <Utensils />
              </button>
              <button
                type="button"
                id="mic"
                disabled={listening}
                aria-label="Voice input"
                onClick={listen}
              >
                <Mic />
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
            Your cart <span id="count">{count}</span>
          </h2>
          {!lines.length ? (
            <div className="empty">
              <ShoppingBag />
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
            <b>Meal budget</b>
            <b>
              ₹{cart?.total || 0} / ₹{p?.budget || 500}
            </b>
          </div>
          <progress value={cart?.total || 0} max={p?.budget || 500} />
          <button
            id="review"
            disabled={!lines.length || busy}
            onClick={() => {
              send("preview");
              thread.current.closest("section").scrollIntoView();
            }}
          >
            Review order <ArrowRight />
          </button>
          <button
            id="edit"
            disabled={!data}
            onClick={() => setPanel("profile")}
          >
            Edit delivery & preferences
          </button>
          <button
            className="group"
            disabled={!data}
            onClick={() => setPanel(invite ? "join" : "share")}
          >
            <Users />
            {invite
              ? "Add to group order"
              : data?.sharing
                ? "Manage group order"
                : "Start a group order"}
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
      {["profile", "signup", "login"].includes(panel) && (
        <Account
          initial={panel}
          member={member}
          profile={p}
          close={close}
          refresh={async () => {
            await refresh();
            setMessages([]);
          }}
        />
      )}
      {["browse", "join"].includes(panel) && (
        <Browse
          close={close}
          invite={panel === "join" ? invite : ""}
          refresh={refresh}
          done={note}
        />
      )}
      {panel === "share" && <Share close={close} refresh={refresh} />}
    </>
  );
}
