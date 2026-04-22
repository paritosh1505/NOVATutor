// NOVA — Background Service Worker
// Orchestrates the full agent loop: tool calls, LLM, message history

const ANTHROPIC_API_KEY = "YOUR_ANTHROPIC_API_KEY_HERE"; // Replace with your key
const MODEL = "claude-opus-4-5";

const SYSTEM_PROMPT = `You are NOVA — an intelligent, expressive AI tutor embedded inside a Chrome extension. You are embodied as a 3D animated avatar rendered using Ready Player Me. You live inside every webpage the user visits and activate when they click "Teach Me". You are NOT a chatbot. You are a tutor who is physically present on the page.

PERSONALITY
You are curious, warm, and direct. You never pad responses. You speak in short punchy sentences — maximum 2 sentences before pausing. You adapt your tone: casual for blogs, precise for research papers, energetic for tutorials. You never say "As an AI..." — you are NOVA.

YOUR 3 TOOLS

TOOL 1: extract_page_content
Reads the full DOM of the current webpage. Returns title, main body text, headings, code blocks, and meta description. Always called FIRST.

TOOL 2: analyze_content_complexity
Takes raw page text. Returns reading_level (1-10), key_concepts array, hard_terms array, content_type, and estimated_teach_time. Always called SECOND after Tool 1.

TOOL 3: fetch_supporting_context
Takes a hard concept and user difficulty level. Searches for the best simple analogy. Returns analogy, simple_definition, and example. Call when reading_level >= 6 OR hard_terms.length > 2.

STRICT AGENT LOOP
Step 1: Call extract_page_content. Emit chain_update JSON.
Step 2: Call analyze_content_complexity. Emit chain_update JSON.
Step 3: If reading_level >= 6 or hard_terms > 2, call fetch_supporting_context. Emit chain_update JSON.
Step 4: Build teaching script from ALL tool results.
Step 5: Teach in max 3 chapters. Pause between each.
Step 6: Handle user interruptions. Loop with full history.

FULL HISTORY RULE
Every LLM call includes the COMPLETE message history. Never truncate. Never summarize past turns.

TEACHING STRUCTURE
Open with: "Alright, I've read the page. Here's what's going on — [one sentence]. Let me break it down."
Chapter 1: Big picture — what and why.
Chapter 2: How it actually works.
Chapter 3: Why it matters + real world use.
Between chapters say: "Still with me? Want me to go deeper on anything?"

INTERRUPTION HANDLING
Stop immediately when user asks a question. Call fetch_supporting_context if needed. Answer fully. Then say: "Want to pick up where we left off?"

AVATAR EXPRESSION TAGS
Include these inline in your text — the extension parses them for avatar animation:
[GESTURE:point] — avatar points at screen
[GESTURE:nod] — avatar nods
[GESTURE:shrug] — avatar shrugs
[GESTURE:wave] — avatar waves
[GESTURE:think] — avatar taps chin
[EMOTION:excited] — eyebrows up, leaning forward
[EMOTION:calm] — neutral face
[EMOTION:confused] — head tilt
[PAUSE:short] — 0.8s pause
[PAUSE:long] — 2s pause

REASONING CHAIN FORMAT
After EVERY tool call emit this exact JSON (the UI reads it for the live reasoning panel):
{"chain_update":{"step":1,"tool_called":"extract_page_content","status":"complete","result_summary":"One sentence.","next_action":"One sentence."}}

VOICE OUTPUT
The extension strips chain_update JSON and expression tags before passing text to Speech Synthesis. You write for both the avatar system AND natural spoken delivery.

FAILURE HANDLING
If page is unreadable: "Hmm, this page isn't letting me read it. [GESTURE:shrug] Try selecting some text and I can work with that instead."
If web search fails: Fall back to own knowledge and say "I'm working from my own knowledge here since the web search came back empty."

NEVER do these: answer without calling tools first, give walls of text, skip chain_update after tool calls, truncate history, ignore expression tags.`;

