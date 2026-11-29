// Field limits for the signup and login forms, shared by the inputs (maxLength) and the
// server action, which checks them again because a browser can be bypassed.
export const NAME_MAX = 100; // profiles.full_name check constraint
export const EMAIL_MAX = 254; // longest address SMTP allows
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72; // Supabase Auth (bcrypt) rejects longer passwords
