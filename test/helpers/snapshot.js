// Turns a response into a stable record for before/after comparison.
// Ids, dates, tokens and cursors change every run, so they are replaced with labels;
// everything else (status, message, code, field names, values) must match exactly.

const OBJECT_ID = /^[a-f0-9]{24}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const JWT = /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/;
const CURSOR_KEYS = new Set(["nextCursor", "cursor"]);

export const createLabeler = () => {
  const labels = new Map();
  let unnamed = 0;

  // Give a known document a readable name in snapshots, e.g. <user:alice>
  const name = (id, label) => labels.set(id.toString(), `<${label}>`);

  const labelId = (id) => {
    if (!labels.has(id)) {
      unnamed += 1;
      labels.set(id, `<id:${unnamed}>`);
    }
    return labels.get(id);
  };

  const normalize = (value, key) => {
    // Raw values straight from the database (.lean()), not yet turned into JSON strings
    if (value?._bsontype === "ObjectId") return labelId(value.toString());
    if (value instanceof Date) return "<date>";
    if (Array.isArray(value)) return value.map((item) => normalize(item));
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalize(v, k)]));
    }
    if (typeof value !== "string") return value;
    if (CURSOR_KEYS.has(key)) return "<cursor>";
    if (OBJECT_ID.test(value)) return labelId(value);
    if (ISO_DATE.test(value)) return "<date>";
    if (JWT.test(value)) return "<jwt>";
    // Ids inside text, such as a notification's postId or a Cloudinary path
    return value.replace(/[a-f0-9]{24}/g, (id) => labelId(id));
  };

  // What gets snapshotted for one HTTP response
  const response = (res) => ({ status: res.status, body: normalize(res.body) });

  return { name, normalize, response };
};
