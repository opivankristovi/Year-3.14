export const ALLOWED_PLACEHOLDERS: string[];
export function findPlaceholders(text: string): { line: number; text: string }[];
export function findUnknownPlaceholders(text: string): { line: number; text: string }[];
