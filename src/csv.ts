import Papa from "papaparse";
import type { StudentImportRow } from "./types";

const normalizeHeader = (header: string) =>
  header.trim().toLowerCase().replace(/[^a-z0-9]/g, "");

const aliases: Record<keyof StudentImportRow, string[]> = {
  couponNo: ["couponno", "coupon", "couponnumber"],
  name: ["name", "studentname"],
  age: ["age"],
  phoneNo: ["phoneno", "phone", "mobileno", "mobile"],
  gender: ["gender", "sex"],
  received: ["received"],
};

export function parseStudentCsv(csv: string): StudentImportRow[] {
  const parsed = Papa.parse<Record<string, string>>(csv, {
    header: true,
    skipEmptyLines: "greedy",
    transformHeader: normalizeHeader,
  });

  if (parsed.errors.length > 0) {
    const firstError = parsed.errors[0];
    throw new Error(`Could not read CSV row ${firstError.row ?? "?"}: ${firstError.message}`);
  }

  const headers = new Set(parsed.meta.fields ?? []);
  const columns = Object.fromEntries(
    Object.entries(aliases).map(([field, names]) => [
      field,
      names.find((name) => headers.has(name)),
    ]),
  ) as Record<keyof StudentImportRow, string | undefined>;

  if (!columns.couponNo) {
    throw new Error('CSV must include a "Coupon No" column.');
  }

  const seenCoupons = new Set<string>();
  const rows: StudentImportRow[] = [];

  parsed.data.forEach((row, index) => {
    const values = Object.values(row);
    if (!values.some((value) => String(value ?? "").trim())) return;

    const couponNo = String(row[columns.couponNo!] ?? "").trim();
    if (!couponNo) {
      throw new Error(`CSV row ${index + 2} has no coupon number.`);
    }
    if (seenCoupons.has(couponNo.toLowerCase())) {
      throw new Error(`Coupon number "${couponNo}" appears more than once in the CSV.`);
    }
    seenCoupons.add(couponNo.toLowerCase());

    const value = (field: keyof StudentImportRow) =>
      columns[field] ? String(row[columns[field]!] ?? "").trim() : "";

    rows.push({
      couponNo,
      name: value("name"),
      age: value("age"),
      phoneNo: value("phoneNo"),
      gender: value("gender"),
      received: value("received"),
    });
  });

  if (rows.length === 0) {
    throw new Error("No student rows with coupon numbers were found in the CSV.");
  }

  return rows;
}

export async function parseStudentExcel(data: ArrayBuffer): Promise<StudentImportRow[]> {
  const XLSX = await import("@e965/xlsx");
  const workbook = XLSX.read(data, { type: "array" });
  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    throw new Error("The Excel workbook does not contain any worksheets.");
  }

  const csv = XLSX.utils.sheet_to_csv(workbook.Sheets[firstSheetName], { blankrows: false });
  return parseStudentCsv(csv);
}
