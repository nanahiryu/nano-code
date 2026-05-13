import { generateText } from "../src/core/generate-text";
import { createAIYatteiki4 } from "../src/providers/ai-yatteiki4";
import type { Message } from "../src/types";

// 実際のAPIを呼び出すためモックfetchは削除済み
async function main() {
  const messages: Message[] = [
    { role: "user", content: "AIエージェントとは何ですか？" },
  ];

  const aiYatteiki4Model = process.env.AI_YATTEIKI_4_MODEL_ID;
  const aiYatteiki4BaseURL = process.env.AI_YATTEIKI_4_BASE_URL;

  if (!aiYatteiki4Model) {
    throw new Error("AI_YATTEIKI_4_MODEL_ID 環境変数が設定されていません");
  }
  if (!aiYatteiki4BaseURL) {
    throw new Error("AI_YATTEIKI_4_BASE_URL 環境変数が設定されていません");
  }

  console.log("\n--- AI Yatteiki 4 ---");
  const aiYatteiki4 = createAIYatteiki4({ baseURL: aiYatteiki4BaseURL });
  try {
    const res = await generateText({ model: aiYatteiki4(aiYatteiki4Model), messages });
    console.log("Result:", res.text);
  } catch (error) {
    console.error("[AI Yatteiki 4] error:", error);
  }
}

main().catch(console.error);