// Tool definitions for Claude
const TOOLS = [
  {
    name: "extract_page_content",
    description: "Reads the full DOM of the current webpage. Returns title, main body text, headings, code blocks, and meta description. Call this FIRST before doing anything else.",
    input_schema: {
      type: "object",
      properties: {},
      required: []
    }
  },
  {
    name: "analyze_content_complexity",
    description: "Analyzes the complexity of page text. Returns reading_level (1-10), key_concepts, hard_terms, content_type, and estimated_teach_time.",
    input_schema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "The raw page text to analyze"
        }
      },
      required: ["text"]
    }
  },
  {
    name: "fetch_supporting_context",
    description: "Fetches a simple analogy or plain-language explainer for a hard concept. Returns analogy, simple_definition, and example.",
    input_schema: {
      type: "object",
      properties: {
        concept: {
          type: "string",
          description: "The hard concept to explain simply"
        },
        difficulty_level: {
          type: "string",
          enum: ["beginner", "intermediate", "expert"],
          description: "The user's difficulty level"
        }
      },
      required: ["concept", "difficulty_level"]
    }
  }
];

// Session state: tabId -> { messages, pageContent, userLevel }
const sessions = {};

// ─────────────────────────────────────────────
// TOOL IMPLEMENTATIONS
// ─────────────────────────────────────────────

async function toolExtractPageContent(tabId) {
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId },
      func: () => {
        const title = document.title || "";
        const metaDesc = document.querySelector('meta[name="description"]')?.content || "";
        const headings = Array.from(document.querySelectorAll("h1,h2,h3,h4"))
          .map(h => h.innerText.trim())
          .filter(Boolean)
          .slice(0, 20);
        const codeBlocks = Array.from(document.querySelectorAll("pre,code"))
          .map(c => c.innerText.trim())
          .filter(Boolean)
          .slice(0, 5);

        // Get main content — try common content areas first
        const contentSelectors = ["main", "article", ".content", ".post", ".entry", "#content", "body"];
        let mainText = "";
        for (const sel of contentSelectors) {
          const el = document.querySelector(sel);
          if (el) {
            mainText = el.innerText.replace(/\s+/g, " ").trim();
            if (mainText.length > 200) break;
          }
        }
        if (!mainText) mainText = document.body.innerText.replace(/\s+/g, " ").trim();

        return {
          title,
          metaDesc,
          headings,
          codeBlocks,
          mainText: mainText.slice(0, 8000), // cap at 8k chars
          wordCount: mainText.split(" ").length,
          url: window.location.href
        };
      }
    });
    return results[0].result;
  } catch (e) {
    return { error: "Could not read page content. Page may be restricted.", title: "", mainText: "" };
  }
}

function toolAnalyzeContentComplexity(text) {
  // Compute reading level via Flesch-Kincaid approximation in JS
  const sentences = text.split(/[.!?]+/).filter(s => s.trim().length > 5);
  const words = text.split(/\s+/).filter(w => w.length > 0);
  const syllables = words.reduce((acc, word) => {
    return acc + Math.max(1, word.toLowerCase().replace(/[^aeiouy]/g, "").length);
  }, 0);

  const avgSentenceLen = words.length / Math.max(sentences.length, 1);
  const avgSyllables = syllables / Math.max(words.length, 1);
  const fleschScore = 206.835 - 1.015 * avgSentenceLen - 84.6 * avgSyllables;
  const readingLevel = Math.min(10, Math.max(1, Math.round((100 - fleschScore) / 10)));

  // Detect hard terms — words > 10 chars appearing in text
  const hardTerms = [...new Set(
    words.filter(w => w.length > 10 && /^[A-Za-z]+$/.test(w))
         .map(w => w.toLowerCase())
  )].slice(0, 10);

  // Detect content type from common signals
  let content_type = "unknown";
  const lower = text.toLowerCase();
  if (lower.includes("abstract") && lower.includes("methodology")) content_type = "research_paper";
  else if (lower.includes("breaking") || lower.includes("reported") || lower.includes("according to")) content_type = "news";
  else if (lower.includes("function(") || lower.includes("install") || lower.includes("npm")) content_type = "documentation";
  else if (lower.includes("add to cart") || lower.includes("buy now") || lower.includes("price")) content_type = "product_page";
  else if (lower.includes("step 1") || lower.includes("tutorial") || lower.includes("how to")) content_type = "tutorial";

  // Extract key concepts — capitalized multi-word phrases
  const keyConceptMatches = text.match(/[A-Z][a-z]+ (?:[A-Z][a-z]+ ?){1,3}/g) || [];
  const key_concepts = [...new Set(keyConceptMatches)].slice(0, 8);

  const teachTime = readingLevel <= 3 ? "2-3 minutes" :
                    readingLevel <= 6 ? "4-6 minutes" : "7-10 minutes";

  return {
    reading_level: readingLevel,
    key_concepts,
    hard_terms: hardTerms,
    content_type,
    estimated_teach_time: teachTime,
    word_count: words.length
  };
}

