export const WEATHER_DAMAGE: Record<string, Record<string, number>>;
export const NIGHT_DAMAGE: Record<string, number>;
export function weatherDamageMult(weather: string | null, type: string, night: boolean): number;
