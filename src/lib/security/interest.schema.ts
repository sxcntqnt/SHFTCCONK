// Shared by the form action (validation) and SignupSection (select options),
// so the two can never drift apart.
import { z } from 'zod';

export const FLEET_SIZES = [
  '1 to 10 vehicles',
  '11 to 30 vehicles',
  '31 to 60 vehicles',
  'More than 60'
] as const;

export const ROLES = [
  'SACCO official',
  'Fleet owner',
  'Driver or crew',
  'County or planner',
  'Other'
] as const;

// Selects post "" when nothing is chosen, so "" is a valid value.
const optionalChoice = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values).or(z.literal('')).default('');

export type InterestFormState =
  | { success: true; name: string }
  | { errors: Partial<Record<keyof InterestInput, string[]>> }
  | { message: string };

export const interestSchema = z.object({
  full_name: z.string().trim().min(1, 'Enter your name').max(120),
  sacco_name: z.string().trim().min(1, 'Enter your SACCO or organisation').max(160),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200)
    .pipe(z.email('Enter a valid email address')),
  fleet_size: optionalChoice(FLEET_SIZES),
  role: optionalChoice(ROLES),
  corridor: z.string().trim().max(160).default('')
});

export type InterestInput = z.infer<typeof interestSchema>;
export type InterestSuccess = { success: true; name: string };
export type InterestErrors = { errors: Partial<Record<keyof InterestInput, string[]>> };
export type InterestMessage = { message: string };
export type InterestFormState = InterestSuccess | InterestErrors | InterestMessage;
