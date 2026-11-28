/** Whole rupees, e.g. 1500 -> "Rs. 1,500". */
export const formatPKR = (n: number) => `Rs. ${n.toLocaleString("en-PK")}`;

export const effectivePrice = (v: { price: number; salePrice: number | null }) => v.salePrice ?? v.price;
