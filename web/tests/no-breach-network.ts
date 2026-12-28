const originalFetch = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.startsWith("https://api.pwnedpasswords.com/")) {
    return Promise.reject(
      new Error("Live breach checks are disabled in tests"),
    );
  }
  return originalFetch(input, init);
};
