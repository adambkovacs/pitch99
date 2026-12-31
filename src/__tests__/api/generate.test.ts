import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mock chatCompletion before importing the route
vi.mock("@/lib/openrouter", () => ({
  chatCompletion: vi.fn(),
  MODELS: { AGENTIC: "test-agentic-model" },
}));

// Mock rateLimit to always allow
vi.mock("@/lib/rateLimit", () => ({
  rateLimit: vi.fn(() => ({ allowed: true, remaining: 9 })),
}));

import { POST } from "@/app/api/pitch/generate/route";
import { chatCompletion } from "@/lib/openrouter";
import { rateLimit } from "@/lib/rateLimit";

const mockedChatCompletion = vi.mocked(chatCompletion);
const mockedRateLimit = vi.mocked(rateLimit);

function makeRequest(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/pitch/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const validBody = {
  productName: "Pitch99",
  productDescription: "AI pitch deck generator",
  audienceType: "investors",
};

const mockSlides = {
  slides: [
    { slide_number: 1, title: "Hook", eyebrow: "THE OPPORTUNITY", content_blocks: [], talking_points: "", timing_seconds: 30 },
    { slide_number: 2, title: "Problem", eyebrow: "THE PROBLEM", content_blocks: [], talking_points: "", timing_seconds: 45 },
    { slide_number: 3, title: "Solution", eyebrow: "OUR SOLUTION", content_blocks: [], talking_points: "", timing_seconds: 45 },
    { slide_number: 4, title: "Market", eyebrow: "MARKET SIZE", content_blocks: [], talking_points: "", timing_seconds: 45 },
    { slide_number: 5, title: "Ask", eyebrow: "THE ASK", content_blocks: [], talking_points: "", timing_seconds: 30 },
  ],
};

describe("POST /api/pitch/generate", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockedRateLimit.mockReturnValue({ allowed: true, remaining: 9 });
  });

  it("returns 400 when productName is missing", async () => {
    const res = await POST(
      makeRequest({ productDescription: "desc", audienceType: "investors" })
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/Missing required fields/);
  });

  it("returns 400 when audienceType is invalid", async () => {
    const res = await POST(
      makeRequest({
        productName: "Test",
        productDescription: "desc",
        audienceType: "martians",
      })
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/Invalid audienceType/);
  });

  it("returns 400 when productDescription is missing", async () => {
    const res = await POST(
      makeRequest({ productName: "Test", audienceType: "investors" })
    );
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error).toMatch(/Missing required fields/);
  });

  it("returns 200 with valid input and parsed AI response", async () => {
    mockedChatCompletion.mockResolvedValueOnce(JSON.stringify(mockSlides));

    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.slides).toBeDefined();
    expect(json.slides).toHaveLength(5);
    expect(json.slides[0].title).toBe("Hook");
  });

  it("handles code-fence wrapped JSON from AI", async () => {
    const fencedResponse = "```json\n" + JSON.stringify(mockSlides) + "\n```";
    mockedChatCompletion.mockResolvedValueOnce(fencedResponse);

    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.slides).toBeDefined();
    expect(json.slides).toHaveLength(5);
  });

  it("returns 500 when AI returns unparseable content", async () => {
    mockedChatCompletion.mockResolvedValueOnce("this is not json at all");

    const res = await POST(makeRequest(validBody));
    expect(res.status).toBe(500);
    const json = await res.json();
    expect(json.error).toBe("Internal server error");
  });

  describe("streamed (Accept: application/x-ndjson)", () => {
    const streamRequest = () => {
      const req = makeRequest(validBody);
      req.headers.set("Accept", "application/x-ndjson");
      return req;
    };
    const readLines = async (res: Response) =>
      (await res.text()).trim().split("\n").map((l) => JSON.parse(l));

    // Streaming is opt-in: these tests switch it on.
    beforeEach(() => vi.stubEnv("PITCH_STREAM", "on"));
    afterEach(() => vi.unstubAllEnvs());

    it("sends each slide as the model finishes it, then the same deck as the plain answer", async () => {
      const text = JSON.stringify(mockSlides);
      mockedChatCompletion.mockImplementation(async (_options, onDelta) => {
        // 7 characters at a time, as a model stream would
        if (onDelta) for (let i = 0; i < text.length; i += 7) onDelta(text.slice(i, i + 7));
        return text;
      });

      const plain = await (await POST(makeRequest(validBody))).json();
      const res = await POST(streamRequest());
      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/x-ndjson");
      const lines = await readLines(res);
      expect(lines.slice(0, 5)).toEqual(mockSlides.slides.map((slide) => ({ slide })));
      expect(lines).toHaveLength(6);
      expect(lines[5]).toEqual(plain);
      expect(mockedChatCompletion).toHaveBeenCalledTimes(2); // one per request, no second model call
    });

    it("ends with the error line, and no deck, when the answer cannot be parsed", async () => {
      mockedChatCompletion.mockImplementation(async (_options, onDelta) => {
        const text = '{"slides":[{"title":"Hook"},{"title": oops';
        onDelta?.(text);
        return text;
      });
      const lines = await readLines(await POST(streamRequest()));
      expect(lines).toEqual([{ slide: { title: "Hook" } }, { error: "Internal server error" }]);
    });

    it("ends with the error line when the model call fails midway", async () => {
      mockedChatCompletion.mockImplementation(async (_options, onDelta) => {
        onDelta?.('{"slides":[{"title":"Hook"},');
        throw new Error("upstream cut");
      });
      const lines = await readLines(await POST(streamRequest()));
      expect(lines).toEqual([{ slide: { title: "Hook" } }, { error: "Internal server error" }]);
    });

    it("still answers 400 as plain JSON before any model call", async () => {
      const req = makeRequest({ productName: "Test", audienceType: "investors" });
      req.headers.set("Accept", "application/x-ndjson");
      const res = await POST(req);
      expect(res.status).toBe(400);
      expect(mockedChatCompletion).not.toHaveBeenCalled();
    });

    it("shows the answer's own slides, not a slides array nested before them", async () => {
      const text = '{"example":{"slides":[{"title":"Example"}]},"slides":[{"title":"Actual"}]}';
      mockedChatCompletion.mockImplementation(async (_options, onDelta) => {
        if (onDelta) for (let i = 0; i < text.length; i += 7) onDelta(text.slice(i, i + 7));
        return text;
      });
      const lines = await readLines(await POST(streamRequest()));
      expect(lines).toEqual([{ slide: { title: "Actual" } }, { slides: [{ title: "Actual" }] }]);
    });

    it("starts the answer at once with an empty line, before the model has written anything", async () => {
      let finish!: (text: string) => void;
      mockedChatCompletion.mockImplementation(() => new Promise<string>((resolve) => { finish = resolve; }));
      const res = await POST(streamRequest());
      const reader = res.body!.getReader();
      const first = await Promise.race([reader.read(), new Promise<null>((r) => setTimeout(() => r(null), 200))]);
      expect(first && new TextDecoder().decode(first.value)).toBe("\n"); // the headers go out now, so the page can set up the preview before slide 1
      finish(JSON.stringify(mockSlides));
      let rest = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        rest += new TextDecoder().decode(value);
      }
      expect(JSON.parse(rest)).toEqual(mockSlides);
    });

    it("stops the model call when the browser stops reading, without waiting for the next slide", async () => {
      let stop: AbortSignal | undefined;
      mockedChatCompletion.mockImplementation((_options, onDelta, signal) => {
        stop = signal;
        onDelta?.('{"slides":[{"title":"Hook"},');
        // the rest never arrives: only the signal can end this call
        return new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
      });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      const reader = (await POST(streamRequest())).body!.getReader();
      await reader.read(); // the empty first line
      expect(JSON.parse(new TextDecoder().decode((await reader.read()).value))).toEqual({ slide: { title: "Hook" } });
      expect(stop?.aborted).toBe(false);
      await reader.cancel();
      expect(stop?.aborted).toBe(true);
      await new Promise((r) => setTimeout(r, 0));
      expect(logged).not.toHaveBeenCalled(); // a closed tab is not a server error
      logged.mockRestore();
    });

    it("stops the model call when the request itself is aborted", async () => {
      let stop: AbortSignal | undefined;
      mockedChatCompletion.mockImplementation((_options, _onDelta, signal) => {
        stop = signal;
        return new Promise((_resolve, reject) => signal?.addEventListener("abort", () => reject(signal.reason)));
      });
      const gone = new AbortController();
      const req = new Request("http://localhost/api/pitch/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/x-ndjson" },
        body: JSON.stringify(validBody),
      });
      Object.defineProperty(req, "signal", { value: gone.signal });
      const logged = vi.spyOn(console, "error").mockImplementation(() => {});
      await POST(req);
      await vi.waitFor(() => expect(stop).toBeDefined());
      gone.abort();
      expect(stop?.aborted).toBe(true);
      logged.mockRestore();
    });
  });

  // Off by default. With it off the route is the route before streaming existed, whatever the client asks for.
  describe("the PITCH_STREAM setting", () => {
    afterEach(() => vi.unstubAllEnvs());
    const ask = async (value: string | undefined, accept = true) => {
      vi.unstubAllEnvs();
      if (value !== undefined) vi.stubEnv("PITCH_STREAM", value);
      mockedChatCompletion.mockReset();
      mockedChatCompletion.mockResolvedValue(JSON.stringify(mockSlides));
      const req = makeRequest(validBody);
      if (accept) req.headers.set("Accept", "application/x-ndjson");
      const res = await POST(req);
      return { status: res.status, type: res.headers.get("Content-Type"), headers: [...res.headers].sort(), body: await res.text(), args: mockedChatCompletion.mock.calls[0] };
    };

    it.each([undefined, "", " ", "off", "OFF", " Off ", "false", "FALSE", "0", "yes", "enabled", "2", "on!", "o n", "null"])(
      "is off for %j: the plain answer, byte for byte, and the model call as before",
      async (value) => {
        const plain = await ask(undefined, false);
        const got = await ask(value);
        expect({ status: got.status, headers: got.headers, body: got.body }).toEqual({ status: plain.status, headers: plain.headers, body: plain.body });
        expect(got.type).toBe("application/json");
        expect(got.args).toHaveLength(1); // no text callback and no signal: the provider is asked for one whole answer
        expect(got.args).toEqual(plain.args);
      }
    );

    it.each(["on", "ON", " on ", "true", "True", "1", "\t1\n"])("is on for %j", async (value) => {
      const got = await ask(value);
      expect(got.type).toBe("application/x-ndjson");
      expect(got.args[1]).toBeTypeOf("function");
      // and still only for a client that asks
      expect((await ask(value, false)).type).toBe("application/json");
    });

    it("answers a failure with status 500 when off, and with an error line once a stream has begun when on", async () => {
      const failing = async (value: string | undefined) => {
        vi.unstubAllEnvs();
        if (value !== undefined) vi.stubEnv("PITCH_STREAM", value);
        mockedChatCompletion.mockReset();
        mockedChatCompletion.mockRejectedValue(new Error("upstream"));
        const logged = vi.spyOn(console, "error").mockImplementation(() => {});
        const req = makeRequest(validBody);
        req.headers.set("Accept", "application/x-ndjson");
        const res = await POST(req);
        const out = { status: res.status, body: (await res.text()).trim() };
        logged.mockRestore();
        return out;
      };
      expect(await failing(undefined)).toEqual({ status: 500, body: '{"error":"Internal server error"}' });
      expect(await failing("on")).toEqual({ status: 200, body: '{"error":"Internal server error"}' });
    });
  });
});
