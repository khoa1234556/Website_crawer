export const CHAT_MODELS = ["qwen3:0.6b", "qwen3:4b-instruct"];

export function availableChatModels(installed: string[]) {
  return CHAT_MODELS.filter((model) => installed.includes(model));
}
