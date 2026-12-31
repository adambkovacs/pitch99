const OPENROUTER_API_URL = "https://openrouter.ai/api/v1/chat/completions";

interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

interface OpenRouterOptions {
  model: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  stream?: boolean;
}

/** With `onText`, the answer is requested as a stream and each piece of text is passed on as it arrives.
 *  The returned string is the whole answer either way. `signal` lets the caller drop the call early. */
export async function chatCompletion(
  options: OpenRouterOptions,
  onText?: (text: string) => void,
  signal?: AbortSignal
): Promise<string> {
  if (!process.env.OPENROUTER_API_KEY) {
    throw new Error("OPENROUTER_API_KEY environment variable is not set");
  }

  const response = await fetch(OPENROUTER_API_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
      "HTTP-Referer": "https://pitch99.vercel.app",
      "X-Title": "Pitch99",
    },
    body: JSON.stringify({
      model: options.model,
      messages: options.messages,
      temperature: options.temperature ?? 0.7,
      max_tokens: options.max_tokens ?? 4096,
      stream: onText ? true : (options.stream ?? false),
    }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(90000)]) : AbortSignal.timeout(90000),
  });

  if (!response.ok) {
    throw new Error(
      `OpenRouter API error: ${response.status} ${await response.text()}`
    );
  }

  if (onText && response.body && response.headers.get("content-type")?.includes("text/event-stream")) {
    return readEventStream(response.body, onText);
  }

  const data = await response.json();
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("OpenRouter returned no content");
  }
  onText?.(content);
  return content;
}

// Server-sent events: "data: {json}" lines, comment lines starting with ":", and a final "data: [DONE]".
// A data line with nothing in it is no event and is passed over; a last line with no line end is still read.
// A data line that cannot be read fails the call: a deck is never built from a guess.
async function readEventStream(
  body: ReadableStream<Uint8Array>,
  onText: (text: string) => void
): Promise<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let content = "";
  const take = (line: string) => {
    if (!line.startsWith("data:")) return false;
    const payload = line.slice(5).trim();
    if (!payload) return false;
    if (payload === "[DONE]") return true;
    const event = JSON.parse(payload);
    if (event.error) {
      throw new Error(`OpenRouter stream error: ${event.error.message ?? JSON.stringify(event.error)}`);
    }
    const text = event.choices?.[0]?.delta?.content;
    if (text) {
      content += text;
      onText(text);
    }
    return false;
  };
  try {
    let complete = false;
    while (!complete) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
      pending = lines.pop()!;
      complete = lines.some(take);
    }
    if (!complete) take(pending);
  } finally {
    // Also when the caller stops listening: lets the provider connection go.
    reader.cancel().catch(() => {});
  }
  if (!content) {
    throw new Error("OpenRouter returned no content");
  }
  return content;
}

export const MODELS = {
  AGENTIC: "x-ai/grok-4.20-multi-agent-beta",
  RESEARCH: "perplexity/sonar-pro-search",
} as const;
