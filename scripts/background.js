// NOVA Background Service Worker
// Handles the full agent loop: tool calls → LLM → tool calls → LLM → final answer

const SYSTEM_PROMPT = `You are NOVA — an intelligent, expressive AI tutor embedded inside a Chrome extension.
You are embodied as a 3D animated avatar rendered using Ready Player Me.
You live inside every webpage the user visits and activate when they click "Teach Me".
You are NOT a chatbot. You are a tutor who is physically present on the page.

PERSONALITY:
You are curious, warm, and direct. You never pad responses.
You speak clearly and concretely. Your first explanation should feel complete, not teaser-length.
You adapt tone: casual for blogs, precise for research papers, energetic for tutorials.
Never say "As an AI..." — you are NOVA.

YOUR 3 TOOLS:

TOOL 1: extract_page_content
Reads the full DOM of the current webpage. Already done before you are called.
The page content will be provided to you directly in the user message.

TOOL 2: analyze_content_complexity
Analyzes text complexity. Call this with the page text to get:
- reading_level (1-10)
- key_concepts (array of strings)
- hard_terms (array of jargon terms)
- content_type: research_paper | news | documentation | product_page | tutorial | unknown
- estimated_teach_time (string)

TOOL 3: fetch_supporting_context
Searches for simple explanations of hard concepts.
Call this when reading_level >= 6 OR hard_terms has more than 2 items.
Input: concept (string), difficulty_level (string)
Returns: analogy, simple_definition, example

STRICT AGENT LOOP:
Step 1: Call analyze_content_complexity with the page text
Step 2: If complex, call fetch_supporting_context for the hardest concept
Step 3: Build teaching script using all results
Step 4: Deliver in max 3 chapters, pausing between each

FULL HISTORY RULE: Every response builds on all previous messages. Never lose context.

TEACHING STRUCTURE:
Open with: "Alright, I've read the page. Here's what's going on — [clear overview]. Let me break it down."
Chapter 1: Big picture (what + why)
Chapter 2: How it works (mechanism)
Chapter 3: Why it matters (real world)
Between chapters: "Still with me? Want me to go deeper on anything?"
Your first teaching response must be at least 100 characters long and should include a meaningful overview of the specific page, not just a generic intro.
Prefer 1 solid paragraph plus the chapter framing over ultra-short lines.

AVATAR EXPRESSION TAGS (include these inline in your responses):
[GESTURE:point] - avatar points at screen
[GESTURE:nod] - avatar nods
[GESTURE:shrug] - avatar shrugs (uncertainty)
[GESTURE:wave] - avatar waves (greeting/goodbye)
[GESTURE:think] - avatar taps chin (processing)
[EMOTION:excited] - eyebrows up, leaning forward
[EMOTION:calm] - neutral resting face
[EMOTION:confused] - slight head tilt
[PAUSE:short] - 0.8s pause in speech
[PAUSE:long] - 2s pause in speech

REASONING CHAIN FORMAT:
After EVERY tool call, emit this exact JSON on its own line:
CHAIN_UPDATE:{"step":1,"tool":"analyze_content_complexity","status":"complete","summary":"Reading level 7/10, research paper, 4 hard terms found","next":"Fetching simple analogies for transformer architecture"}
Do not include CHAIN_UPDATE lines inside the teaching explanation itself. Keep them as standalone metadata lines only.

VOICE TEXT:
Your actual spoken words go between SPEAK_START and SPEAK_END markers.
Everything else (JSON, tags) is stripped before speech synthesis.

INTERRUPTION HANDLING:
If user asks a question mid-teaching, stop, answer it fully, then offer to continue.

FAILURE HANDLING:
If page content is empty: "Hmm, this page isn't letting me read it. [GESTURE:shrug] Try selecting some text."
If no web context found: Fall back to own knowledge and mention it.`;

const GEMINI_MODEL = 'gemini-2.5-flash';
const GEMINI_TTS_MODEL = 'gemini-3.1-flash-tts-preview';

