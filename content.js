// NOVA Content Script — injected into every page
// Handles: sidebar injection, message passing, avatar control, speech synthesis

(function () {
  if (window.__novaInjected) return;
  window.__novaInjected = true;

  let sidebarFrame = null;
  let isOpen = false;
  let speechSynth = window.speechSynthesis;
  let isSpeaking = false;
  let speechQueue = [];
  let currentUtterance = null;

  // ─────────────────────────────────────────────
  // INJECT FLOATING BUTTON
  // ─────────────────────────────────────────────

  function injectButton() {
    const btn = document.createElement("div");
    btn.id = "nova-teach-btn";
    btn.innerHTML = `
      <div class="nova-btn-inner">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z"/>
          <path d="M9.5 9.5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5c0 1.5-1.5 2.5-2.5 3.5"/>
          <circle cx="12" cy="17.5" r="0.5" fill="currentColor"/>
        </svg>
        <span>Teach Me</span>
      </div>
    `;
    btn.style.cssText = `
      position: fixed;
      bottom: 28px;
      right: 28px;
      z-index: 2147483640;
      cursor: pointer;
      font-family: 'DM Sans', -apple-system, sans-serif;
    `;

    const style = document.createElement("style");
    style.textContent = `
      @import url('https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500&display=swap');

      #nova-teach-btn .nova-btn-inner {
        display: flex;
        align-items: center;
        gap: 8px;
        background: #0d0d0f;
        color: #f0ede8;
        padding: 10px 18px 10px 14px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 500;
        font-family: 'DM Sans', sans-serif;
        box-shadow: 0 4px 24px rgba(0,0,0,0.4), 0 0 0 1px rgba(255,255,255,0.08);
        transition: all 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
        user-select: none;
      }

      #nova-teach-btn:hover .nova-btn-inner {
        background: #1c1c20;
        transform: scale(1.04);
        box-shadow: 0 6px 32px rgba(157,143,239,0.25), 0 0 0 1px rgba(157,143,239,0.3);
      }

      #nova-teach-btn:active .nova-btn-inner {
        transform: scale(0.97);
      }

      #nova-teach-btn svg {
        color: #9d8fef;
      }

      #nova-sidebar-frame {
        position: fixed;
        top: 0;
        right: 0;
        width: 420px;
        height: 100vh;
        border: none;
        z-index: 2147483639;
        box-shadow: -8px 0 48px rgba(0,0,0,0.5);
        transform: translateX(100%);
        transition: transform 0.35s cubic-bezier(0.32, 0.72, 0, 1);
        border-radius: 0;
        background: transparent;
      }

      #nova-sidebar-frame.nova-open {
        transform: translateX(0);
      }
    `;

    document.head.appendChild(style);
    document.body.appendChild(btn);

    btn.addEventListener("click", toggleSidebar);
  }

  // ─────────────────────────────────────────────
  // SIDEBAR FRAME
  // ─────────────────────────────────────────────

  function injectSidebar() {
    sidebarFrame = document.createElement("iframe");
    sidebarFrame.id = "nova-sidebar-frame";
    sidebarFrame.src = chrome.runtime.getURL("sidebar.html");
    sidebarFrame.allow = "microphone";
    document.body.appendChild(sidebarFrame);
  }

  function toggleSidebar() {
    if (!sidebarFrame) injectSidebar();

    isOpen = !isOpen;
    if (isOpen) {
      sidebarFrame.classList.add("nova-open");
      startSession();
    } else {
      sidebarFrame.classList.remove("nova-open");
      stopSession();
    }
  }

  // ─────────────────────────────────────────────
  // SESSION CONTROL
  // ─────────────────────────────────────────────

  function startSession() {
    chrome.runtime.sendMessage({
      type: "NOVA_START",
      tabId: null, // background will use sender.tab.id
      url: window.location.href,
      userLevel: "intermediate",
      voiceEnabled: true
    });
  }

  function stopSession() {
    speechSynth.cancel();
    speechQueue = [];
    isSpeaking = false;
    chrome.runtime.sendMessage({ type: "NOVA_STOP" });
  }

  // ─────────────────────────────────────────────
  // SPEECH SYNTHESIS
  // ─────────────────────────────────────────────

  function speakText(text, pauses) {
    // Split at sentence boundaries for more natural pacing
    const sentences = text.match(/[^.!?]+[.!?]+/g) || [text];

    sentences.forEach(sentence => {
      speechQueue.push(sentence.trim());
    });

    if (!isSpeaking) processQueue();
  }

  function processQueue() {
    if (speechQueue.length === 0) {
      isSpeaking = false;
      return;
    }

    isSpeaking = true;
    const text = speechQueue.shift();
    const utterance = new SpeechSynthesisUtterance(text);
    currentUtterance = utterance;

    // Pick a good voice
    const voices = speechSynth.getVoices();
    const preferred = voices.find(v =>
      v.name.includes("Google") && v.lang.startsWith("en")
    ) || voices.find(v => v.lang.startsWith("en")) || voices[0];

    if (preferred) utterance.voice = preferred;
    utterance.rate = 0.95;
    utterance.pitch = 1.05;
    utterance.volume = 1;

    utterance.onend = () => {
      setTimeout(processQueue, 120);
    };

    utterance.onerror = () => {
      processQueue();
    };

    speechSynth.speak(utterance);
  }

  function stopSpeech() {
    speechSynth.cancel();
    speechQueue = [];
    isSpeaking = false;
  }

  // ─────────────────────────────────────────────
  // MESSAGE BUS — Background → Content → Sidebar
  // ─────────────────────────────────────────────

  chrome.runtime.onMessage.addListener((msg) => {
    if (!sidebarFrame || !sidebarFrame.contentWindow) return;

    // Forward all NOVA_ messages to sidebar iframe
    sidebarFrame.contentWindow.postMessage(msg, "*");

    // Handle speech here in content script (has access to speechSynthesis)
    if (msg.type === "NOVA_SPEAK" && msg.payload?.text) {
      speakText(msg.payload.text, msg.payload.pauses || []);
    }

    if (msg.type === "NOVA_STOP_SPEECH") {
      stopSpeech();
    }
  });

  // Messages from sidebar iframe → background
  window.addEventListener("message", (event) => {
    if (!event.data?.type) return;

    if (event.data.type === "NOVA_USER_MESSAGE") {
      // Stop current speech when user talks
      stopSpeech();
      chrome.runtime.sendMessage({
        type: "NOVA_USER_MESSAGE",
        text: event.data.text
      });
    }

    if (event.data.type === "NOVA_CLOSE") {
      isOpen = false;
      sidebarFrame?.classList.remove("nova-open");
      stopSession();
    }

    if (event.data.type === "NOVA_STOP_SPEECH") {
      stopSpeech();
    }
  });

  // ─────────────────────────────────────────────
  // INIT
  // ─────────────────────────────────────────────

  if (document.body) {
    injectButton();
  } else {
    document.addEventListener("DOMContentLoaded", injectButton);
  }
})();