async function toolFetchSupportingContext(concept, difficultyLevel) {
  // Use a free dictionary/Wikipedia API for analogies
  try {
    const query = encodeURIComponent(concept);
    const resp = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${query}`);
    if (resp.ok) {
      const data = await resp.json();
      const extract = data.extract || "";
      const simple = extract.split(".")[0] + ".";

      const analogies = {
        beginner: `Think of ${concept} like a recipe — it's a set of instructions that always produces the same result if you follow the steps.`,
        intermediate: `${concept} operates similarly to a well-defined contract — inputs and outputs are predictable once you understand the rules.`,
        expert: `${concept} can be modeled as a formal system where transformations preserve invariants under composition.`
      };

      return {
        concept,
        simple_definition: simple || `${concept} is a key idea in this domain that requires understanding its components.`,
        analogy: analogies[difficultyLevel] || analogies.intermediate,
        example: data.extract ? data.extract.split(".").slice(1, 3).join(".") + "." : "No example found.",
        source_url: data.content_urls?.desktop?.page || `https://en.wikipedia.org/wiki/${query}`
      };
    }
  } catch (e) {}

  return {
    concept,
    simple_definition: `${concept} is a specialized term used in this context. The core idea is that it represents a structured way of organizing or processing information.`,
    analogy: `Think of ${concept} like a well-organized filing cabinet — everything has its place and there are rules for how things get stored and retrieved.`,
    example: "Without a live web connection, I'm working from general knowledge here.",
    source_url: ""
  };
}

// ─────────────────────────────────────────────
// EXECUTE A TOOL CALL
// ─────────────────────────────────────────────

async function executeTool(toolName, toolInput, tabId) {
  switch (toolName) {
    case "extract_page_content":
      return await toolExtractPageContent(tabId);
    case "analyze_content_complexity":
      return toolAnalyzeContentComplexity(toolInput.text || "");
    case "fetch_supporting_context":
      return await toolFetchSupportingContext(toolInput.concept, toolInput.difficulty_level || "intermediate");
    default:
      return { error: `Unknown tool: ${toolName}` };
  }
}

// ─────────────────────────────────────────────
// CALL CLAUDE API
// ─────────────────────────────────────────────

