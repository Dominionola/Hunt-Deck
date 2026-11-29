export const normalizeRoleTitle = (title: string) => title.trim().replace(/\s+/g, " ").toLocaleLowerCase("en-US");
/** A comma can be part of a job title. */
export const parseRoleChoices = (value: string) => [...new Map(value.split(";")
  .map((title) => title.trim().replace(/\s+/g, " ")).filter(Boolean)
  .map((title) => [normalizeRoleTitle(title), title])).values()];

const ASCII_PRINTABLE_RE = /^[\x20-\x7e]*$/;
const ASCII_STRIP_RE = /[^a-z0-9+#]+/g;
const UNICODE_STRIP_RE = /[^\p{L}\p{N}+#]+/gu;

export const normalizeCatalogText = (value: string) => {
  if (ASCII_PRINTABLE_RE.test(value)) {
    return value
      .toLowerCase()
      .replace(/&/g, " and ")
      .replace(ASCII_STRIP_RE, " ")
      .replace(/\s+/g, " ")
      .trim();
  }
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(UNICODE_STRIP_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
};