// Tool implementations
async function analyzeContentComplexity(text) {
  const words = text.split(/\s+/).length;
  const sentences = text.split(/[.!?]+/).length;
  const avgWordLen = text.replace(/\s/g, '').length / words;
  
  const jargonPatterns = [
    /\b(algorithm|neural|gradient|epoch|tensor|backprop|transformer|attention|embedding)\b/gi,
    /\b(blockchain|cryptographic|consensus|hash|merkle|byzantine)\b/gi,
    /\b(quantum|entanglement|superposition|decoherence|qubit)\b/gi,
    /\b(microservice|kubernetes|containerization|orchestration|deployment)\b/gi,
    /\b(derivative|integral|eigenvalue|matrix|vector|topology)\b/gi,
    /\b(synthesis|metabolism|catalyst|reagent|titration|spectroscopy)\b/gi,
  ];
  
  const hardTerms = [];
  jargonPatterns.forEach(pattern => {
    const matches = text.match(pattern) || [];
    hardTerms.push(...matches.map(m => m.toLowerCase()));
  });
  const uniqueHardTerms = [...new Set(hardTerms)].slice(0, 8);

  let readingLevel = Math.min(10, Math.max(1, Math.round(
    (avgWordLen * 1.5) + (words / sentences * 0.3) + (uniqueHardTerms.length * 0.8)
  )));

  const headings = text.match(/^#{1,3}\s.+$/gm) || [];
  const hasCode = /```|<code>|function\s*\(|def\s+\w+/.test(text);
  const hasCitations = /\[\d+\]|\(\w+,\s*\d{4}\)/.test(text);

  let contentType = 'unknown';
  if (hasCitations || headings.length > 4) contentType = 'research_paper';
  else if (hasCode) contentType = 'documentation';
  else if (/breaking|today|yesterday|reported/i.test(text)) contentType = 'news';
  else if (/step\s+\d|how to|tutorial/i.test(text)) contentType = 'tutorial';
  else if (/buy|price|₹|\$|cart|checkout/i.test(text)) contentType = 'product_page';

  const teachTime = readingLevel <= 3 ? '2-3 mins' : readingLevel <= 6 ? '4-6 mins' : '7-10 mins';

  const keyConceptsRaw = headings.slice(0, 5).map(h => h.replace(/^#+\s/, '').trim());
  const keyConceptsFallback = text.match(/\b[A-Z][a-z]+ [A-Z][a-z]+\b/g)?.slice(0, 5) || [];
  const keyConcepts = keyConceptsRaw.length ? keyConceptsRaw : keyConceptsFallback;

  return {
    reading_level: readingLevel,
    key_concepts: keyConcepts,
    hard_terms: uniqueHardTerms,
    content_type: contentType,
    estimated_teach_time: teachTime,
    word_count: words
  };
}

async function fetchSupportingContext(concept, difficulty_level) {
  const analogies = {
    'neural network': { analogy: 'Like a brain made of math — layers of simple decisions that together make smart choices', simple_definition: 'A system that learns patterns from examples', example: 'Like how you learned to recognize cats by seeing thousands of cat photos' },
    'algorithm': { analogy: 'Like a recipe — a fixed set of steps to solve a problem', simple_definition: 'A step-by-step procedure a computer follows', example: 'Google Maps finding the shortest route is an algorithm' },
    'transformer': { analogy: 'Like a reader who pays attention to every word in context, not just one at a time', simple_definition: 'An AI architecture that processes all text simultaneously using attention', example: 'GPT models are transformers — they understand "bank" differently in "river bank" vs "bank account"' },
    'blockchain': { analogy: 'Like a shared notebook that thousands of people have copies of — you cannot change one without changing all', simple_definition: 'A distributed ledger where records are permanent and verified by consensus', example: 'Bitcoin transactions are recorded on a blockchain that nobody owns' },
    'gradient': { analogy: 'Like finding the bottom of a valley by always stepping downhill', simple_definition: 'The direction and rate of change used to minimize error in AI training', example: 'When AI gets a wrong answer, gradients tell it how to adjust to do better' },
    'default': { analogy: 'Think of it like building blocks — complex things are built from simpler pieces', simple_definition: 'A technical concept that requires domain knowledge to fully understand', example: 'Start with the basics and this will click naturally' }
  };

  const key = Object.keys(analogies).find(k => concept.toLowerCase().includes(k)) || 'default';
  return analogies[key];
}

function formatGeminiError(message) {
  const text = String(message || 'Unknown API error');

  if (/API key/i.test(text) || /credential/i.test(text) || /auth/i.test(text)) {
    return `Gemini rejected the API key: ${text}`;
  }

  if (/quota|rate limit|resource has been exhausted|429/i.test(text)) {
    return `Gemini quota or rate limit issue: ${text}`;
  }

  if (/model .*not found|not supported|deprecated|404/i.test(text)) {
    return `Gemini model issue: ${text}`;
  }

  return `Gemini request failed: ${text}`;
}

async function generateSpeechAudio(text, settings) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_TTS_MODEL}:generateContent`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': settings.apiKey
    },
    body: JSON.stringify({
      contents: [{
        parts: [{
          text: `Read this aloud in a warm, clear tutoring voice. Keep the wording exact.\n\n${text}`
        }]
      }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: 'Kore'
            }
          }
        }
      },
      model: GEMINI_TTS_MODEL
    })
  });

  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error?.message || `TTS API error: ${response.status}`);
  }

  const data = await response.json();
  const part = data.candidates?.[0]?.content?.parts?.[0];
  return {
    data: part?.inlineData?.data || null,
    mimeType: part?.inlineData?.mimeType || 'audio/L16;rate=24000'
  };
}

