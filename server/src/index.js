import "dotenv/config";
import express from "express";
import cors from "cors";
import { GoogleGenAI } from "@google/genai";

const app = express();
app.use(cors());
app.use(express.json({ limit: "12mb" }));

const port = process.env.PORT || 8787;
const ai = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", configured: Boolean(ai) });
});

app.post("/api/interactions", async (req, res) => {
  if (!ai) return res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });

  const { prompt, model = "gemini-helium", thinking = "medium", grounding = false, persona = "" } =
    req.body || {};
  if (!prompt) return res.status(400).json({ error: "Prompt is required." });

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");

  try {
    const stream = await ai.interactions.create({
      model,
      input: persona ? `${persona}\n\n${prompt}` : prompt,
      stream: true,
      thinking: { effort: thinking },
      ...(grounding ? { tools: [{ googleSearch: {} }] } : {})
    });

    for await (const event of stream) {
      const text =
        event?.delta?.text ??
        event?.text ??
        event?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("") ??
        "";
      if (text) res.write(`data: ${JSON.stringify({ type: "text", text })}\n\n`);
      const citations = event?.groundingMetadata?.groundingChunks;
      if (citations?.length) {
        res.write(`data: ${JSON.stringify({ type: "sources", sources: citations.map((item, index) => ({
          title: item.web?.title || `Source ${index + 1}`,
          url: item.web?.uri || ""
        })).filter((item) => item.url) })}\n\n`);
      }
    }
    res.write("data: [DONE]\n\n");
  } catch (error) {
    res.write(`data: ${JSON.stringify({ type: "error", message: error?.message || "Generation failed." })}\n\n`);
  } finally {
    res.end();
  }
});

app.post("/api/enhance", async (req, res) => {
  if (!ai) return res.status(503).json({ error: "GEMINI_API_KEY is not configured on the server." });
  const { prompt = "" } = req.body || {};
  if (!prompt.trim()) return res.status(400).json({ error: "Prompt is required." });
  try {
    const response = await ai.interactions.create({
      model: "gemini-helium",
      input: `Rewrite this vague prompt into a structured, expert prompt. Preserve intent. Return only the rewritten prompt:\n\n${prompt}`,
      stream: false
    });
    res.json({ enhanced: response?.text || response?.outputs?.map((item) => item.text).join("") || "" });
  } catch (error) {
    res.status(502).json({ error: error?.message || "Prompt enhancement failed." });
  }
});

export default app;

if (process.env.NODE_ENV !== "production") {
  app.listen(port, () => console.log(`CobaltPulse server listening on http://localhost:${port}`));
}
