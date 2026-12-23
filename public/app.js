const $ = (s) => document.querySelector(s),
  form = $("#settings"),
  box = $("textarea"),
  thread = $("#thread"),
  intro = $("#intro");
let token = sessionStorage.token,
  member = sessionStorage.member === "true",
  state,
  mode,
  busy = false,
  voice = false,
  watch;
function element(parent, tag, text, cls = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  parent.append(el);
  return el;
}
function bubble(text, cls = "reply") {
  intro.remove();
  const e = element(thread, "div", text, cls);
  thread.scrollTop = thread.scrollHeight;
  return e;
}
async function api(path, body, method = body ? "POST" : "GET", signal) {
  const r = await fetch("/api/" + path, {
    method,
    body: method === "GET" ? undefined : JSON.stringify(body),
    signal,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + token,
    },
  });
  if (r.status === 401) {
    sessionStorage.clear();
    location.reload();
  }
  if (!r.ok)
    throw Error(
      (await r.json().catch(() => ({}))).error || "Please try again later.",
    );
  return r.headers.get("Content-Type").includes("text/event-stream")
    ? r
    : r.json();
}
async function stream(res, handler) {
  let buffer = "";
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const parts = buffer.split("\n\n");
    buffer = parts.pop();
    for (const s of parts)
      if (s.startsWith("data: ")) handler(JSON.parse(s.slice(6)));
  }
}
function action(parent, text, cb) {
  const b = element(parent, "button", text);
  b.onclick = () => Promise.resolve(cb()).catch((e) => bubble(e.message));
  return b;
}
async function refresh() {
  state = await api("me");
  const { cart, profile: p, orders } = state;
  $("#city").textContent = p.city + " ⌄";
  $("#account").textContent = member ? "Account" : "Sign in";
  $("#pref").textContent = p.diet + " · ₹" + p.budget + " · Preferences";
  $("#budget").textContent = "₹" + cart.total + " / ₹" + p.budget;
  $("progress").max = p.budget;
  $("progress").value = cart.total;
  $("#review").disabled = !cart.items.length;
  $("#count").textContent = cart.items.reduce((n, d) => n + d.quantity, 0);
  const panel = $("#cart");
  panel.replaceChildren();
  if (!cart.items.length)
    panel.innerHTML =
      '<div class="empty"><svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="40" fill="#fff2e8"/><g stroke="#d8541c" stroke-width="2.5" stroke-linejoin="round" fill="none"><path d="M22 33h36l-4 27H26zM31 37V27a9 9 0 0 1 18 0v10M34 45q6 8 12 0"/></g></svg><b>Your cart is empty</b><p>Ask Genie to add your first dish.</p></div>';
  else {
    element(panel, "b", cart.restaurant_name);
    for (const d of cart.items) {
      const line = element(panel, "div", "", "line"),
        info = element(line, "div", d.name);
      element(
        info,
        "small",
        "₹" + d.price * d.quantity + " · " + d.eta_minutes + " min",
      );
      const change = async (n) => {
        if (busy) return;
        await api("add_to_cart", { dish_id: d.id, mode: "set", quantity: n });
        await refresh();
        bubble("Cart updated. Review it before ordering.");
      };
      action(line, "−", () => change(d.quantity - 1));
      element(line, "b", d.quantity);
      action(line, "+", () => change(d.quantity + 1));
    }
  }
  const tracking = $("#tracking"),
    o = orders[0];
  tracking.replaceChildren();
  watch?.abort();
  if (o) {
    const label = element(tracking, "b", o.status.replaceAll("_", " "));
    element(tracking, "small", o.restaurant_name + " · ₹" + o.total);
    if (["PLACED", "ACCEPTED"].includes(o.status))
      action(tracking, "Cancel order", () => send("Cancel my order"));
    if (!["DELIVERED", "CANCELLED"].includes(o.status)) {
      watch = new AbortController();
      const signal = watch.signal;
      (async () => {
        while (!signal.aborted) {
          await stream(await api("events", null, "GET", signal), (e) => {
            if (e.status !== o.status) {
              bubble("Order update · " + e.status.replaceAll("_", " "));
              refresh();
            }
          });
          await new Promise((r) => setTimeout(r, 1000));
        }
      })().catch((e) => {
        if (!signal.aborted) label.textContent = "Refresh to track";
      });
    }
  }
}
async function send(message) {
  if (busy || !message.trim()) return;
  busy = true;
  $("#send").disabled = true;
  box.value = "";
  bubble(message, "user");
  let reply,
    trace = bubble("Working…", "trace"),
    tools = [];
  try {
    await stream(await api("chat", { message }), (e) => {
      if (e.tool) {
        tools.push((e.success ? "✓ " : "× ") + e.tool.replaceAll("_", " "));
        trace.textContent = tools.join("  ·  ");
      }
      if (e.delta || e.error) {
        reply ??= bubble("");
        reply.textContent += e.delta || e.error;
        thread.scrollTop = thread.scrollHeight;
      }
    });
    if (voice && reply)
      speechSynthesis.speak(new SpeechSynthesisUtterance(reply.textContent));
    await refresh();
  } catch (e) {
    bubble(e.message);
  } finally {
    busy = false;
    $("#send").disabled = false;
    box.focus();
  }
}
$("#compose").onsubmit = (e) => {
  e.preventDefault();
  send(box.value);
};
box.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    send(box.value);
  }
};
document
  .querySelectorAll("[data-text]")
  .forEach((b) => (b.onclick = () => send(b.dataset.text)));
