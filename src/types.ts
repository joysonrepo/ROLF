export const TSHIRT_SIZES = ["XXS", "XS", "S", "M", "L", "XL", "XXL"] as const;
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
