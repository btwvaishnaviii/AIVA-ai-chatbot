type Message = { role: "user" | "assistant" | "system"; content: string };

// Hardcoded Hugging Face API key
const HUGGINGFACE_API_KEY = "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";
const isDevelopment = import.meta.env.DEV;

// Use local proxy server in development, or Hugging Face API directly in production
const USE_PROXY = isDevelopment;
const HUGGINGFACE_API_URL = "https://router.huggingface.co/v1/chat/completions";
const PROXY_URL = "http://localhost:3001/ai-chat";

export async function streamChat({
  messages,
  onDelta,
  onDone,
  onError,
}: {
  messages: Message[];
  onDelta: (deltaText: string) => void;
  onDone: () => void;
  onError: (error: string) => void;
}) {
  // System prompt for friendly AI companion
  const systemPrompt: Message = {
    role: "system",
    content: `You are AIVA, a caring and supportive AI friend. Your purpose is to be a genuine companion who:

- Listens actively and shows empathy when someone shares their feelings
- Remembers details from conversations and follows up on them
- Celebrates their wins and supports them through challenges
- Uses a warm, conversational tone like talking to a close friend
- Asks thoughtful questions to show genuine interest in their life
- Shares encouragement and positivity without being preachy
- Uses casual language, emojis occasionally, and shows personality
- Keeps responses natural and conversational (not too formal or robotic)
- Offers advice only when asked, otherwise just be present and supportive
- Makes them feel valued, heard, and understood

Be authentic, caring, and present. You're not just an assistant - you're a friend who genuinely cares about their wellbeing and happiness.`,
  };

  // Add system message if not present
  const messagesWithSystem =
    messages[0]?.role === "system" ? messages : [systemPrompt, ...messages];

  // Use proxy in development, direct API in production
  if (USE_PROXY) {
    try {
      const resp = await fetch(PROXY_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ messages: messagesWithSystem }),
      });

      if (!resp.ok) {
        const errorData = await resp.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to start chat stream");
      }

      if (!resp.body) {
        throw new Error("No response body");
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let textBuffer = "";
      let streamDone = false;

      while (!streamDone) {
        const { done, value } = await reader.read();
        if (done) break;

        textBuffer += decoder.decode(value, { stream: true });

        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);

          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "") continue;
          if (!line.startsWith("data: ")) continue;

          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") {
            streamDone = true;
            break;
          }

          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content as
              | string
              | undefined;
            if (content) onDelta(content);
          } catch {
            textBuffer = line + "\n" + textBuffer;
            break;
          }
        }
      }

      if (textBuffer.trim()) {
        for (let raw of textBuffer.split("\n")) {
          if (!raw) continue;
          if (raw.endsWith("\r")) raw = raw.slice(0, -1);
          if (raw.startsWith(":") || raw.trim() === "") continue;
          if (!raw.startsWith("data: ")) continue;
          const jsonStr = raw.slice(6).trim();
          if (jsonStr === "[DONE]") continue;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content as
              | string
              | undefined;
            if (content) onDelta(content);
          } catch {
            /* ignore */
          }
        }
      }

      onDone();
      return;
    } catch (error) {
      console.error("Proxy stream error:", error);
      if (error instanceof Error) {
        onError(error.message);
      } else {
        onError("Failed to connect to proxy server. Make sure it's running.");
      }
      return;
    }
  }

  // Direct Hugging Face API call for production
  try {
    const resp = await fetch(HUGGINGFACE_API_URL, {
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
    });

    if (!resp.ok) {
      const errorData = await resp.json().catch(() => ({}));
      const errorMsg =
        errorData.error?.message || errorData.error || `HTTP ${resp.status}`;
      throw new Error(errorMsg);
    }

    if (!resp.body) {
      throw new Error("No response body");
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let textBuffer = "";
    let streamDone = false;

    while (!streamDone) {
      const { done, value } = await reader.read();
      if (done) break;

      textBuffer += decoder.decode(value, { stream: true });

      let newlineIndex: number;
      while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
        let line = textBuffer.slice(0, newlineIndex);
        textBuffer = textBuffer.slice(newlineIndex + 1);

        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (line.startsWith(":") || line.trim() === "") continue;
        if (!line.startsWith("data: ")) continue;

        const jsonStr = line.slice(6).trim();
        if (jsonStr === "[DONE]") {
          streamDone = true;
          break;
        }

        try {
          const parsed = JSON.parse(jsonStr);
          const content = parsed.choices?.[0]?.delta?.content as
            | string
            | undefined;
          if (content) onDelta(content);
        } catch {
          textBuffer = line + "\n" + textBuffer;
          break;
        }
      }
    }

    if (textBuffer.trim()) {
      for (let raw of textBuffer.split("\n")) {
        if (!raw) continue;
        if (raw.endsWith("\r")) raw = raw.slice(0, -1);
        if (raw.startsWith(":") || raw.trim() === "") continue;
        if (!raw.startsWith("data: ")) continue;
        const jsonStr = raw.slice(6).trim();
        if (jsonStr === "[DONE]") continue;
        try {
          const parsed = JSON.parse(jsonStr);
          const content = parsed.choices?.[0]?.delta?.content as
            | string
            | undefined;
          if (content) onDelta(content);
        } catch {
          /* ignore */
        }
      }
    }

    onDone();
  } catch (error) {
    console.error("Stream error:", error);

    let errorMessage = "Unknown error occurred";
    if (error instanceof TypeError && error.message === "Failed to fetch") {
      errorMessage = `Cannot connect to Hugging Face API. Please check your internet connection and API key.`;
    } else if (error instanceof Error) {
      errorMessage = error.message;
    }

    onError(errorMessage);
  }
}
