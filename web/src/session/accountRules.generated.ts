// Generated from wire/account-rules.json by scripts/generate-protocol.mjs. Do not edit.

export const ACCOUNT_RULES = {
  email: {
    maxLength: 254,
    pattern:
      /^[\x21-\x3f\x41-\x7e]+@[\x21-\x3f\x41-\x7e]*\.[\x21-\x3f\x41-\x7e]*$/u,
  },
  password: { maxLength: 255, minLength: 8 },
  username: {
    maxLength: 64,
    pattern:
      /^(?!\p{White_Space})(?![\s\S]*\p{White_Space}$)[^\p{Cc}\p{Cs}]{1,64}$/u,
  },
};