$("#reset").onclick = () => {
  thread.replaceChildren(intro);
  sendReset();
};
async function sendReset() {
  await api("reset", {});
}
$("#review").onclick = () => {
  send("preview");
  $("section").scrollIntoView();
};
function settings(m) {
  mode = m;
  $("#error").textContent = "";
  $("#auth").disabled = m === "profile";
  $("#details").disabled = m === "login";
  $("#title").textContent = {
    profile: "Food preferences",
    login: "Welcome back",
    signup: "Create account",
  }[m];
  $("#submit").textContent = {
    profile: "Save preferences",
    login: "Sign in",
    signup: "Sign up",
  }[m];
  $("#switch").textContent =
    m === "login"
      ? "Create an account"
      : m === "signup"
        ? "Already registered? Sign in"
        : member
          ? "Sign out"
          : "Sign in or register";
  for (const [key, value] of Object.entries(state?.profile || {}))
    form.elements.namedItem(key).value = value;
  $("dialog").showModal();
}
for (const s of ["#city", "#edit", "#pref"])
  $(s).onclick = () => settings("profile");
$("#account").onclick = () => settings(member ? "profile" : "login");
$("#switch").onclick = async () => {
  if (mode === "profile" && member) {
    await api("logout", {});
    sessionStorage.clear();
    location.reload();
  } else settings(mode === "login" ? "signup" : "login");
};
$("#close").onclick = () => $("dialog").close();
form.onsubmit = async (e) => {
  e.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (mode !== "login") {
    data.budget = Number(data.budget);
    data.allergens = data.allergens
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
    for (const k of ["lat", "lng"])
      if (data[k]) data[k] = Number(data[k]);
      else delete data[k];
  }
  try {
    if (mode === "profile") {
      await api("profile", data, "PUT");
      await refresh();
      thread.replaceChildren(intro);
      $("dialog").close();
    } else {
      sessionStorage.token = (await api(mode, data)).token;
      sessionStorage.member = "true";
      location.reload();
    }
  } catch (e) {
    $("#error").textContent = e.message;
  }
};
$("#audio").onclick = () => {
  if (!window.speechSynthesis)
    return bubble("Speech isn’t available in this browser.");
  voice = !voice;
  $("#audio").textContent = voice ? "Voice on" : "Voice off";
  if (!voice) speechSynthesis.cancel();
};
$("#mic").onclick = () => {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech)
    return bubble("Voice input requires a compatible browser such as Chrome.");
  const recognition = new Speech();
  recognition.lang = "en-IN";
  recognition.onresult = (e) => {
    box.value = e.results[0][0].transcript;
    box.focus();
  };
  recognition.onerror = () =>
    bubble("Microphone unavailable. Type your request here.");
  recognition.onend = () => (box.placeholder = "Ask Genie…");
  box.placeholder = "Listening…";
  recognition.start();
};
try {
  if (!token) {
    sessionStorage.token = token = (
      await api("eval/token", {
        city: "Bengaluru",
        diet: "veg",
        address: "City centre",
      })
    ).token;
    sessionStorage.member = "false";
  }
  await refresh();
} catch (e) {
  bubble(e.message);
}
