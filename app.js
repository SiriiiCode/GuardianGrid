const state = {
  screen: "trip",
  destination: "City Library",
  route: "safest",
  guardianActive: false,
  listenerActive: false,
  audioContext: null,
  audioStream: null,
  audioFrame: null,
  recognition: null,
  lastScreamAt: 0,
  lastPhraseAt: 0,
  screamFrames: 0,
  baselineNoise: 0.02,
  contacts: [
    { name: "Asha", selected: true },
    { name: "Maya", selected: true },
    { name: "Campus Security", selected: false }
  ],
  feed: [
    "Safety scan completed near City Library.",
    "Safest route selected with brighter corridor preference.",
    "Police outpost and clinic available within 500 m."
  ],
  reviews: {
    lighting: "Safe",
    isolation: "Moderate",
    safePlaces: "Safe",
    crowd: "Safe"
  }
};

const routeProfiles = {
  fastest: {
    label: "Fastest",
    safety: 68,
    risk: 32,
    eta: "14 min",
    confidence: "87% confidence",
    zone: "Moderate risk",
    title: "Fast but less protected",
    copy: "This route saves time, but it passes a quieter stretch and one recent report zone.",
    signals: ["shortest ETA", "lower crowd", "recent report nearby"],
    path: "M32 300 C88 262 118 230 160 190 S230 158 284 126 S354 94 400 44",
    pin: [400, 44]
  },
  safest: {
    label: "Safest",
    safety: 82,
    risk: 18,
    eta: "18 min",
    confidence: "91% confidence",
    zone: "Safer route",
    title: "Recommended safer route",
    copy: "This path stays closer to open transit and brighter corridors while avoiding the recent report cluster.",
    signals: ["better lighting", "near safe places", "higher crowd density"],
    path: "M32 300 C105 252 125 240 172 198 S270 132 330 82 S382 66 400 44",
    pin: [400, 44]
  },
  lit: {
    label: "Most-Lit",
    safety: 78,
    risk: 22,
    eta: "21 min",
    confidence: "89% confidence",
    zone: "Well-lit route",
    title: "Best lighting coverage",
    copy: "This route prioritizes main roads and lit junctions, with a slight delay compared with the safest route.",
    signals: ["lit streets", "main-road bias", "longer walk"],
    path: "M32 300 C74 290 124 286 176 236 S250 214 300 168 S365 100 400 44",
    pin: [400, 44]
  }
};

const destinations = {
  "City Library": { chip: "City Library", riskOffset: 0 },
  "Metro Station": { chip: "Metro Station", riskOffset: -4 },
  "Night Market": { chip: "Night Market", riskOffset: 9 },
  "College Hostel": { chip: "College Hostel", riskOffset: -1 }
};

const safePlaces = [
  { name: "Police Outpost", distance: "420 m", type: "Emergency" },
  { name: "24x7 Clinic", distance: "510 m", type: "Medical" },
  { name: "Metro Gate B", distance: "300 m", type: "Transit" }
];

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const SOS_QUEUE_KEY = "guardiangrid.sosQueue";
const GPS_HISTORY_KEY = "guardiangrid.gpsHistory";
function addFeed(message) {
  const timestamp = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  state.feed.unshift(`${timestamp} | ${message}`);
  renderFeed();
}

function toast(message) {
  const element = $("#toast");
  element.textContent = message;
  element.classList.add("show");
  window.setTimeout(() => element.classList.remove("show"), 2200);
}

function getQueuedPackets() {
  try {
    return JSON.parse(localStorage.getItem(SOS_QUEUE_KEY) || "[]");
  } catch {
    return [];
  }
}

function setQueuedPackets(packets) {
  localStorage.setItem(SOS_QUEUE_KEY, JSON.stringify(packets));
  renderOfflineStatus();
}
function getGpsHistory() {
  try {
    return JSON.parse(
      localStorage.getItem(GPS_HISTORY_KEY) || "[]"
    );
  } catch {
    return [];
  }
}

function setGpsHistory(points) {
  localStorage.setItem(
    GPS_HISTORY_KEY,
    JSON.stringify(points)
  );
}

