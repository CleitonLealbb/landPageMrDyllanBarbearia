export async function customerRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`/api/customers${path}`, {
    cache: "no-store",
    credentials: "same-origin",
    ...init,
  });
  const value: unknown = await response.json();
  if (!response.ok)
    throw new Error(
      value &&
        typeof value === "object" &&
        "message" in value &&
        typeof value.message === "string"
        ? value.message
        : "Não foi possível concluir a operação.",
    );
  return value as T;
}
