export function parseStudentCsv(text: string) {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length < 2) return { rows: [], errors: ["The file has no data rows."] };
  const header = lines[0].split(",").map((item) => item.trim().toLowerCase());
  // Admission numbers are optional: when a row has none the server assigns
  // the next number automatically, exactly as the registration form does.
  const required = ["firstname", "lastname"];
  const missing = required.filter((item) => !header.includes(item));
  if (missing.length) {
    return { rows: [], errors: [`Missing columns: ${missing.join(", ")}`] };
  }
  const rows = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(",").map((item) => item.trim());
    const record: Record<string, string> = {};
    header.forEach((key, index) => {
      record[key] = cols[index] ?? "";
    });
    const admission = record.admissionnumber ?? "";
    if (!record.firstname || !record.lastname) {
      errors.push(`Row ${i + 1} is incomplete.`);
      continue;
    }
    if (admission) {
      if (seen.has(admission)) {
        errors.push(`Duplicate admission number in file: ${admission}`);
        continue;
      }
      seen.add(admission);
    }
    rows.push({
      admissionNumber: admission,
      firstName: record.firstname,
      lastName: record.lastname,
      gender: record.gender,
      className: record.class,
    });
  }
  return { rows, errors };
}
