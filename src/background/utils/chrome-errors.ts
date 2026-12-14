export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function isMissingConnectionError(error: unknown): boolean {
  return getErrorMessage(error).includes("Could not establish connection");
}

export function isProtectedInjectionError(errorOrMessage: unknown): boolean {
  const message =
    typeof errorOrMessage === "string"
      ? errorOrMessage
      : getErrorMessage(errorOrMessage);
  return (
    message.includes("cannot be scripted") ||
    message.includes("Cannot access a chrome://") ||
    message.includes("Cannot access a chrome-extension://") ||
    (message.includes("Cannot access") && message.includes("URL"))
  );
}

export function isMissingHostPermissionError(errorOrMessage: unknown): boolean {
  const message =
    typeof errorOrMessage === "string"
      ? errorOrMessage
      : getErrorMessage(errorOrMessage);
  return (
    message.includes("Extension manifest must request permission") ||
    message.includes("Cannot access contents of the page") ||
    message.includes("permission")
  );
}