function saveGpsPoint(position) {
  const history = getGpsHistory();

  history.push({
    lat: position.coords.latitude,
    lng: position.coords.longitude,
    accuracy: position.coords.accuracy,
    timestamp: Date.now()
  });

  if (history.length > 500) {
    history.shift();
  }

  setGpsHistory(history);
}

function renderOfflineStatus() {
  const online = navigator.onLine;
  const queued = getQueuedPackets().length;
  const networkStatus = $("#network-status");
  const queueStatus = $("#offline-queue");
  const offlineReadout = $("#offline-readout");
  if (networkStatus) networkStatus.textContent = online ? "Online" : "Offline";
  if (queueStatus) queueStatus.textContent = `${queued} queued SOS packet${queued === 1 ? "" : "s"}`;
  if (offlineReadout) offlineReadout.textContent = online ? "Sync ready" : "Local SOS enabled";
}

function getSupportStatus() {
  return {
    speech: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
    microphone: Boolean(navigator.mediaDevices?.getUserMedia),
    audio: Boolean(window.AudioContext || window.webkitAudioContext)
  };
}

function getProfile() {
  const base = routeProfiles[state.route];
  const offset = destinations[state.destination].riskOffset;
  const risk = Math.min(96, Math.max(4, base.risk + offset));
  const safety = 100 - risk;
  return { ...base, risk, safety };
}

async function predictRisk(profile) {
  try {
    const response = await fetch("/predict-risk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lighting_score: state.route === "lit" ? 92 : 78,
        isolation_score: profile.risk,
        crowd_density: profile.safety,
        recent_reports: state.destination === "Night Market" ? 4 : 1,
        distance_to_safe_places: 0.4,
        time_of_day: 21,
        panic_alerts: 0,
        route_type: state.route
      })
    });
    if (!response.ok) return profile;
    const data = await response.json();
    return {
      ...profile,
      risk: Math.round(data.risk_score ?? profile.risk),
      safety: Math.round(data.safety_score ?? profile.safety),
      confidence: `${Math.round(data.confidence ?? 90)}% confidence`,
      zone: data.zone ?? profile.zone
    };
  } catch {
    return profile;
  }
}

async function renderTrip() {
  const profile = await predictRisk(getProfile());
  $("#safety-score").textContent = profile.safety;
  $("#eta").textContent = profile.eta;
  $("#confidence").textContent = profile.confidence;
  $("#zone-label").textContent = profile.zone;
  $("#copilot-title").textContent = profile.title;
  $("#copilot-copy").textContent = profile.copy;
  $("#destination-chip").textContent = destinations[state.destination].chip;
  $("#active-route-path").setAttribute("d", profile.path);
  $("#destination-pin").setAttribute("cx", profile.pin[0]);
  $("#destination-pin").setAttribute("cy", profile.pin[1]);
  $("#dispatch-route").textContent = `${profile.label} to ${state.destination}`;
  $("#dispatch-risk").textContent = `${profile.risk} / 100`;
  $("#signal-list").innerHTML = profile.signals.map((signal) => `<span class="signal">${signal}</span>`).join("");
  renderSafePlaces();
  updateTabs();
}

function renderSafePlaces() {
  $("#safe-place-list").innerHTML = safePlaces.map((place) => `
    <article class="safe-place">
      <div>
        <strong>${place.name}</strong>
        <p class="label">${place.type} - ${place.distance}</p>
      </div>
      <button data-safe-place="${place.name}">Route</button>
    </article>
  `).join("");
}

function renderContacts() {
  $("#contact-list").innerHTML = state.contacts.map((contact, index) => `
    <article class="contact-card ${contact.selected ? "selected" : ""}">
      <div>
        <strong>${contact.name}</strong>
        <p class="label">${contact.selected ? "Selected" : "Available"}</p>
      </div>
      <button data-contact="${index}">${contact.selected ? "Remove" : "Select"}</button>
    </article>
  `).join("");
  const selected = state.contacts.filter((contact) => contact.selected).length;
  $("#dispatch-recipients").textContent = `${selected} selected`;
}

