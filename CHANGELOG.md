# Changelog

## 1.1.0

- **Detect subagent sessions** via `PI_SUBAGENT_NAME` env var (set by `pi-interactive-subagents`). Use the parent-chosen name directly instead of summarizing the (often noisy) task prompt — fixes sessions named after assistant preamble like "I'll help you complete this task. Let me start by…"
- **Sanity-check summaries** — reject results that are empty, >80 chars, multi-line, or match assistant-preamble phrases (`I'll help`, `Let me`, `Initial Summary`, `set_tab_title`, …). Falls back to the truncated raw prompt.
- **Log summarize failures** via `console.warn` instead of silently swallowing exceptions, so regressions are visible in pi's debug log.
- **Tighten types** — `ctx` is now properly typed as `ExtensionContext` throughout.

## 1.0.2

- **Fix breaking API change** — replaced removed `modelRegistry.getApiKey()` with `getApiKeyAndHeaders()`, also forwards request headers to `complete()` for OAuth/custom provider support

## 1.0.1

- **Prefer Haiku over Codex** for session name summarization — removed Codex mini as the primary model, now defaults to Claude Haiku 3.5 for faster, more reliable summaries

## 1.0.0

- Initial release
- Auto-names Pi sessions with AI-generated 5–10 word summaries
- Detects `/skill:name` prompts and sets meaningful session names
- Background summarization with no workflow delay
- Fallback to truncated name if model call fails
- Cheap model selection cascade (Haiku → current model)
