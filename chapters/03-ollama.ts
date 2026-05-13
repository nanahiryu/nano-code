import { generateText } from "../src/core/generate-text";
import { createAnthropic } from "../src/providers/anthropic";
import { createGoogle } from "../src/providers/google";
import { createOllama } from "../src/providers/ollama";
import { createOpenAI } from "../src/providers/openai";
import type { Message } from "../src/types";

// 実際のAPIを呼び出すためモックfetchは削除済み
async function main() {
  const messages: Message[] = [
    { role: "user", content: "AIエージェントとは何ですか？" },
  ];

  const ollamaModel = process.env.OLLAMA_MODEL_ID ?? "nano-code-ollama";

  console.log("\n--- Ollama ---");
  const ollama = createOllama();
  try {
    const res4 = await generateText({ model: ollama(ollamaModel), messages });
    console.log("Result:", res4.text);
  } catch (error) {
    console.error("[Ollama] error:", error);
  }
}

main().catch(console.error);
