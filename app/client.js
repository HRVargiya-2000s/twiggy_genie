export async function api(path, body, method = body ? "POST" : "GET", signal) {
  const endpoint = "/api/" + path;
  const token = sessionStorage.token;
  let response;
  try {
    response = await fetch(endpoint, {
      method,
      signal,
      cache: "no-store",
      headers: {
        ...(token ? { Authorization: "Bearer " + token } : {}),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw Error("Could not reach " + endpoint + ". Check your connection.");
  }
  if (response.status === 401 && token && sessionStorage.token === token) {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("member");
    if (!["me", "eval/token"].includes(path)) location.reload();
    throw Error("Your session expired. Reconnect to start a new session.");
  }
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    const fallback =
      response.status === 429
        ? "Please wait a minute before trying again."
        : response.status === 404
          ? "The API route was not found."
          : "The ordering service could not complete the request.";
    throw Error(
      e.error ||
        e.detail ||
        fallback + " (" + endpoint + ", HTTP " + response.status + ")",
    );
  }
  const type = response.headers.get("content-type") || "";
  if (type.includes("text/event-stream")) return response;
  if (!type.includes("application/json"))
    throw Error(
      "Unexpected response from " + endpoint + ". Check the API connection.",
    );
  return response.json();
}
export async function stream(res, receive) {
  let buffer = "";
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk;
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop();
    for (const b of blocks)
      if (b.startsWith("data: ")) receive(JSON.parse(b.slice(6)));
  }
}
let opening;
export function openSession() {
  // React can mount twice in development. Share only the in-flight attempt.
  opening ??= connect().finally(() => {
    opening = undefined;
  });
  return opening;
}
async function connect() {
  if (!sessionStorage.token) {
    const { token } = await api(
      "eval/token",
      { city: "Bengaluru", diet: "veg" },
      "POST",
      AbortSignal.timeout(15000),
    );
    if (!token) throw Error("Guest sign-in did not return a session.");
    sessionStorage.token = token;
  }
  return api("me", undefined, "GET", AbortSignal.timeout(15000));
}
