// Generated from wire/account-rules.json by scripts/generate-protocol.mjs. Do not edit.

export const ACCOUNT_RULES = {
  email: {
    maxLength: 254,
    pattern:
      /^[\x21-\x3f\x41-\x7e]+@[\x21-\x3f\x41-\x7e]*\.[\x21-\x3f\x41-\x7e]*$/,
  },
  password: { maxLength: 255, minLength: 8 },
  username: { pattern: /^[a-z0-9._-]{1,64}$/ },
};
