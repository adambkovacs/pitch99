/* The generate answer as a stream: one JSON line per finished slide ({ slide }), then the
   whole deck ({ slides }, the same body the plain answer has) or { error }. The slide lines
   are for showing progress only; what gets saved is always the final deck line. */

/** Server side. Feed it the model's text as it arrives; it returns the slides completed by each piece.
 *  It only looks for whole objects inside the "slides" array, and goes quiet at the first thing it cannot read. */
export function slideScanner() {
  let text = "";
  let i = -1; // next character to look at, once the array has been found
  let start = 0;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let done = false;

  return (piece: string): unknown[] => {
    const out: unknown[] = [];
    if (done) return out;
    text += piece;
    if (i < 0) {
      const open = /"slides"\s*:\s*\[/.exec(text);
      if (!open) return out;
      i = open.index + open[0].length;
    }
    for (; i < text.length; i++) {
      const c = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (c === "\\") escaped = true;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === "{") {
        if (depth++ === 0) start = i;
      } else if (c === "}") {
        if (--depth === 0) {
          try {
            out.push(JSON.parse(text.slice(start, i + 1)));
          } catch {
            done = true;
            return out;
          }
        } else if (depth < 0) done = true;
      } else if (c === "]" && depth === 0) done = true;
      if (done) return out;
    }
    return out;
  };
}

const INTERRUPTED = "Generation was interrupted. Please try again.";

/** Browser side. Returns the deck exactly as the plain JSON answer would; `onSlides` gets the slides so far.
 *  A response that is not a stream is read as before. Anything short of a final deck line is an error. */
export async function readDeck(res: Response, onSlides: (slides: unknown[]) => void): Promise<unknown> {
  if (!res.headers.get("content-type")?.includes("application/x-ndjson")) return res.json();

  const soFar: unknown[] = [];
  let deck: unknown;
  const take = (line: string) => {
    if (!line.trim()) return;
    let message: { slide?: unknown; slides?: unknown; error?: string };
    try {
      message = JSON.parse(line);
    } catch {
      throw new Error(INTERRUPTED);
    }
    if (message.error) throw new Error(message.error);
    if (message.slides) deck = message;
    else if (message.slide) {
      soFar.push(message.slide);
      onSlides([...soFar]);
    }
  };

  const reader = res.body?.getReader?.();
  if (!reader) {
    // No stream reader in this browser: wait for the whole answer, which ends with the deck line.
    (await res.text()).split("\n").forEach(take);
  } else {
    const decoder = new TextDecoder();
    let pending = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (pending + decoder.decode(value, { stream: true })).split("\n");
      pending = lines.pop()!;
      lines.forEach(take);
    }
    take(pending);
  }
  if (!deck) throw new Error(INTERRUPTED);
  return deck;
}