function renderReview() {
  const factors = [
    ["lighting", "Lighting"],
    ["isolation", "Isolation"],
    ["safePlaces", "Safe Places"],
    ["crowd", "Crowd"]
  ];
  $("#review-grid").innerHTML = factors.map(([key, label]) => `
    <label class="review-choice">
      <span>${label}</span>
      <select data-review="${key}">
        ${["Safe", "Moderate", "Unsafe"].map((value) => `
          <option ${state.reviews[key] === value ? "selected" : ""}>${value}</option>
        `).join("")}
      </select>
    </label>
  `).join("");
}

function renderFeed() {
  $("#feed-list").innerHTML = state.feed.map((item) => {
    const [time, message] = item.includes(" | ") ? item.split(" | ") : ["Now", item];
    return `<li><time>${time}</time>${message}</li>`;
  }).join("");
}

function updateTabs() {
  $$(".route-tab").forEach((button) => {
    button.classList.toggle("active", button.dataset.route === state.route);
  });
}

function showScreen(screen) {
  state.screen = screen;
  $$(".screen").forEach((section) => section.classList.toggle("active", section.id === `screen-${screen}`));
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.screen === screen));
  $("#screen-title").textContent = {
    trip: "Trip Safety",
    guardian: "Guardian",
    report: "Report",
    feed: "Live Feed"
  }[screen];
}

function buildSosPacket(type) {
  const selected = state.contacts.filter((contact) => contact.selected).map((contact) => contact.name).join(", ");
  const profile = getProfile();
  return {
    id: `${Date.now()}-${Math.round(Math.random() * 10000)}`,
    createdAt: new Date().toISOString(),
    destination: state.destination,
    route: routeProfiles[state.route].label,
    risk: profile.risk,
    triggerType: type,
    recipients: selected || "nearest police outpost",
    location: getGpsHistory().at(-1) || "Unknown"
  };
}

function triggerSos(type) {
  const packet = buildSosPacket(type);
  if (!navigator.onLine) {
    setQueuedPackets([packet, ...getQueuedPackets()]);
  }
  addFeed(`${type} SOS sent to ${packet.recipients} for ${state.destination}${navigator.onLine ? "." : " and queued offline."}`);
  toast(navigator.onLine ? "Emergency packet dispatched" : "Offline SOS saved locally");
  $("#dispatch-risk").textContent = `${packet.risk} / 100`;
  renderOfflineStatus();
}

function setListenerStatus(text, mode = "") {
  const status = $("#listener-status");
  if (!status) return;
  status.textContent = text;
  status.classList.toggle("active", mode === "active");
  status.classList.toggle("alerting", mode === "alerting");
}

function updateSoundMeter(level) {
  const meter = $("#sound-meter");
  if (!meter) return;
  const percent = Math.min(100, Math.round(level * 220));
  meter.style.width = `${percent}%`;
  meter.classList.toggle("hot", percent > 62);
  $("#scream-readout").textContent = percent > 62 ? "High distress sound detected" : `${percent}% loudness`;
}

function handlePhraseDetected(transcript) {
  const phrase = $("#distress-phrase").value.trim().toLowerCase() || "guardian sos";
  const normalized = transcript.toLowerCase();
  $("#voice-readout").textContent = transcript;
  if (!normalized.includes(phrase)) return;
  const now = Date.now();
  if (now - state.lastPhraseAt < 5000) return;
  state.lastPhraseAt = now;
  setListenerStatus("SOS", "alerting");
  triggerSos(`Voice phrase "${phrase}"`);
}

function startSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    $("#voice-readout").textContent = "Speech recognition unavailable";
    return;
  }
  const recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-US";
  recognition.onresult = (event) => {
    const transcript = [...event.results]
      .slice(event.resultIndex)
      .map((result) => result[0]?.transcript || "")
      .join(" ")
      .trim();
    if (transcript) handlePhraseDetected(transcript);
  };
  recognition.onerror = () => {
    $("#voice-readout").textContent = "Voice permission or service blocked";
  };
  recognition.onend = () => {
    if (!state.listenerActive) return;
    window.setTimeout(() => {
      try {
        recognition.start();
      } catch {
        $("#voice-readout").textContent = "Restarting voice listener";
      }
    }, 300);
  };
  try {
    recognition.start();
    state.recognition = recognition;
    $("#voice-readout").textContent = "Listening for phrase";
  } catch {
    $("#voice-readout").textContent = "Voice listener already starting";
  }
}

