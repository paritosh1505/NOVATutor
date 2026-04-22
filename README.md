# NOVA - Teach Me Chrome Extension

NOVA is a Chrome extension that turns any normal webpage into an interactive lesson. Click `Teach Me This Page` and NOVA appears in the page, reads the content, explains the main ideas, and lets you ask follow-up questions in real time.

## What NOVA Does

- Reads the current webpage and extracts the main text, title, headings, and metadata
- Analyzes how complex the page is before teaching it
- Explains the page in a detailed overview instead of a one-line summary
- Shows a visible reasoning chain for the steps NOVA is taking
- Supports follow-up questions inside the same page session
- Uses browser speech when system voices are available
- Falls back to Gemini-generated audio when Chrome has no local voices

## Current Stack

- Chrome Extension Manifest V3
- Gemini text model: `gemini-2.5-flash`
- Gemini text-to-speech fallback model: `gemini-3.1-flash-tts-preview`
- Content script UI with animated SVG avatar
- Local complexity-analysis helpers in JavaScript

## Project Structure

```text
AnimatedTutorail/
├── manifest.json
├── popup.html
├── README.md
├── scripts/
│   ├── background.js
│   ├── content.js
│   └── popup.js
└── icons/
    ├── icon16.png
    ├── icon48.png
    └── icon128.png
```

## Setup

### 1. Get a Gemini API key

1. Open https://aistudio.google.com/app/apikey
2. Create a Google Gemini API key
3. Copy the key that starts with `AIza...`

### 2. Load the extension

1. Open `chrome://extensions/`
2. Turn on `Developer mode`
3. Click `Load unpacked`
4. Select this project folder:
   `/home/ricky/MyWork/AI_related_project/AnimatedTutorail`

### 3. Configure NOVA

1. Click the NOVA extension icon
2. Paste your Gemini API key
3. Choose your level:
   `Beginner`, `Intermediate`, or `Expert`
4. Click `Teach Me This Page`

## How NOVA Works

Each teaching session follows this flow:

1. `extract_page_content`
   NOVA reads the current page and captures title, meta description, headings, code blocks, and body text.

2. `analyze_content_complexity`
   NOVA estimates reading difficulty, detects content type, and identifies harder concepts.

3. `fetch_supporting_context`
   If the page is complex, NOVA adds analogies and simpler explanations for the hardest concept.

4. `Gemini teaching response`
   NOVA asks Gemini to produce a detailed explanation of the page.

5. `Audio output`
   NOVA first tries browser speech synthesis. If Chrome has no system voices available, NOVA requests generated speech audio from Gemini and plays that instead.

## Voice Behavior

NOVA supports two voice paths:

### Browser speech

If Chrome exposes usable system voices through `speechSynthesis`, NOVA uses local browser speech.

### Gemini audio fallback

If Chrome reports no local voices, NOVA falls back to Gemini TTS and plays generated audio inside the page.

If autoplay is blocked, use the in-page `Play Audio` button.

## Supported Pages

Best results are on regular `http` and `https` pages such as:

- Wikipedia
- blog posts
- documentation pages
- tutorials
- research article pages
- product and concept explainers

NOVA will not work reliably on restricted Chrome pages such as:

- `chrome://` pages
- Chrome Web Store pages
- browser internal pages
- some PDF viewers
- some extension-owned pages

## Notable Behavior in the Current Version

- The first explanation is configured to be more detailed than before
- NOVA aims to produce at least a meaningful overview rather than a tiny teaser
- If Gemini returns malformed chain metadata, NOVA strips those internal lines from the visible lesson
- If the cleaned response is too short, NOVA builds a fallback overview from the page title, metadata, headings, and page excerpt

## Troubleshooting

### `Could not establish connection. Receiving end does not exist`

The popup tried to message a page before the content script was attached. The extension now retries injection automatically on normal pages. If you still see this:

- refresh the page
- reload the extension
- make sure you are on a normal `http` or `https` page

### `voice unavailable`

This means browser speech is not available in that page context.

### `no system voices`

This means Chrome exposes `speechSynthesis`, but `speechSynthesis.getVoices()` returned an empty list. NOVA can then fall back to Gemini-generated audio.

### `audio blocked` or `click play for audio`

The browser blocked autoplay audio. Click the in-page `Play Audio` button.

### `ai voice failed`

The Gemini TTS fallback request failed. This can happen because of model availability, API permissions, quota issues, or a temporary API error. The exact failure text is shown in the NOVA status line.

### NOVA shows internal `CHAIN_UPDATE` text

That should now be stripped automatically. If it still appears, reload the extension and refresh the page.

### The explanation is too short

The current version already increases page input size and output token budget, but explanation length still depends on page content and model behavior. You can tune this further in `scripts/background.js`.

## Main Files

### `scripts/popup.js`

- Loads and saves settings
- Starts NOVA on the current tab
- Injects the content script if needed

### `scripts/content.js`

- Builds the in-page NOVA UI
- Handles avatar animation, chat, reasoning chain, and follow-up messages
- Plays browser speech or Gemini fallback audio
- Handles replay and voice unlock behavior

### `scripts/background.js`

- Runs the page-analysis and teaching flow
- Calls Gemini for the teaching response
- Calls Gemini TTS for fallback audio
- Cleans internal chain markers from the user-facing response

## Customization

You can tune behavior mainly in `scripts/background.js`:

- Change the main Gemini model
- Change the Gemini TTS voice
- Increase or decrease prompt detail
- Increase output token budget
- Change how much page text is sent to Gemini

You can tune UI and avatar behavior mainly in `scripts/content.js`:

- Update the avatar SVG face
- Change the panel layout and animations
- Change replay and audio button behavior
- Modify how messages are displayed

## Development Notes

- The extension uses `scripts/background.js` as the MV3 service worker
- The page overlay is delivered by `scripts/content.js`
- The popup is defined by `popup.html` and powered by `scripts/popup.js`
- The repo also contains older root-level prototype files, but the active extension uses the `scripts/` versions referenced by `manifest.json`
