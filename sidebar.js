// NOVA Sidebar JS — UI logic, avatar animation, message rendering

const els = {
  statusText: document.getElementById("status-text"),
  avatarRing: document.getElementById("avatar-ring"),
  avatarFallback: document.getElementById("avatar-fallback"),
  emotionBadge: document.getElementById("emotion-badge"),
  speechText: document.getElementById("speech-text"),
  speechBubble: document.getElementById("speech-bubble"),
  reasoningChain: document.getElementById("reasoning-chain"),
  chatMessages: document.getElementById("chat-messages"),
  userInput: document.getElementById("user-input"),
  sendBtn: document.getElementById("send-btn"),
  voiceToggle: document.getElementById("voice-toggle"),
  closeBtn: document.getElementById("close-btn"),
  tabs: document.querySelectorAll(".tab"),
  tabPanels: document.querySelectorAll(".tab-panel"),
  leftEye: document.getElementById("left-eye"),
  rightEye: document.getElementById("right-eye"),
  leftBrow: document.getElementById("left-brow"),
  rightBrow: document.getElementById("right-brow"),
  mouth: document.getElementById("mouth"),
};

let voiceEnabled = true;
let isThinking = false;
let chainEmpty = true;
let chatEmpty = true;

// ─────────────────────────────────────────────
// TABS
// ─────────────────────────────────────────────

els.tabs.forEach(tab => {
  tab.addEventListener("click", () => {
    const target = tab.dataset.tab;
    els.tabs.forEach(t => t.classList.remove("active"));
    els.tabPanels.forEach(p => p.classList.remove("active"));
    tab.classList.add("active");
    document.getElementById(`tab-${target}`).classList.add("active");
  });
});

// ─────────────────────────────────────────────
// VOICE TOGGLE
// ─────────────────────────────────────────────

els.voiceToggle.addEventListener("click", () => {
  voiceEnabled = !voiceEnabled;
  els.voiceToggle.classList.toggle("active", voiceEnabled);

  if (!voiceEnabled) {
    window.parent.postMessage({ type: "NOVA_STOP_SPEECH" }, "*");
  }
});

// ─────────────────────────────────────────────
// CLOSE
// ─────────────────────────────────────────────

els.closeBtn.addEventListener("click", () => {
  window.parent.postMessage({ type: "NOVA_CLOSE" }, "*");
});

// ─────────────────────────────────────────────
// SEND MESSAGE
// ─────────────────────────────────────────────

function sendMessage() {
  const text = els.userInput.value.trim();
  if (!text || isThinking) return;

  els.userInput.value = "";
  appendChatMessage("user", text);
  switchToChat();

  window.parent.postMessage({ type: "NOVA_USER_MESSAGE", text }, "*");
}

els.sendBtn.addEventListener("click", sendMessage);
els.userInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

// ─────────────────────────────────────────────
// AVATAR ANIMATIONS
// ─────────────────────────────────────────────

function setEmotion(emotion) {
  document.body.dataset.emotion = emotion;
  if (els.emotionBadge) els.emotionBadge.textContent = emotion;

  switch (emotion) {
    case "excited":
      animateBrows(-4);
      animateMouth("smile-big");
      break;
    case "confused":
      animateBrows(-2, true);
      animateMouth("neutral");
      break;
    case "calm":
    default:
      animateBrows(0);
      animateMouth("smile");
      break;
  }
}

function animateBrows(yOffset, tilt = false) {
  if (!els.leftBrow || !els.rightBrow) return;
  const paths = {
    neutral: { left: "M36 42 Q44 38 52 42", right: "M68 42 Q76 38 84 42" },
    up: { left: "M36 39 Q44 35 52 39", right: "M68 39 Q76 35 84 39" },
    tilt: { left: "M36 40 Q44 37 52 43", right: "M68 43 Q76 37 84 40" }
  };

  const state = yOffset < -2 ? "up" : tilt ? "tilt" : "neutral";
  els.leftBrow.setAttribute("d", paths[state].left);
  els.rightBrow.setAttribute("d", paths[state].right);
}

function animateMouth(type) {
  if (!els.mouth) return;
  const paths = {
    "smile": "M46 74 Q60 82 74 74",
    "smile-big": "M44 72 Q60 85 76 72",
    "neutral": "M46 76 Q60 78 74 76",
    "speak-open": "M48 72 Q60 80 72 72 Q60 84 48 72",
    "speak-close": "M46 74 Q60 82 74 74"
  };
  if (paths[type]) els.mouth.setAttribute("d", paths[type]);
}

let speakInterval = null;

function startSpeakAnimation() {
  if (els.avatarRing) els.avatarRing.classList.add("speaking");
  if (els.speechText) els.speechText.classList.add("speaking");

  let open = false;
  speakInterval = setInterval(() => {
    open = !open;
    animateMouth(open ? "speak-open" : "speak-close");
  }, 180);
}

