export function cappedMoveChance(key: string, move: unknown, power: number): number;
export function cappedSecondaryChance(key: string, move: unknown, power: number): number;
export function immuneTo(status: string, types: string[]): boolean;
export const STATUS_IMMUNE: Record<string, readonly string[]>;
