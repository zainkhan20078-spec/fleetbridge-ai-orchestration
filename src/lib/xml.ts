const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

/** For any value that did not originate in this codebase and is placed in a prompt tag. */
export const escapeXml = (value: string | number): string =>
  String(value).replace(/[&<>"]/g, (char) => ENTITIES[char]);