async function startScreamDetection() {
  if (!navigator.mediaDevices?.getUserMedia) {
    $("#scream-readout").textContent = "Mic API unavailable";
    return;
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  const audioContext = new AudioContext();
  if (audioContext.state === "suspended") await audioContext.resume();
  const source = audioContext.createMediaStreamSource(stream);
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = 2048;
  analyser.smoothingTimeConstant = 0.55;
  source.connect(analyser);
  const data = new Uint8Array(analyser.fftSize);
  state.audioStream = stream;
  state.audioContext = audioContext;
  state.screamFrames = 0;

  const tick = () => {
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    let peak = 0;
    for (const value of data) {
      const centered = (value - 128) / 128;
      sum += centered * centered;
      peak = Math.max(peak, Math.abs(centered));
    }
    const level = Math.sqrt(sum / data.length);
    state.baselineNoise = state.baselineNoise * 0.96 + Math.min(level, 0.18) * 0.04;
    const distressLevel = Math.max(level, peak * 0.55);
    updateSoundMeter(level);
    const now = Date.now();
    const isDistressSound = distressLevel > Math.max(0.28, state.baselineNoise * 5.5);
    state.screamFrames = isDistressSound ? state.screamFrames + 1 : Math.max(0, state.screamFrames - 1);
    if (state.screamFrames >= 10 && now - state.lastScreamAt > 5000) {
      state.lastScreamAt = now;
      state.screamFrames = 0;
      setListenerStatus("SOS", "alerting");
      triggerSos("Scream detection");
    }
    state.audioFrame = requestAnimationFrame(tick);
  };
  tick();
}
let gpsWatcher = null;

function startOfflineGpsTracking() {
  if (!navigator.geolocation) {
    addFeed("GPS unavailable.");
    return;
  }

  gpsWatcher = navigator.geolocation.watchPosition(
    (position) => {
      saveGpsPoint(position);

      const count = getGpsHistory().length;

      const el = document.getElementById("gps-status");

      if (el) {
        el.textContent =
          `Offline GPS Active • ${count} points`;
      }
    },
    (error) => {
      console.log(error);
    },
    {
      enableHighAccuracy: true,
      maximumAge: 5000,
      timeout: 10000
    }
  );

  addFeed("Offline GPS tracking started.");
}

async function startListener() {
  const support = getSupportStatus();
  state.listenerActive = true;
  $("#listener-toggle").textContent = "Stop Listening";
  setListenerStatus("On", "active");
  $("#listener-note").textContent = support.speech
    ? "Live listening is active after microphone permission. Say the phrase or make a sustained loud distress sound."
    : "Scream detection can run locally. Voice phrase detection is unavailable in this browser.";
  addFeed("Live voice and scream SOS detection started.");
  startSpeechRecognition();
  try {
    await startScreamDetection();
    $("#scream-readout").textContent = "Listening to microphone";
  } catch {
    $("#scream-readout").textContent = "Mic permission needed";
    $("#voice-readout").textContent = $("#voice-readout").textContent || "Check browser permission";
    toast("Allow microphone to enable detection");
  }
}

function stopListener() {
  state.listenerActive = false;
  $("#listener-toggle").textContent = "Start Listening";
  setListenerStatus("Off");
  $("#voice-readout").textContent = "Listener stopped";
  $("#scream-readout").textContent = "Mic inactive";
  updateSoundMeter(0);
  if (state.recognition) {
    state.recognition.onend = null;
    state.recognition.stop();
    state.recognition = null;
  }
  if (state.audioFrame) cancelAnimationFrame(state.audioFrame);
  if (state.audioStream) state.audioStream.getTracks().forEach((track) => track.stop());
  if (state.audioContext) state.audioContext.close();
  state.audioFrame = null;
  state.audioStream = null;
  state.audioContext = null;
  state.screamFrames = 0;
  $("#listener-note").textContent = "Live mode uses the microphone. Say the phrase or make a sustained loud distress sound after allowing permission.";
  addFeed("Live voice and scream SOS detection stopped.");
}

function bindEvents() {
  $$(".nav-item").forEach((button) => button.addEventListener("click", () => showScreen(button.dataset.screen)));
  $$(".route-tab").forEach((button) => {
    button.addEventListener("click", () => {
      state.route = button.dataset.route;
      addFeed(`${routeProfiles[state.route].label} route selected for ${state.destination}.`);
      renderTrip();
    });
  });
  $("#destination-select").addEventListener("change", (event) => {
    state.destination = event.target.value;
    addFeed(`Destination changed to ${state.destination}.`);
    renderTrip();
  });
  $("#safe-place-list").addEventListener("click", (event) => {
    const place = event.target.dataset.safePlace;
    if (!place) return;
    addFeed(`Direction route opened to ${place}.`);
    toast(`Routing to ${place}`);
  });
  $("#guardian-toggle").addEventListener("click", () => {
    state.guardianActive = !state.guardianActive;
    $("#guardian-toggle").textContent = state.guardianActive ? "Stop Sharing" : "Start Sharing";
    addFeed(state.guardianActive ? "Guardian Mode started with live ETA sharing." : "Guardian Mode stopped.");
  });
  $("#listener-toggle").addEventListener("click", () => {
    if (state.listenerActive) {
      stopListener();
    } else {
      startListener();
    }
  });
  $("#simulate-phrase").addEventListener("click", () => {
    handlePhraseDetected($("#distress-phrase").value || "guardian sos");
  });
  $("#simulate-scream").addEventListener("click", () => {
    updateSoundMeter(0.46);
    triggerSos("Scream detection test");
  });
  $("#contact-list").addEventListener("click", (event) => {
    const index = event.target.dataset.contact;
    if (index === undefined) return;
    state.contacts[index].selected = !state.contacts[index].selected;
    renderContacts();
  });
  $("#contact-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const input = $("#contact-name");
    const name = input.value.trim();
    if (!name) return;
    state.contacts.push({ name, selected: true });
    input.value = "";
    renderContacts();
    addFeed(`${name} added as an emergency contact.`);
  });
  $("#report-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const area = $("#report-area").value.trim();
    const type = $("#report-type").value;
    if (!area) return;
    addFeed(`Anonymous ${type.toLowerCase()} report submitted near ${area}.`);
    toast("Report added to safety context");
    $("#report-area").value = "";
  });
  $("#review-grid").addEventListener("change", (event) => {
    const key = event.target.dataset.review;
    if (key) state.reviews[key] = event.target.value;
  });
  $("#submit-review").addEventListener("click", () => {
    const risk = Object.values(state.reviews).reduce((sum, value) => sum + ({ Safe: 6, Moderate: 14, Unsafe: 25 }[value]), 0);
    const score = Math.max(0, 100 - risk);
    $("#review-result").textContent = `Review saved. Area safety score recalculated to ${score}.`;
    addFeed(`End-trip review submitted with recalculated safety score ${score}.`);
  });
  $("#sos-button").addEventListener("click", () => triggerSos("Manual"));
  $("#voice-sos").addEventListener("click", () => {
    showScreen("guardian");
    $("#listener-toggle").scrollIntoView({ behavior: "smooth", block: "center" });
    if (!state.listenerActive) startListener();
  });
  $("#volume-sos").addEventListener("click", () => triggerSos("Silent volume-button"));
 window.addEventListener("online", async () => {

  const points = getGpsHistory();

  if (points.length) {
    console.log(
      "Uploading GPS history",
      points
    );

    addFeed(
      `${points.length} offline GPS points synced.`
    );

    setGpsHistory([]);
  }

  renderOfflineStatus();
  addFeed(
    "Network restored. Offline SOS queue ready to sync."
  );

});   // <-- THIS closes addEventListener


window.addEventListener("offline", () => {
  renderOfflineStatus();
  addFeed(
    "Offline mode active. SOS packets will be saved locally."
  );
});
}

function boot() {
  bindEvents();
  renderContacts();
  renderReview();
  renderFeed();
  renderOfflineStatus();
  const support = getSupportStatus();
  $("#voice-readout").textContent = support.speech ? "Ready for live phrase" : "Speech recognition unavailable";
  $("#scream-readout").textContent = support.microphone && support.audio ? "Ready for live mic" : "Mic/audio unavailable";
  startOfflineGpsTracking();
  renderTrip();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js?v=5").catch(() => {});
  }
}

boot();
