type Message = { role: "user" | "assistant"; content: string };

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const isDevelopment = import.meta.env.DEV;

// Use local proxy server in development, or Supabase URL if provided
const CHAT_URL = isDevelopment
  ? "http://localhost:3001/ai-chat"
  : SUPABASE_URL
  ? `${SUPABASE_URL}/functions/v1/ai-chat`
  : "";

if (!CHAT_URL && !isDevelopment) {
  console.error("VITE_SUPABASE_URL environment variable is not set");
}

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
  if (!CHAT_URL) {
    onError(
      "Supabase URL is not configured. Please check your .env file and ensure VITE_SUPABASE_URL is set."
    );
    return;
  }

  try {
    const resp = await fetch(CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ messages }),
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
  } catch (error) {
    console.error("Stream error:", error);

    let errorMessage = "Unknown error occurred";
    if (error instanceof TypeError && error.message === "Failed to fetch") {
      // Network/DNS error - most likely the Supabase URL is incorrect or unreachable
      errorMessage = `Cannot connect to Supabase at "${SUPABASE_URL}". 

Possible solutions:
1. Verify your Supabase project URL is correct in your .env file
2. Check if the Supabase project exists in your Supabase dashboard
3. For local development, run 'supabase start' and use: VITE_SUPABASE_URL=http://localhost:54321
4. Check your internet connection`;
    } else if (error instanceof Error) {
      errorMessage = error.message;
    }

    onError(errorMessage);
  }
}
