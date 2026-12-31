/* The generate answer as a stream: one JSON line per finished slide ({ slide }), then the
   whole deck ({ slides }, the same body the plain answer has) or { error }. The slide lines
   are for showing progress only; what gets saved is always the final deck line. */

/** Server side. Feed it the model's text as it arrives; it returns the slides completed by each piece.
 *  It only looks for whole objects inside the "slides" array of the answer's own object (not one nested
 *  deeper), and goes quiet at the first thing it cannot read. */
export function slideScanner() {
  let text = "";
  let i = 0;
  let depth = 0; // open { and [ around position i; 1 is the answer's own object
  let inString = false;
  let escaped = false;
  let stringStart = 0;
  let lastString = ""; // the last string closed directly inside the answer's object
  let key = ""; // the key whose value is being read there
  let inSlides = false;
  let start = 0;
  let done = false;

  return (piece: string): unknown[] => {
    const out: unknown[] = [];
    text += piece;
    for (; i < text.length && !done; i++) {
      const c = text[i];
      if (depth === 0 && c !== "{") continue; // a code fence or words before the answer
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') {
          inString = false;
          if (depth === 1) lastString = text.slice(stringStart + 1, i);
        }
      } else if (c === '"') {
        inString = true;
        stringStart = i;
      } else if (c === ":" && depth === 1) key = lastString;
      else if (c === "{" || c === "[") {
        if (depth === 1 && c === "[" && key === "slides") inSlides = true;
        else if (depth === 2 && c === "{" && inSlides) start = i;
        depth++;
      } else if (c === "}" || c === "]") {
        depth--;
        if (depth === 2 && c === "}" && inSlides) {
          try {
            out.push(JSON.parse(text.slice(start, i + 1)));
          } catch {
            done = true;
          }
        } else if (depth <= 1 && (inSlides || depth === 0)) done = true; // the array, or the answer, has ended
      }
    }
    return out;
  };
}

const INTERRUPTED = "Generation was interrupted. Please try again.";

/** Whether this browser can read an answer as it arrives. Where it cannot, the page asks for the plain answer. */
export const canStream = () =>
  typeof ReadableStream === "function" &&
  typeof TextDecoder === "function" &&
  typeof Response === "function" &&
  "body" in Response.prototype;

/** Browser side. Returns the deck exactly as the plain JSON answer would; `onSlides` gets the slides so far,
 *  starting with an empty list when a stream begins. A response that is not a stream is read as before.
 *  Anything short of a final deck line is an error. */
export async function readDeck(res: Response, onSlides: (slides: unknown[]) => void): Promise<unknown> {
  if (!res.headers.get("content-type")?.includes("application/x-ndjson")) return res.json();

  const reader = res.body?.getReader?.();
  const soFar: unknown[] = [];
  const take = (line: string) => {
    if (!line.trim()) return;
    let message: { slide?: unknown; slides?: unknown; error?: string };
    try {
      message = JSON.parse(line);
    } catch {
      throw new Error(INTERRUPTED);
    }
    if (!message || typeof message !== "object" || Array.isArray(message)) throw new Error(INTERRUPTED);
    if (message.error) throw new Error(message.error);
    if (Array.isArray(message.slides)) return message;
    if (message.slide && reader) {
      soFar.push(message.slide);
      onSlides([...soFar]);
    }
  };

  if (!reader) {
    // No stream reader after all: wait for the whole answer, which ends with the deck line. Nothing to show on the way.
    for (const line of (await res.text()).split("\n")) {
      const deck = take(line);
      if (deck) return deck;
    }
  } else {
    try {
      onSlides([]);
      const decoder = new TextDecoder();
      let pending = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          const deck = take(pending);
          if (deck) return deck;
          break;
        }
        const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
        pending = lines.pop()!;
        for (const line of lines) {
          const deck = take(line);
          if (deck) return deck;
        }
      }
    } finally {
      // The deck line is terminal. The transport can close independently.
      reader.cancel().catch(() => {});
    }
  }
  throw new Error(INTERRUPTED);
}
