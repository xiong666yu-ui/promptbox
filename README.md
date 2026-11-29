# PromptBox

**Instant `/` slash-command prompt manager for Gemini, ChatGPT & Claude.**

[Website](https://xiong666yu-ui.github.io/promptbox/) · [Chrome Web Store](https://chromewebstore.google.com/detail/oknjopoijfmeckfmmkooggkionfedggf) · [Privacy Policy](https://xiong666yu-ui.github.io/promptbox/privacy.html)

---

## Overview

**PromptBox** is a lightweight, local-first Chrome Extension (Manifest V3) that brings an instant `/` command palette directly inside your favorite AI chat interfaces (**Google Gemini, ChatGPT, and Claude**). Stop switching tabs to copy-paste recurring prompts—type `/`, pick a template, fill in dynamic variables, and send.

## Key Features

- **Instant `/` Slash Palette** — Press `/` inside the chat input box of Gemini, ChatGPT, or Claude to filter and insert prompts without leaving the keyboard.
- **Smart Dynamic Variables** — Define reusable placeholders such as `[Tone:...]`, `[Lang=...]`, or `[code]` and fill them interactively right before insertion.
- **In-Chat Draft Capture** — Save refined prompts directly from your active conversation input in one click.
- **Local-First Privacy** — All prompt templates live locally in your browser (`chrome.storage.local`) with full JSON export/import backup. No account required.
- **Serverless Edge Licensing** — Built with vanilla JavaScript (zero heavy frontend framework bloat) and backed by a lightweight Cloudflare Worker for Pro license validation.

## Tech Stack

- **Extension:** Chrome Extensions API (Manifest V3), Vanilla JavaScript & CSS
- **Edge Backend:** Cloudflare Workers (`worker/`)
- **Docs & Pages:** Static HTML/CSS hosted on GitHub Pages (`docs/`)

## Local Development (Unpacked Extension)

1. Clone this repository:
   ```bash
   git clone https://github.com/xiong666yu-ui/promptbox.git
   ```
2. Open `chrome://extensions/` in Google Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the root folder of this repository.
4. Open [gemini.google.com](https://gemini.google.com), [chatgpt.com](https://chatgpt.com), or [claude.ai](https://claude.ai) and type `/` in the prompt input.
