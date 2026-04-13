# ChatGPT Silent Speedup

A Chrome extension focused on one job: keep long ChatGPT conversations fast as they grow.

## What it does

- Runs on `chatgpt.com` and `chat.openai.com`
- Removes older conversation turns from the live DOM and keeps the latest turns visible
- Replaces hidden history with a slim fold bar that fits the ChatGPT page style
- Automatically re-optimizes as a conversation keeps growing
- Keeps the page clean with no floating toolbar
- Exposes a small polished popup for on/off, visible-turn count, apply-now, and reveal-page

## What it intentionally does not do

- No export
- No search
- No prompt library
- No timeline
- No folder management
- No floating toolbar or side panel

## Load in Chrome

1. Open `chrome://extensions/`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select this folder: `C:\Users\sun\chatgpt-silent-speedup`

## Notes

- Default live window: `18` recent turns
- Once a chat grows past the live window, older turns are removed from the DOM and stored in memory for fast restore
- Hidden history is represented by a slim fold bar with `Show N` and `Show all` actions on the page
- `Reveal page` keeps the current conversation page fully visible until you navigate to another route or press `Apply now`
- The extension focuses on the progressive-growth scenario: one chat growing from short to very long while staying smooth

## Credits

This project is inspired by the long-conversation optimization ideas explored in `bujue3709/chatgpt-Long-conversation-optimization`:

- Original repository: https://github.com/bujue3709/chatgpt-Long-conversation-optimization

This extension keeps the scope intentionally narrower: Chrome only, silent by default, and focused on long-conversation speed rather than adding a broader ChatGPT toolbox.