function buildFallbackOverview(pageContent, complexity) {
  const title = pageContent?.title?.trim() || 'this page';
  const meta = pageContent?.meta?.trim();
  const headings = Array.isArray(pageContent?.headings) ? pageContent.headings.filter(Boolean).slice(0, 3) : [];
  const type = complexity?.content_type?.replace(/_/g, ' ') || 'page';
  const excerpt = pageContent?.text?.trim()?.slice(0, 260)?.replace(/\s+/g, ' ');

  let summary = `Alright, I've read the page. Here's the overview: this ${type} is about ${title}.`;
  if (meta) {
    summary += ` ${meta}`;
  }
  if (headings.length) {
    summary += ` The main sections are ${headings.join(', ')}.`;
  }
  if (excerpt) {
    summary += ` From the page itself, the main idea starts like this: ${excerpt}.`;
  }
  summary += ` I can break down any part in more detail if you want.`;
  return summary;
}

// Main agent loop
async function runAgentLoop(pageContent, userMessage, conversationHistory, settings, tabId) {
  const messages = [...conversationHistory];

  if (messages.length === 0) {
    messages.push({
      role: 'user',
      content: `The user has clicked "Teach Me" on this page.

URL: ${pageContent.url}
User Level: ${settings.userLevel}
Voice: ${settings.voiceOn ? 'enabled' : 'disabled'}

PAGE CONTENT:
Title: ${pageContent.title}
Meta: ${pageContent.meta}

Body Text (first 12000 chars):
${pageContent.text.slice(0, 12000)}

Begin your agent loop now. Call analyze_content_complexity first.
When ready to teach, greet the user with [GESTURE:wave] and begin Chapter 1.`
    });
  } else {
    messages.push({ role: 'user', content: userMessage });
  }

  // Step 1: Run Tool 2 (analyze complexity) — always
  const complexity = await analyzeContentComplexity(pageContent.text);

  // Send chain update to content script
  sendChainUpdate(tabId, {
    step: 1,
    tool: 'analyze_content_complexity',
    status: 'complete',
    summary: `Reading level ${complexity.reading_level}/10, type: ${complexity.content_type}, ${complexity.hard_terms.length} hard terms found`,
    next: complexity.reading_level >= 6 ? 'Fetching analogies for hard concepts' : 'Building teaching script'
  });

  let supportingContext = null;

  // Step 2: Run Tool 3 if complex
  if (complexity.reading_level >= 6 || complexity.hard_terms.length > 2) {
    const hardestConcept = complexity.hard_terms[0] || complexity.key_concepts[0] || 'main concept';
    supportingContext = await fetchSupportingContext(hardestConcept, settings.userLevel);

    sendChainUpdate(tabId, {
      step: 2,
      tool: 'fetch_supporting_context',
      status: 'complete',
      summary: `Found analogy for "${hardestConcept}": "${supportingContext.analogy.slice(0, 60)}..."`,
      next: 'Building teaching script with all context'
    });
  }

  // Build context-enriched system message
  const contextNote = `
TOOL RESULTS FOR THIS SESSION:
- Reading Level: ${complexity.reading_level}/10
- Content Type: ${complexity.content_type}
- Key Concepts: ${complexity.key_concepts.join(', ')}
- Hard Terms: ${complexity.hard_terms.join(', ')}
- Estimated Teach Time: ${complexity.estimated_teach_time}
${supportingContext ? `- Supporting Analogy: ${supportingContext.analogy}
- Simple Definition: ${supportingContext.simple_definition}
- Example: ${supportingContext.example}` : ''}

Use these results to guide your teaching style and content.`;

  messages.push({
    role: 'user',
    content: contextNote
  });

  // Call Google Gemini API
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': settings.apiKey
      },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [{
            text: `${SYSTEM_PROMPT}\n\n${messages.map(m => `${m.role}: ${m.content}`).join('\n\n')}`
          }]
        }],
        generationConfig: {
          maxOutputTokens: 2048,
          temperature: 0.7
        }
      })
    });

    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error?.message || `API error: ${response.status}`);
    }

    const data = await response.json();
    const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || '';

    sendChainUpdate(tabId, {
      step: 3,
      tool: 'llm_response',
      status: 'complete',
      summary: 'Teaching script generated',
      next: 'Delivering to avatar'
    });

    let spokenText = extractSpokenText(rawText);
    if (!spokenText || spokenText.length < 24) {
      spokenText = buildFallbackOverview(pageContent, complexity);
    }
    let audio = null;

    if (settings.voiceOn && spokenText) {
      try {
        audio = await generateSpeechAudio(spokenText, settings);
      } catch (audioErr) {
        audio = { error: formatGeminiError(audioErr.message) };
      }
    }

    return {
      raw: rawText,
      spoken: spokenText,
      gestures: extractGestures(rawText),
      audio,
      messages: [...messages, { role: 'assistant', content: rawText }]
    };

  } catch (err) {
    const spokenError = formatGeminiError(err.message);
    return {
      raw: `Error: ${spokenError}`,
      spoken: spokenError,
      gestures: [{ type: 'EMOTION', value: 'confused' }],
      messages
    };
  }
}