function stopSpeakAnimation() {
  if (els.avatarRing) els.avatarRing.classList.remove("speaking");
  if (els.speechText) els.speechText.classList.remove("speaking");

  clearInterval(speakInterval);
  animateMouth("smile");
}

function doGesture(gesture) {
  switch (gesture) {
    case "wave":
      pulseRing("#9d8fef");
      break;
    case "nod":
      nodAnimation();
      break;
    case "think":
      setEmotion("calm");
      if (els.emotionBadge) els.emotionBadge.textContent = "thinking";
      break;
    case "shrug":
      setEmotion("confused");
      break;
    case "point":
      pulseRing("#4ecba0");
      break;
  }
}

function pulseRing(color) {
  if (!els.avatarRing) return;
  els.avatarRing.style.borderTopColor = color;
  els.avatarRing.style.borderRightColor = color;
  els.avatarRing.classList.add("speaking");
  setTimeout(() => {
    els.avatarRing.style.borderTopColor = "";
    els.avatarRing.style.borderRightColor = "";
    els.avatarRing.classList.remove("speaking");
  }, 1200);
}

function nodAnimation() {
  // Simple nod via brief scale animation
  const svg = document.getElementById("nova-face");
  if (!svg) return;
  svg.style.transition = "transform 0.15s";
  svg.style.transform = "translateY(4px)";
  setTimeout(() => { svg.style.transform = "translateY(-2px)"; }, 150);
  setTimeout(() => { svg.style.transform = "translateY(0)"; }, 300);
}

// ─────────────────────────────────────────────
// REASONING CHAIN
// ─────────────────────────────────────────────

function clearChainEmpty() {
  if (chainEmpty) {
    els.reasoningChain.innerHTML = "";
    chainEmpty = false;
  }
}

function addChainStep(data) {
  clearChainEmpty();

  // Check if step already exists (update it)
  const existing = document.getElementById(`chain-step-${data.step}`);
  if (existing) {
    existing.querySelector(".step-status").textContent = data.status;
    existing.querySelector(".step-status").className = `step-status ${data.status}`;
    if (data.result_summary) {
      existing.querySelector(".step-summary").textContent = data.result_summary;
    }
    if (data.next_action) {
      existing.querySelector(".step-next").textContent = "→ " + data.next_action;
    }
    return;
  }

  const el = document.createElement("div");
  el.className = "chain-step";
  el.id = `chain-step-${data.step}`;
  el.innerHTML = `
    <div class="chain-step-header">
      <div class="step-num">${data.step}</div>
      <div class="step-tool">${data.tool_called || "thinking"}</div>
      <div class="step-status ${data.status}">${data.status}</div>
    </div>
    <div class="chain-step-body">
      <div class="step-summary">${data.result_summary || "Processing..."}</div>
      <div class="step-next">${data.next_action ? "→ " + data.next_action : ""}</div>
    </div>
  `;

  els.reasoningChain.appendChild(el);
  el.scrollIntoView({ behavior: "smooth", block: "end" });
}

function addToolCallBlock(tool, input) {
  clearChainEmpty();

  const inputStr = JSON.stringify(input, null, 2);
  const preview = inputStr.length > 120 ? inputStr.slice(0, 120) + "..." : inputStr;

  const el = document.createElement("div");
  el.className = "tool-call-block";
  el.innerHTML = `
    <div class="tool-call-header">
      <span class="tool-icon">⚙</span>
      <span class="tool-call-name">${tool}()</span>
    </div>
    <div class="tool-call-body">${preview === "{}" ? "no params" : preview}</div>
  `;

  els.reasoningChain.appendChild(el);
  el.scrollIntoView({ behavior: "smooth", block: "end" });
}

function addToolResultBlock(tool, result) {
  clearChainEmpty();

  const resultStr = typeof result === "object" ? JSON.stringify(result, null, 2) : String(result);
  const preview = resultStr.length > 200 ? resultStr.slice(0, 200) + "..." : resultStr;

  const el = document.createElement("div");
  el.className = "tool-result-block";
  el.innerHTML = `
    <div class="tool-result-header">
      <span class="tool-icon">✓</span>
      <span class="tool-result-name">${tool} result</span>
    </div>
    <div class="tool-result-body">${preview}</div>
  `;

  els.reasoningChain.appendChild(el);
  el.scrollIntoView({ behavior: "smooth", block: "end" });
}

