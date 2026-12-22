const BASE = "https://app.invalid";

// Pustí jen cestu uvnitř appky. Adresu rozebere stejně jako prohlížeč, takže
// neprojde ani "//cizi.cz", "/\cizi.cz" nebo "@cizi.cz".
export function safeNextPath(value: string | null | undefined): string {
  if (!value?.startsWith("/")) return "/dashboard";
  try {
    const url = new URL(value, BASE);
    const path = url.pathname + url.search + url.hash;
    return url.origin === BASE && !path.startsWith("//") ? path : "/dashboard";
  } catch {
    return "/dashboard";
  }
}