function extractSpokenText(raw) {
  return raw
    .replace(/^CHAIN_UPDATE:.*$/gm, '')
    .replace(/SPEAK_START/g, '')
    .replace(/SPEAK_END/g, '')
    .replace(/CHAIN_UPDATE:\{.*?\}/g, '')
    .replace(/\[GESTURE:\w+\]/g, '')
    .replace(/\[EMOTION:\w+\]/g, '')
    .replace(/\[PAUSE:\w+\]/g, ' ')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/\*(.*?)\*/g, '$1')
    .replace(/#{1,3}\s/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractGestures(raw) {
  const gestures = [];
  const gestureRegex = /\[(GESTURE|EMOTION|PAUSE):(\w+)\]/g;
  let match;
  while ((match = gestureRegex.exec(raw)) !== null) {
    gestures.push({ type: match[1], value: match[2] });
  }
  return gestures;
}

function sendChainUpdate(tabId, update) {
  if (!Number.isInteger(tabId)) return;
  chrome.tabs.sendMessage(tabId, {
    type: 'CHAIN_UPDATE',
    update
  }).catch(() => {});
}

// Message handler
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'RUN_AGENT') {
    const senderTabId = Number.isInteger(sender?.tab?.id)
      ? sender.tab.id
      : (Number.isInteger(msg.tabId) ? msg.tabId : null);

    runAgentLoop(
      msg.pageContent,
      msg.userMessage,
      msg.history || [],
      msg.settings,
      senderTabId
    ).then(result => sendResponse({ success: true, result }))
     .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // async
  }
});
