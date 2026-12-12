export const TSHIRT_SIZES = ["S1", "S3", "S4", "S5", "S6", "XS"] as const;
export type TshirtSize = (typeof TSHIRT_SIZES)[number];

export interface Student {
  id: string;
  rowIndex: number;
  couponNo: string;
  name: string;
  age: string;
  phoneNo: string;
  gender: string;
  received: string;
  teacherId?: string;
  teacherName?: string;
  tshirtSize?: TshirtSize;
  tshirtOption?: string;
  bigBox?: string;
  registeredAt?: string;
  registeredBy?: string;
}

export interface Teacher {
  id: string;
  name: string;
}
