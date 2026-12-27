import { z } from "zod";
import {
  Id,
  Session,
  Credentials,
  Profile,
  AddressInput,
  AddressUpdate,
  Address,
  Grant,
  IssuedGrant,
  Text,
  Version,
} from "./common";
import {
  Search,
  Menu,
  RestaurantId,
  Cart,
  Filter,
  OrderQuery,
  OrderPage,
  Order,
  StatusEvent,
} from "./http";
import { TurnInput, Frame, Conversation, Lookup } from "./chat";
import type { VoiceTranscript } from "./voice";

// The positional arguments are the canonical client values before URL encoding.
// Signals are local cancellation handles, never serialized.
function op<T extends z.ZodTuple, R extends z.ZodType>(args: T, result: R) {
  return { args, result };
}
export const operations = {
  session: op(z.tuple([]), Session),
  signIn: op(z.tuple([Credentials]), Session),
  signUp: op(z.tuple([Credentials]), Session),
  signOut: op(z.tuple([]), z.void()),
  requestReset: op(z.tuple([z.email()]), z.void()),
  updatePassword: op(z.tuple([Text]), z.void()),
  profile: op(z.tuple([]), Profile),
  saveProfile: op(z.tuple([Profile]), Profile),
  addresses: op(z.tuple([]), z.strictObject({ addresses: z.array(Address) })),
  addAddress: op(z.tuple([AddressInput, Id]), Address),
  replaceAddress: op(z.tuple([Id, AddressUpdate]), Address),
  archiveAddress: op(z.tuple([Id, Version]), z.void()),
  search: op(z.tuple([Filter]), Search),
  menu: op(z.tuple([RestaurantId, Filter]), Menu),
  cart: op(z.tuple([]), Cart),
  resetCart: op(z.tuple([Version]), Cart),
  turn: op(z.tuple([TurnInput]), Frame),
  conversation: op(z.tuple([Id]), Conversation),
  lookupTurn: op(z.tuple([Id]), Lookup),
  orders: op(z.tuple([OrderQuery]), OrderPage),
  order: op(z.tuple([Id]), Order),
  events: op(z.tuple([Id, Version]), StatusEvent),
  grants: op(z.tuple([]), z.strictObject({ tokens: z.array(Grant) })),
  issueGrant: op(z.tuple([]), IssuedGrant),
  revokeGrant: op(z.tuple([Id]), z.void()),
};
export type Operation = keyof typeof operations;
export type Args<K extends Operation> = z.infer<(typeof operations)[K]["args"]>;
export type Result<K extends Operation> = z.infer<(typeof operations)[K]["result"]>;
export type TwiggyTransport = {
  [K in Operation]: (
    ...args: [...Args<K>, signal?: AbortSignal]
  ) => K extends "turn" | "events" ? AsyncIterable<Result<K>> : Promise<Result<K>>;
} & {
  onSession(listener: (session: Session) => void): () => void;
  transcribeVoice?(audio: Blob, signal?: AbortSignal): Promise<VoiceTranscript>;
};

const empty = z.strictObject({});
const idParam = z.strictObject({ id: Id });
export const http = {
  profile: ["GET /profile", empty],
  saveProfile: ["PUT /profile", Profile],
  addresses: ["GET /addresses", empty],
  addAddress: [
    "POST /addresses",
    z.strictObject({ body: AddressInput, headers: z.strictObject({ "Idempotency-Key": Id }) }),
  ],
  replaceAddress: ["PUT /addresses/:id", z.strictObject({ params: idParam, body: AddressUpdate })],
  archiveAddress: [
    "DELETE /addresses/:id",
    z.strictObject({ params: idParam, query: z.strictObject({ version: Version }) }),
  ],
  search: ["GET /restaurants", Filter],
  menu: [
    "GET /restaurants/:id/menu",
    z.strictObject({ params: z.strictObject({ id: RestaurantId }), query: Filter }),
  ],
  cart: ["GET /cart", empty],
  resetCart: ["POST /cart/reset", z.strictObject({ expectedVersion: Version })],
  turn: ["POST /chat/turns", TurnInput],
  conversation: ["GET /chat/:conversationId", z.strictObject({ conversationId: Id })],
  lookupTurn: ["GET /chat/requests/:requestId", z.strictObject({ requestId: Id })],
  orders: ["GET /orders", OrderQuery],
  order: ["GET /orders/:id", idParam],
  events: [
    "GET /orders/:id/events",
    z.strictObject({
      params: idParam,
      headers: z.strictObject({
        "Last-Event-ID": z
          .string()
          .regex(/^(0|[1-9]\d*)$/)
          .optional(),
      }),
    }),
  ],
  grants: ["GET /tokens", empty],
  issueGrant: ["POST /tokens", empty],
  revokeGrant: ["DELETE /tokens/:id", idParam],
} as const satisfies Partial<Record<Operation, [string, z.ZodType]>>;
