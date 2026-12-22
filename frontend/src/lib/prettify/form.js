/** A form body with one field per line. Its whitespace belongs to its values, so all of it stays. */
export const form = (text) => text.replace(/&(?=[^&\s])/g, "&\n");
