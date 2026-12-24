import { useState, useEffect, useRef } from "react";
import { Plus, ChevronLeft, X, Copy, Check, Sparkles } from "lucide-react";
import { api } from "./client";
export function Dialog({ children, title, close }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.showModal();
  }, []);
  return (
    <dialog ref={ref} onCancel={close}>
      <button id="close" onClick={close} aria-label="Close">
        <X />
      </button>
      <h2>{title}</h2>
      {children}
    </dialog>
  );
}
export function Account({ initial, member, profile, close, refresh }) {
  const [mode, setMode] = useState(initial),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function save(e) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget));
    if (mode !== "login") {
      data.budget = Number(data.budget);
      data.demo_branches = data.demo_branches === "true";
      data.allergens = data.allergens
        .split(",")
        .map((a) => a.trim())
        .filter(Boolean);
      for (const k of ["lat", "lng"])
        if (data[k]) data[k] = Number(data[k]);
        else delete data[k];
    }
    setBusy(true);
    try {
      if (mode === "profile") {
        await api("profile", data, "PUT");
        await refresh();
        close();
      } else {
        sessionStorage.token = (await api(mode, data)).token;
        sessionStorage.member = "true";
        location.reload();
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function change() {
    if (mode === "profile" && member) {
      await api("logout", {});
      sessionStorage.clear();
      location.reload();
      return;
    }
    setMode(mode === "login" ? "signup" : "login");
    setError("");
  }
  return (
    <Dialog
      title={
        {
          login: "Welcome back",
          signup: "Create an account",
          profile: "Food preferences",
        }[mode]
      }
      close={close}
    >
      <form onSubmit={save}>
        {mode !== "profile" && (
          <>
            <label>
              Email
              <input type="email" name="email" required />
            </label>
            <label>
              Password
              <input
                type="password"
                name="password"
                minLength={10}
                placeholder="At least 10 characters"
                required
              />
            </label>
          </>
        )}
        {mode !== "login" && (
          <>
            <label>
              City
              <select name="city" defaultValue={profile.city}>
                {[
                  "Bengaluru",
                  "Delhi",
                  "Mumbai",
                  "Chennai",
                  "Pune",
                  "Hyderabad",
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label>
              Delivery address
              <input
                name="address"
                required
                defaultValue={profile.address}
                maxLength={150}
              />
            </label>
            <details>
              <summary>Exact location for ETA</summary>
              <div className="pair">
                {["lat", "lng"].map((k) => (
                  <label key={k}>
                    {k === "lat" ? "Latitude" : "Longitude"}
                    <input
                      name={k}
                      type="number"
                      step="any"
                      placeholder="City centre"
                      defaultValue={profile[k] ?? ""}
                    />
                  </label>
                ))}
              </div>
            </details>
            <div className="pair">
              <label>
                Diet
                <select name="diet" defaultValue={profile.diet}>
                  <option value="veg">Vegetarian</option>
                  <option value="nonveg">Non-veg</option>
                  <option value="jain">Jain</option>
                  <option value="eggetarian">Eggetarian</option>
                </select>
              </label>
              <label>
                Budget (₹)
                <input
                  defaultValue={profile.budget}
                  name="budget"
                  type="number"
                  min={1}
                  required
                />
              </label>
            </div>
            <label>
              Allergens, separated by commas
              <input
                name="allergens"
                defaultValue={profile.allergens.join(", ")}
                placeholder="Peanut, dairy, gluten"
              />
            </label>
            <small>
              Labels cover peanut, tree nut, dairy, egg, gluten, soy and
              shellfish. Other allergens block ordering.
            </small>
            <label>
              Restaurant catalog
              <select
                name="demo_branches"
                defaultValue={String(profile.demo_branches ?? false)}
              >
                <option value="false">Original restaurants</option>
                <option value="true">Include simulated branches</option>
              </select>
            </label>
            <small>
              Demo branches copy open menus into cities missing that cuisine.
              They appear with a Demo label.
            </small>
            {mode === "profile" && (
              <small>Saving clears the cart and ends group sharing.</small>
            )}
          </>
        )}
        <p role="alert">{error}</p>
        <button id="submit" disabled={busy}>
          {mode === "profile"
            ? "Save preferences"
            : mode === "login"
              ? "Sign in"
              : "Sign up"}
        </button>
        <button id="switch" type="button" onClick={change}>
          {mode === "profile" && member
            ? "Sign out"
            : mode === "login"
              ? "Create an account"
              : "Sign in"}
        </button>
      </form>
    </Dialog>
  );
}
function MenuFrame({ invite, close, children }) {
  return invite ? (
    <Dialog title="Add to group order" close={close}>
      {children}
    </Dialog>
  ) : (
    <>
      <h2>Explore menus</h2>
      {children}
    </>
  );
}
export function Browse({ close, refresh, invite, done, busy, ask }) {
  const [adding, setAdding] = useState(false);
  const [rows, setRows] = useState(null),
    [menu, setMenu] = useState(null),
    [query, setQuery] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setRows(null);
    setError("");
    const timer = setTimeout(
      () =>
        api("search_restaurants", { query })
          .then((r) => {
            if (live) setRows(r.restaurants);
          })
          .catch((e) => {
            if (live) setError(e.message);
          }),
      220,
    );
    return () => {
      clearTimeout(timer);
      live = false;
    };
  }, [query]);
  async function add(d) {
    if (adding || busy) return;
    setAdding(true);
    try {
      if (invite)
        await api("contribute", { code: invite, dish_id: d.id, quantity: 1 });
      else await api("add_to_cart", { dish_id: d.id });
      await refresh();
      done(
        invite
          ? d.name + " added to the host’s cart."
          : d.name + " added. Review your order when ready.",
      );
      close();
    } catch (e) {
      setError(e.message);
    } finally {
      setAdding(false);
    }
  }
  return (
    <MenuFrame invite={invite} close={close}>
      {invite && (
        <p>
          Choose from your city. Both dietary profiles and the host’s budget
          apply.
        </p>
      )}
      {menu ? (
        <button
          onClick={() => {
            setMenu(null);
            setError("");
          }}
        >
          <ChevronLeft /> {menu.restaurant.name}
        </button>
      ) : (
        <input
          aria-label="Find dishes"
          placeholder="Search dishes or restaurants"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <p role="alert">{error}</p>
      <div className="results">
        {menu
          ? menu.dishes.map((d) => (
              <div className="listing dish" key={d.id}>
                <span>
                  {d.name} · ₹{d.price}
                  <small>
                    {d.eta_minutes} min · Spice {d.spice_level}/5 ·{" "}
                    {d.allergens.join(", ") || "No listed allergens"}
                  </small>
                </span>
                {ask && (
                  <button disabled={busy || adding} onClick={() => ask(d)}>
                    <Sparkles /> Ask Genie
                  </button>
                )}
                <button
                  className="addDish"
                  aria-label={"Add " + d.name}
                  disabled={busy || adding}
                  onClick={() => add(d)}
                >
                  <Plus />
                </button>
              </div>
            ))
          : rows === null
            ? "Loading menus…"
            : rows.length
              ? rows.map((r) => (
                  <button
                    className="listing"
                    key={r.id}
                    onClick={async () => {
                      try {
                        setMenu(
                          await api("get_menu", { restaurant_id: r.id, query }),
                        );
                      } catch (e) {
                        setError(e.message);
                      }
                    }}
                  >
                    <span>
                      {r.name}
                      <small>
                        {r.cuisine} · From {r.eta_minutes} min
                      </small>
                    </span>
                    <span className="rating">★ {r.rating}</span>
                  </button>
                ))
              : "No matching restaurants."}
      </div>
    </MenuFrame>
  );
}
export function Share({ close, refresh }) {
  const [link, setLink] = useState(""),
    [copied, setCopied] = useState(false),
    [error, setError] = useState("");
  return (
    <Dialog title="Group order" close={close}>
      <p>
        Anyone with the link can add food for 30 minutes. Only you can check
        out. Creating a link replaces the old one.
      </p>
      {link ? (
        <>
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              } catch {
                setError("Select the link to copy it manually.");
              }
            }}
          >
            {copied ? <Check /> : <Copy />} {copied ? "Copied" : "Copy link"}
          </button>
        </>
      ) : (
        <button
          id="submit"
          onClick={async () => {
            try {
              const r = await api("share", {});
              setLink(location.origin + "/#join=" + r.code);
              await refresh();
            } catch (e) {
              setError(e.message);
            }
          }}
        >
          Create invite link
        </button>
      )}
      <button
        id="switch"
        onClick={async () => {
          await api("share", null, "DELETE");
          await refresh();
          close();
        }}
      >
        Stop sharing
      </button>
      <p role="alert">{error}</p>
    </Dialog>
  );
}
