import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

app.options("/ai-chat", (req, res) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header(
    "Access-Control-Allow-Headers",
    "authorization, x-client-info, apikey, content-type"
  );
  res.sendStatus(200);
});

app.post("/ai-chat", async (req, res) => {
  try {
    const { messages } = req.body;
    const HUGGINGFACE_API_KEY = process.env.HUGGINGFACE_API_KEY;

    if (!HUGGINGFACE_API_KEY) {
      return res.status(500).json({
        error:
          "HUGGINGFACE_API_KEY is not configured. Please add it to your .env file.\n\nGet your FREE API key from: https://huggingface.co/settings/tokens",
      });
    }

    console.log("Starting AI chat with", messages.length, "messages");

    // Add system message if not present
    const messagesWithSystem =
      messages[0]?.role === "system"
        ? messages
        : [
            {
              role: "system",
              content:
                "You are AIVA, a caring and supportive AI friend. Your purpose is to be a genuine companion who:\n\n" +
                "- Listens actively and shows empathy when someone shares their feelings\n" +
                "- Remembers details from conversations and follows up on them\n" +
                "- Celebrates their wins and supports them through challenges\n" +
                "- Uses a warm, conversational tone like talking to a close friend\n" +
                "- Asks thoughtful questions to show genuine interest in their life\n" +
                "- Shares encouragement and positivity without being preachy\n" +
                "- Uses casual language, emojis occasionally, and shows personality\n" +
                "- Keeps responses natural and conversational (not too formal or robotic)\n" +
                "- Offers advice only when asked, otherwise just be present and supportive\n" +
                "- Makes them feel valued, heard, and understood\n\n" +
                "Be authentic, caring, and present. You're not just an assistant - you're a friend who genuinely cares about their wellbeing and happiness.",
            },
            ...messages,
          ];

    // Use Hugging Face's new router API with OpenAI-compatible format
    const response = await fetch(
      "https://router.huggingface.co/v1/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${HUGGINGFACE_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "meta-llama/Llama-3.2-3B-Instruct",
          messages: messagesWithSystem,
          max_tokens: 500,
          temperature: 0.7,
          top_p: 0.95,
          stream: true,
        }),
      }
    );

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Hugging Face API error:", response.status, errorText);

      if (response.status === 429) {
        return res.status(429).json({
          error: "Rate limit exceeded. Please try again in a moment.",
        });
      }
      if (response.status === 503) {
        return res.status(503).json({
          error:
            "Model is loading. This can take 20-30 seconds on first request. Please wait and try again.",
        });
      }
      if (response.status === 401 || response.status === 403) {
        return res.status(401).json({
          error:
            "Invalid Hugging Face API key. Get a free key at: https://huggingface.co/settings/tokens",
        });
      }
      return res.status(500).json({
        error: `AI API error: ${response.status}. Please try again.`,
      });
    }

    // Set up SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "authorization, x-client-info, apikey, content-type"
    );
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    // Stream the response from Hugging Face
    const reader = response.body.getReader();
    const decoder = new TextDecoder();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n");

        for (const line of lines) {
          if (line.startsWith("data: ")) {
            const data = line.slice(6);
            if (data === "[DONE]") {
              res.write("data: [DONE]\n\n");
              break;
            }
            // Forward the chunk as-is (it's already in the correct format)
            res.write(`data: ${data}\n\n`);
          }
        }
      }
    } catch (error) {
      console.error("Streaming error:", error);
    }

    res.end();
  } catch (error) {
    console.error("Chat error:", error);
    res.status(500).json({
      error: error instanceof Error ? error.message : "Unknown error",
    });
  }
});

app.listen(PORT, () => {
  console.log(`🚀 Proxy server running on http://localhost:${PORT}`);
  console.log(`📡 AI chat endpoint: http://localhost:${PORT}/ai-chat`);
  console.log(`🤖 Using Hugging Face Llama-3.2-3B-Instruct model`);
});
