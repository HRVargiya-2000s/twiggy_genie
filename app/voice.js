// One half-duplex session. Cancel callbacks before aborting either browser service.
const messages = {
  "not-allowed":
    "Microphone access is blocked. Allow the microphone in site settings and try again.",
  "service-not-allowed":
    "Speech recognition is disabled in this browser. Try Chrome or switch to text.",
  "audio-capture":
    "No microphone was available. Check your input device and try again.",
  "no-speech": "I didn’t hear anything. Tap Resume to speak again.",
  network:
    "The browser’s speech service couldn’t connect. Try again or switch to text.",
  "language-not-supported":
    "This browser doesn’t support Indian English speech recognition.",
};
export function spokenText(text) {
  return text
    .replace(/₹\s*([0-9,]+)/g, "$1 rupees")
    .replace(/\bmin\b/g, "minutes")
    .replace(/×/g, "times")
    .replace(/·/g, ", ")
    .replace(/_/g, " ");
}
export function createVoiceSession(browser, update, request, close) {
  const Recognition =
    browser.SpeechRecognition || browser.webkitSpeechRecognition;
  const player = browser.speechSynthesis;
  let version = 0,
    recognition = null,
    timer,
    ended = false,
    working = false,
    speaking = false;
  const session = browser.crypto?.randomUUID?.();
  function stop() {
    version++;
    clearTimeout(timer);
    const old = recognition;
    recognition = null;
    if (old) old.abort();
    if (speaking) {
      speaking = false;
      player?.cancel();
    }
  }
  function pause(error = "") {
    stop();
    if (!ended) update({ phase: "paused", error });
  }
  function finish() {
    ended = true;
    stop();
  }
  function play(reply) {
    if (!player || !browser.SpeechSynthesisUtterance)
      return pause(
        "Spoken replies aren’t supported here. You can read the reply above.",
      );
    const id = ++version;
    const line = new browser.SpeechSynthesisUtterance(spokenText(reply));
    line.lang = "en-IN";
    line.rate = 1;
    speaking = true;
    update({ phase: "speaking" });
    line.onend = () => {
      if (id !== version || ended) return;
      speaking = false;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (id === version) listen();
      }, 400);
    };
    line.onerror = () => {
      if (id === version)
        pause("Audio couldn’t play. Read the reply above or tap Resume.");
    };
    timer = setTimeout(() => {
      if (id === version) pause("Playback timed out. Tap Resume to continue.");
    }, 60000);
    player.speak(line);
  }
  async function submit(transcript) {
    stop();
    if (
      /^(?:stop listening|end voice (?:chat|mode)|goodbye|exit voice mode)[.!?]*$/i.test(
        transcript,
      )
    ) {
      finish();
      close();
      return;
    }
    const id = version;
    working = true;
    update({ phase: "thinking", heard: transcript, reply: "", error: "" });
    try {
      const result = await request(transcript, session);
      if (ended || id !== version) return;
      if (!result?.reply || result.failed) {
        update({ reply: result?.reply || "" });
        pause("Check the chat and cart before trying again.");
        return;
      }
      update({ reply: result.reply });
      const options = result.meals;
      if (
        options?.length &&
        result.reply.includes("Which would you like?") &&
        !result.reply.includes("allergens")
      ) {
        const spoken = options.map(
          (meal, i) =>
            "Option " +
            (i + 1) +
            ". " +
            meal.name +
            ", ₹" +
            meal.total +
            ", " +
            meal.minutes +
            " min.",
        );
        play(
          spoken.join(" ") +
            " Which would you like? You can also ask about an option.",
        );
      } else play(result.reply);
    } catch {
      if (id === version)
        pause(
          "The conversation was interrupted. Check your cart before retrying.",
        );
    } finally {
      working = false;
    }
  }
  function listen() {
    if (ended || working) return;
    stop();
    if (!Recognition || !browser.isSecureContext || !session) {
      update({
        phase: "unavailable",
        error:
          "Voice input needs a supported browser on HTTPS. Try Chrome or switch to text.",
      });
      return;
    }
    const id = version;
    const valid = () => !ended && id === version;
    update({ phase: "starting", error: "", heard: "" });
    try {
      const mic = (recognition = new Recognition());
      mic.lang = "en-IN";
      mic.interimResults = true;
      mic.continuous = false;
      mic.onstart = () => {
        if (valid()) update({ phase: "listening" });
      };
      mic.onresult = (event) => {
        if (!valid()) return;
        const parts = Array.from(event.results);
        const text = parts
          .map((p) => p[0].transcript)
          .join(" ")
          .trim();
        update({ heard: text });
        if (!text || !parts.every((p) => p.isFinal)) return;
        if (parts.some((p) => p[0].confidence > 0 && p[0].confidence < 0.6)) {
          pause(
            "I’m not sure I heard that correctly. Nothing was sent. Please try again.",
          );
          return;
        }
        submit(text);
      };
      mic.onerror = (e) => {
        if (valid())
          pause(
            messages[e.error] ||
              "Microphone interrupted. Tap Resume to try again.",
          );
      };
      mic.onend = () => {
        if (valid()) pause(messages["no-speech"]);
      };
      timer = setTimeout(() => {
        if (valid()) pause("Listening paused after 30 seconds of inactivity.");
      }, 30000);
      mic.start();
    } catch {
      pause("Couldn’t open the microphone. Allow access or switch to text.");
    }
  }
  return { listen, pause, finish };
}