function addThinkingIndicator() {
  clearChainEmpty();

  const existing = document.getElementById("nova-thinking-indicator");
  if (existing) return;

  const el = document.createElement("div");
  el.className = "nova-thinking-msg";
  el.id = "nova-thinking-indicator";
  el.innerHTML = `
    NOVA is thinking
    <div class="thinking-dots">
      <span></span><span></span><span></span>
    </div>
  `;

  els.reasoningChain.appendChild(el);
  el.scrollIntoView({ behavior: "smooth", block: "end" });
}

function removeThinkingIndicator() {
  const el = document.getElementById("nova-thinking-indicator");
  if (el) el.remove();
}

// ─────────────────────────────────────────────
// CHAT MESSAGES
// ─────────────────────────────────────────────

function clearChatEmpty() {
  if (chatEmpty) {
    els.chatMessages.innerHTML = "";
    chatEmpty = false;
  }
}

function appendChatMessage(role, text) {
  clearChatEmpty();

  const el = document.createElement("div");
  el.className = `chat-msg ${role}`;

  const avatarLabel = role === "nova" ? "N" : "U";
  const avatarClass = role === "nova" ? "nova" : "user-av";

  el.innerHTML = `
    <div class="msg-avatar ${avatarClass}">${avatarLabel}</div>
    <div class="msg-bubble">${text}</div>
  `;

  els.chatMessages.appendChild(el);
  el.scrollIntoView({ behavior: "smooth", block: "end" });
}

function switchToChat() {
  document.querySelector('[data-tab="chat"]').click();
}

// ─────────────────────────────────────────────
// STATUS
// ─────────────────────────────────────────────

function setStatus(text) {
  if (els.statusText) els.statusText.textContent = text;
}

function setSpeechBubble(text) {
  if (els.speechText) els.speechText.textContent = text;
}

// ─────────────────────────────────────────────
// MESSAGE HANDLER — from content script via postMessage
// ─────────────────────────────────────────────

window.addEventListener("message", (event) => {
  const { type, payload } = event.data || {};
  if (!type || !type.startsWith("NOVA_")) return;

  switch (type) {

    case "NOVA_THINKING":
      isThinking = true;
      setStatus("thinking...");
      addThinkingIndicator();
      setSpeechBubble("Let me read this page...");
      startSpeakAnimation();
      setEmotion("calm");
      break;

    case "NOVA_CHAIN_UPDATE":
      removeThinkingIndicator();
      addChainStep(payload);
      setStatus(`step ${payload.step}: ${payload.tool_called}`);
      break;

    case "NOVA_TOOL_CALL":
      addToolCallBlock(payload.tool, payload.input);
      setStatus(`calling ${payload.tool}()`);
      break;

    case "NOVA_TOOL_RESULT":
      addToolResultBlock(payload.tool, payload.result);
      break;

    case "NOVA_SPEAK":
      removeThinkingIndicator();
      isThinking = false;
      setStatus("teaching");
      setSpeechBubble(payload.text.slice(0, 120) + (payload.text.length > 120 ? "..." : ""));
      startSpeakAnimation();

      // Handle avatar expressions
      if (payload.emotions?.length) setEmotion(payload.emotions[0]);
      if (payload.gestures?.length) doGesture(payload.gestures[0]);

      // Add to chat panel too
      appendChatMessage("nova", payload.text);
      break;

    case "NOVA_DONE":
      isThinking = false;
      setStatus("ready");
      stopSpeakAnimation();
      setEmotion("calm");
      removeThinkingIndicator();
      els.sendBtn.disabled = false;
      break;

    case "NOVA_ERROR":
      isThinking = false;
      setStatus("error");
      stopSpeakAnimation();
      removeThinkingIndicator();
      setSpeechBubble("Something went wrong: " + (payload.message || "unknown error"));
      appendChatMessage("nova", "I ran into an error: " + (payload.message || "Please check your API key in background.js"));
      els.sendBtn.disabled = false;
      break;
  }
});

// ─────────────────────────────────────────────
// INIT
// ─────────────────────────────────────────────

// Try RPM avatar, fallback to SVG
const rpmIframe = document.getElementById("rpm-avatar");
if (rpmIframe) {
  rpmIframe.onerror = () => {
    rpmIframe.style.display = "none";
    if (els.avatarFallback) els.avatarFallback.style.display = "flex";
  };

  // If RPM loads fine, hide the SVG fallback
  rpmIframe.onload = () => {
    if (els.avatarFallback) els.avatarFallback.style.display = "none";
  };

  // Default to SVG fallback after 3s if RPM hasn't loaded
  setTimeout(() => {
    if (rpmIframe.style.display !== "none") {
      // Keep both — RPM likely loaded
    }
  }, 3000);
}

// Default to showing SVG fallback (more reliable)
if (rpmIframe) rpmIframe.style.display = "none";
if (els.avatarFallback) els.avatarFallback.style.display = "flex";

setEmotion("calm");
setStatus("ready to teach");
