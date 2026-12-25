import test from "node:test";
import assert from "node:assert/strict";
import { openSession, api } from "../app/client.js";

test("a failed guest sign-in can reconnect, and an interrupted chat is never replayed", async (t) => {
  const originalStorage = globalThis.sessionStorage;
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {},
  });
  t.after(() =>
    Object.defineProperty(globalThis, "sessionStorage", {
      configurable: true,
      value: originalStorage,
    }),
  );
  const paths = [];
  const mock = t.mock.method(globalThis, "fetch", async (path) => {
    paths.push(path);
    if (paths.length === 1 || path === "/api/chat")
      return new Response("Service unavailable", { status: 503 });
    if (path === "/api/eval/token")
      return Response.json({ token: "test-session" });
    return Response.json({ cart: { items: [] } });
  });
  const first = openSession();
  assert.equal(first, openSession());
  await assert.rejects(first, /eval\/token, HTTP 503/);
  const session = await openSession();
  assert.deepEqual(session.cart.items, []);
  await assert.rejects(api("chat", { message: "yes" }), /HTTP 503/);
  assert.deepEqual(paths, [
    "/api/eval/token",
    "/api/eval/token",
    "/api/me",
    "/api/chat",
  ]);
  mock.mock.restore();
});

import { createVoiceSession } from "../app/voice.js";
function voiceFixture(t) {
  const events = [],
    sent = [],
    mics = [],
    audio = [];
  class Recognition {
    start() {
      mics.push(this);
      this.onstart();
    }
    abort() {
      this.aborted = true;
      this.onend();
    }
    say(transcript, isFinal = true, confidence = 0.96) {
      this.onresult({ results: [{ 0: { transcript, confidence }, isFinal }] });
    }
  }
  const runtime = {
    crypto: globalThis.crypto,
    isSecureContext: true,
    SpeechRecognition: Recognition,
    SpeechSynthesisUtterance: class {
      constructor(text) {
        this.text = text;
      }
    },
    speechSynthesis: {
      cancel() {},
      speak(line) {
        audio.push(line);
      },
    },
  };
  const controller = createVoiceSession(
    runtime,
    (e) => events.push(e),
    async (text, id) => {
      sent.push({ text, id });
      return { reply: "2 × Dosa · ₹320 · 25 min" };
    },
    () => events.push({ phase: "closed" }),
  );
  t.after(() => controller.finish());
  controller.listen();
  return { events, sent, mics, audio, controller };
}
test("voice sends a final once, stops listening during playback and resumes after the reply", async (t) => {
  const { mics, audio, sent, controller } = voiceFixture(t);
  mics[0].say("Dosa", false);
  assert.equal(sent.length, 0);
  mics[0].say("Dosa");
  mics[0].say("Dosa");
  await Promise.resolve();
  assert.equal(sent.length, 1);
  assert(mics[0].aborted);
  assert.match(audio[0].text, /320 rupees.*25 minutes/);
  assert.equal(mics.length, 1);
  audio[0].onend();
  await new Promise((r) => setTimeout(r, 450));
  assert.equal(mics.length, 2);
  controller.finish();
  mics[1].say("yes place order");
  assert.equal(sent.length, 1);
});
test("uncertain speech, denied mic, and stop commands never send a turn", (t) => {
  const { mics, sent, events, controller } = voiceFixture(t);
  mics[0].say("yes place order", true, 0.25);
  assert.equal(events.at(-1).phase, "paused");
  controller.listen();
  mics[1].onerror({ error: "not-allowed" });
  assert.match(events.at(-1).error, /blocked/);
  controller.listen();
  mics[2].say("stop listening");
  assert.equal(events.at(-1).phase, "closed");
  assert.equal(sent.length, 0);
});
test("voice mode offers typing on unsupported browsers", () => {
  let state;
  const controller = createVoiceSession(
    {},
    (s) => (state = s),
    assert.fail,
    assert.fail,
  );
  controller.listen();
  assert.equal(state.phase, "unavailable");
});
