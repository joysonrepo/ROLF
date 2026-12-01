export const TSHIRT_SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL"] as const;
export type TshirtSize = (typeof TSHIRT_SIZES)[number];

export interface Student {
  id: string;
  couponNo: string;
  name: string;
  age: string;
  phoneNo: string;
  gender: string;
  received: string;
  teacherId?: string;
  teacherName?: string;
  tshirtSize?: TshirtSize;
  registeredAt?: string;
  registeredBy?: string;
}

export interface Teacher {
  id: string;
  name: string;
}

export interface StudentImportRow {
  couponNo: string;
  name: string;
  age: string;
  phoneNo: string;
  gender: string;
  received: string;
}
