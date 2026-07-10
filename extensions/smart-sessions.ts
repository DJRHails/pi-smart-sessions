import { complete, type Model, type Api } from "@mariozechner/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";

const skillPattern = /^\/skill:(\S+)\s*([\s\S]*)/;
// Subagent prompts arrive wrapped in <file name="...">...</file>; unwrap so the
// summary reflects the actual task instead of the wrapper boilerplate.
const fileWrapperPattern = /^\s*<file\s+name="[^"]*">\s*([\s\S]*?)\s*<\/file>\s*$/;

function unwrapPrompt(text: string): string {
  const m = text.match(fileWrapperPattern);
  return (m ? m[1] : text).trim();
}

async function summarize(
  ctx: ExtensionContext,
  prompt: string,
): Promise<string | null> {
  const cheap = await pickCheapModel(ctx);
  if (!cheap) return null;
  try {
    const response = await complete(
      cheap.model,
      {
        systemPrompt: SUMMARY_PROMPT,
        messages: [{ role: "user", content: [{ type: "text", text: prompt }], timestamp: Date.now() }],
      },
      { apiKey: cheap.apiKey, headers: cheap.headers },
    );
    const summary = response.content
      .filter((c): c is { type: "text"; text: string } => c.type === "text")
      .map((c) => c.text)
      .join("")
      .trim();
    if (!isSaneSummary(summary)) {
      console.warn(`smart-sessions: rejecting insane summary: ${summary.slice(0, 120)}`);
      return null;
    }
    return summary;
  } catch (e) {
    console.warn(`smart-sessions: summarize failed: ${e instanceof Error ? e.message : String(e)}`);
    return null;
  }
}

// Reject summaries that look like assistant preamble rather than a short label.
const ASSISTANT_PREAMBLE = /\b(I'll help|I will help|Let me|Sure,|Of course|Initial Summary|set_tab_title)\b/i;

function isSaneSummary(summary: string): boolean {
  if (!summary) return false;
  if (summary.length > 80) return false;
  if (summary.includes("\n")) return false;
  if (ASSISTANT_PREAMBLE.test(summary)) return false;
  return true;
}

const SUMMARY_PROMPT =
  "Summarize the user's request in 5-10 words max. Output ONLY the summary, nothing else. No quotes, no punctuation at the end.";

const HAIKU_MODEL_ID = "claude-haiku-4-5";
const FAST_SUFFIX = "[fast]";

// `complete()` is a direct pi-ai call that bypasses the provider's custom transport
// and the `before_provider_request` hook, so a virtual `[fast]` id (which only resolves
// through those) would reach the API verbatim and 404. Strip it — fast serving is
// pointless for a 5-word summary anyway.
function stripFast(model: Model<Api>): Model<Api> {
  return model.id.endsWith(FAST_SUFFIX)
    ? { ...model, id: model.id.slice(0, -FAST_SUFFIX.length) }
    : model;
}

async function pickCheapModel(
  ctx: ExtensionContext,
): Promise<{ model: Model<Api>; apiKey?: string; headers?: Record<string, string> } | null> {
  // Prefer haiku under the ACTIVE provider (e.g. a custom `anthropic-api`), then the
  // built-in `anthropic`, so it works regardless of which Anthropic provider is configured.
  // Hardcoding `anthropic` misses custom-provider setups and silently falls back to the
  // (expensive, possibly `[fast]`) session model.
  const providers = [ctx.model?.provider, "anthropic-api", "anthropic"].filter(
    (p): p is string => !!p,
  );
  const seen = new Set<string>();
  for (const provider of providers) {
    if (seen.has(provider)) continue;
    seen.add(provider);
    const haiku = ctx.modelRegistry.find(provider, HAIKU_MODEL_ID);
    if (!haiku) continue;
    const auth = await ctx.modelRegistry.getApiKeyAndHeaders(haiku);
    if (auth.ok) return { model: stripFast(haiku), apiKey: auth.apiKey, headers: auth.headers };
  }
  if (ctx.model) {
    const auth = await ctx.modelRegistry.getApiKeyAndHeaders(ctx.model);
    if (auth.ok) return { model: stripFast(ctx.model), apiKey: auth.apiKey, headers: auth.headers };
  }
  return null;
}

export default function (pi: ExtensionAPI) {
  let named = false;

  // Subagent sessions spawned by pi-interactive-subagents set PI_SUBAGENT_NAME.
  // Use that directly — the parent already chose a meaningful name, and the
  // initial `input` event in a subagent is the (often noisy) task prompt, not
  // something we want to summarize.
  const subagentName = process.env.PI_SUBAGENT_NAME?.trim();

  pi.on("session_start", () => {
    if (subagentName) {
      pi.setSessionName(`[subagent] ${subagentName}`);
      named = true;
      return;
    }
    named = !!pi.getSessionName();
  });

  pi.on("input", async (event, ctx) => {
    if (named) return;
    named = true;

    const skillMatch = event.text.match(skillPattern);
    const prefix = skillMatch ? `[${skillMatch[1]}] ` : "";
    const rawPrompt = skillMatch ? skillMatch[2] : event.text;
    const userPrompt = unwrapPrompt(rawPrompt);

    if (!userPrompt) {
      if (prefix) pi.setSessionName(prefix.trim());
      return;
    }

    // Set a temporary name immediately so something shows up
    pi.setSessionName(`${prefix}${userPrompt.slice(0, 60)}`);

    // Summarize in the background with a cheap model
    const summary = await summarize(ctx, userPrompt);
    if (summary) pi.setSessionName(`${prefix}${summary}`);
  });
}
