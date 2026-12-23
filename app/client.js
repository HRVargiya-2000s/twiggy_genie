export async function api(path, body, method = body ? "POST" : "GET", signal) {
  const response = await fetch("/api/" + path, {
    method,
    signal,
    cache: "no-store",
    headers: {
      Authorization: "Bearer " + sessionStorage.token,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 401) {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("member");
    location.reload();
  }
  if (!response.ok) {
    const e = await response.json().catch(() => ({}));
    throw Error(
      e.error || e.detail || "Service unavailable. Please try again.",
    );
  }
  return response.headers.get("content-type")?.includes("text/event-stream")
    ? response
    : response.json();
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
export async function openSession() {
  if (!sessionStorage.token) {
    opening ??= api("eval/token", { city: "Bengaluru", diet: "veg" });
    sessionStorage.token = (await opening).token;
  }
  return api("me");
}
