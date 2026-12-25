import type { ApiResponse } from "../shared/api.ts";
import type { Message, MessageKey } from "../shared/message.ts";

export const ok = <T>(data: T): ApiResponse<T> => ({ success: true, data });
export const fail = (key: MessageKey, values?: Message["values"]): ApiResponse<never> => ({
  success: false,
  error: { key, ...(values && { values }) },
});

/** Something the page asked that cannot be done. The message is for the person; 428 means it only wants a confirmation. */
export class RequestError extends Error {
  status: 403 | 409 | 428;
  values: Message["values"];
  key: MessageKey;
  constructor(key: MessageKey, status: RequestError["status"] = 409, values?: Message["values"]) {
    super(values ? `${key} ${Object.values(values).join(", ")}` : key);
    this.key = key;
    this.status = status;
    this.values = values;
  }
}
