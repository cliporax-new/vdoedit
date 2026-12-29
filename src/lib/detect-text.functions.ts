import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

export type TextBox = { text: string; x: number; y: number; w: number; h: number };

const schema = {
  type: "object",
  required: ["boxes"],
  properties: {
    boxes: {
      type: "array",
      items: {
        type: "object",
        required: ["text", "x", "y", "w", "h"],
        properties: {
          text: { type: "string" },
          x: { type: "number" },
          y: { type: "number" },
          w: { type: "number" },
          h: { type: "number" },
        },
      },
    },
  },
};

export const detectText = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ image: z.string().startsWith("data:image/").max(8_000_000) }).parse(d),
  )
  .handler(async ({ data }): Promise<{ boxes: TextBox[]; error?: string; retry?: boolean }> => {
    const prompt = "Detect EVERY readable text line in this screenshot, scanning systematically from top to bottom and left to right so nothing is missed. Include headings, labels, values, percentages, numbers, small grey subtext, button text, menu items, timestamps and status text, even when small, faint or repeated elsewhere. Before finishing, scan the image once more row by row and add any line you missed. Return the boxes in reading order: top line first, and within one row left to right. For each, return the exact text character for character as shown (keep digits, decimal points, %, commas, capitalisation and spacing; never guess or round) and a tight bounding box around only those letters with x, y, w, h as fractions (0-1) of image width/height, top-left origin. One box per label or value: a row label and its value on the right are separate boxes, and stacked lines are separate boxes even when close together. Do not include icons, arrows or chevrons (such as > or \u203a) in the text or the box.";
    const geminiKey = process.env['GEMINI_API_KEY'];
    if (geminiKey) {
      const model = process.env['GEMINI_MODEL'] || 'gemini-3.5-flash-lite';
      const m = data.image.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.*)$/s);
      if (!m) return { boxes: [], error: 'The video frame could not be read. Click Detect text again.', retry: true };
      // Gemini regularly answers 503 (high demand) or times out on one band.
      // Without a retry that band silently vanished and only half the screen
      // was detected, so retry transient failures here before giving up.
      let r: Response | undefined;
      for (let attempt = 0; attempt < 3; attempt++) {
        if (attempt) await new Promise((res) => setTimeout(res, attempt * 1500));
        try {
          r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
            method: 'POST',
            signal: AbortSignal.timeout(60_000),
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': geminiKey },
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: m[1], data: m[2] } }] }],
              generationConfig: { responseMimeType: 'application/json', responseSchema: schema, maxOutputTokens: 8192, temperature: 0 },
            }),
          });
        } catch { r = undefined; continue; }
        if (r.ok || (r.status !== 429 && r.status < 500)) break;
      }
      try {
        if (!r) return { boxes: [], error: 'Text detection timed out. Click Detect text again.', retry: true };
        if (!r.ok) {
          const t = await r.text().catch(() => '');
          return { boxes: [], error: r.status === 429 ? 'Too many requests right now. Wait a few seconds and click Detect text again.' : `AI detection error ${r.status}. Please contact the site admin.`, retry: r.status === 429 || r.status >= 500 };
        }
        const j: any = await r.json();
        const text = j?.candidates?.[0]?.content?.parts?.map((x: any) => x.text ?? '').join('') ?? '';
        const parsed = (JSON.parse(text) as { boxes: TextBox[] }).boxes;
        const scale = parsed.some((b) => b.x > 1.5 || b.y > 1.5 || b.w > 1.5 || b.h > 1.5) ? 1000 : 1;
        return { boxes: parsed.map((b) => ({ text: b.text, x: b.x / scale, y: b.y / scale, w: b.w / scale, h: b.h / scale })) };
      } catch {
        return { boxes: [], error: 'Text detection timed out. Click Detect text again.', retry: true };
      }
    }
    const key = process.env['LOVABLE_API_KEY'];
    if (!key) return { boxes: [], error: 'AI detection is not configured yet. Please contact the site admin.' };
    const ask = () => fetch("https://ai.gateway.lovable.dev/v1/responses", {
      method: "POST",
      signal: AbortSignal.timeout(75_000),
      headers: {
        "Content-Type": "application/json",
        "Lovable-API-Key": key,
        "X-Lovable-AIG-SDK": "fetch",
      },
      body: JSON.stringify({
        model: "openai/gpt-6.1-sol",
        stream: true,
        store: false,
        reasoning: { effort: "medium" },
        text: { format: { type: "json_schema", name: "text_boxes", strict: true, schema } },
        input: [
          {
            role: "user",
            content: [
              {
                type: "input_text",
                text: prompt,
              },
              { type: "input_image", image_url: data.image },
            ],
          },
        ],
      }),
    });
    // A busy or briefly unreachable AI service gets one more try before the user sees an error.
    let res: Response;
    try {
      res = await ask();
      if (res.status === 429 || res.status >= 500) { await new Promise((r) => setTimeout(r, 1200)); res = await ask(); }
    } catch {
      try { res = await ask(); }
      catch { return { boxes: [], error: "Text detection timed out. Click Detect text again.", retry: true }; }
    }
    if (!res.ok || !res.body) {
      const t = await res.text().catch(() => "");
      const msg =
        res.status === 402
          ? "AI credits have run out. Please contact the site admin."
          : res.status === 403
            ? "AI detection is not configured yet. Please contact the site admin."
          : res.status === 429
            ? "Too many requests right now. Wait a few seconds and click Detect text again."
            : `AI error ${res.status}: ${t.slice(0, 200)}`;
      return { boxes: [], error: msg };
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    let out = "";
    try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const p = line.slice(5).trim();
        if (!p || p === "[DONE]") continue;
        try {
          const ev = JSON.parse(p);
          if (ev.type === "response.output_text.delta") out += ev.delta;
        } catch {}
      }
    }
    } catch { return { boxes: [], error: "Text detection was interrupted. Click Detect text again.", retry: true }; }
    try {
      return { boxes: (JSON.parse(out) as { boxes: TextBox[] }).boxes };
    } catch {
      return { boxes: [], error: "The text could not be read on this frame. Click Detect text again.", retry: true };
    }
  });
