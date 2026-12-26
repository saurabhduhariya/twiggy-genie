export const providerEnv = {
  MODEL_PROVIDER: "gemini",
  MODEL_ID: "gemini-3.5-flash-lite",
  GOOGLE_GENERATIVE_AI_API_KEY: "inert-gemini-key",
  MODEL_FALLBACK_PROVIDER: "groq",
  MODEL_FALLBACK_ID: "openai/gpt-oss-120b",
  GROQ_API_KEY: "inert-groq-key",
  CHAT_DAILY_TOKEN_CAP: "1000000",
  CHAT_DAILY_SPEND_MICROUSD: "1000000",
  CHAT_PROVIDER_DAILY_TOKEN_CAP: "500000",
  CHAT_PROVIDER_DAILY_REQUEST_CAP: "200",
  CHAT_FALLBACK_DAILY_TOKEN_CAP: "500000",
  CHAT_FALLBACK_DAILY_REQUEST_CAP: "200",
  CHAT_INPUT_MICROUSD_PER_MILLION: "300000",
  CHAT_OUTPUT_MICROUSD_PER_MILLION: "2500000",
  CHAT_FALLBACK_INPUT_MICROUSD_PER_MILLION: "330000",
  CHAT_FALLBACK_OUTPUT_MICROUSD_PER_MILLION: "710000",
};

export const orderedModels = [
  "gemini-4-hydrogen",
  "gemini-helium",
  "gemini-3.5-flash-lite",
  "openai/gpt-oss-120b",
];
export const routeEnv = {
  ...providerEnv,
  CHAT_MODEL_ORDER: orderedModels.join(","),
  CHAT_GEMINI_DAILY_REQUEST_CAP: "10",
  CHAT_GEMINI_DAILY_TOKEN_CAP: "60000",
  CHAT_GROQ_DAILY_REQUEST_CAP: "10",
  CHAT_GROQ_DAILY_TOKEN_CAP: "60000",
  ...Object.fromEntries(
    orderedModels.flatMap((model) => {
      const prefix = `CHAT_MODEL_${model.toUpperCase().replace(/[^A-Z0-9]+/g, "_")}_`;
      return Object.entries({
        DAILY_REQUEST_CAP: "2",
        DAILY_TOKEN_CAP: "20000",
        INPUT_MICROUSD_PER_MILLION: "1500000",
        OUTPUT_MICROUSD_PER_MILLION: "7500000",
      }).map(([key, value]) => [prefix + key, value]);
    }),
  ),
};
export const productionModelOrder = orderedModels.slice(-2);
export const productionRouteEnv = {
  ...routeEnv,
  CHAT_MODEL_ORDER: productionModelOrder.join(","),
  CHAT_MODEL_GEMINI_3_5_FLASH_LITE_DAILY_REQUEST_CAP: "6",
  CHAT_MODEL_GEMINI_3_5_FLASH_LITE_DAILY_TOKEN_CAP: "60000",
  CHAT_MODEL_OPENAI_GPT_OSS_120B_DAILY_REQUEST_CAP: "6",
};
export const requestedModel = (url: URL | Request | string) =>
  /\/models\/([^:]+):/.exec(String(url))?.[1] ?? "openai/gpt-oss-120b";
