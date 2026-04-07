import { complete, type Model, type Api } from "@mariozechner/pi-ai";
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";

const skillPattern = /^\/skill:(\S+)\s*([\s\S]*)/;
// Subagent prompts arrive wrapped in <file name="...">...</file>; unwrap so the
// summary reflects the actual task instead of the wrapper boilerplate.
const fileWrapperPattern = /^\s*<file\s+name="[^"]*">\s*([\s\S]*?)\s*<\/file>\s*$/;

function unwrapPrompt(text: string): string {
  const m = text.match(fileWrapperPattern);
  return (m ? m[1] : text).trim();
}

async function summarize(
  ctx: Parameters<typeof pickCheapModel>[0],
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
    return summary || null;
  } catch {
    return null;
  }
}

const SUMMARY_PROMPT =
  "Summarize the user's request in 5-10 words max. Output ONLY the summary, nothing else. No quotes, no punctuation at the end.";

const HAIKU_MODEL_ID = "claude-haiku-4-5";

async function pickCheapModel(ctx: {
  model: Model<Api> | null | undefined;
  modelRegistry: {
    find: (p: string, id: string) => Model<Api> | undefined;
    getApiKeyAndHeaders: (m: Model<Api>) => Promise<{ ok: true; apiKey?: string; headers?: Record<string, string> } | { ok: false; error: string }>;
  };
}): Promise<{ model: Model<Api>; apiKey?: string; headers?: Record<string, string> } | null> {
  const haiku = ctx.modelRegistry.find("anthropic", HAIKU_MODEL_ID);
  if (haiku) {
    const auth = await ctx.modelRegistry.getApiKeyAndHeaders(haiku);
    if (auth.ok) return { model: haiku, apiKey: auth.apiKey, headers: auth.headers };
  }
  if (ctx.model) {
    const auth = await ctx.modelRegistry.getApiKeyAndHeaders(ctx.model);
    if (auth.ok) return { model: ctx.model, apiKey: auth.apiKey, headers: auth.headers };
  }
  return null;
}

export default function (pi: ExtensionAPI) {
  let named = false;

  pi.on("session_start", () => {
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