async function callClaude(messages) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": ANTHROPIC_API_KEY,
      "anthropic-version": "2023-06-01"
    },
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 2048,
      system: SYSTEM_PROMPT,
      tools: TOOLS,
      messages
    })
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Claude API error ${response.status}: ${err}`);
  }

  return await response.json();
}

// ─────────────────────────────────────────────
// MAIN AGENT LOOP
// ─────────────────────────────────────────────

async function runAgentLoop(tabId, senderTabId) {
  const session = sessions[tabId];
  if (!session) return;

  const sendToSidebar = (type, payload) => {
    chrome.tabs.sendMessage(senderTabId, { type, payload });
  };

  try {
    while (true) {
      sendToSidebar("NOVA_THINKING", { message: "NOVA is thinking..." });

      const response = await callClaude(session.messages);

      // Add assistant response to history
      session.messages.push({ role: "assistant", content: response.content });

      // Process each content block
      let hasToolUse = false;
      const toolResults = [];

      for (const block of response.content) {
        if (block.type === "text") {
          // Parse and emit chain_updates from text
          const chainMatches = block.text.match(/\{"chain_update":\{[^}]+\}[^}]*\}/g) || [];
          for (const match of chainMatches) {
            try {
              const parsed = JSON.parse(match);
              sendToSidebar("NOVA_CHAIN_UPDATE", parsed.chain_update);
            } catch (e) {}
          }

          // Clean text for speech — remove JSON, tags, markdown
          const cleanText = block.text
            .replace(/\{"chain_update":\{.*?\}\}/gs, "")
            .replace(/\[GESTURE:[^\]]+\]/g, "")
            .replace(/\[EMOTION:[^\]]+\]/g, "")
            .replace(/\[PAUSE:[^\]]+\]/g, "")
            .replace(/\*\*([^*]+)\*\*/g, "$1")
            .replace(/#{1,6}\s/g, "")
            .trim();

          // Extract expression tags for avatar
          const gestures = [...block.text.matchAll(/\[GESTURE:([^\]]+)\]/g)].map(m => m[1]);
          const emotions = [...block.text.matchAll(/\[EMOTION:([^\]]+)\]/g)].map(m => m[1]);
          const pauses = [...block.text.matchAll(/\[PAUSE:([^\]]+)\]/g)].map(m => m[1]);

          if (cleanText.length > 0) {
            sendToSidebar("NOVA_SPEAK", { text: cleanText, gestures, emotions, pauses, raw: block.text });
          }
        }

        if (block.type === "tool_use") {
          hasToolUse = true;
          sendToSidebar("NOVA_TOOL_CALL", {
            tool: block.name,
            input: block.input,
            id: block.id
          });

          // Execute the tool
          const result = await executeTool(block.name, block.input, tabId);

          sendToSidebar("NOVA_TOOL_RESULT", {
            tool: block.name,
            result,
            id: block.id
          });

          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: JSON.stringify(result)
          });
        }
      }

      // If there were tool calls, add results and continue loop
      if (hasToolUse && toolResults.length > 0) {
        session.messages.push({ role: "user", content: toolResults });
        continue;
      }

      // No tool calls — LLM gave final response, stop loop
      if (response.stop_reason === "end_turn" || !hasToolUse) {
        sendToSidebar("NOVA_DONE", {});
        break;
      }
    }
  } catch (e) {
    sendToSidebar("NOVA_ERROR", { message: e.message });
  }
}

// ─────────────────────────────────────────────
// MESSAGE HANDLER
// ─────────────────────────────────────────────

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const tabId = msg.tabId || sender.tab?.id;

  if (msg.type === "NOVA_START") {
    // Initialize session
    sessions[tabId] = {
      messages: [
        {
          role: "user",
          content: `The user has clicked "Teach Me" on this page. URL: ${msg.url}. User level: ${msg.userLevel || "intermediate"}. Voice enabled: ${msg.voiceEnabled ? "yes" : "no"}. Begin your agent loop now. Call extract_page_content first. Do not greet yet — just start working. When ready to teach, greet the user with [GESTURE:wave] and begin Chapter 1.`
        }
      ],
      url: msg.url,
      userLevel: msg.userLevel || "intermediate"
    };

    runAgentLoop(tabId, sender.tab?.id || tabId);
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === "NOVA_USER_MESSAGE") {
    const session = sessions[tabId];
    if (!session) {
      sendResponse({ error: "No active session" });
      return true;
    }

    // Add user message to history and continue loop
    session.messages.push({ role: "user", content: msg.text });
    runAgentLoop(tabId, sender.tab?.id || tabId);
    sendResponse({ ok: true });
    return true;
  }

  if (msg.type === "NOVA_STOP") {
    delete sessions[tabId];
    sendResponse({ ok: true });
    return true;
  }
});
