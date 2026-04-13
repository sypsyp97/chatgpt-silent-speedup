<p align="center">
  <img src="assets/icon-128.png" alt="ChatGPT Silent Speedup icon" width="96" height="96">
</p>

<h1 align="center">ChatGPT Silent Speedup</h1>

<p align="center">
  A Chrome extension that keeps long ChatGPT conversations smooth as they grow.
</p>

<p align="center">
  <a href="./README.zh-CN.md">简体中文</a>
</p>

## Motivation

Long-running ChatGPT conversations gradually become heavier on the frontend.
More messages means more DOM, more layout work, and a slower page while you keep using the same chat.

This project focuses on that progressive-growth scenario:

- One chat starts short
- The same chat keeps growing
- The page should stay responsive over time

## How It Works

The extension keeps only a recent live window of conversation turns in the DOM.

- It detects ChatGPT conversation turns on the page
- It removes older turns from the live DOM instead of only hiding them with CSS
- It leaves a slim fold bar with `Show N` and `Show all`
- It stores removed turns in memory and restores them back to their original positions when needed
- It re-optimizes automatically as the same conversation continues to grow

## Where It Helps

- Long active chats that keep growing while you work in them
- Ongoing research, coding, planning, or writing sessions in one thread
- Chats that become sluggish after dozens or hundreds of turns

## Scope

This extension is intentionally narrow.

- Chrome only
- ChatGPT Web only
- Silent by default
- Focused on long-conversation responsiveness

This extension does not try to be a general ChatGPT toolbox.

- No export
- No search
- No prompt library
- No timeline
- No folder management
- No floating toolbar or side panel

It also does not primarily target the first-open latency of an already huge old conversation.
Its main goal is keeping an actively growing conversation smooth over time.

## Install

```bash
git clone https://github.com/sypsyp97/chatgpt-silent-speedup.git
cd chatgpt-silent-speedup
```

Then load it in Chrome:

1. Open `chrome://extensions/`
2. Enable `Developer mode`
3. Click `Load unpacked`
4. Select the cloned repository folder

## Usage

- Default live window: `18` recent turns
- When a chat grows beyond that window, older turns are removed from the live DOM
- A slim fold bar appears above the visible history
- `Show N` restores a chunk of older turns
- `Show all` fully restores the current page
- `Reveal page` in the popup also restores the full page for the current route

## Reference Note

This project was developed independently.

During early research, we looked at public long-conversation tooling in the ChatGPT ecosystem, including:

- https://github.com/bujue3709/chatgpt-Long-conversation-optimization

That repository helped validate the problem space.
The implementation in this repository, including the current product scope, UI, and DOM-removal plus marker-based restore flow, was developed separately for a narrower Chrome-only use case.
