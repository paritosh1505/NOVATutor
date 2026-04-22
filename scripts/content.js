// NOVA Content Script
// Creates the full overlay UI with avatar, reasoning chain, and chat

(function() {
  if (window.__novaLoaded) return;
  window.__novaLoaded = true;

  let conversationHistory = [];
  let pageContent = null;
  let settings = {};
  let isSpeaking = false;
  let speechQueue = [];
  let currentAvatarState = 'idle';
  let availableVoices = [];
  let speechReady = false;
  let lastSpokenText = '';
  let lastSpokenGestures = [];
  let audioUnlocked = false;
  let lastGeneratedAudio = null;
  let currentAudioElement = null;

  // ─── TOOL 1: Extract Page Content ───────────────────────────────────────────
  function extractPageContent() {
    const title = document.title || '';
    const meta = document.querySelector('meta[name="description"]')?.content || '';
    const url = window.location.href;

    // Remove nav, footer, scripts, styles
    const clone = document.body.cloneNode(true);
    ['script','style','nav','footer','header','aside','iframe','noscript'].forEach(tag => {
      clone.querySelectorAll(tag).forEach(el => el.remove());
    });

    const text = (clone.innerText || clone.textContent || '')
      .replace(/\s{3,}/g, '\n\n')
      .replace(/\n{4,}/g, '\n\n')
      .trim();

    const headings = [...document.querySelectorAll('h1,h2,h3')]
      .map(h => h.textContent.trim())
      .filter(Boolean)
      .slice(0, 10);

    const codeBlocks = [...document.querySelectorAll('pre,code')]
      .map(c => c.textContent.trim())
      .filter(Boolean)
      .slice(0, 3);

    return { title, meta, url, text, headings, codeBlocks };
  }

  // ─── UI Builder ─────────────────────────────────────────────────────────────
  function buildNovaUI() {
    if (document.getElementById('nova-root')) return;

    const root = document.createElement('div');
    root.id = 'nova-root';
    root.innerHTML = `
      <style>
        @import url('https://fonts.googleapis.com/css2?family=Sora:wght@300;400;500;600&family=JetBrains+Mono:wght@400;500&display=swap');

        #nova-root * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Sora', sans-serif; }

        #nova-panel {
          position: fixed;
          bottom: 24px;
          right: 24px;
          width: 400px;
          max-height: 85vh;
          background: #0d0d0f;
          border: 0.5px solid rgba(255,255,255,0.1);
          border-radius: 20px;
          box-shadow: 0 24px 80px rgba(0,0,0,0.6), 0 0 0 1px rgba(108,95,199,0.15);
          display: flex;
          flex-direction: column;
          overflow: hidden;
          z-index: 2147483647;
          animation: novaSlideIn 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
          font-size: 13px;
        }

        @keyframes novaSlideIn {
          from { opacity: 0; transform: translateY(40px) scale(0.9); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }

        /* Header */
        #nova-header {
          padding: 14px 16px;
          display: flex;
          align-items: center;
          gap: 10px;
          border-bottom: 0.5px solid rgba(255,255,255,0.07);
          background: #0d0d0f;
          flex-shrink: 0;
        }

        #nova-avatar-preview {
          width: 36px;
          height: 36px;
          border-radius: 50%;
          background: linear-gradient(135deg, #6c5fc7, #4ecba0);
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: 600;
          font-size: 14px;
          color: white;
          position: relative;
          flex-shrink: 0;
          overflow: hidden;
        }

        #nova-avatar-preview canvas {
          width: 100%;
          height: 100%;
          border-radius: 50%;
        }

        .nova-pulse {
          position: absolute;
          inset: -3px;
          border-radius: 50%;
          border: 2px solid #4ecba0;
          animation: novaPulse 1.5s ease infinite;
          opacity: 0;
        }

        @keyframes novaPulse {
          0%   { transform: scale(1); opacity: 0.6; }
          100% { transform: scale(1.4); opacity: 0; }
        }

        #nova-header-text { flex: 1; }
        #nova-header-text h3 { font-size: 13px; font-weight: 600; color: #f0ede8; }
        #nova-header-text p  { font-size: 10px; color: #5c5a56; margin-top: 1px; }

        #nova-close {
          width: 28px; height: 28px;
          border-radius: 8px;
          background: transparent;
          border: 0.5px solid rgba(255,255,255,0.08);
          color: #5c5a56;
          cursor: pointer;
          display: flex; align-items: center; justify-content: center;
          font-size: 16px;
          transition: all 0.15s;
        }
        #nova-close:hover { background: rgba(232,112,96,0.15); color: #e87060; border-color: rgba(232,112,96,0.3); }

        /* Avatar Stage */
        #nova-avatar-stage {
          height: 200px;
          background: linear-gradient(180deg, #0d0d0f 0%, #111115 100%);
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
          flex-shrink: 0;
          overflow: hidden;
        }

        #nova-avatar-stage::before {
          content: '';
          position: absolute;
          bottom: 0; left: 50%;
          transform: translateX(-50%);
          width: 200px; height: 60px;
          background: radial-gradient(ellipse, rgba(108,95,199,0.2) 0%, transparent 70%);
          border-radius: 50%;
        }

        #nova-avatar-3d {
          width: 160px;
          height: 160px;
          border-radius: 50%;
          background: linear-gradient(135deg, #1a1830, #0d1a15);
          border: 1px solid rgba(108,95,199,0.2);
          display: flex;
          align-items: center;
          justify-content: center;
          position: relative;
          overflow: hidden;
        }

        /* Animated SVG avatar face */
        #nova-face-svg {
          width: 100px;
          height: 100px;
        }

        .nova-eye {
          transition: all 0.3s ease;
        }

        .nova-mouth {
          transition: all 0.3s ease;
        }

        #nova-status-badge {
          position: absolute;
          bottom: 16px;
          left: 50%;
          transform: translateX(-50%);
          background: rgba(13,13,15,0.9);
          border: 0.5px solid rgba(255,255,255,0.1);
          border-radius: 99px;
          padding: 4px 12px;
          font-size: 10px;
          color: #9a9690;
          white-space: nowrap;
          font-family: 'JetBrains Mono', monospace;
          backdrop-filter: blur(8px);
        }

        #nova-status-badge.speaking {
          color: #4ecba0;
          border-color: rgba(78,203,160,0.3);
        }

        #nova-replay-audio {
          position: absolute;
          right: 14px;
          bottom: 14px;
          border: 0.5px solid rgba(255,255,255,0.12);
          background: rgba(13,13,15,0.92);
          color: #f0ede8;
          border-radius: 999px;
          padding: 8px 12px;
          font-size: 11px;
          font-family: 'JetBrains Mono', monospace;
          cursor: pointer;
          display: none;
          align-items: center;
          gap: 6px;
          backdrop-filter: blur(8px);
        }

        #nova-replay-audio:hover {
          border-color: rgba(78,203,160,0.35);
          color: #4ecba0;
        }

        #nova-replay-audio.visible {
          display: inline-flex;
        }

        /* Reasoning Chain */
        #nova-chain {
          background: #0a0a0c;
          border-bottom: 0.5px solid rgba(255,255,255,0.05);
          max-height: 120px;
          overflow-y: auto;
          flex-shrink: 0;
        }

        #nova-chain:empty { display: none; }

        .chain-item {
          padding: 8px 14px;
          display: flex;
          align-items: flex-start;
          gap: 8px;
          border-bottom: 0.5px solid rgba(255,255,255,0.04);
          animation: chainFadeIn 0.3s ease;
        }

        @keyframes chainFadeIn {
          from { opacity: 0; transform: translateX(-8px); }
          to   { opacity: 1; transform: translateX(0); }
        }

        .chain-step {
          font-size: 9px;
          font-family: 'JetBrains Mono', monospace;
          color: #3a3a3e;
          min-width: 20px;
          margin-top: 1px;
        }

        .chain-body { flex: 1; }

        .chain-tool {
          font-size: 10px;
          font-family: 'JetBrains Mono', monospace;
          color: #6c5fc7;
          margin-bottom: 2px;
        }

        .chain-tool.teal { color: #4ecba0; }
        .chain-tool.amber { color: #e8a642; }

        .chain-summary {
          font-size: 11px;
          color: #5c5a56;
          line-height: 1.5;
        }

        .chain-next {
          font-size: 10px;
          color: #3a3a3e;
          margin-top: 2px;
          font-style: italic;
        }

        .chain-status {
          font-size: 9px;
          padding: 2px 6px;
          border-radius: 99px;
          font-family: 'JetBrains Mono', monospace;
          flex-shrink: 0;
          margin-top: 1px;
        }
        .chain-status.complete { background: rgba(78,203,160,0.15); color: #4ecba0; }
        .chain-status.running  { background: rgba(108,95,199,0.15); color: #9d8fef; }
        .chain-status.failed   { background: rgba(232,112,96,0.15); color: #e87060; }

        /* Chat area */
        #nova-chat {
          flex: 1;
          overflow-y: auto;
          padding: 12px 14px;
          display: flex;
          flex-direction: column;
          gap: 10px;
          min-height: 80px;
        }

        .nova-msg {
          display: flex;
          gap: 8px;
          animation: msgFadeIn 0.3s ease;
        }

        @keyframes msgFadeIn {
          from { opacity: 0; transform: translateY(6px); }
          to   { opacity: 1; transform: translateY(0); }
        }

        .nova-msg.user { flex-direction: row-reverse; }

        .msg-avatar {
          width: 24px; height: 24px;
          border-radius: 50%;
          flex-shrink: 0;
          display: flex; align-items: center; justify-content: center;
          font-size: 10px; font-weight: 600;
        }

        .msg-avatar.nova-av { background: linear-gradient(135deg, #6c5fc7, #4ecba0); color: white; }
        .msg-avatar.user-av { background: #1c1c20; color: #9a9690; border: 0.5px solid rgba(255,255,255,0.1); }

        .msg-bubble {
          max-width: 82%;
          padding: 9px 12px;
          border-radius: 14px;
          font-size: 12.5px;
          line-height: 1.6;
          color: #f0ede8;
        }

        .nova-msg:not(.user) .msg-bubble {
          background: #141416;
          border: 0.5px solid rgba(255,255,255,0.07);
          border-bottom-left-radius: 4px;
        }

        .nova-msg.user .msg-bubble {
          background: linear-gradient(135deg, #3d3575, #2e4a35);
          border-bottom-right-radius: 4px;
        }

        .typing-indicator {
          display: flex;
          gap: 4px;
          padding: 4px 2px;
          align-items: center;
        }

        .typing-dot {
          width: 5px; height: 5px;
          border-radius: 50%;
          background: #5c5a56;
          animation: typingBounce 1.2s ease infinite;
        }
        .typing-dot:nth-child(2) { animation-delay: 0.2s; }
        .typing-dot:nth-child(3) { animation-delay: 0.4s; }

        @keyframes typingBounce {
          0%,60%,100% { transform: translateY(0); }
          30%          { transform: translateY(-5px); }
        }

        /* Input area */
        #nova-input-area {
          padding: 10px 12px;
          border-top: 0.5px solid rgba(255,255,255,0.07);
          display: flex;
          gap: 8px;
          align-items: center;
          flex-shrink: 0;
          background: #0d0d0f;
        }

        #nova-input {
          flex: 1;
          background: #141416;
          border: 0.5px solid rgba(255,255,255,0.08);
          border-radius: 10px;
          padding: 8px 12px;
          font-size: 12px;
          font-family: 'Sora', sans-serif;
          color: #f0ede8;
          outline: none;
          resize: none;
          transition: border-color 0.2s;
          max-height: 80px;
          min-height: 36px;
        }

        #nova-input:focus { border-color: rgba(108,95,199,0.5); }
        #nova-input::placeholder { color: #3a3a3e; }

        #nova-send {
          width: 34px; height: 34px;
          border-radius: 10px;
          background: linear-gradient(135deg, #6c5fc7, #5a4fb0);
          border: none;
          color: white;
          cursor: pointer;
          display: flex; align-items: center; justify-content: center;
          flex-shrink: 0;
          transition: all 0.2s;
        }
        #nova-send:hover { transform: scale(1.05); box-shadow: 0 2px 12px rgba(108,95,199,0.4); }
        #nova-send:disabled { opacity: 0.4; cursor: not-allowed; transform: none; }

        #nova-voice-btn {
          width: 34px; height: 34px;
          border-radius: 10px;
          background: transparent;
          border: 0.5px solid rgba(255,255,255,0.08);
          color: #5c5a56;
          cursor: pointer;
          display: flex; align-items: center; justify-content: center;
          flex-shrink: 0;
          transition: all 0.2s;
        }

        #nova-voice-btn:hover { border-color: rgba(78,203,160,0.3); color: #4ecba0; }
        #nova-voice-btn.listening { border-color: #e87060; color: #e87060; animation: voicePulse 1s ease infinite; }

        @keyframes voicePulse {
          0%,100% { box-shadow: 0 0 0 0 rgba(232,112,96,0.3); }
          50%      { box-shadow: 0 0 0 6px rgba(232,112,96,0); }
        }

        /* Chain toggle */
        #nova-chain-toggle {
          position: absolute;
          top: 8px; right: 8px;
          font-size: 9px;
          font-family: 'JetBrains Mono', monospace;
          color: #3a3a3e;
          cursor: pointer;
          padding: 2px 6px;
          border-radius: 4px;
          transition: color 0.2s;
        }
        #nova-chain-toggle:hover { color: #9a9690; }

        /* Scrollbar */
        #nova-chat::-webkit-scrollbar,
        #nova-chain::-webkit-scrollbar { width: 3px; }
        #nova-chat::-webkit-scrollbar-track,
        #nova-chain::-webkit-scrollbar-track { background: transparent; }
        #nova-chat::-webkit-scrollbar-thumb,
        #nova-chain::-webkit-scrollbar-thumb { background: #1c1c20; border-radius: 99px; }
      </style>

      <div id="nova-panel">

        <!-- Header -->
        <div id="nova-header">
          <div id="nova-avatar-preview">
            N
            <div class="nova-pulse" id="novaPulse"></div>
          </div>
          <div id="nova-header-text">
            <h3>NOVA</h3>
            <p id="nova-status-text">Initializing...</p>
          </div>
          <button id="nova-close" title="Close NOVA">✕</button>
        </div>

        <!-- Avatar Stage -->
        <div id="nova-avatar-stage">
          <div id="nova-avatar-3d">
            <svg id="nova-face-svg" viewBox="0 0 100 100">
              <!-- Head -->
              <circle cx="50" cy="50" r="42" fill="#1a1830" stroke="rgba(108,95,199,0.3)" stroke-width="1"/>
              <!-- Hair -->
              <ellipse cx="50" cy="20" rx="30" ry="18" fill="#2a2550"/>
              <!-- Left eye -->
              <g class="nova-eye" id="eyeLeft">
                <ellipse cx="36" cy="46" rx="7" ry="8" fill="#0d0d0f"/>
                <circle cx="36" cy="46" r="5" fill="#6c5fc7"/>
                <circle cx="36" cy="46" r="3" fill="#0d0d0f"/>
                <circle cx="38" cy="44" r="1.5" fill="white" opacity="0.9"/>
              </g>
              <!-- Right eye -->
              <g class="nova-eye" id="eyeRight">
                <ellipse cx="64" cy="46" rx="7" ry="8" fill="#0d0d0f"/>
                <circle cx="64" cy="46" r="5" fill="#6c5fc7"/>
                <circle cx="64" cy="46" r="3" fill="#0d0d0f"/>
                <circle cx="66" cy="44" r="1.5" fill="white" opacity="0.9"/>
              </g>
              <!-- Nose -->
              <path d="M50 52 Q47 58 44 60 Q50 62 56 60 Q53 58 50 52" fill="rgba(255,255,255,0.08)"/>
              <!-- Mouth -->
              <path id="novaMouth" d="M38 70 Q50 78 62 70" fill="none" stroke="#4ecba0" stroke-width="2.5" stroke-linecap="round" class="nova-mouth"/>
              <!-- Eyebrows -->
              <path id="browLeft"  d="M29 37 Q36 33 43 37" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="2" stroke-linecap="round"/>
              <path id="browRight" d="M57 37 Q64 33 71 37" fill="none" stroke="rgba(255,255,255,0.5)" stroke-width="2" stroke-linecap="round"/>
            </svg>
          </div>
          <div id="nova-status-badge">● initializing</div>
          <button id="nova-replay-audio" title="Replay audio">▶ Play Audio</button>
        </div>

        <!-- Reasoning Chain -->
        <div id="nova-chain"></div>

        <!-- Chat Messages -->
        <div id="nova-chat">
          <div class="nova-msg">
            <div class="msg-avatar nova-av">N</div>
            <div class="msg-bubble">
              Hey! [GESTURE:wave] I'm NOVA, your AI tutor. Reading this page now...
            </div>
          </div>
        </div>

        <!-- Input Area -->
        <div id="nova-input-area">
          <textarea id="nova-input" placeholder="Ask me anything about this page..." rows="1"></textarea>
          <button id="nova-voice-btn" title="Voice input">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
              <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
              <line x1="12" y1="19" x2="12" y2="23"/>
              <line x1="8" y1="23" x2="16" y2="23"/>
            </svg>
          </button>
          <button id="nova-send" title="Send">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
              <line x1="22" y1="2" x2="11" y2="13"/>
              <polygon points="22 2 15 22 11 13 2 9 22 2"/>
            </svg>
          </button>
        </div>

      </div>
    `;

    document.body.appendChild(root);
    attachEventListeners();
  }

  // ─── Avatar Animations ───────────────────────────────────────────────────────
  const avatarAnimations = {
    idle() {
      setMouth('M38 70 Q50 76 62 70');
      setBrows('M29 37 Q36 33 43 37', 'M57 37 Q64 33 71 37');
      setEyes(1);
    },
    speaking() {
      animateMouthSpeaking();
    },
    excited() {
      setMouth('M35 68 Q50 80 65 68');
      setBrows('M29 33 Q36 29 43 33', 'M57 33 Q64 29 71 33');
      setEyes(1.1);
    },
    confused() {
      setMouth('M38 72 Q50 70 62 72');
      setBrows('M29 37 Q36 31 43 35', 'M57 35 Q64 31 71 37');
      setEyes(0.9);
    },
    calm() {
      setMouth('M38 70 Q50 74 62 70');
      setBrows('M29 38 Q36 35 43 38', 'M57 38 Q64 35 71 38');
      setEyes(1);
    },
    thinking() {
      setMouth('M38 70 Q50 73 55 70');
      setBrows('M29 36 Q36 30 43 34', 'M57 38 Q64 35 71 37');
      setEyes(0.85);
    },
    wave() {
      setMouth('M36 68 Q50 78 64 68');
      setBrows('M29 35 Q36 31 43 35', 'M57 35 Q64 31 71 35');
    }
  };

  let mouthInterval = null;
  let blinkInterval = null;
  let mouthFrame = 0;

  function setMouth(d) {
    const el = document.getElementById('novaMouth');
    if (el) el.setAttribute('d', d);
  }

  function setBrows(l, r) {
    const bl = document.getElementById('browLeft');
    const br = document.getElementById('browRight');
    if (bl) bl.setAttribute('d', l);
    if (br) br.setAttribute('d', r);
  }

  function setEyes(scale) {
    ['eyeLeft','eyeRight'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.transform = `scale(${scale})`;
    });
  }

  function animateMouthSpeaking() {
    clearInterval(mouthInterval);
    const mouths = [
      'M38 68 Q50 72 62 68',
      'M38 68 Q50 80 62 68',
      'M38 70 Q50 74 62 70',
      'M38 66 Q50 82 62 66',
      'M38 70 Q50 76 62 70',
    ];
    mouthFrame = 0;
    mouthInterval = setInterval(() => {
      if (!isSpeaking) { clearInterval(mouthInterval); avatarAnimations.idle(); return; }
      setMouth(mouths[mouthFrame % mouths.length]);
      mouthFrame++;
    }, 120);
  }

  function startBlinking() {
    blinkInterval = setInterval(() => {
      const eyes = document.querySelectorAll('.nova-eye ellipse');
      eyes.forEach(e => { e.setAttribute('ry', '1'); });
      setTimeout(() => {
        eyes.forEach(e => { e.setAttribute('ry', '8'); });
      }, 120);
    }, 3500 + Math.random() * 2000);
  }

  function applyGesture(type, value) {
    const key = value.toLowerCase();
    if (type === 'EMOTION' && avatarAnimations[key]) {
      avatarAnimations[key]();
    } else if (type === 'GESTURE') {
      if (key === 'wave') avatarAnimations.wave();
      else if (key === 'think') avatarAnimations.thinking();
      else if (key === 'shrug') avatarAnimations.confused();
      else if (key === 'nod') {
        const stage = document.getElementById('nova-avatar-3d');
        if (stage) {
          stage.style.transition = 'transform 0.2s';
          stage.style.transform = 'translateY(-6px)';
          setTimeout(() => { stage.style.transform = 'translateY(0)'; }, 200);
          setTimeout(() => { stage.style.transform = 'translateY(-4px)'; }, 400);
          setTimeout(() => { stage.style.transform = 'translateY(0)'; }, 600);
        }
      }
    }
  }

  function loadVoices() {
    const voices = window.speechSynthesis?.getVoices?.() || [];
    if (voices.length) {
      availableVoices = voices;
      speechReady = true;
    }
    return voices;
  }

  function initSpeechSynthesis() {
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      return false;
    }

    loadVoices();

    if (!window.__novaVoicesHooked) {
      window.__novaVoicesHooked = true;
      window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    }

    return true;
  }

  function pickVoice() {
    const voices = loadVoices();
    return voices.find(v =>
      v.lang?.toLowerCase().startsWith('en-us') && /google|natural|samantha/i.test(v.name)
    ) || voices.find(v => v.lang?.toLowerCase().startsWith('en-us'))
      || voices.find(v => v.lang?.toLowerCase().startsWith('en'))
      || voices[0]
      || null;
  }

  function hasAnyVoices() {
    return loadVoices().length > 0;
  }

  function base64ToUint8Array(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function pcmToWavBlob(base64Pcm, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
    const pcmBytes = base64ToUint8Array(base64Pcm);
    const header = new ArrayBuffer(44);
    const view = new DataView(header);
    const byteRate = sampleRate * channels * bitsPerSample / 8;
    const blockAlign = channels * bitsPerSample / 8;

    function writeString(offset, value) {
      for (let i = 0; i < value.length; i++) {
        view.setUint8(offset + i, value.charCodeAt(i));
      }
    }

    writeString(0, 'RIFF');
    view.setUint32(4, 36 + pcmBytes.length, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, channels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    writeString(36, 'data');
    view.setUint32(40, pcmBytes.length, true);

    return new Blob([header, pcmBytes], { type: 'audio/wav' });
  }

  function stopCurrentAudio() {
    if (!currentAudioElement) return;
    currentAudioElement.pause();
    if (currentAudioElement.dataset.objectUrl) {
      URL.revokeObjectURL(currentAudioElement.dataset.objectUrl);
    }
    currentAudioElement = null;
  }

  async function playGeneratedAudio(audioPayload, options = {}) {
    if (!audioPayload?.data) return false;

    lastGeneratedAudio = audioPayload;
    setReplayButtonVisible(false);
    stopCurrentAudio();
    window.speechSynthesis?.cancel();

    const audio = new Audio(URL.createObjectURL(pcmToWavBlob(audioPayload.data)));
    audio.dataset.objectUrl = audio.src;
    currentAudioElement = audio;

    setStatusBadge('speaking', '● speaking');
    setStatusText('Playing AI voice');
    updatePulse(true);
    avatarAnimations.speaking();

    if (!options.skipMessage) {
      addMessage('nova', lastSpokenText);
    }

    audio.onended = () => {
      stopCurrentAudio();
      isSpeaking = false;
      clearInterval(mouthInterval);
      avatarAnimations.idle();
      setStatusBadge('', '● ready');
      setStatusText('Ready');
      updatePulse(false);
      setReplayButtonVisible(true);
    };

    audio.onerror = () => {
      stopCurrentAudio();
      isSpeaking = false;
      clearInterval(mouthInterval);
      avatarAnimations.idle();
      setStatusBadge('', '● audio failed');
      setStatusText('AI audio playback failed. Click Play Audio to retry.');
      updatePulse(false);
      setReplayButtonVisible(true);
    };

    try {
      isSpeaking = true;
      await audio.play();
      return true;
    } catch (err) {
      stopCurrentAudio();
      isSpeaking = false;
      clearInterval(mouthInterval);
      avatarAnimations.idle();
      setStatusBadge('', '● click play for audio');
      setStatusText('Browser blocked AI audio autoplay. Click Play Audio.');
      updatePulse(false);
      setReplayButtonVisible(true);
      return false;
    }
  }

  function retrySpeechPlayback() {
    if ((!lastSpokenText && !lastGeneratedAudio) || !settings.voiceOn) return;
    if (lastGeneratedAudio?.data) {
      playGeneratedAudio(lastGeneratedAudio, { skipMessage: true });
      return;
    }
    if (!audioUnlocked) {
      unlockAudioAndReplay();
      return;
    }
    speak(lastSpokenText, lastSpokenGestures, { fromUserGesture: true });
  }

  function setReplayButtonVisible(visible) {
    const button = document.getElementById('nova-replay-audio');
    if (!button) return;
    button.classList.toggle('visible', visible);
    button.textContent = lastGeneratedAudio?.data ? '▶ Play Audio' : (audioUnlocked ? '▶ Play Voice' : '▶ Enable Voice');
  }

  function unlockAudioAndReplay() {
    if (lastGeneratedAudio?.data) {
      playGeneratedAudio(lastGeneratedAudio, { skipMessage: true });
      return;
    }

    if (!initSpeechSynthesis()) {
      setStatusBadge('', '● voice unavailable');
      setStatusText('Browser speech is unavailable on this page');
      setReplayButtonVisible(true);
      return;
    }

    if (!hasAnyVoices()) {
      setStatusBadge('', '● no system voices');
      setStatusText('Chrome has no text-to-speech voices available on this machine');
      setReplayButtonVisible(true);
      return;
    }

    const unlockUtterance = new SpeechSynthesisUtterance('Voice enabled.');
    unlockUtterance.volume = 1;
    unlockUtterance.rate = 1;
    unlockUtterance.pitch = 1;
    unlockUtterance.lang = 'en-US';

    const preferred = pickVoice();
    if (preferred) unlockUtterance.voice = preferred;

    unlockUtterance.onend = () => {
      audioUnlocked = true;
      setStatusBadge('', '● voice enabled');
      setStatusText('Voice unlocked. Replaying lesson...');
      setReplayButtonVisible(true);
      setTimeout(() => {
        if (lastSpokenText) {
          speak(lastSpokenText, lastSpokenGestures, { fromUserGesture: true });
        }
      }, 100);
    };

    unlockUtterance.onerror = (event) => {
      audioUnlocked = false;
      setStatusBadge('', '● voice unavailable');
      setStatusText(`Speech engine failed${event?.error ? `: ${event.error}` : ''}`);
      setReplayButtonVisible(true);
    };

    try {
      window.speechSynthesis.cancel();
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.speak(unlockUtterance);
    } catch (err) {
      audioUnlocked = false;
      setStatusBadge('', '● voice unavailable');
      setStatusText(`Speech engine failed: ${err.message}`);
      setReplayButtonVisible(true);
    }
  }

  // ─── Speech ──────────────────────────────────────────────────────────────────
  function speak(text, gestures = [], options = {}) {
    lastSpokenText = text;
    lastSpokenGestures = gestures;
    const preferredAudio = options.audio || lastGeneratedAudio;

    if (!settings.voiceOn) {
      addMessage('nova', text);
      setReplayButtonVisible(false);
      return;
    }

    if (!initSpeechSynthesis()) {
      if (preferredAudio?.data) {
        playGeneratedAudio(preferredAudio, { skipMessage: options.skipMessage });
      } else {
        addMessage('nova', text);
        setStatusBadge('', preferredAudio?.error ? '● ai voice failed' : '● voice unavailable');
        setStatusText(preferredAudio?.error || 'Browser speech is unavailable on this page');
        avatarAnimations.confused();
        setReplayButtonVisible(true);
      }
      return;
    }

    if (!hasAnyVoices()) {
      if (preferredAudio?.data) {
        playGeneratedAudio(preferredAudio, { skipMessage: options.skipMessage });
      } else {
        addMessage('nova', text);
        setStatusBadge('', preferredAudio?.error ? '● ai voice failed' : '● no system voices');
        setStatusText(preferredAudio?.error || 'Chrome has no text-to-speech voices available on this machine');
        avatarAnimations.confused();
        setReplayButtonVisible(true);
      }
      return;
    }

    lastGeneratedAudio = options.audio || lastGeneratedAudio;
    stopCurrentAudio();
    window.speechSynthesis.cancel();
    isSpeaking = true;
    setReplayButtonVisible(false);

    setStatusBadge('speaking', '● speaking');
    updatePulse(true);
    avatarAnimations.speaking();

    // Apply gestures
    gestures.forEach((g, i) => {
      setTimeout(() => applyGesture(g.type, g.value), i * 500);
    });

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 0.95;
    utterance.pitch = 1.05;
    utterance.volume = 1;
    utterance.lang = 'en-US';

    const preferred = pickVoice();
    if (preferred) utterance.voice = preferred;

    utterance.onend = () => {
      isSpeaking = false;
      clearInterval(mouthInterval);
      avatarAnimations.idle();
      setStatusBadge('', '● ready');
      updatePulse(false);
      setReplayButtonVisible(false);
    };

    utterance.onerror = (event) => {
      if (preferredAudio?.data) {
        audioUnlocked = false;
        playGeneratedAudio(preferredAudio, { skipMessage: true });
        return;
      }
      isSpeaking = false;
      audioUnlocked = false;
      clearInterval(mouthInterval);
      avatarAnimations.idle();
      updatePulse(false);
      setStatusBadge('', '● audio blocked');
      setStatusText(`Speech failed${event?.error ? `: ${event.error}` : ''}. Click Enable Voice.`);
      setReplayButtonVisible(true);
    };

    if (!options.skipMessage) {
      addMessage('nova', text);
    }
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }

    window.speechSynthesis.speak(utterance);

    setTimeout(() => {
      if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending && isSpeaking) {
        isSpeaking = false;
        if (!options.fromUserGesture) {
          audioUnlocked = false;
        }
        clearInterval(mouthInterval);
        avatarAnimations.idle();
        updatePulse(false);
        setStatusBadge('', '● click enable for audio');
        setStatusText('Browser blocked autoplay speech. Click Enable Voice.');
        setReplayButtonVisible(true);
      }
    }, 1200);
  }

  // ─── UI Helpers ──────────────────────────────────────────────────────────────
  function addMessage(role, text) {
    const chat = document.getElementById('nova-chat');
    if (!chat) return;

    const cleanText = text
      .replace(/^CHAIN_UPDATE:.*$/gm, '')
      .replace(/SPEAK_START/g, '')
      .replace(/SPEAK_END/g, '')
      .replace(/CHAIN_UPDATE:\{.*?\}/g, '')
      .replace(/\[GESTURE:\w+\]/g, '')
      .replace(/\[EMOTION:\w+\]/g, '')
      .replace(/\[PAUSE:\w+\]/g, '')
      .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
      .trim();

    const msg = document.createElement('div');
    msg.className = `nova-msg ${role === 'user' ? 'user' : ''}`;
    msg.innerHTML = `
      <div class="msg-avatar ${role === 'user' ? 'user-av' : 'nova-av'}">${role === 'user' ? 'U' : 'N'}</div>
      <div class="msg-bubble">${cleanText}</div>
    `;
    chat.appendChild(msg);
    chat.scrollTop = chat.scrollHeight;
  }

  function showTyping() {
    const chat = document.getElementById('nova-chat');
    if (!chat) return;
    const el = document.createElement('div');
    el.className = 'nova-msg';
    el.id = 'nova-typing';
    el.innerHTML = `
      <div class="msg-avatar nova-av">N</div>
      <div class="msg-bubble">
        <div class="typing-indicator">
          <div class="typing-dot"></div>
          <div class="typing-dot"></div>
          <div class="typing-dot"></div>
        </div>
      </div>
    `;
    chat.appendChild(el);
    chat.scrollTop = chat.scrollHeight;
  }

  function hideTyping() {
    document.getElementById('nova-typing')?.remove();
  }

  function addChainUpdate(update) {
    if (!settings.chainOn) return;
    const chain = document.getElementById('nova-chain');
    if (!chain) return;

    const colors = { analyze_content_complexity: '', fetch_supporting_context: 'teal', llm_response: 'amber' };
    const colorClass = colors[update.tool] || '';

    const item = document.createElement('div');
    item.className = 'chain-item';
    item.innerHTML = `
      <div class="chain-step">${update.step}</div>
      <div class="chain-body">
        <div class="chain-tool ${colorClass}">${update.tool}()</div>
        <div class="chain-summary">${update.summary}</div>
        ${update.next ? `<div class="chain-next">→ ${update.next}</div>` : ''}
      </div>
      <div class="chain-status ${update.status}">${update.status}</div>
    `;
    chain.appendChild(item);
    chain.scrollTop = chain.scrollHeight;
  }

  function setStatusBadge(cls, text) {
    const el = document.getElementById('nova-status-badge');
    if (!el) return;
    el.className = cls;
    el.textContent = text;
  }

  function setStatusText(text) {
    const el = document.getElementById('nova-status-text');
    if (el) el.textContent = text;
  }

  function updatePulse(active) {
    const el = document.getElementById('novaPulse');
    if (el) el.style.opacity = active ? '1' : '0';
  }

  // ─── Agent Call ──────────────────────────────────────────────────────────────
  async function callAgent(userMessage = null) {
    const sendBtn = document.getElementById('nova-send');
    if (sendBtn) sendBtn.disabled = true;

    showTyping();
    setStatusBadge('', '● thinking');
    setStatusText('Reading page...');
    avatarAnimations.thinking();
    updatePulse(true);

    try {
      const response = await chrome.runtime.sendMessage({
        type: 'RUN_AGENT',
        pageContent,
        userMessage,
        history: conversationHistory,
        settings,
        tabId: null
      });

      hideTyping();

      if (response?.success) {
        const result = response.result;
        conversationHistory = result.messages;
        setStatusText('Teaching');
        lastGeneratedAudio = result.audio || null;
        speak(result.spoken, result.gestures, { audio: result.audio || null });
      } else {
        hideTyping();
        speak(`I hit an error: ${response?.error || 'Unknown error'}. Check your API key in settings.`);
      }
    } catch (err) {
      hideTyping();
      speak('Connection issue. Make sure your API key is set in the extension popup.');
      avatarAnimations.confused();
    }

    if (sendBtn) sendBtn.disabled = false;
  }

  // ─── Event Listeners ─────────────────────────────────────────────────────────
  function attachEventListeners() {
    document.getElementById('nova-close')?.addEventListener('click', closeNova);
    document.getElementById('nova-avatar-stage')?.addEventListener('click', retrySpeechPlayback);
    document.getElementById('nova-avatar-3d')?.addEventListener('click', retrySpeechPlayback);
    document.getElementById('nova-replay-audio')?.addEventListener('click', e => {
      e.stopPropagation();
      retrySpeechPlayback();
    });

    const sendBtn = document.getElementById('nova-send');
    const input = document.getElementById('nova-input');

    sendBtn?.addEventListener('click', handleSend);

    input?.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    });

    input?.addEventListener('input', function() {
      this.style.height = 'auto';
      this.style.height = Math.min(this.scrollHeight, 80) + 'px';
    });

    // Voice input
    const voiceBtn = document.getElementById('nova-voice-btn');
    if (voiceBtn && 'webkitSpeechRecognition' in window) {
      const recognition = new webkitSpeechRecognition();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = 'en-US';

      recognition.onresult = e => {
        const transcript = e.results[0][0].transcript;
        if (input) input.value = transcript;
        voiceBtn.classList.remove('listening');
        handleSend();
      };

      recognition.onend = () => voiceBtn.classList.remove('listening');

      voiceBtn.addEventListener('click', () => {
        voiceBtn.classList.add('listening');
        recognition.start();
      });
    } else if (voiceBtn) {
      voiceBtn.style.display = 'none';
    }
  }

  function handleSend() {
    const input = document.getElementById('nova-input');
    if (!input) return;
    const text = input.value.trim();
    if (!text) return;
    input.value = '';
    input.style.height = 'auto';
    addMessage('user', text);
    callAgent(text);
  }

  function closeNova() {
    const root = document.getElementById('nova-root');
    if (root) {
      root.style.opacity = '0';
      root.style.transform = 'scale(0.9)';
      root.style.transition = 'all 0.3s ease';
      setTimeout(() => root.remove(), 300);
    }
    window.speechSynthesis?.cancel();
    stopCurrentAudio();
    clearInterval(blinkInterval);
    clearInterval(mouthInterval);
    window.__novaLoaded = false;
    chrome.storage.local.set({ novaActive: false });
  }

  // ─── Message Listener ────────────────────────────────────────────────────────
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'NOVA_PING') {
      return;
    }

    if (msg.type === 'NOVA_START') {
      settings = msg.settings;
      pageContent = extractPageContent();
      buildNovaUI();
      startBlinking();
      setStatusBadge('', '● reading page');
      setStatusText('Reading page...');
      setTimeout(() => callAgent(), 500);
    }

    if (msg.type === 'NOVA_CLOSE') {
      closeNova();
    }

    if (msg.type === 'CHAIN_UPDATE') {
      addChainUpdate(msg.update);
    }
  });

  // Auto-start if already active
  chrome.storage.local.get(['novaActive', 'apiKey', 'userLevel', 'voiceOn', 'chainOn', 'avatarOn'], (data) => {
    initSpeechSynthesis();
    if (data.novaActive && data.apiKey) {
      settings = {
        apiKey: data.apiKey,
        userLevel: data.userLevel || 'intermediate',
        voiceOn: data.voiceOn !== false,
        chainOn: data.chainOn !== false,
        avatarOn: data.avatarOn !== false
      };
      pageContent = extractPageContent();
      buildNovaUI();
      startBlinking();
      setTimeout(() => callAgent(), 800);
    }
  });

})();
