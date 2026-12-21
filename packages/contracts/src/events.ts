import { z } from "zod";
import { Frame } from "./chat";
import { StatusEvent } from "./http";

// Validate the envelope after an SSE decoder has joined data lines and parsed JSON.
// Heartbeat comments have no event payload and must be skipped by the decoder.
export const ChatEvent = z
  .strictObject({ event: z.string(), data: Frame })
  .refine(({ event, data }) => event === data.type);
export const OrderEvent = z
  .strictObject({ event: z.literal("status"), id: z.string(), data: StatusEvent })
  .refine(({ id, data }) => id === String(data.seq));
export type ChatEvent = z.infer<typeof ChatEvent>;
export type OrderEvent = z.infer<typeof OrderEvent>;
