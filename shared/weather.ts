import type { MessageKey } from "./message.ts";

type After<K, Prefix extends string> = K extends `${Prefix}${infer Rest}` ? Rest : never;
export type WeatherName = Exclude<After<MessageKey, "weather.">, "asking" | "unavailable" | "short" | "both">;

/** clouds 0-1, snowOnGround as measured, 0-1, rain mm/h, snow cm/h, wind km/h, windFrom in degrees, radiation W/m². */
export interface Weather {
  name: WeatherName;
  clouds: number;
  rain: number;
  snow: number;
  snowOnGround: number;
  wind: number;
  windFrom: number;
  storm: boolean;
  hail: boolean;
  temperature: number | null;
  radiation: number | null;
  direct: number | null;
}

export const CLEAR: Weather = {
  name: "clear",
  clouds: 0,
  rain: 0,
  snow: 0,
  snowOnGround: 0,
  wind: 5,
  windFrom: 270,
  storm: false,
  hail: false,
  temperature: null,
  radiation: null,
  direct: null,
};
