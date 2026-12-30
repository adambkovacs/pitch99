/* The slides received so far, shown under the progress steps while the rest is being written.
   ponytail: plain text cards, not the presentation layout. The full deck opens once it is saved. */

type Block = { type?: unknown; text?: unknown };
const text = (value: unknown) => (typeof value === "string" ? value : "");

export function SlidePreview({ slides }: { slides?: unknown[] }) {
  // Nothing at all unless a streamed answer has begun.
  if (!slides) return null;
  const latest = slides[slides.length - 1] as { title?: unknown } | null | undefined;
  return (
    <section
      aria-label="Slides so far"
      style={{ marginTop: "40px", display: "flex", flexDirection: "column", gap: "12px", overflowWrap: "anywhere" }}
    >
      {/* One polite announcement per finished slide. It is here before the first slide, so that one is announced too. */}
      <p role="status" className="sr-only">
        {slides.length > 0 && `Slide ${slides.length} is ready: ${text(latest?.title) || "Untitled"}`}
      </p>
      {slides.map((raw, i) => {
        const slide = (raw ?? {}) as { title?: unknown; eyebrow?: unknown; content_blocks?: unknown };
        const blocks: Block[] = Array.isArray(slide.content_blocks) ? slide.content_blocks : [];
        const lead = text(blocks.find((b) => b?.type === "paragraph" || b?.type === "heading")?.text);
        return (
          <article
            key={i}
            className="rounded-xl text-left"
            style={{ border: "1px solid var(--border)", padding: "16px 20px", background: "var(--background)" }}
          >
            <p className="text-xs font-mono font-medium" style={{ color: "var(--accent)" }}>
              {`SLIDE ${i + 1}`}{text(slide.eyebrow) && ` · ${text(slide.eyebrow)}`}
            </p>
            <h2 className="text-lg font-bold" style={{ color: "var(--foreground)", marginTop: "4px" }}>
              {text(slide.title) || "Untitled"}
            </h2>
            {lead && (
              <p className="text-sm" style={{ color: "var(--foreground)", opacity: 0.7, marginTop: "6px" }}>
                {lead}
              </p>
            )}
          </article>
        );
      })}
    </section>
  );
}
